// Phase 3 receiver for TimingGateV3. USB-UART, 115200 baud.
// i = install, t = timing, ? = replay, s = gate status, b = gate power.
#include <Arduino.h>
#include <SPI.h>
#include <RF24.h>
#include <esp_random.h>
#include <esp_timer.h>
#if !defined(CONFIG_IDF_TARGET_ESP32S3)
#error Select ESP32S3 Dev Module for the Phase 3 master.
#endif
constexpr uint8_t Node=0, CE=14, CS=10, CLK=12, MI=13, MO=11;
// Wire layout and flag bits must match TimingGateV3/Gate.h.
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
bool transmit(Frame f,uint8_t to);
void acceptReply(const Frame &f);
// Use a slower wired SPI clock for the jumper leads. RF stays at 250 kbps.
constexpr uint8_t channels[]={75,4,12,20,28,36,44,52,62,80};
constexpr uint8_t DefaultProfile=2;
uint8_t RadioChannel=channels[DefaultProfile];
#include "RadioPower.h"
RF24 rf(CE, CS, 4000000);
uint32_t epoch=0;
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
  rf.setRetries(5,7);
  rf.disableDynamicPayloads();
  rf.setPayloadSize(sizeof(Frame));
  rf.openReadingPipe(1,address(Node));
  rf.startListening();
  return radioConfigured();
}

// Temporary bench adjustments over local USB only. Reboot restores defaults.
bool radioCommand(int c){
  if(epoch)return false;
  if(c>='0' && c<='9')RadioChannel=channels[c-'0'];
  else if(!selectPower(c))return false;
  if(c=='D')RadioChannel=channels[DefaultProfile];
  for(auto &state:powerHop)state.set(forcedPower<0?0:forcedPower);
  radioReady=beginRadio();
  Serial.printf("[TUNE] CH=%u PA=%s radio=%s\n",RadioChannel,
    forcedPower<0?"AUTO":paNames[forcedPower],radioReady?"OK":"CHECK_SPI");
  return true;
}
bool transmit(Frame f,uint8_t to){
  rf.stopListening();
  if (Node == 0) rf.setPALevel(paSteps[powerHop[to].level]);
  rf.openWritingPipe(address(to));
  bool ok=rf.write(&f,sizeof f);
  rf.startListening();return ok;
}
constexpr uint32_t LinkTimeoutMs = 3000;
// Count completed application requests, not individual hardware retransmissions.
struct LinkStats {
  uint32_t rx=0, completed=0, lastRx=0, history=0;
  uint16_t rate=0;
  uint8_t samples=0, retries=0;
  uint8_t pa=0,replyPA=0;
  void finish(bool ok){
    ++completed;
    if(ok)++rx;
    history=((history<<1)|uint32_t(ok))&0xfffffu;
    if(samples<20)++samples;
  }
  unsigned successes()const{return __builtin_popcount(history);}
};
struct GateState {
  LinkStats stats;
  uint32_t longestGap=0, outages=0;
  bool inOutage=false;
  uint32_t beamCount=0,beamWidth=0;
  uint32_t boot=0, ack=0, lastSeen=0, lastReport=0, checkDirect=0;
  uint64_t start=0;
  uint8_t path=0, tried=0, failures=0;
  uint32_t lastAttempt=0;
  uint16_t lastToken=0;
  bool seen=false, degraded=false, lost=false;
  Frame latest{};

  bool online(uint32_t now) const {
    return radioReady && seen && now - lastSeen < LinkTimeoutMs;
  }
};
GateState gates[4];
uint32_t quietSince=0;
// Count one outage per uninterrupted gap, even if the link recovers
// between two periodic USB reports. Mode changes start a new baseline.
uint32_t observeGap(uint8_t id,uint32_t now){
  GateState &g=gates[id];
  if(!g.seen)return 0;
  const uint32_t gap=now-g.lastSeen;
  if(gap>g.longestGap)g.longestGap=gap;
  if(gap>=LinkTimeoutMs && !g.inOutage){++g.outages;g.inOutage=true;}
  return gap;
}
void printQuality(uint32_t elapsed){
  for(unsigned id=1;id<=3;++id){
    auto &s=gates[id].stats;
    if(elapsed){
      s.rate=uint16_t((uint64_t(s.rx-s.lastRx)*1000+elapsed/2)/elapsed);
      s.lastRx=s.rx;
      if(gates[id].seen){
        const auto age=observeGap(id,millis());
        Serial.printf("L,%u,%lu,%lu,%lu\n",id,(unsigned long)age,
          (unsigned long)gates[id].longestGap,(unsigned long)gates[id].outages);
      }
    }
    if(elapsed)Serial.printf("Q,%u,%lu,%lu,%u,%u,%u,%u,%u,%u,%u\n",id,(unsigned long)s.rx,
      (unsigned long)s.completed,s.successes(),s.samples,s.rate,s.retries,usbPA[s.pa],RadioChannel,usbPA[s.replyPA]);
    if(!elapsed && s.completed){
      const char *state=!radioReady?"CHECK_SPI":!gates[id].seen ||
        millis()-gates[id].lastSeen>=3000?"OFFLINE":"LINK_OK";
      Serial.printf("[RF] G%u %s RX=%lu/%lu %u pkt/s | ตอบกลับ %u/%u รอบ | retry=%u PA=%s\n",
        id,state,(unsigned long)s.rx,(unsigned long)s.completed,s.rate,
        s.successes(),s.samples,s.retries,paNames[s.pa]);
    }
  }
}
uint8_t target=3;
uint16_t token=0;
bool pending=false;
uint32_t sentAt=0;
uint8_t activeRoute=0;
enum class DirectProbe { Waiting, NoAck, AckOnly, Replied };
DirectProbe directProbe[4]{};

