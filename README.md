# Timing Gate · Phase 3

ระบบจับเวลาผ่านลำแสงสำหรับ 1–3 เกต ใช้ ESP32 ที่แต่ละเกตส่งเหตุการณ์ผ่าน nRF24L01+ ไปยัง Master บน ESP32-S3 แล้วแสดงเวลาและสถานะผ่าน Web Serial บนคอมพิวเตอร์

เลือกจับแบบ **ผ่านเกตเดิมสองครั้ง** หรือ **เริ่มและจบคนละเกต** เช่น G1 → G2 ได้จากหน้าเว็บ โหมดข้ามเกตรองรับครั้งละหนึ่งคน ต้องอัปเดต Master และเกตทั้งสองให้ใช้เฟิร์มแวร์รุ่นเดียวกันก่อนเริ่ม

[คู่มือติดตั้งและแก้ปัญหา](phase3/README.md) · [หน้าจับเวลา](phase3/TimingGate.html) · [หน้าตั้งค่า](phase3/Settings.html)

## เว็บแอปจัดการคิวและกระดานผลสด (Production / Vercel)

สามารถใช้งานเว็บแอปเวอร์ชันออนไลน์ได้ทันทีโดยไม่ต้องติดตั้งเซิร์ฟเวอร์เอง:

- **หน้าแรก:** https://timing-gate.vercel.app
- **หน้าควบคุมสนาม / Admin (เชื่อม USB Master ผ่าน Web Serial):** https://timing-gate.vercel.app/admin
- **หน้านักวิ่งสแกนเข้าคิว:** https://timing-gate.vercel.app/join
- **หน้ากระดานผลสด (Leaderboard):** https://timing-gate.vercel.app/board

> **หมายเหตุ:** Web Serial API สำหรับเชื่อมต่อบอร์ด Master ผ่านสาย USB รองรับบน **Google Chrome** และ **Microsoft Edge** บนคอมพิวเตอร์ (ทำงานได้ทันทีบน HTTPS ของ Vercel) ส่วนนักวิ่งสามารถใช้มือถือสแกน QR Code ผ่านอินเทอร์เน็ต 4G/5G เพื่อเข้าคิวและดูผลแบบเรียลไทม์ได้เลย

### ความสามารถหลัก (`web/` — Next.js 15 + Supabase + Web Serial)

- จัดการสนามวิ่งด้วยรหัสสนาม (Session Code) และ PIN ผู้ดูแล รองรับทั้งโหมดแข่งขัน (`event`) และโหมดซ้อมวนคิว (`training_loop`)
- จัดคิวอัตโนมัติ (Running / On-Deck / Waiting) นักวิ่งสแกน QR Code จากมือถือเพื่อลงทะเบียนหรือ Claim ชื่อจากไฟล์ CSV และติดตามผลส่วนตัว + สถิติ PR ผ่านหน้า `/r/[token]`
- เชื่อมต่อ Master ผ่าน **Web Serial (115200 baud)** พร้อมโหมดจำลองฮาร์ดแวร์ (Simulator), Outbox ซิงค์อัตโนมัติเมื่อเน็ตหลุด, หน้าต่าง **Log ฮาร์ดแวร์ & Error** (คัดลอก/ดาวน์โหลด `.txt` ได้) และส่งออกผลเป็น CSV (UTF-8 BOM)

### วิธีรันเว็บแอปและทดสอบในเครื่อง (`web/`)

1. ตั้งค่าฐานข้อมูล Supabase ด้วย SQL migrations ใน `web/supabase/migrations/` ตามลำดับ (`001_init_timing_gate.sql`, `002_grant_select_public_tables.sql`, `003_admin_delete_session.sql`)
2. คัดลอก `web/.env.example` เป็น `web/.env.local` แล้วกรอก `NEXT_PUBLIC_SUPABASE_URL` และ `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`
3. ติดตั้ง dependencies และรันเซิร์ฟเวอร์พัฒนา:

```powershell
cd web
npm install
npm run dev
```

รันชุดทดสอบอัตโนมัติทั้ง Unit, Supabase Integration และ HTTP (23 เคส) ด้วย:

```powershell
npm test
```

### Auto-Deploy ด้วย GitHub Actions

