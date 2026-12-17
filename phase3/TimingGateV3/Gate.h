#pragma once
#include "Config.h"
#include <RF24.h>
#include <SPI.h>
#include <Wire.h>
#include <esp_timer.h>
#include <esp_system.h>
#include <Adafruit_NeoPixel.h>
#if !defined(CONFIG_IDF_TARGET_ESP32) || defined(CONFIG_IDF_TARGET_ESP32S3)
#error Use TimingGateMaster for the ESP32-S3 receiver.
#endif
constexpr uint8_t Node=GateId, CE=25, CS=26, CLK=18, MI=19, MO=23;
static_assert(GateId>=1 && GateId<=3,"GateId must be 1..3");
struct Frame {
  uint32_t epoch, boot, seq;
  uint64_t stamp;
  int32_t ma;
  uint16_t mv, token;
  uint8_t route, cursor, flags;
  int8_t percent;
} __attribute__((packed));
static_assert(sizeof(Frame)==32,"RF24 frame");
constexpr uint8_t Reply=1, Blocked=2, PowerValid=4, Overflow=8, Weak=16, Stats=32;
// Use a slower wired SPI clock for the jumper leads. RF stays at 250 kbps.
constexpr uint8_t channels[]={75,4,12,20,28,36,44,52,62,80};
constexpr uint8_t DefaultProfile=2;
uint8_t RadioChannel=channels[DefaultProfile];
#include "RadioPower.h"
RF24 rf(CE, CS, 4000000);
uint32_t epoch=0, bootId=0;
bool radioReady=false;
uint32_t retryRadio=0;
uint64_t address(uint8_t id){return 0x3141334754ULL+id;}
uint8_t hop(uint8_t route,uint8_t i){return (route>>(2*i))&3;}
bool radioConfigured() {
  return rf.isChipConnected() && rf.getChannel() == RadioChannel &&
         rf.getDataRate() == RF24_250KBPS && rf.getCRCLength() == RF24_CRC_16;
}

