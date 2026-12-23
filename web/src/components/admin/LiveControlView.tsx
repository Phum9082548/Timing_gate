"use client";

import { useEffect, useMemo, useState } from "react";
import { QrCode, Search, AlertTriangle, Undo2, X, Trash2 } from "lucide-react";
import type { QueueEntry, RunRecord, Runner, Session } from "@/lib/types";
import type { HardwareSimulator, HardwareSnapshot } from "@/lib/serial";
import { courseName, formatClockMs, formatStopwatchMs, getMiddleGate } from "@/lib/format";
import { QrCodeBox } from "@/components/QrCodeBox";
import { usePublicOrigin } from "@/lib/publicOrigin";

interface LiveControlViewProps {
  session: Session;
  hw: HardwareSnapshot;
  nowPerf: number;
  simulator: HardwareSimulator | null;
  runners: Runner[];
  queue: QueueEntry[];
  runs: RunRecord[];
  tokenMap: Record<string, string>;
  dark: boolean;
  onSendCommand: (cmd: string) => void;
  onUpdateSession: (patch: Partial<Session>) => Promise<void>;
  onQueueAction: (action: string, entryId?: string) => Promise<void>;
  onEnqueueRunner: (runnerId: string, slot?: "waiting" | "on_deck" | "running") => Promise<void>;
  onVoidRun: (runId: string, makeVoid: boolean, restoreRunner?: boolean) => Promise<void>;
  onDeleteRun: (runId: string) => Promise<void>;
  onAssignRun: (runId: string, runnerId: string) => Promise<void>;
  onLoadTokens: () => Promise<void>;
}

const AVATAR_COLORS = [
  "bg-[#007aff]",
  "bg-[#ff2d55]",
  "bg-[#af52de]",
  "bg-[#ff9500]",
  "bg-[#30b0c7]",
  "bg-[#34c759]",
];

