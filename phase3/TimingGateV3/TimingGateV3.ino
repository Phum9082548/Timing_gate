#include "Gate.h"

void receiveRadio(){
  for(int i=0;i<3 && rf.available();++i){
    Frame f{};rf.read(&f,sizeof f);
    if(f.cursor>3 || hop(f.route,f.cursor)!=Node)continue;
    if(!f.cursor)continue;
    // Allow the hardware ACK to finish before switching this hop to TX.
    delayMicroseconds(650);
    if(f.flags&Reply){--f.cursor;transmit(f,hop(f.route,f.cursor));}
    else if(f.cursor==3 || !hop(f.route,f.cursor+1))answer(f);
    else{++f.cursor;transmit(f,hop(f.route,f.cursor));}
  }
}
void setup(){
  Serial.begin(115200);bootId=esp_random()|1;
  if(Node){
    if(BuzzerEnabled)silenceBuzzer();
    const esp_reset_reason_t reason=esp_reset_reason();
    const char* cause="other";
    switch(reason){
      case ESP_RST_POWERON: cause="power-on";break;
      case ESP_RST_BROWNOUT: cause="brownout";break;
      case ESP_RST_PANIC: cause="panic";break;
      case ESP_RST_SW: cause="software";break;
      case ESP_RST_INT_WDT: case ESP_RST_TASK_WDT: case ESP_RST_WDT: cause="watchdog";break;
      default: break;
    }
    Serial.printf("[BOOT] gate=%u reset=%s (%d)\n",Node,cause,int(reason));
    if(Wire.begin(kSda,kScl,100000)){
      Wire.setTimeOut(10);
      if(!configureIna())Serial.println("[INA219] configuration write failed at 0x40");
    }
    pinMode(27,INPUT_PULLUP);blocked=digitalRead(27)==LOW;
    Serial.println("[BOOT] beam interrupt");
    attachInterrupt(digitalPinToInterrupt(27),onEdge,CHANGE);
    Serial.println("[BOOT] LED strips");
    leftStrip.begin();rightStrip.begin();
    leftStrip.clear();rightStrip.clear();leftStrip.show();rightStrip.show();
  }
  if(Node)Serial.println("[BOOT] RF24");
  SPI.begin(CLK,MI,MO,CS);radioReady=beginRadio();
  if(Node && BuzzerEnabled){
    Serial.println("[BOOT] buzzer");
    playBuzzer(bootSound);
  }else if(Node){
    Serial.println("[BOOT] buzzer disabled");
  }
  if(Node)Serial.printf("[BOOT] ready, radio=%s\n",radioReady?"OK":"unavailable");
}
void loop(){
  uint32_t now=millis();
  if(Node){
    pollEdges();
    updateBuzzer();
    static uint32_t powerAt=0;
    if(now-powerAt>=500){powerAt=now;samplePower();}
    lights(millis());
    const int command = Serial.read();
    if(radioCommand(command))contacted=false;
    if (command == 's') reportGateRadio();
    if (command == 'b') {
      if(registersRead){
        Serial.printf("[INA219] VIN- (bus)=%.3f V | shunt=%.2f mV | reg02=0x%04X reg01=0x%04X\n",
                      (busRaw>>3)*0.004, int16_t(shuntRaw)*0.01,unsigned(busRaw),unsigned(shuntRaw));
      }
      if(powerValid){
        Serial.printf("[INA219] VIN+=%.3f V | I=%ld mA",mv/1000.0,long(ma));
        if(percent>=0)Serial.printf(" | battery~%d%%",int(percent));
        Serial.println();
      }else if(registersRead && abs(int(int16_t(shuntRaw)))>=31995){
        Serial.println("[INA219] SHUNT AT LIMIT: VIN+, current and battery % unavailable");
      }else Serial.println("[INA219] No valid reading at 0x40 (SDA=22 SCL=21)");
    }
  }
  static uint32_t lastGateRadioCheck=0;
  if(Node && radioReady && now-lastGateRadioCheck>=2000){
    lastGateRadioCheck=now;
    if (!radioConfigured()) {
      radioReady = false;
      contacted = false;
      Serial.println("[RF] CHECK_SPI resetting radio");
    }
  }
  if(!radioReady && now-retryRadio>=2000){retryRadio=now;radioReady=beginRadio();}
  static uint32_t diagnosticAt=0;
  if (now - diagnosticAt >= 3000) {
    diagnosticAt = now;
    reportGateRadio();
  }
  if(radioReady)receiveRadio();
  delay(1);
}