bool beginRadio(){
  if(!rf.begin(&SPI) || !rf.setDataRate(RF24_250KBPS))return false;
  rf.setPALevel(paSteps[forcedPower<0?0:forcedPower]);
  rf.setChannel(RadioChannel);
  rf.setCRCLength(RF24_CRC_16);
  rf.setAutoAck(true);
  rf.setRetries(5,Node?2:7);
  rf.disableDynamicPayloads();
  rf.setPayloadSize(sizeof(Frame));
  rf.openReadingPipe(1,address(Node));
  rf.startListening();
  return radioConfigured();
}
uint8_t retries=0;
uint8_t lastReplyPA=0;
uint16_t lastDirectToken=0;
bool waitingDirect=false,lastDirectAck=false;
// Temporary bench adjustments over local USB only. Reboot restores defaults.
bool radioCommand(int c){
  if(epoch)return false;
  if(c>='0' && c<='9')RadioChannel=channels[c-'0'];
  else if(!selectPower(c))return false;
  if(c=='D')RadioChannel=channels[DefaultProfile];
  for(auto &state:powerHop)state.set(forcedPower<0?0:forcedPower);
  waitingDirect=false;
  radioReady=beginRadio();
  Serial.printf("[TUNE] CH=%u PA=%s radio=%s\n",RadioChannel,
    forcedPower<0?"AUTO":paNames[forcedPower],radioReady?"OK":"CHECK_SPI");
  return true;
}
bool transmit(Frame f,uint8_t to){
  rf.stopListening();
  rf.setPALevel(paSteps[powerHop[to].level]);
  rf.openWritingPipe(address(to));
  bool ok=rf.write(&f,sizeof f);
  retries=rf.getARC();rf.startListening();
  // A direct reply can be confirmed by the next poll even if its RF ACK
  // was lost. Do not alternate PA while valid replies are arriving.
  if(Node && to==0 && (f.flags&Reply) && hop(f.route,1)==Node && !hop(f.route,2)){
    waitingDirect=true;lastDirectToken=f.token;lastDirectAck=ok;
  }else if(Node)observeAck(to,ok);
  return ok;
}
struct Event{uint32_t seq;uint64_t stamp;};
constexpr size_t Capacity=256;
Event journal[Capacity];
unsigned head=0,count=0;
uint32_t sequence=0,lastContact=0,lastRed=0;
bool contacted=false,weak=true,overflow=false,blocked=false,hasCut=false;
uint32_t pollsReceived = 0;
uint32_t repliesAcked = 0;
uint32_t masterRx=0;
uint8_t recentOk=0,recentTotal=0;
uint32_t lastPollAt = 0;
uint64_t lastCut=0,armedAt=0;
int32_t ma=0;
uint16_t mv=0;
int8_t percent=-1;
bool powerValid=false;
uint16_t busRaw=0, shuntRaw=0;
bool registersRead=false;
constexpr uint16_t kInaConfig=0x399F;
bool configureIna(){
  Wire.beginTransmission(0x40);
  Wire.write(uint8_t(0));
  Wire.write(uint8_t(kInaConfig>>8));
  Wire.write(uint8_t(kInaConfig));
  return Wire.endTransmission()==0;
}
bool readReg(uint8_t reg,uint16_t &v){
  Wire.beginTransmission(0x40);Wire.write(reg);
  if(Wire.endTransmission(false)!=0 || Wire.requestFrom(uint8_t(0x40),size_t(2))!=2)return false;
  v=uint16_t(Wire.read())<<8;v|=Wire.read();return true;
}
float voltagePercent(float v){
  const float volts[]={9.6f,10.5f,11.1f,11.55f,12.0f,12.6f};
  const float soc[]={0,8,25,55,80,100};
  for(int i=1;i<6;++i)if(v<=volts[i])
    return max(0.f,soc[i-1]+(v-volts[i-1])*(soc[i]-soc[i-1])/(volts[i]-volts[i-1]));
  return 100.f;
}
void samplePower(){
  static float estimate=-1;
  static uint32_t previous=0;
  uint32_t now=millis(),dt=now-previous;previous=now;
  uint16_t config;
  bool configOk=readReg(0,config);
  if(configOk && config!=kInaConfig){
    configureIna();
    configOk=false; // Allow a fresh conversion and verify configuration next sample.
  }
  registersRead=configOk&&readReg(2,busRaw)&&readReg(1,shuntRaw);
  const uint16_t b=busRaw,s=shuntRaw;
  // At the R100 reporting limit even 319.95 mV rounds to 3200 mA.
  powerValid=registersRead&&(b&2)&&!(b&1)&&abs(int(int16_t(s)))<31995;
  percent=-1;
  if(!powerValid){
    // Keep the 32-byte format. -2 distinguishes a saturated shunt from I2C failure.
    if(registersRead && abs(int(int16_t(s)))>=31995)percent=-2;
    mv=0;ma=0;return;
  }
  // R100 shunt: one shunt-register count = 0.1 mA.
  ma=lroundf(int16_t(s)*0.1f);
  int input=lroundf((b>>3)*4.0f+int16_t(s)*0.01f);
  mv=constrain(input,0,32767);
  if(BatteryIs3S && mv>=8500 && mv<=13000 && abs(int16_t(s))<32000){
    float compensated=mv/1000.f+ma/1000.f*SeriesResistanceOhm;
    float byVoltage=voltagePercent(compensated);
    if(estimate<0 || dt>5000)estimate=byVoltage;
    else{
      estimate-=ma*float(dt)/(3600000000.f*CapacityAh)*100.f;
      // Correct faster from voltage when the LED branch bypasses the shunt.
      float correctionSeconds=MeasuresAllLoads?300.f:30.f;
      estimate+=(byVoltage-estimate)*(1.f-expf(-float(dt)/(1000.f*correctionSeconds)));
    }
    estimate=constrain(estimate,0.f,100.f);
    percent=lroundf(estimate);
  }
}
struct Edge{uint64_t us;bool low;};
// Only stable transitions need queue space. Preserve the first timestamp of
// each stable level, including pulses that end while the radio is busy.
portMUX_TYPE edgeLock=portMUX_INITIALIZER_UNLOCKED;
Edge stableEdges[64], pendingEdge{};
unsigned edgeRead=0,edgeCount=0;
bool haveEdge=false,edgeLost=false;
uint32_t rawCuts=0,shortCuts=0,shortMaxUs=0;
uint32_t acceptedCuts=0,ignoredCuts=0,cutWidthUs=0;
bool measuringCut=false;
inline uint32_t IRAM_ATTR requiredUs(bool low){return low?BlockUs:ClearUs;}
void IRAM_ATTR captureEdge(uint64_t now,bool low){
  portENTER_CRITICAL_ISR(&edgeLock);
  if(!haveEdge || pendingEdge.low!=low){
    if(low)++rawCuts;
    if(haveEdge && now-pendingEdge.us>=requiredUs(pendingEdge.low)){
      if(edgeCount==64)edgeLost=true;
      else{stableEdges[(edgeRead+edgeCount)%64]=pendingEdge;++edgeCount;}
    }else if(haveEdge && pendingEdge.low){
      ++shortCuts;
      uint32_t width=uint32_t(now-pendingEdge.us);
      if(width>shortMaxUs)shortMaxUs=width;
    }
    pendingEdge={now,low};
    haveEdge=true;
  }
  portEXIT_CRITICAL_ISR(&edgeLock);
}
void IRAM_ATTR onEdge(){
  const uint64_t now=esp_timer_get_time();
  captureEdge(now,digitalRead(27)==LOW);
}
struct BuzzerNote { uint16_t hz, durationMs; };
constexpr BuzzerNote bootSound[]={{784,50},{988,50},{1568,85}};
constexpr BuzzerNote cutSound[]={{1568,32},{1175,32},{2093,48}};
const BuzzerNote* playingSound=nullptr;
uint32_t soundStarted=0;
uint16_t playingHz=0;
bool pwmAttached=false;
void silenceBuzzer(){
  if(pwmAttached){ledcDetach(BuzzerPin);pwmAttached=false;}
  pinMode(BuzzerPin,OUTPUT);
  digitalWrite(BuzzerPin,BuzzerActiveLow?HIGH:LOW);
  playingHz=0;
}