void printGateStatus(bool powerOnly) {
  const uint32_t now = millis();
  for (unsigned id = 1; id <= 3; ++id) {
    const GateState &gate = gates[id];
    Serial.printf("[G%u] ", id);
    if (!gate.online(now)) {
      Serial.println("OFFLINE");
      continue;
    }

    const Frame &frame = gate.latest;
    if (!powerOnly) {
      Serial.printf("MASTER (%s)",paNames[gate.stats.pa]);
      for (uint8_t slot = 1; slot <= 3; ++slot) {
        const uint8_t next = hop(frame.route, slot);
        if (!next) break;
        Serial.printf(" -> G%u", unsigned(next));
      }
      Serial.printf(" | beam=%s | cuts=%lu | age=%lu ms | ",
                    (frame.flags & Blocked) ? "BLOCKED" : "CLEAR",
                    (unsigned long)gate.ack, (unsigned long)(now - gate.lastSeen));
      if (gate.lost) Serial.print("EVENT LOSS | ");
    }
    if (!(frame.flags & PowerValid)) {
      Serial.println(frame.percent==-2?"INA219 SHUNT AT LIMIT":"INA219 unavailable");
      continue;
    }
    Serial.printf("%.3f V | %ld mA | ", frame.mv / 1000.0, long(frame.ma));
    if (frame.percent < 0) Serial.println("battery unavailable");
    else Serial.printf("battery ~%d%%\n", int(frame.percent));
  }
}

