"""Live G1 test. Close Web Serial first. Switches INSTALL -> TIMING -> INSTALL."""
import argparse
from pathlib import Path
import re
import time
import serial

parser = argparse.ArgumentParser(description=__doc__)
parser.add_argument("master")
parser.add_argument("gate")
parser.add_argument("--seconds", type=int, default=60)
args = parser.parse_args()
out = Path(__file__).resolve().parents[2] / "output/phase3"
out.mkdir(parents=True, exist_ok=True)
log = out / time.strftime("live-%Y%m%d-%H%M%S.txt")

def opening(port):
    device = serial.Serial(None, 115200, timeout=0.1, write_timeout=1)
    device.dtr = device.rts = False
    device.port = port
    return device

with opening(args.master) as master, opening(args.gate) as gate, log.open("w") as dst:
    start = time.monotonic()
    def collect(duration):
        end = time.monotonic() + duration
        lines = []
        while time.monotonic() < end:
            for device in (master, gate):
                if not device.in_waiting:
                    continue
                line = device.readline().decode(errors="replace").strip()
                if not line:
                    continue
                print(f"{time.monotonic()-start:7.3f} {device.port} {line}", file=dst, flush=True)
                lines.append((device.port, line))
                if line.startswith(("[RF]", "[LINK]", "E,", "R,", "[INA219]", "B,")):
                    print(line, flush=True)
            time.sleep(.005)
        return lines

    def check(lines, timing):
        modes = {s[2:] for port,s in lines if port==master.port and re.fullmatch(r'M,\d+',s)}
        epochs = {s.split(',')[-1] for port,s in lines if port==master.port and s.startswith('G,1,')}
        echoes = {s.split("epoch=")[-1] for port,s in lines if port==gate.port and s.startswith("[RF] G1 LINK_OK")}
        common = modes & epochs & echoes
        if not any(bool(int(value)) == timing for value in common):
            raise RuntimeError(f"Mode not confirmed on both boards: {modes}, {epochs}, {echoes}")

    master.write(b's')
    gate.write(b'sb')
    ready = []
    for attempt in range(12):
        gate.write(b's')
        ready.extend(collect(1))
        if (any(s.startswith("G,1,") for _,s in ready) and any(s=="M,0" for _,s in ready)
                and any("G1 LINK_OK" in s for _,s in ready)):
            break
    check(ready, False)
    try:
        master.write(b't')
        samples = []
        for second in range(args.seconds):
            if second%5==1:
                gate.write(b's')
            samples.extend(collect(1))
        check(samples, True)
        events = {}
        laps = 0
        for port,s in samples:
            if port!=master.port or not s.startswith(('E,1,','R,1,')):
                continue
            kind,_,session,boot,seq,us=s.split(',')
            key=(session,boot,int(seq))
            if kind=='E':
                assert key not in events
                events[key]=int(us)
            else:
                assert events[key]-events[session,boot,int(seq)-1]==int(us)>0
                laps+=1
        print(f"Verified {laps} complete laps from {len(events)} events")
    finally:
        master.write(b'i')
        final = collect(1)
        gate.write(b's')
        master.write(b's')
        final.extend(collect(3))
        check(final, False)
        print("INSTALL confirmed.", log)