void updateBuzzer(){
  if(!playingSound)return;
  uint32_t elapsed=millis()-soundStarted;
  uint16_t hz=0;
  for(unsigned i=0;i<3;++i){
    const BuzzerNote note=playingSound[i];
    if(elapsed<note.durationMs){hz=note.hz;break;}
    elapsed-=note.durationMs;
    if(i==2){playingSound=nullptr;break;}
    if(elapsed<14)break;
    elapsed-=14;
  }
  if(hz!=playingHz){
    if(!hz){silenceBuzzer();return;}
    if(!pwmAttached)pwmAttached=ledcAttach(BuzzerPin,hz,10);
    else if(!ledcChangeFrequency(BuzzerPin,hz,10)){silenceBuzzer();playingSound=nullptr;return;}
    // Use a short excitation pulse; steady inactive GPIO during rests.
    if(!pwmAttached || !ledcWrite(BuzzerPin,BuzzerActiveLow?1024-BuzzerDuty:BuzzerDuty)){
      silenceBuzzer();playingSound=nullptr;Serial.println("[Buzzer] PWM failed");return;
    }
    playingHz=hz;
  }
}

void playBuzzer(const BuzzerNote (&notes)[3]){
  if(!BuzzerEnabled)return;
  playingSound=notes;
  soundStarted=millis();
  updateBuzzer();
}

// Bits 0..16 of the per-gate settings, transported in the high poll timestamp.
uint32_t options=8; // green idle, red after crossing, original timings
uint8_t clearTag=0;
bool lit=false;
constexpr uint16_t lockoutOptions[]={LockoutMs,150,500,1000,2000};
constexpr uint16_t holdOptions[]={0,250,1000,2000,5000,0};
bool activeLight(uint32_t now){
  const uint8_t hold=(options>>6)&7;
  if(hold==5)return lit;
  if(hold)return lit && now-lastRed<holdOptions[hold];
  return (!epoch && blocked) || (lit && now-lastRed<(epoch?2000:FlashMs));
}
void acceptEdge(Edge e){
  if(e.low==blocked)return;
  blocked=e.low;
  const uint64_t since=e.us;
  if(!blocked){
    if(measuringCut){
      const uint64_t width=since-lastCut;
      cutWidthUs=width>UINT32_MAX?UINT32_MAX:uint32_t(width);
      measuringCut=false;
    }
    return;
  }
  if(since<armedAt)return;
  const uint32_t lockout=epoch?lockoutOptions[(options>>13)&7]:InstallLockoutMs;
  if(hasCut && since-lastCut<lockout*1000ULL){++ignoredCuts;return;}
  ++acceptedCuts;cutWidthUs=0;measuringCut=true;
  hasCut=true;lastCut=since;lastRed=millis();
  lit=true;
  if(!(options&(1u<<12)))playBuzzer(cutSound);
  if(!epoch)return;
  ++sequence;
  if(count==Capacity){overflow=true;return;}
  journal[(head+count)%Capacity]={sequence,since};++count;
}
void pollEdges(){
  for(;;){
    Edge e{};
    bool ready=false;
    portENTER_CRITICAL(&edgeLock);
    if(edgeLost){
      edgeLost=false;overflow=true;edgeCount=0;haveEdge=false;
      blocked=digitalRead(27)==LOW;
    }else if(edgeCount){
      e=stableEdges[edgeRead];edgeRead=(edgeRead+1)%64;--edgeCount;
      ready=true;
    }else if(haveEdge && uint64_t(esp_timer_get_time())-pendingEdge.us>=requiredUs(pendingEdge.low)){
      e=pendingEdge;haveEdge=false;ready=true;
    }
    portEXIT_CRITICAL(&edgeLock);
    if(!ready)break;
    acceptEdge(e);
  }
}
Adafruit_NeoPixel leftStrip(PixelsPerSide,LeftPixelDataPin,NEO_GRB+NEO_KHZ800);
Adafruit_NeoPixel rightStrip(PixelsPerSide,RightPixelDataPin,NEO_GRB+NEO_KHZ800);
struct LedColor { float r,g,b; };