void reportLink(){
  if(!radioReady){
    Serial.println("[LINK] MASTER_RADIO_INIT_FAILED");
    return;
  }
  if(!radioConfigured()){
    Serial.println(rf.isChipConnected() ? "[LINK] MASTER_CONFIG_LOST" : "[LINK] MASTER_SPI_LOST");
    radioReady=false;
    pending=false;
    return;
  }
  const uint32_t now = millis();
  Serial.print("[LINK] MASTER_SPI_OK");
  for(unsigned id=1;id<=3;++id){
    if (gates[id].online(now)) {
      const bool direct = hop(gates[id].latest.route, 1) == id;
      Serial.printf(" G%u=%s", id, direct ? "REPLIED" : "RELAY");
      continue;
    }
    const char* state="WAIT";
    switch(directProbe[id]){
      case DirectProbe::NoAck: state="NO_ACK";break;
      case DirectProbe::AckOnly: state="RF_ACK";break;
      case DirectProbe::Replied: state="STALE";break;
      case DirectProbe::Waiting: break;
    }
    Serial.printf(" G%u=%s",id,state);
    Serial.printf(" PA%u=%s", id, paNames[powerHop[id].level]);
  }
  Serial.println();
}
// Master occupies slot 0. The other three slots encode a loop-free source route.
uint8_t routeFor(uint8_t dest,uint8_t choice){
  uint8_t a=dest%3+1,b=a%3+1;
  switch(choice){
    case 1:return (a<<2)|(dest<<4);
    case 2:return (b<<2)|(dest<<4);
    case 3:return (a<<2)|(b<<4)|(dest<<6);
    case 4:return (b<<2)|(a<<4)|(dest<<6);
    default:return dest<<2;
  }
}
// Cost of reaching each first hop directly from the master (smaller is better).
uint8_t firstHopCost[4]={8,8,8,8};
void failedPoll(){
  GateState &g=gates[target];
  g.stats.finish(false);
  if(!g.path)observeAck(target,false);
  g.degraded=true;pending=false;
  // Retry a working route once before probing other routes.
  if(g.failures<255)++g.failures;
  if(g.failures==1 && g.seen)return;
  g.tried|=1u<<g.path;
  unsigned best=255;
  for(uint8_t path=0;path<5;++path){
    if(g.tried&(1u<<path))continue;
    const uint8_t route=routeFor(target,path),first=hop(route,1);
    // Only schedule a relay if it has been heard recently.
    auto live=[](uint8_t id){return gates[id].seen && millis()-gates[id].lastSeen<3000;};
    if(path && !live(first))continue;
    if(path>=3 && !live(hop(route,2)))continue;
    unsigned cost=firstHopCost[first]+(path==0?0:path<=2?2:4);
    if(cost<best){best=cost;g.path=path;}
  }
  if(best==255){
    g.tried=0;g.path=0;
  }
}
struct Result {
  uint8_t gate,origin;
  uint32_t session, boot, seq;
  uint64_t us;
};
Result history[128];
unsigned resultCount=0,nextResult=0;
void printResult(unsigned index){
  const Result &r=history[index];
  if(r.origin){
    Serial.printf("R,%u,%lu,%lu,%lu,%llu,%u\n",r.gate,(unsigned long)r.session,
      (unsigned long)r.boot,(unsigned long)r.seq,(unsigned long long)r.us,r.origin);
    return;
  }
  Serial.printf("R,%u,%lu,%lu,%lu,%llu\n",r.gate,(unsigned long)r.session,
                (unsigned long)r.boot,(unsigned long)r.seq,(unsigned long long)r.us);
}
#include "Course.h"
void pollNetwork(uint32_t now){
  if(pending && now-sentAt>(gates[target].path?80u:36u))failedPoll();
  // Leave the gate time to finish the ACK and go back to listening.
  if(pending || now-sentAt<5 || now-quietSince<2)return;
  // Leave bandwidth for active gates when only part of the course is powered.
  for(unsigned n=0;n<3;++n){
    target=target%3+1;
    const GateState &candidate=gates[target];
    // Revisit previously reachable gates promptly, including two-relay routes.
    // Avoid backing off the only reachable gate on a marginal link.
    bool otherOnline=false;
    for(unsigned id=1;id<=3;++id)
      if(id!=target && gates[id].seen && now-gates[id].lastSeen<3000)otherOnline=true;
    const uint32_t probeMs=!otherOnline?(candidate.boot?0u:180u):
      (candidate.boot || candidate.failures<6)?320u:950u;
    if(candidate.failures<3 || now-candidate.lastAttempt>=probeMs)break;
    if(n==2)return;
  }
  GateState &g=gates[target];
  g.lastAttempt=now;
  if(g.path && now-g.checkDirect>15000){g.path=0;g.tried=0;g.checkDirect=now;}
  activeRoute=routeFor(target,g.path);
  Frame f{};f.epoch=epoch;f.boot=g.boot;f.seq=g.ack;f.token=++token;
  f.stamp=(0x5447ULL<<48)|(uint64_t(clearTag)<<40)|(uint64_t(settings[target])<<16)|g.lastToken;
  f.route=activeRoute;f.cursor=1;f.flags=g.degraded?Weak:0;
  // The power fields are unused on the outbound leg. Echo the previous window.
  f.flags|=Stats;
  f.mv=g.stats.successes();f.percent=g.stats.samples;f.ma=int32_t(g.stats.rx);
  pending=true;sentAt=now;
  uint8_t first=hop(f.route,1);
  // Spend retries on the first hop of a known route. Unplugged gates
  // should not monopolize the radio during discovery.
  rf.setRetries(5,gates[first].boot?7:4);
  pollUs=esp_timer_get_time();
  const bool acked=transmit(f,first);
  g.stats.pa=powerHop[first].level;
  // A missing relay destination must not penalize a working first hop.
  if(g.path && !acked)observeAck(first,false);
  g.stats.retries=rf.getARC();
  unsigned cost=acked?g.stats.retries*3u:24u;
  firstHopCost[first]=(firstHopCost[first]*2+cost+1)/3;
  if(g.path==0)directProbe[target]=acked?DirectProbe::AckOnly:DirectProbe::NoAck;
  // A lost hardware ACK does not rule out a valid application reply.
  // Keep the token eligible until the normal response timeout.
}
void acceptReply(const Frame &f){
  if(!pending||!f.boot||f.token!=token||f.epoch!=epoch||f.route!=activeRoute)return;
  pending=false;
  GateState &g=gates[target];
  if(g.path==0)directProbe[target]=DirectProbe::Replied;
  g.stats.finish(true);
  observeAck(hop(f.route,1),true);
  g.stats.replyPA=fromWirePA[f.flags>>6];
  g.failures=0;
  quietSince=millis();
  observeGap(target,quietSince);
  g.inOutage=false;
  const uint32_t now = millis();
  const bool restarted = g.boot != f.boot;
  const bool changed = ((g.latest.flags^f.flags)&~PaMask) || g.latest.route != f.route;
  const bool report = !g.seen || restarted || changed || now - g.lastReport >= 500;
  g.latest = f;
  g.seen = true;
  g.lastSeen = now;
  g.tried=0;g.lastToken=f.token;g.degraded=now-sentAt>24;
  if (restarted) {
    if(paired() && onCourse(target))clearPair(true);
    clockMap[target]={};
    if (g.start) Serial.printf("B,%u\n", unsigned(target));
    g.boot = f.boot;
    g.ack = 0;
    g.start = 0;
    g.lost = false;
  }
  if(f.flags&16)applied|=1u<<target;
  else applied&=~(1u<<target);
  if(epoch && !f.seq && (f.flags&48)==48)
    clockMap[target].add(f.stamp,pollUs,esp_timer_get_time(),now);
  const bool fresh=epoch && f.seq>g.ack;
  if((f.flags&Overflow) || (fresh && (f.seq!=g.ack+1 || !f.stamp ||
      (!firstGate || target==firstGate) && (!paired() && !(f.seq&1) && (!g.start || f.stamp<=g.start))))) {
    if(paired() && onCourse(target))clearPair(true);
    g.lost=true;
    g.start=0;
  }
  if(report || fresh || (!epoch && (g.beamCount!=f.seq || g.beamWidth!=f.stamp))){
    if(!epoch){
      g.beamCount=f.seq;g.beamWidth=uint32_t(f.stamp);
      Serial.printf("P,%u,%lu,%lu,%lu\n",target,(unsigned long)f.boot,
        (unsigned long)g.beamCount,(unsigned long)g.beamWidth);
    }
    g.lastReport = now;
    Serial.printf("G,%u,%u,%u,%u,%ld,%d,%u,%u,%lu\n",target,!!(f.flags&Blocked),
      !!(f.flags&PowerValid),f.mv,long(f.ma),int(f.percent),g.path,g.lost,(unsigned long)epoch);
  }
  if(!fresh)return;
  g.ack=f.seq;
  if(g.lost)return;
  if(paired()){pairEvent(target,f);return;}
  if(firstGate && target!=firstGate)return;
  if(f.seq&1)g.start=f.stamp;
  Serial.printf("E,%u,%lu,%lu,%lu,%llu\n",target,(unsigned long)epoch,(unsigned long)f.boot,
                (unsigned long)f.seq,(unsigned long long)f.stamp);
  if(!(f.seq&1) && g.start && f.stamp>=g.start){
    saveResult(target,f.boot,f.seq,f.stamp-g.start,0);
    g.start=0;
  }
}
void receiveRadio(){
  for(int i=0;i<3 && rf.available();++i){
    Frame f{};rf.read(&f,sizeof f);
    if(f.cursor==0 && hop(f.route,0)==Node && (f.flags&Reply))acceptReply(f);
  }
}
void setup(){
  Serial.begin(115200);
  SPI.begin(CLK,MI,MO,CS);
  radioReady=beginRadio();
  Serial.printf("[MASTER] TimingGateV3 | nRF24 CH%u 250kbps | i=install t=timing s=status b=power ?=replay\n",RadioChannel);
  reportLink();
}
void loop(){
  uint32_t now=millis();
  if(Serial.available()){
    int c=Serial.read();
    if(settingsByte(c))c=-1;
    if(c=='u'){clearLights();reportSettings();}
    if(c=='t' && !epoch && paired() && !routeReady(false)){
      Serial.println("X,3");c=-1;
    }
    if(radioCommand(c)){
      pending=false;
      for(auto &g:gates){g.failures=0;g.tried=0;g.path=0;g.seen=false;}
    }
    if (c == 's' || c == 'b') {
      if (c == 's') {reportLink();printQuality(0);}
      printGateStatus(c == 'b');
    } else if(c=='i'||c=='t'||c=='?'){
      if((c=='t'&&!epoch)||(c=='i'&&epoch)){
        clearPair(false);
        for(auto &clock:clockMap)clock={};
        applied=0;
        epoch=c=='i'?0:(esp_random()|1);
        for(auto &g:gates){g.ack=0;g.start=0;g.seen=false;g.lost=false;}
        pending=false;
      }
      if(c=='?')for(unsigned i=0;i<resultCount;++i)printResult((nextResult+128-resultCount+i)%128);
      Serial.printf("M,%lu\n",(unsigned long)epoch);reportSettings();
    }
  }
  if(!radioReady && now-retryRadio>=2000){retryRadio=now;radioReady=beginRadio();}
  static uint32_t diagnosticAt=0;
  if(now-diagnosticAt>=3000){diagnosticAt=now;reportLink();printQuality(0);}
  if(paired() && pairStart && !routeReady(true))clearPair(true);
  static uint32_t modeAt=0;
  if(now-modeAt>=1000){printQuality(now-modeAt);modeAt=now;Serial.printf("M,%lu\n",(unsigned long)epoch);reportSettings();}
  if(radioReady){receiveRadio();pollNetwork(millis());}
  delay(1);
}