export function LiveControlView({
  session,
  hw,
  nowPerf,
  simulator,
  runners,
  queue,
  runs,
  tokenMap,
  dark,
  onSendCommand,
  onUpdateSession,
  onQueueAction,
  onEnqueueRunner,
  onVoidRun,
  onDeleteRun,
  onAssignRun,
  onLoadTokens,
}: LiveControlViewProps) {
  const [search, setSearch] = useState("");
  const [qrRunner, setQrRunner] = useState<Runner | null>(null);
  const [assigningRun, setAssigningRun] = useState<RunRecord | null>(null);
  const [lastVoidedId, setLastVoidedId] = useState<string | null>(null);
  const publicOrigin = usePublicOrigin();

  const runnerMap = useMemo(() => {
    const m = new Map<string, Runner>();
    for (const r of runners) m.set(r.id, r);
    return m;
  }, [runners]);

  // Compute each runner's PR at current session distance
  const prByRunner = useMemo(() => {
    const best = new Map<string, RunRecord>();
    for (const r of runs) {
      if (r.status !== "valid" || !r.runner_id || r.duration_us <= 0) continue;
      if (Number(r.distance_m) !== Number(session.distance_m)) continue;
      const cur = best.get(r.runner_id);
      if (!cur || r.duration_us < cur.duration_us) best.set(r.runner_id, r);
    }
    return best;
  }, [runs, session.distance_m]);

  const runningEntry = queue.find((q) => q.status === "running") ?? null;
  const onDeckEntry = queue.find((q) => q.status === "on_deck") ?? null;
  const waitingEntries = queue
    .filter((q) => q.status === "waiting")
    .sort((a, b) => a.position - b.position);

  const entryByRunner = useMemo(() => {
    const m = new Map<string, { entry: QueueEntry; waitingIndex: number }>();
    if (runningEntry) m.set(runningEntry.runner_id, { entry: runningEntry, waitingIndex: 0 });
    if (onDeckEntry) m.set(onDeckEntry.runner_id, { entry: onDeckEntry, waitingIndex: 0 });
    waitingEntries.forEach((e, idx) => {
      m.set(e.runner_id, { entry: e, waitingIndex: idx + 1 });
    });
    return m;
  }, [runningEntry, onDeckEntry, waitingEntries]);

  const runningRunner = runningEntry ? runnerMap.get(runningEntry.runner_id) : undefined;
  const onDeckRunner = onDeckEntry ? runnerMap.get(onDeckEntry.runner_id) : undefined;
  const unassignedRuns = runs.filter((r) => !r.runner_id && r.status === "valid");

  const filteredRunners = runners.filter((r) => {
    const q = search.trim().toLowerCase();
    if (!q) return true;
    return (
      r.display_name.toLowerCase().includes(q) ||
      (r.bib_no && r.bib_no.toLowerCase().includes(q))
    );
  });

  // Live clock calculation
  const masterOnline = hw.connected && !hw.usbStale;
  const pairMode = hw.settings.active[0] !== hw.settings.active[1];
  const midGate = pairMode ? getMiddleGate(hw.settings.active[0], hw.settings.active[1]) : null;
  const timingMode = hw.epoch !== 0;

  let clockMs = 0;
  let statusSubtitle = `ระยะ ${session.distance_m} ม. · เชื่อม USB หรือเปิดโหมดจำลองบอร์ดเพื่อเริ่มจับเวลา`;

  if (hw.connected) {
    if (pairMode) {
      clockMs =
        hw.settings.pairSinceMs !== null
          ? Math.max(0, nowPerf - hw.settings.pairSinceMs)
          : hw.settings.pairResultMs;
      const startG = hw.settings.active[0];
      const finishG = hw.settings.active[1];
      const maskOk = (m: number) => Boolean((m & (1 << startG)) && (m & (1 << finishG)));
      if (!maskOk(hw.settings.appliedMask)) {
        statusSubtitle = `ระยะ ${session.distance_m} ม. · รอเกต ${startG} และ ${finishG} ยืนยันค่า`;
      } else if (!timingMode) {
        statusSubtitle = `ระยะ ${session.distance_m} ม. · กดปุ่ม "พร้อมจับเวลา" เพื่อเริ่มตัดแสง ${courseName(startG, finishG)}`;
      } else if (!maskOk(hw.settings.syncedMask)) {
        statusSubtitle = `กำลังเทียบนาฬิกาสองเกต (${courseName(startG, finishG)})...`;
      } else if (hw.settings.pairSinceMs !== null) {
        statusSubtitle = `กำลังจับเวลา · รอตัดแสงเข้าเส้นชัย เกต ${finishG}`;
      } else if (hw.gates[startG]?.beam) {
        statusSubtitle = `ลำแสงเกต ${startG} ถูกบัง · รอให้โล่งก่อนออกตัว`;
      } else {
        statusSubtitle = `ระยะ ${session.distance_m} ม. · พร้อมตัดแสง ${courseName(startG, finishG)}`;
      }
    } else {
      const gid = hw.settings.active[0] || hw.selectedGate || 1;
      const runSince = hw.runningSince[gid];
      clockMs = runSince !== undefined ? Math.max(0, nowPerf - runSince) : hw.gates[gid]?.result ?? 0;
      statusSubtitle = timingMode
        ? `ระยะ ${session.distance_m} ม. · พร้อมตัดแสง เกต ${gid}`
        : `ระยะ ${session.distance_m} ม. · กด "พร้อมจับเวลา" เพื่อเริ่ม`;
    }
  }

  // Keyboard shortcuts
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return;
      if (e.code === "Space") {
        e.preventDefault();
        void onQueueAction("advance");
      } else if (e.key.toLowerCase() === "v") {
        const latestValid = runs.find((r) => r.status === "valid");
        if (latestValid) {
          void onVoidRun(latestValid.id, true, true).then(() => setLastVoidedId(latestValid.id));
        }
      } else if (e.key.toLowerCase() === "s" && runningEntry) {
        void onQueueAction("skip", runningEntry.id);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onQueueAction, onVoidRun, runs, runningEntry]);

  const cardClass = "bg-[var(--bg-cell)] border border-[var(--separator)] text-[var(--label)]";
  const pillBg = "bg-[var(--fill-2)] text-[var(--label)]";
  const subText = "text-[var(--label-2)]";
  const origin = publicOrigin.origin;

  return (
    <div className="space-y-6">
      {hw.notice && (
        <div
          className={`flex items-center gap-2 rounded-2xl border px-4 py-3 text-sm font-medium ${
            dark
              ? "border-[#ff9f0a]/40 bg-[#ff9f0a]/15 text-[#ff9f0a]"
              : "border-[#ff9500]/40 bg-[#ff9500]/10 text-[#9a5700]"
          }`}
        >
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {hw.notice}
        </div>
      )}

      {lastVoidedId && (
        <div className="flex items-center justify-between rounded-2xl bg-[#1d1d1f] px-4 py-3 text-sm text-white">
          <span>ยกเลิกผลวิ่งรอบล่าสุด (Void) แล้ว</span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={async () => {
                await onVoidRun(lastVoidedId, false, false);
                setLastVoidedId(null);
              }}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[#30d158] px-3 py-1 text-[12px] font-semibold text-black"
            >
              <Undo2 className="h-3.5 w-3.5" /> Undo
            </button>
            <button
              type="button"
              onClick={async () => {
                await onDeleteRun(lastVoidedId);
                setLastVoidedId(null);
              }}
              className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[#d70015] px-3 py-1 text-[12px] font-semibold text-white"
            >
              <Trash2 className="h-3.5 w-3.5" /> ลบถาวร
            </button>
            <button
              type="button"
              onClick={() => setLastVoidedId(null)}
              className="text-xs text-neutral-400 hover:text-white"
            >
              ปิด
            </button>
          </div>
        </div>
      )}

      {/* Hero Stopwatch Card (matching admin_control.png) */}
      <section className={`rounded-3xl p-7 shadow-2xs ${cardClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <div className={`text-xs font-medium ${subText}`}>นักวิ่งในคิว</div>
            <div className="mt-1 flex flex-wrap items-baseline gap-2.5">
              <span className="text-xl font-bold tracking-tight">
                {runningRunner
                  ? `${runningRunner.bib_no ? `#${runningRunner.bib_no} ` : ""}${runningRunner.display_name}`
                  : "ยังไม่มีนักวิ่งในคิว"}
              </span>
              {runningRunner && (runningRunner.gender || runningRunner.age_group) && (
                <span className={`text-sm ${subText}`}>
                  · {[runningRunner.gender, runningRunner.age_group].filter(Boolean).join(" ")}
                </span>
              )}
              {onDeckRunner && (
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                    dark ? "bg-amber-500/20 text-amber-300" : "bg-amber-50 text-amber-800"
                  }`}
                >
                  ถัดไป: {onDeckRunner.display_name}
                </span>
              )}
            </div>
          </div>

          {/* Two compact dropdown pills matching TOR */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={session.mode}
              onChange={(e) =>
                void onUpdateSession({ mode: e.target.value as "event" | "training_loop" })
              }
              className={`rounded-xl px-3 py-1.5 text-xs font-medium outline-none ${pillBg}`}
            >
              <option value="event">โหมดแข่ง (จบแล้วออกคิว)</option>
              <option value="training_loop">ซ้อมวนรอบ (วนต่อท้าย)</option>
            </select>

            <select
              value={
                hw.connected
                  ? `${hw.settings.active[0]},${hw.settings.active[1]}`
                  : session.gate_mode === "cross_gate"
                  ? `${session.start_gate},${session.finish_gate}`
                  : "0,0"
              }
              disabled={!hw.connected || timingMode}
              onChange={(e) => {
                const [s, f] = e.target.value.split(",").map(Number);
                onSendCommand(`!${s},${f},${hw.settings.active.slice(2).join(",")}\n`);
                void onUpdateSession({
                  gate_mode: s === f ? "single_gate" : "cross_gate",
                  start_gate: s,
                  finish_gate: f,
                });
              }}
              className={`rounded-xl px-3 py-1.5 text-xs font-medium outline-none disabled:opacity-60 ${pillBg}`}
            >
              <option value="1,2">G1 → G2</option>
              <option value="2,1">G2 → G1</option>
              <option value="1,3">G1 → G2 → G3 (3 เกต)</option>
              <option value="0,0">เกตเดียว</option>
            </select>
          </div>
        </div>

        <div className="mt-6 flex flex-wrap items-end justify-between gap-6">
          <div>
            <div className="font-mono text-6xl font-light tracking-tight tabular-nums sm:text-7xl">
              {formatStopwatchMs(clockMs)}
            </div>
            <p className={`mt-2 text-sm ${subText}`}>{statusSubtitle}</p>
            {midGate !== null && hw.connected && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 text-xs">
                {(() => {
                  const startG = hw.settings.active[0];
                  const finishG = hw.settings.active[1];
                  const isRunning = hw.settings.pairSinceMs !== null;
                  const s1 = isRunning
                    ? hw.settings.pairSplit1Ms
                    : hw.settings.pairLastSplit1Ms;
                  const s2 = isRunning
                    ? null
                    : hw.settings.pairLastSplit2Ms;
                  return (
                    <>
                      <span
                        className={`rounded-full px-2.5 py-1 font-mono font-medium tabular-nums ${
                          s1 !== null
                            ? dark
                              ? "bg-amber-500/20 text-amber-300"
                              : "bg-amber-50 text-amber-800"
                            : pillBg
                        }`}
                      >
                        Split 1 (G{startG}→G{midGate}): {s1 !== null ? formatClockMs(s1) : "—"}
                      </span>
                      <span
                        className={`rounded-full px-2.5 py-1 font-mono font-medium tabular-nums ${
                          s2 !== null
                            ? dark
                              ? "bg-emerald-500/20 text-emerald-300"
                              : "bg-emerald-50 text-emerald-800"
                            : pillBg
                        }`}
                      >
                        Split 2 (G{midGate}→G{finishG}): {s2 !== null ? formatClockMs(s2) : "—"}
                      </span>
                    </>
                  );
                })()}
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={() => {
                if (hw.connected && timingMode) {
                  onSendCommand("i");
                } else if (hw.connected) {
                  onSendCommand("u");
                } else if (runningEntry) {
                  void onQueueAction("advance");
                }
              }}
              className={`rounded-full px-5 py-2.5 text-sm font-semibold transition ${pillBg} hover:opacity-80`}
            >
              {timingMode ? "หยุด / รีเซ็ต" : "รีเซ็ต"}
            </button>

            <button
              type="button"
              disabled={!masterOnline}
              onClick={() => {
                if (!timingMode) onSendCommand("t");
                else if (runningEntry) void onQueueAction("advance");
              }}
              className={`min-h-[44px] rounded-full px-6 py-2.5 text-[15px] font-semibold text-white shadow-xs transition disabled:opacity-45 ${
                timingMode
                  ? "bg-[#248a3d] hover:bg-[#1e7433]"
                  : "bg-[#248a3d] hover:bg-[#1e7433]"
              }`}
            >
              {timingMode ? "กำลังจับเวลา · เลื่อนคิว" : "พร้อมจับเวลา"}
            </button>
          </div>
        </div>

        {/* Simulator Strip when Simulator is active */}
        {hw.simulated && simulator && (
          <div
            className={`mt-5 flex flex-wrap items-center gap-2 border-t pt-4 ${
              dark ? "border-white/10" : "border-[var(--separator)]"
            }`}
          >
            <span className={`mr-1 text-xs font-medium ${subText}`}>จำลองตัดแสง:</span>
            {pairMode ? (
              <>
                <button
                  type="button"
                  disabled={!timingMode}
                  onClick={() => simulator.triggerCrossGateStart()}
                  className="rounded-full bg-[var(--accent-fill)] px-3.5 py-1.5 text-xs font-semibold text-white disabled:opacity-40"
                >
                  ตัด G{hw.settings.active[0]} (ออกตัว)
                </button>
                {midGate !== null && (
                  <button
                    type="button"
                    disabled={
                      !timingMode ||
                      hw.settings.pairSinceMs === null ||
                      hw.settings.pairSplit1Ms !== null
                    }
                    onClick={() => simulator.triggerCrossGateSplit(midGate)}
                    className="rounded-full bg-[#ff9f0a] px-3.5 py-1.5 text-xs font-semibold text-black disabled:opacity-40"
                  >
                    ตัด G{midGate} (Split กลาง)
                  </button>
                )}
                <button
                  type="button"
                  disabled={!timingMode}
                  onClick={() => simulator.triggerCrossGateFinish()}
                  className="rounded-full bg-[#34c759] px-3.5 py-1.5 text-xs font-semibold text-black disabled:opacity-40"
                >
                  ตัด G{hw.settings.active[1]} (เข้าเส้นชัย)
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!timingMode}
                onClick={() => simulator.triggerSingleGatePass(hw.settings.active[0] || 1)}
                className="rounded-full bg-[#34c759] px-3.5 py-1.5 text-xs font-semibold text-black disabled:opacity-40"
              >
                ตัดแสงเกต
              </button>
            )}
            <button
              type="button"
              disabled={!timingMode}
              onClick={() => simulator.triggerAbortedRun()}
              className={`rounded-full px-3 py-1.5 text-xs font-medium disabled:opacity-40 ${pillBg}`}
            >
              จำลองยกเลิก (X,0)
            </button>
          </div>
        )}
      </section>

      {/* Unassigned Runs Alert (only if needed) */}
      {unassignedRuns.length > 0 && (
        <section
          className={`rounded-2xl border p-4 ${
            dark
              ? "border-[#ff9f0a]/40 bg-[#ff9f0a]/12"
              : "border-[#ff9500]/35 bg-[#ff9500]/8"
          }`}
        >
          <div
            className={`mb-2 flex items-center justify-between text-xs font-semibold ${
              dark ? "text-[#ff9f0a]" : "text-[#9a5700]"
            }`}
          >
            <span>มีเวลาที่ยังไม่ได้ผูกชื่อนักวิ่ง ({unassignedRuns.length} รอบ)</span>
            <span>แตะ “ผูกชื่อ” เพื่อมอบเวลาให้เจ้าของ</span>
          </div>
          <div className="flex flex-wrap gap-2">
            {unassignedRuns.map((run) => (
              <div
                key={run.id}
                className={`flex items-center gap-3 rounded-xl border px-3 py-2 ${cardClass}`}
              >
                <span className="font-mono text-sm font-bold tabular-nums">
                  {(Number(run.duration_ms) / 1000).toFixed(2)} วิ
                </span>
                <button
                  type="button"
                  onClick={() => setAssigningRun(run)}
                  className="min-h-[32px] rounded-full bg-[var(--accent-fill)] px-3 py-1 text-[12px] font-semibold text-white hover:bg-[var(--accent-fill-hover)]"
                >
                  ผูกชื่อ
                </button>
                <button
                  type="button"
                  onClick={() => void onVoidRun(run.id, true, false)}
                  className={`min-h-[32px] rounded-full px-2.5 py-1 text-[12px] font-medium ${pillBg}`}
                >
                  Void
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm("ลบสถิติที่เซนเซอร์พลาดรอบนี้ถาวรหรือไม่?")) {
                      void onDeleteRun(run.id);
                    }
                  }}
                  aria-label="ลบสถิตินี้"
                  className="inline-flex min-h-[32px] items-center gap-1 rounded-full bg-[#d70015]/12 px-2.5 py-1 text-[12px] font-semibold text-[#d70015] dark:bg-[#ff453a]/20 dark:text-[#ff6961]"
                >
                  <Trash2 className="h-3.5 w-3.5" /> ลบ
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {/* Clean Runner Roster List (matching admin_control.png) */}
      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 className="text-base font-semibold">รายชื่อนักวิ่งในสนาม ({runners.length})</h2>
          <div className="flex items-center gap-3">
            {runners.length > 5 && (
              <div className="relative">
                <Search className={`absolute left-2.5 top-2 h-3.5 w-3.5 ${subText}`} />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="ค้นหาชื่อ / Bib"
                  className={`rounded-full border py-1.5 pl-8 pr-3 text-xs outline-none ${cardClass}`}
                />
              </div>
            )}
            <span className={`hidden text-xs sm:inline ${subText}`}>
              แตะ &quot;QR มือถือ&quot; เพื่อให้นักวิ่งเปิดดูผลส่วนตัว
            </span>
          </div>
        </div>

        <div className="space-y-2.5">
          {filteredRunners.map((r, idx) => {
            const qInfo = entryByRunner.get(r.id);
            const pr = prByRunner.get(r.id);
            const avatarColor = AVATAR_COLORS[idx % AVATAR_COLORS.length];
            const initial = r.display_name.trim().charAt(0) || "?";

            return (
              <div
                key={r.id}
                className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl px-4 py-3.5 shadow-2xs transition ${cardClass}`}
              >
                <div className="flex items-center gap-3.5">
                  <div
                    className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white ${avatarColor}`}
                  >
                    {initial}
                  </div>
                  <div>
                    <div className="flex items-center gap-2 font-semibold">
                      <span>{r.display_name}</span>
                      {r.bib_no && (
                        <span
                          className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] font-medium ${pillBg}`}
                        >
                          #{r.bib_no}
                        </span>
                      )}
                    </div>
                    <div className={`text-xs tabular-nums ${subText}`}>
                      {[
                        [r.gender, r.age_group].filter(Boolean).join(" · "),
                        pr
                          ? `PR ${session.distance_m} ม.: ${(Number(pr.duration_ms) / 1000).toFixed(2)} วิ`
                          : "ยังไม่มีสถิติ",
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  {qInfo?.entry.status === "running" ? (
                    <button
                      type="button"
                      onClick={() => void onQueueAction("advance")}
                      title="คลิกเพื่อจบรอบและเลื่อนคิวถัดไป"
                      className="min-h-[34px] rounded-full bg-[var(--accent-fill)] px-4 py-1.5 text-[12px] font-semibold text-white transition hover:bg-[var(--accent-fill-hover)]"
                    >
                      อยู่ในคิว
                    </button>
                  ) : qInfo?.entry.status === "on_deck" ? (
                    <button
                      type="button"
                      onClick={() => void onQueueAction("promote_running", qInfo.entry.id)}
                      title="คลิกเพื่อส่งขึ้นวิ่งเลย"
                      className="min-h-[34px] rounded-full bg-[#c93400] px-4 py-1.5 text-[12px] font-semibold text-white transition hover:opacity-90"
                    >
                      ถัดไป
                    </button>
                  ) : qInfo?.entry.status === "waiting" ? (
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => void onQueueAction("promote_running", qInfo.entry.id)}
                        title="คลิกเพื่อดึงขึ้นวิ่ง"
                        className="min-h-[34px] rounded-full bg-[var(--accent)]/14 px-3.5 py-1.5 text-[12px] font-semibold text-[var(--accent-text)] transition hover:opacity-85"
                      >
                        รอคิว #{qInfo.waitingIndex}
                      </button>
                      <button
                        type="button"
                        onClick={() => void onQueueAction("remove", qInfo.entry.id)}
                        title="นำออกจากคิว"
                        className={`rounded-full p-1.5 ${subText} hover:bg-black/5`}
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={() => void onEnqueueRunner(r.id, "waiting")}
                      className={`rounded-full px-4 py-1.5 text-xs font-medium transition hover:opacity-80 ${pillBg}`}
                    >
                      เลือกเข้าคิว
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={async () => {
                      if (!tokenMap[r.id]) await onLoadTokens();
                      setQrRunner(r);
                    }}
                    className={`inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium transition hover:opacity-80 ${pillBg}`}
                  >
                    <QrCode className="h-3.5 w-3.5" /> QR มือถือ
                  </button>
                </div>
              </div>
            );
          })}

          {filteredRunners.length === 0 && (
            <div className={`rounded-2xl p-10 text-center text-sm ${cardClass} ${subText}`}>
              ยังไม่มีรายชื่อนักวิ่ง — กด <b>+ เพิ่มนักวิ่งใหม่</b> ที่มุมซ้ายล่าง หรือให้นักวิ่งสแกน QR เข้ามาได้เลย
            </div>
          )}
        </div>
      </section>

      {/* Runner QR Modal */}
      {qrRunner && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className={`w-full max-w-sm rounded-3xl p-6 text-center shadow-2xl ${cardClass}`}>
            <h3 className="text-lg font-bold">{qrRunner.display_name}</h3>
            <p className={`mt-1 text-xs ${subText}`}>
              สแกนเพื่อเปิดหน้าติดตามเวลาส่วนตัวบนมือถือ
            </p>
            {publicOrigin.isLan && publicOrigin.lanIp && (
              <p className="mt-1 text-[11px] font-medium text-[var(--accent-text)]">
                LAN IP: {publicOrigin.lanIp} (ต่อ Wi-Fi เดียวกัน)
              </p>
            )}
            {tokenMap[qrRunner.id] ? (
              <div className="mt-4 flex flex-col items-center gap-3">
                <QrCodeBox value={`${origin}/r/${tokenMap[qrRunner.id]}`} size={200} />
                <code className={`max-w-full truncate rounded-lg px-2.5 py-1 text-[11px] ${pillBg}`}>
                  {`${origin}/r/${tokenMap[qrRunner.id]}`}
                </code>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      navigator.clipboard?.writeText(`${origin}/r/${tokenMap[qrRunner.id]}`)
                    }
                    className={`rounded-full px-4 py-1.5 text-xs font-semibold ${pillBg}`}
                  >
                    คัดลอกลิงก์
                  </button>
                  <a
                    href={`/r/${tokenMap[qrRunner.id]}`}
                    target="_blank"
                    rel="noreferrer"
                    className="rounded-full bg-[var(--accent-fill)] px-4 py-1.5 text-xs font-semibold text-white"
                  >
                    เปิดหน้ามือถือ
                  </a>
                </div>
              </div>
            ) : (
              <p className={`py-6 text-sm ${subText}`}>กำลังโหลด...</p>
            )}
            <button
              type="button"
              onClick={() => setQrRunner(null)}
              className={`mt-5 w-full rounded-full py-2.5 text-sm font-semibold ${pillBg}`}
            >
              ปิด
            </button>
          </div>
        </div>
      )}

      {/* Assign Run Modal */}
      {assigningRun && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className={`w-full max-w-md rounded-3xl p-6 shadow-2xl ${cardClass}`}>
            <h3 className="text-base font-bold">
              เลือกเจ้าของเวลา {(Number(assigningRun.duration_ms) / 1000).toFixed(2)} วิ
            </h3>
            <div className="mt-3 max-h-64 space-y-1.5 overflow-y-auto">
              {runners.map((r) => (
                <button
                  key={r.id}
                  type="button"
                  onClick={async () => {
                    await onAssignRun(assigningRun.id, r.id);
                    setAssigningRun(null);
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium ${pillBg} hover:bg-[var(--accent-fill)] hover:text-white`}
                >
                  <span>{r.display_name}</span>
                  <span className="text-xs opacity-75">เลือก</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setAssigningRun(null)}
              className={`mt-4 w-full rounded-full py-2 text-sm font-semibold ${pillBg}`}
            >
              ปิด
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
