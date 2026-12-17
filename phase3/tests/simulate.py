"""Build the two Phase 3 sketches on Windows against a deterministic fake radio."""
from pathlib import Path
import os
import re
import shutil
import subprocess

here = Path(__file__).resolve().parent
out = here.parents[1] / "output/phase3/simulation"
out.mkdir(parents=True, exist_ok=True)
src = ['#include "hardware.h"']
assert (here.parent/'TimingGateV3/RadioPower.h').read_bytes()==(here.parent/'TimingGateMaster/RadioPower.h').read_bytes()
for node in range(4):
    files = (["TimingGateV3/Config.h", "TimingGateV3/Gate.h", "TimingGateV3/TimingGateV3.ino"]
             if node else ["TimingGateMaster/TimingGateMaster.ino"])
    files.insert(0,"TimingGateV3/RadioPower.h")
    target = "ESP32" if node else "ESP32S3"
    src.append(f"namespace board{node} {{\n#define CONFIG_IDF_TARGET_{target}\n#define TIMING_GATE_ID {node}\nFakeSerial Serial;")
    for name in files:
        code = (here.parent / name).read_text(encoding="utf8")
        if '#include "Course.h"' in code:
            code = code.replace('#include "Course.h"', (here.parent/'TimingGateMaster/Course.h').read_text(encoding='utf8'))
        code = re.sub(r"^#(?:include .*|pragma once)$", "", code, flags=re.M)
        src.extend([f'#line 1 "{name}"', code])
    src.append(f"#undef CONFIG_IDF_TARGET_{target}\n#undef TIMING_GATE_ID\n}}")
src.append('#include "cases.h"')
(out / "network.cpp").write_text("\n".join(src), encoding="utf8")
compiler = shutil.which("g++")
os.environ.setdefault("ZIG_GLOBAL_CACHE_DIR", str(out.parent / "zig-cache"))
cmd = [compiler] if compiler else [out.parent / "tools/ziglang/zig.exe", "c++"]
subprocess.run([*cmd, "-std=c++17", "-I", here, "network.cpp", "-o", "network.exe"],
               cwd=out, check=True)
subprocess.run([out / "network.exe"], cwd=out, check=True)
subprocess.run(["node", here / "web.js"], cwd=out, check=True)
