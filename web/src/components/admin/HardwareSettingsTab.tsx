"use client";

import { useEffect, useState } from "react";
import {
  HARDWARE_DEFAULTS,
  PA_NAMES,
  courseName,
  getGateBit,
  getMiddleGate,
  routeText,
  setGateBit,
} from "@/lib/format";
import { isGateLive, type HardwareSnapshot } from "@/lib/serial";
import type { Session } from "@/lib/types";

interface HardwareSettingsTabProps {
  session: Session;
  hw: HardwareSnapshot;
  nowPerf: number;
  dark: boolean;
  onSendCommand: (cmd: string) => void;
  onUpdateSession: (patch: Partial<Session>) => Promise<void>;
}

const COLORS = ["เขียว", "แดง", "น้ำเงิน", "เหลือง", "ขาว", "ปิดไฟ"];
const PALETTE = ["#6ef4a0", "#ff615a", "#63b8ff", "#ffdf56", "#ffffff", "#57746d"];

export function HardwareSettingsTab({
  session,
  hw,
  nowPerf,
  dark,
  onSendCommand,
  onUpdateSession,
}: HardwareSettingsTabProps) {
  const [draft, setDraft] = useState<number[]>(() => [...hw.settings.active]);
  const [editingGate, setEditingGate] = useState(1);
  const [confirming, setConfirming] = useState(false);

  const [title, setTitle] = useState(session.title);
  const [distanceM, setDistanceM] = useState(String(session.distance_m));
  const [mode, setMode] = useState(session.mode);
  const [allowSelfQueue, setAllowSelfQueue] = useState(session.allow_self_queue);
  const [autoAdvance, setAutoAdvance] = useState(session.auto_advance);
  const [savingSession, setSavingSession] = useState(false);

  const dirty = String(draft) !== String(hw.settings.active);

  useEffect(() => {
    if (!dirty && !confirming && hw.settings.settingsSeen) {
      setDraft([...hw.settings.active]);
    }
    if (String(hw.settings.active) === String(draft)) {
      setConfirming(false);
    }
  }, [hw.settings.active, hw.settings.settingsSeen, dirty, confirming, draft]);

  const bits = draft[editingGate + 1] ?? 8;
  const off = getGateBit(bits, 9, 3) === 3;
  const beforeIdx = getGateBit(bits, 0, 7);
  const afterIdx = getGateBit(bits, 3, 7);
  const masterOnline = hw.connected && !hw.usbStale;
  const timingMode = hw.epoch !== 0;

  function updateField(shift: number, mask: number, value: number) {
    setDraft((prev) => {
      const next = [...prev];
      next[editingGate + 1] = setGateBit(next[editingGate + 1], shift, mask, value);
      return next;
    });
    setConfirming(false);
  }

  async function saveSessionMeta(e: React.FormEvent) {
    e.preventDefault();
    setSavingSession(true);
    try {
      await onUpdateSession({
        title: title.trim() || session.title,
        distance_m: Number(distanceM) || session.distance_m,
        mode,
        allow_self_queue: allowSelfQueue,
        auto_advance: autoAdvance,
      });
    } finally {
      setSavingSession(false);
    }
  }

  const cardClass = "bg-[var(--bg-cell)] border border-[var(--separator)] text-[var(--label)]";
  const inputClass = "border-[var(--separator)] bg-[var(--fill-2)] text-[var(--label)]";
  const pillBg = "bg-[var(--fill-2)] text-[var(--label)]";
  const subText = "text-[var(--label-2)]";

  return (
    <div className="space-y-6">
      <form onSubmit={saveSessionMeta} className={`rounded-3xl p-6 shadow-2xs ${cardClass}`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold">ตั้งค่าสนามวิ่ง</h2>
            <p className={`text-xs ${subText}`}>ปรับชื่อสนาม ระยะทาง และกติกาคิว</p>
          </div>
          <button
            type="submit"
            disabled={savingSession}
            className="min-h-[36px] rounded-full bg-[var(--accent-fill)] px-4 py-1.5 text-[13px] font-semibold text-white hover:bg-[var(--accent-fill-hover)]"
          >
            {savingSession ? "กำลังบันทึก..." : "บันทึก"}
          </button>
        </div>

        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label className={`mb-1 block text-xs font-medium ${subText}`}>ชื่องาน</label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              className={`w-full rounded-xl border px-3 py-2 text-sm outline-none ${inputClass}`}
            />
          </div>
          <div>
            <label className={`mb-1 block text-xs font-medium ${subText}`}>ระยะทาง (เมตร)</label>
            <input
              type="number"
              min="1"
              step="0.5"
              value={distanceM}
              onChange={(e) => setDistanceM(e.target.value)}
              className={`w-full rounded-xl border px-3 py-2 text-sm outline-none ${inputClass}`}
            />
          </div>
          <div>
            <label className={`mb-1 block text-xs font-medium ${subText}`}>โหมดคิว</label>
            <select
              value={mode}
              onChange={(e) => setMode(e.target.value as "event" | "training_loop")}
              className={`w-full rounded-xl border px-3 py-2 text-sm outline-none ${inputClass}`}
            >
              <option value="event">แข่ง / ทดสอบ</option>
              <option value="training_loop">ซ้อมวนรอบ</option>
            </select>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-5 text-sm">
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={allowSelfQueue}
              onChange={(e) => setAllowSelfQueue(e.target.checked)}
            />
            ให้นักวิ่งกดเข้าคิวเองจากมือถือได้
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              checked={autoAdvance}
              onChange={(e) => setAutoAdvance(e.target.checked)}
            />
            เลื่อนคิวอัตโนมัติเมื่อเข้าเส้นชัย
          </label>
        </div>
      </form>

      {/* Hardware Settings */}
      <section className={`rounded-3xl p-6 shadow-2xs ${cardClass}`}>
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold">ตั้งค่าไฟ LED, เสียง และเกต (Phase 3)</h2>
            <p className={`text-xs ${subText}`}>ปรับแก้ได้ในโหมดติดตั้ง (หยุดจับเวลาชั่วคราวก่อนแก้)</p>
          </div>
          {timingMode && (
            <button
              type="button"
              onClick={() => onSendCommand("i")}
              className="rounded-full bg-[#ff9500] px-3.5 py-1.5 text-xs font-semibold text-white"
            >
              หยุดจับเวลาเพื่อแก้ค่า
            </button>
          )}
        </div>

        <fieldset disabled={timingMode} className="space-y-5 disabled:opacity-55">
          <div className={`grid gap-4 rounded-2xl p-4 sm:grid-cols-3 ${pillBg}`}>
            <div>
              <label className={`mb-1 block text-xs font-medium ${subText}`}>เริ่มที่</label>
              <select
                value={draft[0]}
                onChange={(e) => {
                  const s = Number(e.target.value);
                  setDraft((prev) => {
                    const next = [...prev];
                    next[0] = s;
                    next[1] = s ? next[1] || s : 0;
                    return next;
                  });
                }}
                className={`w-full rounded-xl border px-3 py-2 text-sm outline-none ${inputClass}`}
              >
                <option value={0}>แต่ละเกตแยกกัน · default</option>
                <option value={1}>เกต 1</option>
                <option value={2}>เกต 2</option>
                <option value={3}>เกต 3</option>
              </select>
            </div>
            <div>
              <label className={`mb-1 block text-xs font-medium ${subText}`}>จบที่</label>
              <select
                value={draft[0] === draft[1] ? 0 : draft[1]}
                disabled={!draft[0]}
                onChange={(e) => {
                  const f = Number(e.target.value);
                  setDraft((prev) => {
                    const next = [...prev];
                    next[1] = f || next[0];
                    return next;
                  });
                }}
                className={`w-full rounded-xl border px-3 py-2 text-sm outline-none ${inputClass}`}
              >
                <option value={0}>เกตเดิม · default</option>
                <option value={1}>เกต 1</option>
                <option value={2}>เกต 2</option>
                <option value={3}>เกต 3</option>
              </select>
            </div>
            <div className="flex flex-col justify-center">
              <strong className="text-sm">{courseName(draft[0], draft[1])}</strong>
              <span className={`text-xs ${subText}`}>
                {getMiddleGate(draft[0], draft[1]) !== null
                  ? "โหมด 3 เกต (Hybrid): จับเวลารวม G1→G3 ระดับ µs + จับ Split เกตกลาง G2 อัตโนมัติ"
                  : draft[0] !== draft[1]
                  ? "ครั้งละ 1 คน · เทียบนาฬิกาสองเกต"
                  : "ผ่านเกตเดิมครั้งแรกเพื่อเริ่ม ครั้งถัดไปเพื่อจบ"}
              </span>
            </div>
          </div>

          <div>
            <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
              <div className="flex gap-2">
                {[1, 2, 3].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setEditingGate(n)}
                    className={`rounded-full px-3.5 py-1.5 text-xs font-semibold ${
                      editingGate === n ? "bg-[var(--accent-fill)] text-white" : pillBg
                    }`}
                  >
                    เกต {n}
                  </button>
                ))}
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraft((prev) => [
                    prev[0],
                    prev[1],
                    prev[editingGate + 1],
                    prev[editingGate + 1],
                    prev[editingGate + 1],
                  ])
                }
                className={`rounded-full px-3.5 py-1.5 text-xs font-medium ${pillBg}`}
              >
                ใช้ค่านี้กับทุกเกต
              </button>
            </div>

            <div className="mb-4 flex items-center justify-evenly rounded-2xl bg-[#1c1c1e] px-4 py-3 text-xs text-white">
              <div className="flex items-center gap-3">
                <span>ก่อนผ่าน · {COLORS[off ? 5 : beforeIdx]}</span>
                <div
                  className="h-3 w-24 rounded-full"
                  style={{ backgroundColor: off ? "#57746d" : PALETTE[beforeIdx] }}
                />
              </div>
              <span>→</span>
              <div className="flex items-center gap-3">
                <div
                  className="h-3 w-24 rounded-full"
                  style={{ backgroundColor: off ? "#57746d" : PALETTE[afterIdx] }}
                />
                <span>หลังผ่าน · {COLORS[off ? 5 : afterIdx]}</span>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <label className={`text-xs font-medium ${subText}`}>
                ไฟก่อนผ่าน
                <select
                  value={getGateBit(bits, 0, 7)}
                  onChange={(e) => updateField(0, 7, Number(e.target.value))}
                  className={`mt-1 block w-full rounded-xl border px-2.5 py-2 text-sm ${inputClass}`}
                >
                  <option value={0}>เขียว · default</option>
                  <option value={1}>แดง</option>
                  <option value={2}>น้ำเงิน</option>
                  <option value={3}>เหลือง</option>
                  <option value={4}>ขาว</option>
                  <option value={5}>ปิดไฟ</option>
                </select>
              </label>

              <label className={`text-xs font-medium ${subText}`}>
                ไฟหลังผ่าน
                <select
                  value={getGateBit(bits, 3, 7)}
                  onChange={(e) => updateField(3, 7, Number(e.target.value))}
                  className={`mt-1 block w-full rounded-xl border px-2.5 py-2 text-sm ${inputClass}`}
                >
                  <option value={0}>เขียว</option>
                  <option value={1}>แดง · default</option>
                  <option value={2}>น้ำเงิน</option>
                  <option value={3}>เหลือง</option>
                  <option value={4}>ขาว</option>
                  <option value={5}>ปิดไฟ</option>
                </select>
              </label>

              <label className={`text-xs font-medium ${subText}`}>
                ระยะค้างหลังผ่าน
                <select
                  value={getGateBit(bits, 6, 7)}
                  onChange={(e) => updateField(6, 7, Number(e.target.value))}
                  className={`mt-1 block w-full rounded-xl border px-2.5 py-2 text-sm ${inputClass}`}
                >
                  <option value={0}>อัตโนมัติ · default</option>
                  <option value={1}>0.25 วินาที</option>
                  <option value={2}>1 วินาที</option>
                  <option value={3}>2 วินาที</option>
                  <option value={4}>5 วินาที</option>
                  <option value={5}>ติดค้างจนล้างไฟ</option>
                </select>
              </label>

              <label className={`text-xs font-medium ${subText}`}>
                ความสว่าง
                <select
                  value={getGateBit(bits, 9, 3)}
                  onChange={(e) => updateField(9, 3, Number(e.target.value))}
                  className={`mt-1 block w-full rounded-xl border px-2.5 py-2 text-sm ${inputClass}`}
                >
                  <option value={0}>50% · default</option>
                  <option value={1}>15%</option>
                  <option value={2}>30%</option>
                  <option value={3}>ปิดทั้งแถบ</option>
                </select>
              </label>

              <label className={`text-xs font-medium ${subText}`}>
                รูปแบบไฟ
                <select
                  value={getGateBit(bits, 11, 1)}
                  onChange={(e) => updateField(11, 1, Number(e.target.value))}
                  className={`mt-1 block w-full rounded-xl border px-2.5 py-2 text-sm ${inputClass}`}
                >
                  <option value={0}>ค่อย ๆ สว่างและหรี่ · default</option>
                  <option value={1}>สว่างคงที่</option>
                </select>
              </label>

              <label className={`text-xs font-medium ${subText}`}>
                เสียงเมื่อผ่าน
                <select
                  value={getGateBit(bits, 12, 1)}
                  onChange={(e) => updateField(12, 1, Number(e.target.value))}
                  className={`mt-1 block w-full rounded-xl border px-2.5 py-2 text-sm ${inputClass}`}
                >
                  <option value={0}>เปิด · default</option>
                  <option value={1}>ปิด</option>
                </select>
              </label>

              <label className={`text-xs font-medium ${subText}`}>
                กันนับซ้ำตอนจับเวลา
                <select
                  value={getGateBit(bits, 13, 7)}
                  onChange={(e) => updateField(13, 7, Number(e.target.value))}
                  className={`mt-1 block w-full rounded-xl border px-2.5 py-2 text-sm ${inputClass}`}
                >
                  <option value={0}>350 ms · default</option>
                  <option value={1}>150 ms</option>
                  <option value={2}>500 ms</option>
                  <option value={3}>1,000 ms</option>
                  <option value={4}>2,000 ms</option>
                </select>
              </label>

              <label className={`text-xs font-medium ${subText}`}>
                ไฟสถานะวิทยุ
                <select
                  value={getGateBit(bits, 16, 1)}
                  onChange={(e) => updateField(16, 1, Number(e.target.value))}
                  className={`mt-1 block w-full rounded-xl border px-2.5 py-2 text-sm ${inputClass}`}
                >
                  <option value={0}>แสดง 6 ดวงท้าย · default</option>
                  <option value={1}>ใช้ทั้งแถบแสดงสีเกต</option>
                </select>
              </label>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="button"
              onClick={() => setDraft([...HARDWARE_DEFAULTS])}
              className={`rounded-full px-4 py-2 text-xs font-medium ${pillBg}`}
            >
              คืนค่า default
            </button>
            <button
              type="button"
              disabled={!dirty && !confirming}
              onClick={() => setDraft([...hw.settings.active])}
              className={`rounded-full px-4 py-2 text-xs font-medium disabled:opacity-40 ${pillBg}`}
            >
              ยกเลิกการแก้ไข
            </button>
            <button
              type="button"
              disabled={!masterOnline}
              onClick={() => {
                setConfirming(true);
                onSendCommand("!" + draft.join(",") + "\n");
                void onUpdateSession({
                  gate_mode: draft[0] === draft[1] ? "single_gate" : "cross_gate",
                  start_gate: draft[0],
                  finish_gate: draft[1],
                });
              }}
              className="ml-auto rounded-full bg-[var(--accent-fill)] px-5 py-2 text-xs font-semibold text-white disabled:opacity-40"
            >
              {confirming ? "รอ Master ยืนยัน..." : "ส่งค่าไปยัง Master"}
            </button>
          </div>
        </fieldset>
      </section>

      {/* RF & Battery Diagnostics */}
      <section className={`rounded-3xl p-6 shadow-2xs ${cardClass}`}>
        <h2 className="mb-3 text-base font-bold">รายละเอียดวิทยุ & แบตเตอรี่ (G1–G3)</h2>
        <div className="grid gap-4 md:grid-cols-3">
          {[1, 2, 3].map((id) => {
            const live = isGateLive(hw, id, nowPerf);
            const g = hw.gates[id];
            const q = hw.quality[id];
            const l = hw.links[id];
            return (
              <div
                key={id}
                className={`rounded-2xl border p-4 text-xs ${
                  dark ? "border-white/10" : "border-[var(--separator)]"
                }`}
              >
                <div className="mb-2 flex items-center justify-between">
                  <span className="text-sm font-bold">เกต {id}</span>
                  <span
                    className={`rounded-full px-2 py-0.5 font-semibold ${
                      live ? "bg-[#34c759]/20 text-[#248a3d]" : pillBg
                    }`}
                  >
                    {live ? "ออนไลน์" : "ออฟไลน์"}
                  </span>
                </div>
                <dl className={`space-y-1 tabular-nums ${subText}`}>
                  <div className="flex justify-between">
                    <dt>แบตเตอรี่</dt>
                    <dd className="font-medium">
                      {live && g?.valid ? `${(g.mv / 1000).toFixed(2)}V · ${g.pct}%` : "—"}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>เส้นทาง</dt>
                    <dd className="font-medium">{live && g ? routeText(id, g.path) : "—"}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>ตอบกลับ 20 รอบ</dt>
                    <dd className="font-medium">
                      {q && q.samples ? `${q.ok}/${q.samples}` : "—"}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>PA (M / G)</dt>
                    <dd className="font-medium">
                      {q
                        ? `${PA_NAMES[q.pa] ?? "?"} / ${
                            q.gatePA !== undefined ? PA_NAMES[q.gatePA] : "—"
                          }`
                        : "—"}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt>MaxGap / Outages</dt>
                    <dd className="font-medium">{l ? `${l.maxGap}ms / ${l.outages}` : "—"}</dd>
                  </div>
                </dl>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
