"use client";

import Link from "next/link";
import {
  Timer,
  List,
  BarChart2,
  Plus,
  Usb,
  Cpu,
  SlidersHorizontal,
  LightbulbOff,
  QrCode,
  Tv,
  LogOut,
  Unplug,
} from "lucide-react";
import type { HardwareSnapshot } from "@/lib/serial";
import { isGateLive } from "@/lib/serial";
import type { Session } from "@/lib/types";

export type AdminView = "control" | "history" | "leaderboard" | "settings";

interface AdminSidebarProps {
  session: Session;
  activeView: AdminView;
  onChangeView: (view: AdminView) => void;
  hw: HardwareSnapshot;
  nowPerf: number;
  selectedGate: number;
  onSelectGate: (id: number) => void;
  unassignedCount: number;
  hasKnownCh343: boolean;
  serialSupported: boolean;
  dark: boolean;
  onConnectUsb: (known?: boolean) => void;
  onDisconnectUsb: () => void;
  onToggleSim: () => void;
  onSendCommand: (cmd: string) => void;
  onOpenAddRunner: () => void;
  onOpenSessionQr: () => void;
  onSwitchSession: () => void;
}

export function AdminSidebar({
  session,
  activeView,
  onChangeView,
  hw,
  nowPerf,
  selectedGate,
  onSelectGate,
  unassignedCount,
  hasKnownCh343,
  serialSupported,
  dark,
  onConnectUsb,
  onDisconnectUsb,
  onToggleSim,
  onSendCommand,
  onOpenAddRunner,
  onOpenSessionQr,
  onSwitchSession,
}: AdminSidebarProps) {
  const masterOnline = hw.connected && !hw.usbStale;
  const gateLive = isGateLive(hw, selectedGate, nowPerf);
  const g = hw.gates[selectedGate];
  const q = hw.quality[selectedGate];
  const pct = gateLive && g && g.pct >= 0 ? g.pct : null;

  const navItemClass = (active: boolean) =>
    `flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-sm font-medium transition ${
      active
        ? "bg-[#007aff] text-white shadow-xs"
        : dark
        ? "text-neutral-300 hover:bg-white/10"
        : "text-[#1d1d1f] hover:bg-black/5"
    }`;

  const cardBg = dark
    ? "bg-[#1c1c1e] border-white/10 text-neutral-100"
    : "bg-white border-[#e5e5ea] text-[#1d1d1f]";

  const subText = dark ? "text-neutral-400" : "text-[#86868b]";

  return (
    <aside
      className={`flex w-full shrink-0 flex-col justify-between border-b p-4 lg:min-h-screen lg:w-[264px] lg:border-b-0 lg:border-r ${
        dark
          ? "border-white/10 bg-[#121214] text-neutral-100"
          : "border-[#e5e5ea] bg-[#fbfbfd] text-[#1d1d1f]"
      }`}
    >
      <div className="space-y-6">
        {/* Top Title */}
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2">
            <span className="text-base font-semibold tracking-tight">Timing Gate</span>
            <span
              className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-semibold ${
                dark ? "bg-white/10 text-neutral-300" : "bg-black/5 text-[#6e6e73]"
              }`}
            >
              {session.code}
            </span>
          </div>
          <button
            type="button"
            onClick={onSwitchSession}
            title="เปลี่ยน Session"
            className={`rounded-lg p-1.5 transition ${
              dark ? "text-neutral-400 hover:bg-white/10" : "text-[#86868b] hover:bg-black/5"
            }`}
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>

        {/* Navigation Section */}
        <div>
          <div className={`mb-2 px-2 text-xs font-medium ${subText}`}>สนามวิ่ง</div>
          <nav className="space-y-1">
            <button
              type="button"
              onClick={() => onChangeView("control")}
              className={navItemClass(activeView === "control")}
            >
              <span className="flex items-center gap-2.5">
                <Timer className="h-4 w-4" /> ควบคุมสนาม
              </span>
            </button>
            <button
              type="button"
              onClick={() => onChangeView("history")}
              className={navItemClass(activeView === "history")}
            >
              <span className="flex items-center gap-2.5">
                <List className="h-4 w-4" /> ประวัติทุกรอบ
              </span>
              {unassignedCount > 0 && (
                <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[11px] font-bold text-white">
                  {unassignedCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() => onChangeView("leaderboard")}
              className={navItemClass(activeView === "leaderboard")}
            >
              <span className="flex items-center gap-2.5">
                <BarChart2 className="h-4 w-4" /> อันดับรวม
              </span>
            </button>
          </nav>
        </div>

        {/* Equipment / Hardware Card */}
        <div>
          <div className={`mb-2 px-2 text-xs font-medium ${subText}`}>อุปกรณ์</div>

          <div className={`rounded-2xl border p-3.5 shadow-2xs ${cardBg}`}>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1.5">
                <span
                  className={`h-2 w-2 rounded-full ${
                    gateLive ? "bg-[#34c759]" : "bg-neutral-400"
                  }`}
                />
                <span className="text-sm font-semibold">Gate G{selectedGate}</span>
              </div>
              <span className="text-xs font-semibold tabular-nums">
                {pct !== null ? `${pct}%` : gateLive ? "OK" : "—"}
              </span>
            </div>

            {/* Gate selector pills G1 / G2 / G3 */}
            <div className="mt-2 grid grid-cols-3 gap-1">
              {[1, 2, 3].map((id) => {
                const live = isGateLive(hw, id, nowPerf);
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelectGate(id)}
                    className={`rounded-lg py-1 text-[11px] font-semibold transition ${
                      selectedGate === id
                        ? "bg-[#007aff] text-white"
                        : dark
                        ? "bg-white/5 text-neutral-300 hover:bg-white/10"
                        : "bg-[#f5f5f7] text-[#6e6e73] hover:bg-black/5"
                    }`}
                  >
                    G{id} {live ? "•" : ""}
                  </button>
                );
              })}
            </div>

            {/* Battery Progress Bar */}
            <div
              className={`mt-2.5 h-1.5 w-full overflow-hidden rounded-full ${
                dark ? "bg-white/10" : "bg-[#e5e5ea]"
              }`}
            >
              <div
                className="h-full rounded-full bg-[#34c759] transition-all"
                style={{ width: `${pct ?? (gateLive ? 70 : 0)}%` }}
              />
            </div>

            <dl className="mt-3 space-y-1.5 text-xs tabular-nums">
              <div className="flex justify-between">
                <dt className={subText}>แรงดันแบต</dt>
                <dd className="font-medium">
                  {gateLive && g?.valid ? `${(g.mv / 1000).toFixed(2)} V` : "—"}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className={subText}>คุณภาพลิงก์</dt>
                <dd className="font-medium">
                  {q && q.samples ? `${Math.round((100 * q.ok) / q.samples)}%` : "—"}
                </dd>
              </div>
              <div className="flex justify-between">
                <dt className={subText}>ลำแสงเซนเซอร์</dt>
                <dd
                  className={`font-medium ${
                    gateLive
                      ? g?.beam
                        ? "text-[#ff3b30]"
                        : "text-[#248a3d]"
                      : subText
                  }`}
                >
                  {gateLive ? (g?.beam ? "ถูกบัง" : "ปกติ") : "รอข้อมูล"}
                </dd>
              </div>
            </dl>

            {/* 2 Action Buttons matching TOR */}
            <div className="mt-3 grid grid-cols-2 gap-1.5">
              {!hw.connected ? (
                <>
                  <button
                    type="button"
                    disabled={!serialSupported}
                    onClick={() => onConnectUsb(hasKnownCh343)}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                      dark
                        ? "bg-white/10 hover:bg-white/15"
                        : "bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#e5e5ea]"
                    }`}
                  >
                    <Usb className="h-3 w-3" /> {hasKnownCh343 ? "CH343" : "เชื่อม USB"}
                  </button>
                  <button
                    type="button"
                    onClick={onToggleSim}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-medium transition ${
                      dark
                        ? "bg-white/10 hover:bg-white/15"
                        : "bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#e5e5ea]"
                    }`}
                  >
                    <Cpu className="h-3 w-3" /> จำลองบอร์ด
                  </button>
                </>
              ) : (
                <>
                  <button
                    type="button"
                    onClick={() => onChangeView("settings")}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-medium transition ${
                      activeView === "settings"
                        ? "bg-[#007aff] text-white"
                        : dark
                        ? "bg-white/10 hover:bg-white/15"
                        : "bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#e5e5ea]"
                    }`}
                  >
                    <SlidersHorizontal className="h-3 w-3" /> ตั้งค่าไฟ
                  </button>
                  <button
                    type="button"
                    disabled={!masterOnline}
                    onClick={() => onSendCommand("u")}
                    className={`inline-flex items-center justify-center gap-1 rounded-xl py-1.5 text-xs font-medium transition disabled:opacity-40 ${
                      dark
                        ? "bg-white/10 hover:bg-white/15"
                        : "bg-[#f5f5f7] text-[#1d1d1f] hover:bg-[#e5e5ea]"
                    }`}
                  >
                    <LightbulbOff className="h-3 w-3" /> ล้างไฟ
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Master Receiver Compact Pill */}
          <div
            className={`mt-2.5 flex items-center justify-between rounded-2xl border px-3.5 py-2.5 text-xs ${cardBg}`}
          >
            <div className="flex items-center gap-2">
              <span
                className={`h-2 w-2 rounded-full ${
                  masterOnline ? "bg-[#34c759]" : "bg-neutral-400"
                }`}
              />
              <span className="font-medium">
                {hw.simulated
                  ? "โหมดจำลองบอร์ด"
                  : masterOnline
                  ? "กล่องรับสัญญาณ"
                  : "ยังไม่เชื่อม Master"}
              </span>
            </div>
            {hw.connected ? (
              <button
                type="button"
                onClick={hw.simulated ? onToggleSim : onDisconnectUsb}
                title={hw.simulated ? "ปิดจำลอง" : "ตัดการเชื่อมต่อ USB"}
                className="text-[#ff3b30] hover:opacity-75"
              >
                <Unplug className="h-3.5 w-3.5" />
              </button>
            ) : (
              <button
                type="button"
                onClick={() => onChangeView("settings")}
                title="ตั้งค่าฮาร์ดแวร์"
                className={subText}
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {/* Quick Share Links */}
          <div className="mt-2.5 grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onOpenSessionQr}
              className={`inline-flex items-center justify-center gap-1 rounded-xl border py-2 text-xs font-medium transition ${cardBg}`}
            >
              <QrCode className="h-3.5 w-3.5 text-[#007aff]" /> QR สนาม
            </button>
            <Link
              href={`/board/${session.code}`}
              target="_blank"
              className={`inline-flex items-center justify-center gap-1 rounded-xl border py-2 text-xs font-medium transition ${cardBg}`}
            >
              <Tv className="h-3.5 w-3.5 text-[#007aff]" /> จอทีวี
            </Link>
          </div>
        </div>
      </div>

      {/* Bottom Sticky Add Runner Button */}
      <div className="mt-6 pt-3">
        <button
          type="button"
          onClick={onOpenAddRunner}
          className={`flex w-full items-center justify-center gap-1.5 rounded-2xl border py-2.5 text-sm font-medium transition ${cardBg} hover:border-[#007aff]`}
        >
          <Plus className="h-4 w-4" /> เพิ่มนักวิ่งใหม่
        </button>
      </div>
    </aside>
  );
}
