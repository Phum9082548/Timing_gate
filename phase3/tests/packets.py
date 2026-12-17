"""Measure completed round trips via two USB ports in INSTALL mode."""
import argparse
from pathlib import Path
import time
import re
import serial

parser=argparse.ArgumentParser(description=__doc__)
parser.add_argument("master")
parser.add_argument("gate")
parser.add_argument("--sweep", action="store_true")
parser.add_argument("--outage-test",action="store_true",help="In INSTALL, isolate G1 for 4 s and verify one outage and recovery")
parser.add_argument("--seconds", type=float, default=30)
parser.add_argument("--profiles", default="0123456789",help="USB profile digits for sweep")
parser.add_argument("--powers", default="HL",help="N MIN, L LOW, P HIGH, H MAX, A auto")
parser.add_argument("--compare",action="store_true",help="Test both combinations of unequal PA levels too")
args=parser.parse_args()
if not re.fullmatch("[0-9]+",args.profiles) or not re.fullmatch("[NLPHA]+",args.powers) or args.seconds<=0:
    parser.error("Invalid radio test parameters")
out=Path(__file__).resolve().parents[2]/"output/phase3"
out.mkdir(parents=True,exist_ok=True)
log=out/time.strftime("packets-%Y%m%d-%H%M%S.txt")
def open_port(name):
    s=serial.Serial(None,115200,timeout=.1,write_timeout=.5)
    s.dtr=s.rts=False
    s.port=name
    return s

with open_port(args.master) as m,open_port(args.gate) as g,log.open("w",encoding="utf8") as dst:
    start=time.monotonic()
    print(log,flush=True)
    def read(duration):
        lines=[]
        end=time.monotonic()+duration
        while time.monotonic()<end:
            for port in (m,g):
                if port.in_waiting:
                    s=port.readline().decode(errors="replace").strip()
                    print(f"{time.monotonic()-start:.3f} {port.port} {s}",file=dst,flush=True)
                    lines.append((port,s))
            time.sleep(.002)
        return lines
    def totals():
        m.write(b's')
        rows=read(.16)
        for port,s in reversed(rows):
            if port==m and (match:=re.search(r'G1 \w+ RX=(\d+)/(\d+)',s)):
                return [time.monotonic(),*map(int,match.groups())]
        raise RuntimeError("Master did not return G1 statistics")
    def measure(label,seconds):
        t0,rx0,tx0=totals()
        lines=read(seconds)
        t1,rx1,tx1=totals()
        rx,tx=rx1-rx0,tx1-tx0
        if rx<0 or tx<=0 or rx>tx or any(s.startswith(("[BOOT]", "[MASTER]", "rst:")) for _,s in lines):
            raise RuntimeError("Board restarted or invalid counter interval")
        rates=[int(s.split(',')[6]) for p,s in lines if p==m and s.startswith("Q,1,")]
        result=f"{label} {t1-t0:.2f}s RX={rx}/{tx} {100*rx/max(1,tx):.2f}% avg={rx/(t1-t0):.2f} pkt/s peak={max(rates,default=0)}"
        print(result,flush=True)
        print(result,file=dst,flush=True)
        return rx
    if args.sweep or args.outage_test:
        g.write(b's')
        data=read(1.3)
        if not any(p==m and s=="M,0" for p,s in data) or not any(p==g and "mode=INSTALL" in s for p,s in data):
            raise RuntimeError("Both boards must be in INSTALL")
        if args.outage_test:
            def link(rows):
                return [tuple(map(int,s.split(',')[2:])) for p,s in rows if p==m and s.startswith("L,1,")]
            baseline=link(data)
            if not baseline or baseline[-1][0]>=1000 or not any(p==m and s.startswith('Q,1,') and s.split(',')[9]=='12' for p,s in data):
                raise RuntimeError("Start with a live G1 on the default channel")
            try:
                g.write(b'1')
                isolated=read(4.4)
            finally:
                g.write(b'2')
                recovery=read(5)
            if not any(age>=3000 for age,_,_ in link(isolated)):
                raise RuntimeError("No RF outage detected")
            if not link(recovery) or link(recovery)[-1][0]>=1000 or link(recovery)[-1][2]!=baseline[-1][2]+1:
                raise RuntimeError("Expected one outage and automatic recovery")
            if not any(p==m and s.startswith("G,1,") for p,s in recovery):
                raise RuntimeError("Missing live gate report after recovery")
            result=f"PASS isolation and recovery: {baseline[-1]} -> {link(isolated)[-1]} -> {link(recovery)[-1]}"
            print(result);print(result,file=dst)
            raise SystemExit(0)
        def tune(command,gate_command=None):
            g.write((gate_command or command).encode())
            m.write(command.encode())
            replies=read(.3)
            answers=[[s for p,s in replies if p==dev and s.startswith("[TUNE]") and s.endswith("radio=OK")] for dev in (g,m)]
            if not all(answers) or (gate_command is None and answers[0]!=answers[1]):
                raise RuntimeError(f"Tuning failed: {answers}")
            return answers[0][-1]
        try:
            if args.compare:
                for master_pa,gate_pa in ("HL","LL","LH","HH","HL","LL"):
                    tune(master_pa,gate_pa)
                    measure(f"Master={master_pa} Gate={gate_pa}",args.seconds)
            else:
                for power in args.powers:
                    tune(power)
                    for n in args.profiles:
                        label=tune(n)
                        measure(label,args.seconds)
        finally:
            tune("D")
    else:
        read(.5)
        if not measure("Current",args.seconds):raise RuntimeError("No valid reply")