ทุกครั้งที่ push โค้ดใน `web/` ขึ้น branch `main` (หรือสั่งรันเองจากแท็บ Actions) workflow [`.github/workflows/deploy-vercel.yml`](.github/workflows/deploy-vercel.yml) จะรัน `tsc --noEmit`, `vercel build --prod` และ `vercel deploy --prebuilt --prod` ขึ้น Production ให้อัตโนมัติ (ต้องตั้งค่า GitHub Actions Secrets ไว้ 3 ตัวใน Settings ของ repo ได้แก่ `VERCEL_TOKEN`, `VERCEL_ORG_ID` และ `VERCEL_PROJECT_ID`)

## เริ่มใช้งานจากซอร์ส

```powershell
git clone https://github.com/Phum9082548/Timing_gate.git
cd Timing_gate
```

**ถ้ามีบอร์ดที่ลงเฟิร์มแวร์แล้ว** ให้เปิดไฟล์ `phase3/TimingGate.html` ใน Chrome หรือ Edge บนคอมพิวเตอร์โดยตรง เว็บทำงานในเครื่องโดยไม่มีขั้นตอน build หรือเซิร์ฟเวอร์ ลิงก์ HTML บน GitHub แสดงซอร์ส ให้เปิดจากโฟลเดอร์ที่ clone มา

1. ต่อ USB–UART ของ Master ปิด Serial Monitor ที่ใช้พอร์ตเดียวกัน แล้วกด **เชื่อมต่อ USB** เลือกพอร์ต Master
2. ในโหมด **ติดตั้ง** เปิดแท็บ **ตั้งค่า** เลือกเกตเริ่มและเกตจบ เลือกสีไฟก่อนและหลังผ่าน ระยะค้าง ความสว่าง เสียง และระยะกันนับซ้ำแยกแต่ละเกต
3. กด **ส่งค่าไปยัง Master** ตรวจรายชื่อเกตที่ยืนยันแล้ว กลับ **หน้าจับเวลา** กด **จับเวลา** แล้วรอให้ทั้งสองเกตพร้อมก่อนวิ่ง
4. กด **ล้างไฟค้างทุกเกต** เพื่อคืนไฟโดยไม่ลบรอบ การกลับโหมด **ติดตั้ง** จะยกเลิกรอบที่กำลังวิ่ง หากต้องการคืนค่าเดิม กด **คืนค่า default ทุกเกต** แล้วกดส่งค่าอีกครั้ง

สลับแท็บภายในหน้าเว็บได้โดยยังเชื่อมต่อ USB อยู่ การตั้งค่าและประวัติ 128 รอบล่าสุดบน Master อยู่ใน RAM เมื่อรีเซ็ต Master จะกลับค่า default ส่วนผลที่เว็บรับแล้วเก็บใน `localStorage` ของเบราว์เซอร์นั้น

## Build และอัปโหลด

ชุดที่ใช้พัฒนาใช้ Arduino core for ESP32 **3.3.8**, RF24 by TMRh20 **1.6.2** และ Adafruit NeoPixel **1.15.6** ติดตั้งผ่าน Boards Manager และ Library Manager ใน Arduino IDE 2.x

| บอร์ด | สเก็ตช์ | Board ใน Arduino IDE | หมายเลข |
|---|---|---|---|
| Master | [TimingGateMaster.ino](phase3/TimingGateMaster/TimingGateMaster.ino) | ESP32S3 Dev Module | 0 |
| Gate | [TimingGateV3.ino](phase3/TimingGateV3/TimingGateV3.ino) | ESP32 Dev Module | 1, 2 หรือ 3 ห้ามซ้ำ |

**อัปโหลดด้วย Arduino IDE** เปิดสเก็ตช์ตามบอร์ด สำหรับเกตให้แก้ `TIMING_GATE_ID` ใน [Config.h](phase3/TimingGateV3/Config.h) ให้ตรงกับป้ายเกตก่อน Upload ทุกครั้ง ค่าในไฟล์เริ่มต้นคือ **2** ตรวจพอร์ตจริงก่อนเขียนเฟิร์มแวร์

**Build ด้วย PowerShell บน Windows** ใช้ Arduino CLI ใน PATH หรือตัวที่มากับ Arduino IDE โดยใช้การตั้งค่าจาก `$HOME\.arduinoIDE\arduino-cli.yaml` รันจากรากรีโป

