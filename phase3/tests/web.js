const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const html=fs.readFileSync(__dirname+'/../TimingGate.html','utf8');
const elements={};
const ids=Array.from(html.matchAll(/id="([^"]+)"/g), m=>m[1]);
assert.equal(new Set(ids).size,ids.length);
assert.match(html,/href="#settings"/);
assert.match(html,/href="#timer"/);
for (const [,opts] of html.matchAll(/<select [^>]*>(.*?)<\/select>/g))assert.match(opts,/selected>[^<]*default<\/option>/);
for(const [,id] of html.matchAll(/id="([^"]+)"/g)) elements[id]={
  dataset:{},style:{},hidden:false,setAttribute(){},replaceChildren(){},
  insertRow(){return {insertCell(){return {style:{}}}}}
};
let now=1,saved=[],navigate;
const window={location:{hash:'#settings'},addEventListener(event,handler){if(event==='hashchange')navigate=handler},scrollTo(){}};
const app=vm.createContext({
  window,document:{getElementById:id=>elements[id]},navigator:{serial:{}},setInterval(){},
  performance:{now:()=>now},localStorage:{getItem(){},setItem(k,v){saved=JSON.parse(v)}}
});
vm.runInContext(html.split('<script>')[1].split('</script>')[0]+'\nport={};',app);
assert.equal(elements.timerPage.hidden,true);
assert.equal(elements.settings.hidden,false);
const visit=hash=>{window.location.hash=hash;navigate();};
visit('#timer');
assert.equal(elements.timerPage.hidden,false);
assert.equal(elements.settings.hidden,true);
const lines=fs.readFileSync('serial.txt','utf8').trim().split(/\r?\n/);
for(const line of lines)app.line(line);
assert.deepEqual(saved.map(x=>x.gate).sort(),[1,2,3]);
for(const n of [1,2,3]){
  elements['pick'+n].onclick();
  assert.equal(elements.clock.textContent,'00:00.500');
  assert.equal(elements['pick'+n].dataset.live,'true');
}
for(const line of lines.filter(l=>l.startsWith('R,')))app.line(line);
assert.equal(saved.length,3);
assert.match(elements.channel.textContent,/CH 12/);
assert.equal(elements.gatePA.textContent,'เกตส่งกลับ · MIN');
for(const [code,label] of ['LOW','MAX','MIN','HIGH'].entries()){
  app.line('Q,3,1200,1200,20,20,70,1,'+code+',12,'+code);
  assert.equal(elements.gatePA.textContent,'เกตส่งกลับ · '+label);
  assert.equal(elements.retry.textContent,'1 ครั้ง · '+label);
}
app.line('Q,3,1201,1201,20,20,70,1,4,12,4');
assert.equal(elements.gatePA.textContent,'เกตส่งกลับ · HIGH');
app.line('Q,3,1234,1250,19,20,87,2,1');
assert.equal(elements.packets.textContent,'1,234 / 1,250');
assert.equal(elements.rate.textContent,'87');
assert.equal(elements.window.textContent,'19/20 · 95%');
assert.equal(elements.radio.textContent,'ตอบกลับไม่ครบ');
assert.equal(elements.retry.textContent,'2 ครั้ง · MAX');
assert.equal(elements.pick3.dataset.quality,'good');
app.line('Q,3,1248,1270,14,20,70,4,1');
assert.equal(elements.pick3.dataset.quality,'weak');
app.line('Q,3,1266,1290,18,20,76,1,1');
assert.equal(elements.pick3.dataset.quality,'weak');
app.line('Q,3,2345,2350,21,20,88,0,1');
assert.equal(elements.rate.textContent,'76');
app.line('Q,3,1300,1316,20,20,66,0,1');
assert.equal(elements.radio.textContent,'ติดต่อได้ทั้งสองทาง');
assert.equal(elements.pick3.dataset.quality,'good');
app.line('G,3,0,0,0,0,-2,3,0,0');
assert.match(elements.power.textContent,/ขีดจำกัด/);
assert.equal(elements.signal.textContent,'Master → G1 → G2 → G3');
now+=3100;app.status();
assert.equal(elements.pick3.dataset.live,'false');
assert.equal(elements.network.hidden,true);
assert.match(elements.state3.textContent,/USB/);
app.line('M,0');
assert.equal(elements.state3.textContent,'ขาดการติดต่อ');
app.line('L,3,31,4045,1');
app.line('Q,3,1301,1317,20,20,1,0,1');
assert.equal(elements.pick3.dataset.live,'true');
assert.match(elements.stability.textContent,/4,045 ms.*1 ครั้ง/);
now+=1200;app.status();
assert.equal(elements.state3.textContent,'รอคำตอบจากเกต');
now+=1800;app.line('M,0');app.line('L,3,3031,4045,2');
assert.equal(elements.state3.textContent,'ขาดการติดต่อ');
now+=5;app.line('G,3,0,0,0,0,-2,0,0,0');
assert.match(elements.state3.textContent,/ออนไลน์/);
app.line('[MASTER] TimingGateV3 | test');
assert.equal(elements.pick3.dataset.live,'false');
assert.match(elements.notice.textContent,/Master/);
console.log('PASS distinguish USB silence, RF delay, outage, recovery and Master reset');
app.line('D,1');assert.equal(elements.picker.hidden,true);
app.resetSignal();assert.equal(elements.picker.hidden,false);
app.line('M,0');app.line('P,1,19,3,0');app.line('G,1,0,0,0,0,-2,0,0,0');
app.line('P,1,19,4,1357');
assert.match(elements.pulse.textContent,/4 ครั้ง.*1\.357 ms/);
assert.equal(elements.beam.textContent,'เพิ่งผ่าน');
now+=501;app.status();assert.equal(elements.beam.textContent,'โล่ง');
assert.equal(saved.length,3);
app.line('M,17');assert.equal(elements.pulse.hidden,true);
console.log('PASS web: serial replay, gate selection, deduplication, INA219 limit, route, timeout, 1:1');
app.resetSignal();app.line('M,0');app.line('C,0,0,8,8,8,6,0,0');
assert.match(elements.profile.textContent,/default/);
const change=(id,value)=>{elements[id].value=String(value);elements[id].onchange();};
visit('#settings');
change('brightness',3);
assert.match(elements.afterLabel.textContent,/ปิดไฟ/);
elements.discard.onclick();
assert.equal(elements.brightness.value,'0');
assert.equal(elements.timing.disabled,false);
change('fromGate',1);change('toGate',2);change('hold',5);
elements.edit2.onclick();change('idle',1);change('hitColor',0);change('hold',5);
assert.match(elements.beforeLabel.textContent,/แดง/);
assert.match(elements.afterLabel.textContent,/เขียว/);
const heldPort=vm.runInContext('port',app);
visit('#timer');
assert.match(elements.mainStatus.textContent,/ยังไม่ได้ส่ง/);
visit('#settings');
assert.equal(vm.runInContext('port',app),heldPort);
assert.equal(vm.runInContext('draft.join(",")',app),'1,2,328,321,8');
assert.equal(elements.timing.disabled,true);
elements.apply.onclick();app.line('C,1,2,328,321,8,4,0,0');
assert.equal(elements.timing.disabled,true);
app.line('C,1,2,328,321,8,6,0,0');assert.equal(elements.timing.disabled,false);
app.line('M,123');app.line('C,1,2,328,321,8,6,6,501');
assert.equal(elements.lockInfo.hidden,false);
visit('#timer');
assert.equal(vm.runInContext('epoch',app),123);
console.log('PASS settings deep link, navigation, USB, preview, discard, mode lock and defaults');
assert.equal(elements.editor.disabled,true);assert.equal(elements.clock.textContent,'00:00.500');
app.line('R,2,123,55,1,1999000,1');app.line('R,2,123,55,1,1999000,1');
assert.equal(elements.clock.textContent,'00:01.999');
assert.equal(saved.length,4);assert.equal(saved[3].origin,1);assert.equal(saved[3].gate,2);
app.line('M,0');elements.restore.onclick();assert.equal(vm.runInContext('draft.join(",")',app),'0,0,8,8,8');
elements.apply.onclick();app.line('C,0,0,8,8,8,6,0,0');
console.log('PASS web settings, gate-specific colors, pair readiness, timer, result replay and defaults');
// Optionally replay a captured USB log through the real page parser, without
// changing a user's stored laps or sending any commands to the hardware.
for(const file of process.argv.slice(2)){
  app.resetSignal();
  const capturedText=fs.readFileSync(file,'utf8');
  if(capturedText.includes('PASS settings G2')){
    let pair=false,locked=false,clockReady=false,updates=0;
    elements.edit2.onclick();
    for(const row of capturedText.split(/\r?\n/)){
      const match=row.match(/^\s*([\d.]+) COM19 (.+)$/);
      if(!match)continue;
      now=Number(match[1])*1000;
      const message=match[2];
      app.line(message);
      if(message.startsWith('C,1,2,328,321,8,4,')){
        assert.equal(elements.timing.disabled,true);
        assert.match(elements.gateAck.textContent,/ยืนยันค่าแล้ว/);
        assert.match(elements.afterLabel.textContent,/เขียว/);
        assert.match(elements.beforeLabel.textContent,/แดง/);
        assert.equal(elements.hold.value,'5');
        pair=true;
      }
      if(message==='X,3')locked=elements.notice.textContent.includes('ยืนยัน');
      if(message.startsWith('C,2,2,8,8,8,4,4,')){
        assert.equal(elements.editor.disabled,true);
        assert.match(elements.modeTitle.textContent,/จับเวลา.*เกต 2/);
        clockReady=true;
      }
      if(message.startsWith('Q,2,')){
        const [,id,rx,total]=message.split(',').map(Number);
        assert.equal(elements.packets.textContent,rx.toLocaleString('en-US')+' / '+total.toLocaleString('en-US'));
        updates++;
      }
    }
    assert.ok(updates && pair && locked && clockReady);
    assert.match(elements.profile.textContent,/default/);
    assert.equal(elements.editor.disabled,false);
    assert.equal(elements.notice.textContent,'');
    console.log('PASS G2 USB replay, colors, course lock, TIMING, default and RX updates:',updates);
    continue;
  }
  elements.pick1.onclick();
  let seen=0,lastRx=0,offline=false,recovered=false;
  for(const row of fs.readFileSync(file,'utf8').split(/\r?\n/)){
    const captured=row.match(/^\s*([\d.]+) COM19 (.+)$/);
    if(!captured)continue;
    now=Number(captured[1])*1000;
    const line=captured[2];
    app.line(line);
    if(elements.state1.textContent==='ขาดการติดต่อ')offline=true;
    if(offline && elements.pick1.dataset.live==='true')recovered=true;
    if(line.startsWith('Q,1,')){
      const [,id,rx,total,ok,count,rate,retries,high,ch]=line.split(',').map(Number);
      assert.ok(rx>=lastRx && rx<=total && ok<=count && count<=20);
      lastRx=rx;
      assert.equal(elements.network.hidden,false);
      assert.equal(elements.packets.textContent,rx.toLocaleString('en-US')+' / '+total.toLocaleString('en-US'));
      assert.equal(elements.rate.textContent,String(rate));
      assert.equal(elements.channel.textContent,'CH '+ch+' · 250 kbps · ');
      ++seen;
    }
  }
  assert.ok(seen);
  if(fs.readFileSync(file,'utf8').includes('PASS isolation and recovery')){
    assert.ok(offline && recovered);
    console.log('PASS web: detected real RF interruption and resumed live G1');
  }
  console.log('PASS live USB replay',file,seen,'G1 updates');
}
