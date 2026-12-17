#include <fstream>
namespace m=board0;
namespace a=board1;
namespace b=board2;
namespace c=board3;
void run(int ms){
  while(ms-->0){
    ++clockMs;
    m::loop();a::loop();b::loop();c::loop();
  }
}
void connect(int x,int y,bool up=true){link[x][y]=link[y][x]=up;}
void cut1(){a::captureEdge(esp_timer_get_time(),true);run(10);a::captureEdge(esp_timer_get_time(),false);run(10);}
void cut2(){b::captureEdge(esp_timer_get_time(),true);run(10);b::captureEdge(esp_timer_get_time(),false);run(10);}
void cut3(){c::captureEdge(esp_timer_get_time(),true);run(10);c::captureEdge(esp_timer_get_time(),false);run(10);}
int main(){
  connect(0,1);connect(0,2);connect(0,3);
  m::setup();a::setup();b::setup();c::setup();run(500);
  assert(a::contacted && b::contacted && c::contacted);
  cut1();assert(!a::count);
  m::Serial.command='t';run(300);
  assert(m::epoch && a::epoch==m::epoch && b::epoch==m::epoch && c::epoch==m::epoch);
  auto noise=esp_timer_get_time();
  a::captureEdge(noise,true);a::captureEdge(noise+999,false);run(10);
  assert(a::shortCuts && !a::sequence);
  for(int i=0;i<1000;++i)a::captureEdge(esp_timer_get_time()+i*10,i%2==0);
  clockMs+=16;a::pollEdges();
  assert(!a::overflow && !a::blocked);
  assert(!a::sequence);
  cut1();cut2();cut3();cut1();run(420);cut1();cut2();cut3();run(300);
  assert(m::resultCount==3 && a::sequence==2);
  for(int i=0;i<3;++i)assert(m::history[i].us==500000);
  assert(!a::count && !b::count && !c::count);
  for(unsigned id=1;id<=3;++id){
    auto &s=m::gates[id].stats;
    assert(s.rx==s.completed && s.rx>20 && s.successes()==20 && s.rate>0 && s.pa==0 && s.replyPA==0);
  }
  assert(a::recentTotal==20 && a::recentOk==20 && a::masterRx>0);
  assert(m::Serial.log.find("Q,1,")!=std::string::npos);
  run(3600);
  assert(a::Serial.log.find("LINK_OK")!=std::string::npos);
  assert(a::leftStrip.pixels==a::rightStrip.pixels);
  assert((a::leftStrip.pixels[29]&0xff00)>0 && !(a::leftStrip.pixels[29]&0xff0000));
  puts("PASS packet counts, last 20 responses, automatic Serial status and green LEDs");
  std::ofstream("serial.txt")<<m::Serial.log;
  puts("PASS direct G1-G3, debounce, lockout, 3 overlapping 500 ms laps");
  connect(0,2,false);connect(0,3,false);connect(1,2);connect(2,3);run(3500);
  assert(m::gates[2].online(clockMs) && m::gates[2].path>0);
  assert(m::gates[3].online(clockMs) && m::gates[3].path>=3);
  assert(m::gates[3].latest.route==0xe4);
  assert((c::leftStrip.pixels[29]&0xff00) && (c::leftStrip.pixels[29]&0xff0000));
  puts("PASS routes Master-G1-G2 and Master-G1-G2-G3");
  connect(2,3,false);run(3300);assert(!m::gates[3].online(clockMs));
  m::observeGap(3,clockMs);
  assert(m::gates[3].outages==1 && m::gates[3].longestGap>=3000);
  assert(m::gates[1].outages==0);
  assert(m::gates[3].stats.successes()<20 && m::gates[3].stats.rate==0);
  assert((c::leftStrip.pixels[29]&0xff0000) && !(c::leftStrip.pixels[29]&0xff00));
  puts("PASS relay amber, disconnected red, packet loss and timeout");
  cut3();run(1180);cut3();assert(c::count==2);
  connect(2,3);run(3800);
  assert(!m::gates[3].inOutage && m::gates[3].outages==1);
  assert(m::Serial.log.find("L,3,")!=std::string::npos);
  assert(c::count==0 && m::resultCount==4 && m::history[3].us==1200000);
  puts("PASS radio outage, queue retransmission, exactly one 1200 ms lap");
  cut1();run(400);assert(m::gates[1].start);
  a::bootId=esp_random()|1;a::sequence=a::head=a::count=0;run(500);
  assert(!m::gates[1].start && m::Serial.log.find("B,1\n")!=std::string::npos);
  b::sequence+=2;cut2();run(500);assert(m::gates[2].lost);
  c::overflow=true;run(500);assert(m::gates[3].lost);
  cut1();run(380);cut1();run(500);
  assert(m::resultCount==5 && m::history[4].gate==1);
  m::Serial.command='i';run(500);m::Serial.command='t';run(500);
  assert(!m::gates[2].lost && !m::gates[3].lost);
  assert(!m::radioCommand('0') && m::RadioChannel==12);
  auto t=esp_timer_get_time();
  a::captureEdge(t,true);a::captureEdge(t+1000,false);
  clockMs+=12;a::pollEdges();
  assert(a::count==1 && a::journal[a::head].stamp==t && !a::blocked);
  assert(a::cutWidthUs==1000);
  puts("PASS 1000 noisy edges, 999 us ignored, 1 ms cut preserved at original timestamp");
  m::Serial.command='i';run(250);
  t=esp_timer_get_time();
  a::captureEdge(t,true);a::captureEdge(t+1357,false);
  clockMs+=10;run(200);
  assert(m::gates[1].beamWidth==1357 && m::gates[1].beamCount==a::acceptedCuts);
  auto previous=a::acceptedCuts;
  cut1();cut1();run(120);
  assert(a::acceptedCuts==previous+1);
  cut1();assert(a::acceptedCuts==previous+2);
  assert(m::resultCount==5);
  puts("PASS 1.357 ms cut between INSTALL polls, no false timing result");
  assert(m::radioCommand('0') && m::RadioChannel==75);
  assert(m::radioCommand('D') && m::RadioChannel==12 && m::forcedPower==-1);
  assert(a::radioCommand('D'));
  for(int step=0;step<4;++step){
    int cmd="NLPH"[step];
    assert(m::radioCommand(cmd) && a::radioCommand(cmd));
    assert(m::rf.pa==step && a::rf.pa==step);
    run(400);
    assert(m::gates[1].stats.pa==step && m::gates[1].stats.replyPA==step);
    for(int j=0;j<12;j++){a::observeAck(0,false);m::observeAck(1,false);}
    assert(a::powerHop[0].level==step && m::powerHop[1].level==step);
  }
  assert(m::radioCommand('A') && a::radioCommand('D'));
  assert(a::rf.pa==0 && m::rf.pa==0);
  for(int step=1;step<=4;step++){
    for(int j=0;j<3;j++){a::observeAck(0,false);m::observeAck(1,false);}
    assert(a::powerHop[0].level==step%4 && m::powerHop[1].level==step%4);
    assert(!a::powerHop[2].level && !m::powerHop[2].level);
  }
  a::PowerState probe;
  probe.set(3);
  for(int step=3;step>0;--step){
    for(int j=0;j<64;j++)probe.observe(true);
    clockMs+=4999;
    probe.observe(true);assert(probe.level==step);
    ++clockMs;probe.observe(true);assert(probe.level==step-1);
  }
  probe.set(2);
  probe.observe(true);clockMs+=6000;probe.observe(true);assert(probe.level==2);
  puts("PASS MIN LOW HIGH MAX locks, per-hop search, clean step down, master and gate telemetry");
  auto initial=a::acceptedCuts;
  run(400);
  a::captureEdge(esp_timer_get_time(),true);run(1000);
  assert(a::blocked && a::acceptedCuts==initial+1);
  a::captureEdge(esp_timer_get_time(),false);run(4);
  a::captureEdge(esp_timer_get_time(),true);run(20);
  assert(a::acceptedCuts==initial+1);
  a::captureEdge(esp_timer_get_time(),false);run(6);cut1();
  assert(a::acceptedCuts==initial+2);
  puts("PASS held beam, 4 ms gap rejected, 6 ms clear re-arms");
  link[0][1]=true;link[1][0]=true;
  a::powerHop[0].failScore=0;
  const auto pa=a::powerHop[0].level;
  for(int i=0;i<6;i++){
    a::lastDirectAck=false;a::waitingDirect=true;
    a::Frame poll{};poll.route=4;poll.cursor=1;poll.boot=a::bootId;
    poll.stamp=a::lastDirectToken;poll.token=50+i;
    a::answer(poll);
  }
  assert(a::powerHop[0].level==pa && a::powerHop[0].failScore==0);
  puts("PASS echoed tokens prevent power oscillation on lost RF ACKs");
  puts("PASS gate reset, missing sequence, overflow isolation, session reset");
  auto send=[](const char* command){
    while(*command){m::Serial.command=*command++;run(1);}
  };
  connect(0,2);connect(0,3);send("D");run(500);
  send("!1,2,328,321,8\n");run(700);
  assert(m::firstGate==1 && m::lastGate==2 && m::routeReady(false));
  assert(a::options==328 && b::options==321 && c::options==8);
  send("!1,9,0,0,0\n");assert(m::lastGate==2 && m::settings[1]==328);
  send("t");run(600);assert(m::routeReady(true));
  const unsigned before=m::resultCount;
  cut2();run(400);assert(m::resultCount==before);
  cut1();run(480);assert(m::pairStart);
  send("u");run(99);assert(m::pairStart && !a::lit);
  cut1();run(380);cut2();run(400);
  assert(m::resultCount==before+1 && m::history[before].us==1000000);
  assert(m::history[before].origin==1 && m::history[before].gate==2);
  run(2400);assert(a::activeLight(clockMs) && b::activeLight(clockMs));
  assert((a::leftStrip.pixels[0]&0xff0000) && (b::leftStrip.pixels[0]&0xff00));
  send("u");run(400);assert(!a::activeLight(clockMs) && !b::activeLight(clockMs));
  send("!0,0,8,8,8\n");assert(m::firstGate==1);
  cut1();run(100);assert(m::pairStart);
  b::bootId=esp_random()|1;b::sequence=b::count=0;run(400);assert(!m::pairStart);
  send("i");run(300);send("!2,2,8,8,8\n");run(400);send("t");run(500);
  cut1();cut2();run(480);cut1();cut2();run(500);
  assert(m::resultCount==before+2 && m::history[before+1].gate==2);
  m::ClockSample testClock;
  for(int i=0;i<3;i++)testClock.add(9000000,999000,1001000,clockMs);
  assert(testClock.offset==-8000000 && testClock.ready(clockMs) && !testClock.ready(clockMs+3000));
  puts("PASS G1 to G2 1000 ms, wrong order, duplicate start, reboot, G2 only, offsets, latch and clear");
  send("i");run(300);
  connect(0,2,false);connect(1,2);send("!2,1,8,8,8\n");run(2500);
  assert(m::routeReady(false) && m::gates[2].path);
  send("t");run(900);assert(m::routeReady(true));
  cut2();run(980);cut1();run(500);
  assert(m::resultCount==before+3);
  const auto &relayed=m::history[before+2];
  assert(relayed.origin==2 && relayed.gate==1);
  assert(relayed.us>=998000 && relayed.us<=1002000);
  printf("PASS G2 via relay to G1, 1 s simulated, measured %llu us\n",(unsigned long long)relayed.us);
  send("i");run(400);send("!0,0,8,8,8\n");run(500);
  assert(!m::firstGate && !m::lastGate && a::options==8 && b::options==8);
}