```powershell
.\phase3\build.ps1
# หรือเลือกเฉพาะบอร์ดที่ต้องการ
.\phase3\build.ps1 -Targets master,gate1,gate2
```

สคริปต์กำหนด ID ผ่าน `-DTIMING_GATE_ID` ตอนคอมไพล์ ผลลัพธ์อยู่ใน `output/phase3/{master,gate1,gate2,gate3}/` สคริปต์นี้ทำเฉพาะการ build

### ขาที่เฟิร์มแวร์ใช้

| สัญญาณ | Master ESP32-S3 | Gate ESP32 |
|---|---|---|
| RF24 CE / CSN | 14 / 10 | 25 / 26 |
| SPI SCK / MOSI / MISO | 12 / 11 / 13 | 18 / 23 / 19 |
| เซ็นเซอร์ลำแสง | — | GPIO27, LOW เมื่อบัง |
| LED DATA ซ้าย / ขวา | — | GPIO2 / GPIO4, GRB 30 ดวงต่อข้าง |
| Buzzer | — | GPIO33 |
| INA219 SDA / SCL | — | GPIO22 / GPIO21 |

ค่าเริ่มต้นวิทยุคือ CH 12 ที่ 250 kbps เกตตรวจจับพัลส์ที่บังอย่างน้อย 1 ms และโล่งอย่างน้อย 5 ms ก่อนรับพัลส์ใหม่ กันซ้ำ 150 ms ตอนติดตั้งและ 350 ms ตอนจับเวลา

## โครงสร้างสำหรับนักพัฒนา

```text
GPIO27 → Gate.h → คิวเหตุการณ์ → RF24 → Master → USB Serial → TimingGate.html
              ← การตั้งค่าและ ACK ←         ← คำสั่งจากเว็บ ←
```

| งาน | จุดที่ควรอ่านหรือแก้ |
|---|---|
| เว็บแอป Next.js + Supabase จัดการคิว, QR เช็กอิน, กระดานผลสด, Web Serial และ Log ฮาร์ดแวร์ | [web/](web/) และ [supabase/migrations/](web/supabase/migrations/) |
| ตรวจขอบสัญญาณ กรองพัลส์ คิว ไฟ เสียง และแบตเตอรี่ | [Gate.h](phase3/TimingGateV3/Gate.h) และ [Config.h](phase3/TimingGateV3/Config.h) |
| รับส่งตรงหรือผ่านเกตทวนสัญญาณ เก็บผลและสถิติ | [TimingGateMaster.ino](phase3/TimingGateMaster/TimingGateMaster.ino) และ [TimingGateV3.ino](phase3/TimingGateV3/TimingGateV3.ino) |
| ตรวจคำสั่งตั้งค่า เทียบนาฬิกา และจับคู่จุดเริ่มกับจุดจบ | [Course.h](phase3/TimingGateMaster/Course.h) |
| เลือกกำลังส่งอัตโนมัติ | `RadioPower.h` ในทั้งสองสเก็ตช์ ต้องตรงกัน ระบบจำลองตรวจให้ก่อนคอมไพล์ |
| การตั้งค่า Web Serial และการบันทึกผล | [TimingGate.html](phase3/TimingGate.html) มี CSS และ JavaScript ในไฟล์เดียว ส่วน [Settings.html](phase3/Settings.html) เปิดเส้นทาง `#settings` |

เกตเดียวคำนวณผลจากเวลาที่บันทึกบนเกตนั้น ส่วนแบบข้ามเกต Master ประมาณส่วนต่างนาฬิกาจากเวลาถาม–ตอบและใช้เวลาที่เกตตรวจพบเหตุการณ์ ความหน่วงวิทยุที่ไปกลับไม่เท่ากันอาจทำให้คลาดเคลื่อน โดยเฉพาะเมื่อผ่านเกตทวนสัญญาณ ควรเทียบกับเวลาอ้างอิงก่อนใช้งานจริง

### โปรโตคอลระหว่างเว็บกับ Master

USB Serial ที่ **115200 baud** ข้อความตอบกลับหนึ่งบรรทัดต่อรายการ คำสั่งตัวอักษรเดี่ยวส่งได้ทันที ส่วนคำสั่งตั้งค่าต้องลงท้ายด้วย LF และส่งในโหมดติดตั้ง