// Smooth triangle wave with a visible brightness floor for status indications.
float breathing(uint32_t time,uint32_t period,float floor){
  float phase=float(time%period)/period;
  float wave=1.f-fabsf(2.f*phase-1.f);
  wave=wave*wave*(3.f-2.f*wave);
  return floor+(1.f-floor)*wave;
}

void lights(uint32_t now){
  if(!PixelsPerSide)return;
  static uint32_t last=0;
  static bool startup=true;
  static LedColor shown[PixelsPerSide]{};
  static const uint32_t animationStart=now;
  uint32_t bootMs=now-animationStart;
  uint32_t dt=now-last;
  if(dt<33)return;
  last=now;
  if(bootMs>=4500 || hasCut)startup=false;
  // Blend from the actual previous frame, even when a transition is interrupted.
  float blend=1.f-expf(-float(min(dt,uint32_t{100}))/85.f);
  unsigned sensorPixels=(options&(1u<<16))?PixelsPerSide:(PixelsPerSide*4+2)/5;
  constexpr LedColor palette[]={{0,60,0},{85,0,0},{0,20,80},{75,40,0},{32,32,32},{0,0,0}};
  constexpr float scale[]={PixelScale,0.15f,0.30f,0.f};
  bool lost=!radioReady||!contacted||now-lastContact>=2500;
  const bool active=activeLight(now);
  for(unsigned i=0;i<PixelsPerSide;++i){
    LedColor target{};
    float gain;
    if(startup && bootMs<1500){
      float reveal=constrain((float(bootMs)-1000.f*i/PixelsPerSide)/220.f,0.f,1.f);
      target={4.f,20.f+35.f*i/PixelsPerSide,50.f};
      gain=reveal*breathing(now+24*i,1100,0.62f);
    }else if(startup){
      unsigned gaugePixels=PixelsPerSide-1;
      if(i==gaugePixels){
        target={0,0,100}; // Blue breathing marker identifies the battery display.
        gain=breathing(now,850,0.18f);
      }else if(percent<0){
        target={35,0,30};gain=breathing(now,1000,0.25f);
      }else{
        float fill=constrain(percent*gaugePixels/100.f-float(i),0.f,1.f);
        target={0,60,12};gain=fill*breathing(now+25*i,1250,0.68f);
      }
    }else if(i<sensorPixels){
      target=palette[(options>>(active?3:0))&7];
      gain=(options&(1u<<11))?1.f:breathing(now+20*i,epoch?1000:1800,0.58f);
    }else{
      // The final 20% is a bar of confirmed round trips, mirrored on both strips.
      unsigned width=PixelsPerSide-sensorPixels;
      unsigned filled=recentTotal?(recentOk*width+recentTotal-1)/recentTotal:width;
      bool caution=weak || recentOk<recentTotal;
      target=lost?LedColor{85,0,0}:caution?LedColor{75,40,0}:LedColor{0,60,0};
      gain=breathing(now,lost?700:caution?1100:1800,0.45f);
      if(!lost && i-sensorPixels>=filled)gain*=0.10f;
    }
    gain*=scale[(options>>9)&3];
    LedColor &pixel=shown[i];
    pixel.r+=(target.r*gain-pixel.r)*blend;
    pixel.g+=(target.g*gain-pixel.g)*blend;
    pixel.b+=(target.b*gain-pixel.b)*blend;
    uint32_t color=Adafruit_NeoPixel::Color(lroundf(pixel.r),lroundf(pixel.g),lroundf(pixel.b));
    leftStrip.setPixelColor(i,color);
    rightStrip.setPixelColor(i,color);
  }
  leftStrip.show();
  rightStrip.show();
}
void answer(Frame f){
  ++pollsReceived;
  lastPollAt = millis();
  if(waitingDirect){
    observeAck(0,lastDirectAck || (f.boot==bootId && uint16_t(f.stamp)==lastDirectToken));
    waitingDirect=false;
  }
  if((f.flags&Stats) && f.percent>=0 && f.percent<=20 && f.mv<=f.percent){
    recentOk=f.mv;recentTotal=f.percent;masterRx=uint32_t(f.ma);
  }else{
    recentOk=recentTotal=masterRx=0;
  }
  // A changing echoed reply token proves that the complete return path worked.
  static uint16_t confirmedToken=0;
  if(f.boot==bootId && uint16_t(f.stamp)!=confirmedToken){
    confirmedToken=uint16_t(f.stamp);contacted=true;lastContact=millis();
  }
  const uint32_t incoming=(f.stamp>>16)&0x1ffff;
  const uint8_t tag=uint8_t(f.stamp>>40);
  const bool configured=(f.stamp>>48)==0x5447 && (incoming&7)<6 &&
    ((incoming>>3)&7)<6 && ((incoming>>6)&7)<6 && ((incoming>>13)&7)<5;
  if(configured && (tag!=clearTag || options!=incoming)){
    options=incoming;clearTag=tag;lit=false;
    if(options&(1u<<12)){playingSound=nullptr;silenceBuzzer();}
  }
  if(epoch!=f.epoch){
    lit=false;
    armedAt=esp_timer_get_time();
    epoch=f.epoch;head=count=0;sequence=0;overflow=false;hasCut=false;
  }
  if(count && f.boot==bootId && f.seq==journal[head].seq){
    head=(head+1)%Capacity;--count;
  }
  f.boot=bootId;f.seq=count?journal[head].seq:0;f.stamp=count?journal[head].stamp:0;
  // INSTALL has no timing records. Report even a pulse between two polls.
  if(!epoch){f.seq=acceptedCuts;f.stamp=cutWidthUs;}
  f.mv=mv;f.ma=ma;f.percent=percent;
  weak=(f.flags&Weak)||f.cursor>1||retries>=2;
  f.flags=Reply|(blocked?Blocked:0)|(powerValid?PowerValid:0)|(overflow?Overflow:0);
  // Reply bit 4 confirms the settings. Bit 5 marks an idle clock sample.
  if(configured){
    f.flags|=16;
    if(epoch && !count){f.flags|=32;f.stamp=esp_timer_get_time();}
  }
  --f.cursor;
  const uint8_t next=hop(f.route,f.cursor);
  lastReplyPA=powerHop[next].level;
  f.flags|=wirePA[lastReplyPA]<<6;
  if(transmit(f,next))++repliesAcked;
}

