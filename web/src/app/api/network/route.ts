import { NextResponse } from "next/server";
import os from "node:os";

export const dynamic = "force-dynamic";

const VIRTUAL_IFACE = /vEthernet|WSL|Hyper-V|Docker|VMware|VirtualBox|Loopback/i;

export async function GET() {
  const nets = os.networkInterfaces();
  const candidates: Array<{ name: string; address: string; score: number }> = [];

  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== "IPv4" || addr.internal) continue;
      if (addr.address.startsWith("169.254.")) continue;

      let score = 0;
      if (VIRTUAL_IFACE.test(name)) score -= 100;
      if (/wi-?fi|wlan/i.test(name)) score += 30;
      else if (/ethernet/i.test(name)) score += 20;
      if (addr.address.startsWith("192.168.")) score += 15;
      else if (addr.address.startsWith("10.")) score += 10;

      candidates.push({ name, address: addr.address, score });
    }
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates.find((c) => c.score >= 0) ?? candidates[0] ?? null;

  return NextResponse.json({
    lanIp: best?.address ?? null,
    candidates: candidates.map(({ name, address }) => ({ name, address })),
  });
}
