#include <algorithm>
#include <array>
#include <cassert>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <deque>
#include <string>
using std::min;
using std::max;
using std::abs;
using std::clamp;
#define constrain clamp
uint32_t clockMs=0;
uint32_t millis(){return clockMs;}
int64_t esp_timer_get_time(){return int64_t(clockMs)*1000;}
uint32_t esp_random(){static uint32_t n=100;return n+=2;}
struct FakeSerial {
  std::string log;
  int command=-1;
  void begin(int){}
  int available(){return command>=0;}
  int read(){int c=command;command=-1;return c;}
  void print(const char* s){log+=s;}
  void println(const char* s=""){log+=s;log+='\n';}
  template<class... T> void printf(const char* fmt,T... args){
    char buf[512];snprintf(buf,sizeof(buf),fmt,args...);log+=buf;
  }
};
struct {void begin(int,int,int,int){}} SPI;
enum {RF24_PA_MIN,RF24_PA_LOW,RF24_PA_HIGH,RF24_PA_MAX,RF24_250KBPS,RF24_CRC_16};
using Packet=std::array<uint8_t,32>;
std::deque<Packet> fifo[4];
bool link[4][4]{};
struct RF24 {
  int id=0,to=0,channel=0;
  RF24(int,int,int){}
  bool begin(void*){return true;}
  bool isChipConnected(){return true;}
  bool setDataRate(int){return true;}
  int getDataRate(){return RF24_250KBPS;}
  void setChannel(int c){channel=c;}
  int getChannel(){return channel;}
  void setCRCLength(int){}
  int getCRCLength(){return RF24_CRC_16;}
  void setAutoAck(bool){}
  int pa=-1;
  void setPALevel(int step){assert(step>=0 && step<=3);pa=step;}
  void setRetries(int,int){}
  void disableDynamicPayloads(){}
  void setPayloadSize(int n){assert(n==32);}
  void openReadingPipe(int,uint64_t address){id=int(address&3);}
  void openWritingPipe(uint64_t address){to=int(address&3);}
  void startListening(){}
  void stopListening(){}
  unsigned getARC(){return 0;}
  bool write(const void* f,size_t n){
    assert(n==32);
    if(!link[id][to])return false;
    Packet p;memcpy(p.data(),f,n);fifo[to].push_back(p);return link[to][id];
  }
  bool available(){return !fifo[id].empty();}
  void read(void* f,size_t n){assert(n==32);memcpy(f,fifo[id].front().data(),n);fifo[id].pop_front();}
};
struct {
  bool begin(int,int,int){return true;}
  void setTimeOut(int){}
  void beginTransmission(int){}
  void write(int){}
  int endTransmission(bool=true){return 1;}
  int requestFrom(int,size_t){return 0;}
  int read(){return 0;}
} Wire;
enum {LOW,HIGH,INPUT_PULLUP,OUTPUT,CHANGE,NEO_GRB,NEO_KHZ800,pdFALSE,pdTRUE,
      ESP_RST_POWERON,ESP_RST_BROWNOUT,ESP_RST_PANIC,ESP_RST_SW,ESP_RST_INT_WDT,ESP_RST_TASK_WDT,ESP_RST_WDT};
#define IRAM_ATTR
using portMUX_TYPE=int;
#define portMUX_INITIALIZER_UNLOCKED 0
void portENTER_CRITICAL_ISR(int*){}
void portEXIT_CRITICAL_ISR(int*){}
void portENTER_CRITICAL(int*){}
void portEXIT_CRITICAL(int*){}
using QueueHandle_t=int;
using StaticQueue_t=int;
using BaseType_t=int;
using esp_reset_reason_t=int;
int esp_reset_reason(){return ESP_RST_POWERON;}
int digitalRead(int){return HIGH;}
int digitalPinToInterrupt(int p){return p;}
void pinMode(int,int){}
void digitalWrite(int,int){}
void delay(int){}
void delayMicroseconds(int){}
void attachInterrupt(int,void(*)(),int){}
void portYIELD_FROM_ISR(){}
int xQueueCreateStatic(int,size_t,uint8_t*,int*){return 1;}
int xQueueSendFromISR(int,void*,int*){return pdTRUE;}
int xQueueReceive(int,void*,int){return pdFALSE;}
bool ledcAttach(int,int,int){return true;}
void ledcDetach(int){}
bool ledcChangeFrequency(int,int,int){return true;}
bool ledcWrite(int,int){return true;}
struct Adafruit_NeoPixel {
  std::array<uint32_t,30> pixels{};
  Adafruit_NeoPixel(int,int,int){}
  void begin(){}
  void clear(){}
  void show(){}
  void setPixelColor(int i,uint32_t color){pixels.at(i)=color;}
  static uint32_t Color(int r,int g,int b){return (r<<16)|(g<<8)|b;}
};