void reportGateRadio() {
  portENTER_CRITICAL(&edgeLock);
  const uint32_t raw=rawCuts,filtered=shortCuts,longest=shortMaxUs;
  portEXIT_CRITICAL(&edgeLock);
  Serial.printf("[BEAM] raw=%lu short=%lu shortMaxUs=%lu lockout=%lu accepted=%lu widthUs=%lu blocked=%u pin27=%d uptime=%lu\n",
    (unsigned long)raw,(unsigned long)filtered,(unsigned long)longest,(unsigned long)ignoredCuts,
    (unsigned long)acceptedCuts,(unsigned long)cutWidthUs,blocked,digitalRead(27),(unsigned long)millis());
  const uint32_t now = millis();
  const char *state = "NO_POLL";
  if (!radioReady || !radioConfigured()) state = "CHECK_SPI";
  else if (contacted && now - lastContact < 2500) state = "LINK_OK";
  else if (pollsReceived && now - lastPollAt < 2500) state = "WAIT_RETURN";
  Serial.printf("[RF] G%u %s polls=%lu replyAck=%lu queued=%u mode=%s epoch=%lu\n",
                unsigned(Node), state, (unsigned long)pollsReceived, (unsigned long)repliesAcked,
                count,epoch?"TIMING":"INSTALL",(unsigned long)epoch);
  if(recentTotal)Serial.printf("[G%u] RX=%lu Master RX=%lu | ตอบกลับ %u/%u รอบ | retry=%u PA=%s\n",
    unsigned(Node),(unsigned long)pollsReceived,(unsigned long)masterRx,recentOk,recentTotal,retries,
    paNames[lastReplyPA]);
}
