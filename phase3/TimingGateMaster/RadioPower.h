#pragma once
// Each Arduino sketch is independently buildable. Tests check both copies.
constexpr uint8_t paSteps[]={RF24_PA_MIN,RF24_PA_LOW,RF24_PA_HIGH,RF24_PA_MAX};
constexpr const char *paNames[]={"MIN","LOW","HIGH","MAX"};
// Preserve older Q codes (0 LOW, 1 MAX) and RF flags (bit 6 for LOW).
constexpr uint8_t usbPA[]={2,0,3,1};
constexpr uint8_t wirePA[]={2,1,3,0};
constexpr uint8_t fromWirePA[]={3,1,0,2};
constexpr uint8_t PaMask=0xc0;
int forcedPower=-1;
struct PowerState {
  uint8_t level=0,failScore=0,clean=0;
  uint32_t cleanSince=0;
  void set(uint8_t step){
    level=step;failScore=0;clean=0;
  }
  void observe(bool ok){
    if(forcedPower>=0)return;
    if(!ok){
      clean=0;
      failScore+=3;
      // If MAX also fails, rediscover from MIN (including close range).
      if(failScore>=9)set((level+1)%4);
      return;
    }
    if(failScore)--failScore;
    if(!level)return;
    if(!clean)cleanSince=millis();
    if(clean<64)++clean;
    if(clean>=64 && millis()-cleanSince>=5000)set(level-1);
  }
};
PowerState powerHop[4];
void observeAck(uint8_t to,bool ok){powerHop[to].observe(ok);}
// Local USB only. H retains its original MAX meaning.
bool selectPower(int c){
  switch(c){
    case 'N': forcedPower=0;break;
    case 'L': forcedPower=1;break;
    case 'P': forcedPower=2;break;
    case 'H': forcedPower=3;break;
    case 'A':case 'D':forcedPower=-1;break;
    default:return false;
  }
  return true;
}