| คำสั่ง | ผล |
|---|---|
| `?` | ขอผลที่ยังอยู่ในหน่วยความจำ โหมด และค่าปัจจุบัน |
| `i` / `t` | กลับโหมดติดตั้ง / เข้าโหมดจับเวลา |
| `u` | ล้างไฟค้างทุกเกต |
| `!1,2,328,321,8` + LF | G1 → G2 โดย G1 เขียวแล้วค้างแดง G2 แดงแล้วค้างเขียว และ G3 ใช้ค่า default |
| `!0,0,8,8,8` + LF | คืน default ทุกเกต แยกจับเวลาแต่ละเกต |

- `M,epoch` ค่า 0 คือโหมดติดตั้ง ค่าอื่นระบุเซสชันจับเวลา
- `C,start,finish,g1,g2,g3,appliedMask,syncedMask,elapsed` ตรวจบิต `1 << gateId` ในสอง mask เพื่อดูการยืนยันค่าและนาฬิกา ตัวอย่าง G1 กับ G2 ครบเป็น 6 ทั้งคู่ ค่า elapsed เป็น 0 เมื่อไม่มีรอบข้ามเกต หรือมิลลิวินาทีที่ผ่านไปบวก 1
- `R,finish,epoch,boot,seq,us[,origin]` ผลเป็นไมโครวินาที มี origin เฉพาะเมื่อจับข้ามเกต เว็บใช้ finish, epoch, boot และ seq กันบันทึกซ้ำ
- `Q` รายงานแพ็กเก็ตสะสมและ 20 รอบล่าสุด ส่วน `L` รายงานเวลาที่ขาดการติดต่อ `X,3` หมายถึงเกตเริ่มและจบยังยืนยันไม่ครบ

หากเพิ่มตัวเลือก ให้ตรวจ `fields` ในเว็บ, `validSettings()` ใน Master และการถอด `options` ใน Gate พร้อมกัน การตั้งค่าแต่ละเกตใช้ 17 บิตในเฟรมวิทยุขนาด 32 ไบต์ เพิ่มกรณีทดสอบการเข้ารหัสและค่า default ก่อนเปลี่ยนรูปแบบ

## ทดสอบก่อนส่งโค้ด

ระบบจำลองบน Windows ใช้ Python 3, Node.js และคอมไพเลอร์ C++17 ถ้ายังไม่มี g++ ให้ติดตั้ง Zig ในโฟลเดอร์ที่สคริปต์ค้นหา

```powershell
python -m pip install --target output/phase3/tools ziglang==0.13.0
python phase3/tests/simulate.py
```

[simulate.py](phase3/tests/simulate.py) ประกอบโค้ด Master และเกต 3 ตัวกับวิทยุจำลอง รัน [cases.h](phase3/tests/cases.h) แล้วส่งข้อมูล Serial จำลองให้ [web.js](phase3/tests/web.js) ตรวจการจับเวลา คำตอบซ้ำ การหลุดและกลับมาเชื่อมต่อ การสลับหน้า และค่า default

**ทดสอบกับบอร์ดจริง** ติดตั้ง `python -m pip install pyserial` แล้วปิดเว็บที่เชื่อมต่อพอร์ตและ Serial Monitor ก่อนรัน สคริปต์ [packets.py](phase3/tests/packets.py) และ [live.py](phase3/tests/live.py) ออกแบบไว้สำหรับ **เกต 1** ให้แทนพอร์ตตัวอย่างด้วยพอร์ต Master และ G1 ตามลำดับ

```powershell
python -X utf8 phase3/tests/packets.py COM19 COM24 --seconds 30
```

ทดสอบ G1 → G2 บนฮาร์ดแวร์ด้วยการรอทั้งสองเกตยืนยัน ตัดลำแสง G2 ก่อนเริ่มเพื่อตรวจว่าไม่มีผล จากนั้นผ่าน G1 แล้ว G2 ต้องได้ผลเพียงหนึ่งรอบและแสดงเส้นทางถูกต้อง การจำลองไม่ครอบคลุมคุณภาพวิทยุจริง การตั้งแนวแสง หรือสีไฟที่เห็นบนบอร์ด
