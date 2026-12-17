#pragma once
// Radio frame layout stays at 32 bytes. Poll bits 0..15 echo the previous token.
uint32_t settings[4]={0,8,8,8};
uint8_t firstGate=0,lastGate=0,clearTag=0,applied=0;
uint64_t pairStart=0,earlyFinish=0,pollUs=0;
uint32_t earlySeq=0,earlyBoot=0;
bool paired(){return firstGate!=lastGate;}
bool onCourse(uint8_t n){return n==firstGate || n==lastGate;}
struct ClockSample {
  uint32_t best=0,at=0,window=0;
  int64_t offset=0;
  uint8_t samples=0;
  bool ready(uint32_t now)const{return samples>=3 && now-at<3000;}
  void add(uint64_t remote,uint64_t before,uint64_t after,uint32_t now){
    if(after<before || after-before>30000 || remote==0)return;
    if(now-at>=3000)samples=0;
    const auto rtt=uint32_t(after-before);
    // Prefer the shortest round trip in a rolling calibration window.
    if(!samples || now-window>=1500){window=now;best=UINT32_MAX;}
    if(rtt<=best){
      best=rtt;
      offset=int64_t(before+rtt/2)-int64_t(remote);
    }
    if(samples<3)++samples;
    at=now;
  }
};
ClockSample clockMap[4];
uint8_t liveSettings(bool requireClock){
  const uint32_t now=millis();
  uint8_t mask=0;
  for(unsigned id=1;id<=3;id++){
    if((applied&(1u<<id)) && gates[id].online(now) &&
       (!requireClock || (clockMap[id].ready(now) && !gates[id].lost)))mask|=1u<<id;
  }
  return mask;
}
bool routeReady(bool clock){
  const uint8_t mask=liveSettings(clock);
  return (mask&(1u<<firstGate)) && (mask&(1u<<lastGate));
}
void reportSettings(){
  const uint64_t now=esp_timer_get_time();
  Serial.printf("C,%u,%u,%lu,%lu,%lu,%u,%u,%llu\n",firstGate,lastGate,
    (unsigned long)settings[1],(unsigned long)settings[2],(unsigned long)settings[3],
    liveSettings(false),liveSettings(true),
    pairStart?(unsigned long long)((now>pairStart?now-pairStart:0)/1000+1):0ULL);
}
void clearPair(bool warn){
  if(warn && pairStart)Serial.println("X,0");
  pairStart=0;earlyFinish=0;
}
void clearLights(){
  ++clearTag;if(!epoch)applied=0;pending=false;
}
bool validSettings(uint32_t x){
  return x<131072 && (x&7)<6 && ((x>>3)&7)<6 && ((x>>6)&7)<6 && ((x>>13)&7)<5;
}
// Consume a complete !start,finish,G1,G2,G3 line atomically. Never feed its
// numeric fields to the single-key RF channel commands.
bool settingsByte(int c){
  static bool collecting=false,bad=false,have=false;
  static unsigned field=0;
  static uint32_t v[5]={};
  if(c=='!'){
    collecting=true;bad=have=false;field=0;
    for(auto &value:v)value=0;
    return true;
  }
  if(!collecting)return false;
  if(c=='\r')return true;
  if(c=='\n'){
    collecting=false;
    if(epoch || bad || !have || field!=4 || v[0]>3 || v[1]>3 || (!v[0])!=(!v[1]) ||
       !validSettings(v[2]) || !validSettings(v[3]) || !validSettings(v[4])){
      Serial.println("X,1");return true;
    }
    firstGate=v[0];lastGate=v[1];
    for(int i=1;i<=3;i++)settings[i]=v[i+1];
    clearLights();clearPair(false);reportSettings();
    return true;
  }
  if(c==',' && have && field<4){++field;have=false;}
  else if(c>='0' && c<='9' && v[field]<100000){v[field]=v[field]*10+c-'0';have=true;}
  else bad=true;
  return true;
}
void saveResult(uint8_t id,uint32_t boot,uint32_t seq,uint64_t us,uint8_t origin){
  history[nextResult]={id,origin,epoch,boot,seq,us};
  printResult(nextResult);
  nextResult=(nextResult+1)%128;
  if(resultCount<128)++resultCount;
}
void pairEvent(uint8_t id,const Frame &f){
  if(!onCourse(id))return;
  if(!routeReady(true)){clearPair(true);Serial.println("X,2");return;}
  const int64_t adjusted=int64_t(f.stamp)+clockMap[id].offset;
  if(adjusted<=0 || adjusted>esp_timer_get_time()+30000){
    clearPair(true);Serial.println("X,2");return;
  }
  const uint64_t t=uint64_t(adjusted);
  if(id==firstGate){
    if(pairStart)return; // one runner at a time
    pairStart=t;
    if(earlyFinish>t && earlyFinish-t<3000000){
      saveResult(lastGate,earlyBoot,earlySeq,earlyFinish-t,firstGate);
      clearPair(false);
    }else earlyFinish=0;
    reportSettings();
  }else if(!pairStart){
    // Poll order can invert two closely spaced crossings.
    earlyFinish=t;earlySeq=f.seq;earlyBoot=f.boot;
  }else if(t>pairStart){
    saveResult(lastGate,f.boot,f.seq,t-pairStart,firstGate);
    clearPair(false);reportSettings();
  }
}
