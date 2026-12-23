"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import type { QueueEntry, RunRecord, Runner, Session } from "@/lib/types";
import {
  courseName,
  formatClockMs,
  formatPace,
  formatSpeed,
  formatStopwatchMs,
  getMiddleGate,
} from "@/lib/format";
import { QrCodeBox } from "@/components/QrCodeBox";
import { usePublicOrigin } from "@/lib/publicOrigin";
import { Check, Maximize2, Minimize2 } from "lucide-react";

export default function TracksideBoardPage() {
  const params = useParams<{ code: string }>();
  const code = (params?.code ?? "").toUpperCase();

  const [session, setSession] = useState<Session | null>(null);
  const [runners, setRunners] = useState<Runner[]>([]);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [nowMs, setNowMs] = useState(Date.now());
  const [isFullscreen, setIsFullscreen] = useState(false);
  const publicOrigin = usePublicOrigin();

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onFsChange);
    return () => document.removeEventListener("fullscreenchange", onFsChange);
  }, []);

  async function toggleFullscreen() {
    try {
      if (document.fullscreenElement) {
        await document.exitFullscreen();
      } else {
        await document.documentElement.requestFullscreen();
      }
    } catch {}
  }

  const loadSnapshot = useCallback(async (sessionId: string) => {
    const sb = getSupabase();
    const [rRes, qRes, runsRes] = await Promise.all([
      sb.from("tg_runners").select("*").eq("session_id", sessionId),
      sb
        .from("tg_queue_entries")
        .select("*")
        .eq("session_id", sessionId)
        .order("position", { ascending: true }),
      sb
        .from("tg_runs")
        .select("*")
        .eq("session_id", sessionId)
        .eq("status", "valid")
        .order("recorded_at", { ascending: false })
        .limit(100),
    ]);
    if (rRes.data) setRunners(rRes.data as Runner[]);
    if (qRes.data) setQueue(qRes.data as QueueEntry[]);
    if (runsRes.data) setRuns(runsRes.data as RunRecord[]);
  }, []);

  useEffect(() => {
    async function init() {
      const { data } = await getSupabase()
        .from("tg_sessions")
        .select("*")
        .ilike("code", code)
        .maybeSingle();
      if (data) {
        const s = data as Session;
        setSession(s);
        await loadSnapshot(s.id);
      }
    }
    if (code) void init();
  }, [code, loadSnapshot]);

  useEffect(() => {
    if (!session) return;
    const sessionId = session.id;
    const sb = getSupabase();
    const ch = sb
      .channel(`board-live-${sessionId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "tg_sessions", filter: `id=eq.${sessionId}` },
        (payload) => {
          const next = payload.new as Partial<Session> | null | undefined;
          if (next && typeof next.id === "string" && next.id.length > 0) {
            setSession((prev) => (prev && prev.id === next.id ? { ...prev, ...next } : prev));
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tg_runners", filter: `session_id=eq.${sessionId}` },
        () => void loadSnapshot(sessionId)
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tg_queue_entries", filter: `session_id=eq.${sessionId}` },
        () => void loadSnapshot(sessionId)
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tg_runs", filter: `session_id=eq.${sessionId}` },
        () => void loadSnapshot(sessionId)
      )
      .subscribe();

    return () => {
      sb.removeChannel(ch);
    };
  }, [session?.id, loadSnapshot]);

  useEffect(() => {
    if (!session?.live_state?.pair_running_since_iso) return;
    const timer = setInterval(() => setNowMs(Date.now()), 50);
    return () => clearInterval(timer);
  }, [session?.live_state?.pair_running_since_iso]);

  const runnerMap = useMemo(() => {
    const m = new Map<string, Runner>();
    for (const r of runners) m.set(r.id, r);
    return m;
  }, [runners]);

  const runningEntry = queue.find((q) => q.status === "running");
  const onDeckEntry = queue.find((q) => q.status === "on_deck");
  const waitingEntries = queue.filter((q) => q.status === "waiting").slice(0, 4);

  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black text-sm text-[#8e8e93]">
        กำลังโหลดจอสนาม {code}...
      </div>
    );
  }

  const runningIso = session.live_state?.pair_running_since_iso;
  const isRunning = Boolean(runningIso);
  const latestRun = !isRunning ? runs[0] ?? null : null;
  const displayMs = runningIso
    ? Math.max(0, nowMs - new Date(runningIso).getTime())
    : latestRun
    ? Number(latestRun.duration_ms)
    : session.live_state?.pair_last_ms ?? 0;

  const masterOnline = Boolean(session.live_state?.master_online);
  const hasLiveCourse =
    masterOnline &&
    session.live_state?.course_start_gate !== undefined &&
    session.live_state?.course_finish_gate !== undefined;
  const startGate = hasLiveCourse
    ? session.live_state.course_start_gate ?? 0
    : session.gate_mode === "cross_gate"
    ? session.start_gate
    : 0;
  const finishGate = hasLiveCourse
    ? session.live_state.course_finish_gate ?? 0
    : session.gate_mode === "cross_gate"
    ? session.finish_gate
    : 0;
  const midGate = hasLiveCourse
    ? session.live_state?.course_mid_gate ?? getMiddleGate(startGate, finishGate)
    : getMiddleGate(startGate, finishGate);
  const isThreeGate = midGate !== null;
  const isTwoGate =
    !isThreeGate && startGate !== 0 && finishGate !== 0 && startGate !== finishGate;
  const isSingleGate = !isThreeGate && !isTwoGate;

  const liveSplit1 = session.live_state?.pair_split1_ms ?? null;
  const lastSplit1 = session.live_state?.pair_last_split1_ms ?? null;
  const lastSplit2 = session.live_state?.pair_last_split2_ms ?? null;

  let split1Display: number | null = null;
  let split2Display: number | null = null;
  let stage: "ready" | "to_mid" | "to_finish" | "finished" = "ready";

  if (isRunning) {
    split1Display = liveSplit1 !== null ? liveSplit1 : displayMs;
    split2Display = liveSplit1 !== null ? Math.max(0, displayMs - liveSplit1) : null;
    stage = isThreeGate ? (liveSplit1 !== null ? "to_finish" : "to_mid") : "to_finish";
  } else {
    split1Display = lastSplit1;
    split2Display = lastSplit2;
    stage = displayMs > 0 ? "finished" : "ready";
  }

  const gateOnlineMask = session.live_state?.gate_online_mask ?? 0;
  const isGateOnline = (gid: number) =>
    masterOnline && Boolean(gateOnlineMask & (1 << gid));
  const midOffline = Boolean(masterOnline && midGate !== null && !isGateOnline(midGate));
  const joinUrl = `${publicOrigin.origin}/join/${session.code}`;

  const g1Done = stage === "to_mid" || stage === "to_finish" || stage === "finished";
  const g2Done =
    stage === "to_finish" || (stage === "finished" && split1Display !== null);
  const g2Active = stage === "to_mid";
  const g3Done = stage === "finished";
  const g3Active = stage === "to_finish";

  const activeGateIds = isThreeGate
    ? [startGate, midGate, finishGate]
    : isTwoGate
    ? [startGate, finishGate]
    : [startGate || 1];

  const courseLabel = isThreeGate
    ? `G${startGate} → G${midGate} → G${finishGate}`
    : isTwoGate
    ? `G${startGate} → G${finishGate}`
    : courseName(startGate, finishGate);

  return (
    <div className="min-h-screen bg-black p-6 text-white lg:p-10">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <div className="flex flex-wrap items-center gap-2 text-sm font-semibold text-[#0a84ff]">
              <span>
                {session.code} · {session.distance_m} เมตร
              </span>
              <span className="rounded-full bg-[#0a84ff]/15 px-2.5 py-0.5 text-xs font-bold text-[#64d2ff]">
                {courseLabel}
              </span>
            </div>
            <h1 className="text-3xl font-bold tracking-tight">{session.title}</h1>
          </div>
          <div className="flex items-center gap-3 text-sm">
            <span
              className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 font-semibold ${
                session.live_state?.master_online
                  ? "bg-[#30d158]/15 text-[#30d158]"
                  : "bg-[#1c1c1e] text-[#8e8e93]"
              }`}
            >
              <span
                className={`h-2.5 w-2.5 rounded-full ${
                  session.live_state?.master_online ? "bg-[#30d158]" : "bg-[#636366]"
                }`}
              />
              {session.live_state?.timing_mode ? "LIVE TIMING" : "STANDBY"}
            </span>
            <button
              type="button"
              onClick={() => void toggleFullscreen()}
              className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-[#1c1c1e] px-3.5 py-1.5 text-xs font-semibold text-neutral-200 transition hover:bg-[#2c2c2e]"
            >
              {isFullscreen ? (
                <>
                  <Minimize2 className="h-3.5 w-3.5" /> ย่อจอ
                </>
              ) : (
                <>
                  <Maximize2 className="h-3.5 w-3.5" /> เต็มจอ
                </>
              )}
            </button>
          </div>
        </header>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Giant Clock & Current Runner */}
          <section className="flex flex-col justify-between rounded-3xl border border-white/10 bg-[#1c1c1e] p-8 lg:col-span-7">
            <div>
              {isThreeGate ? (
                <div className="mb-8 rounded-2xl border border-white/10 bg-black/40 p-5">
                  <div className="flex items-center justify-between gap-2">
                    {/* Start Gate */}
                    <div className="flex flex-col items-center">
                      <div
                        className={`flex h-12 w-12 items-center justify-center rounded-full border-2 font-mono text-sm font-bold transition ${
                          g1Done
                            ? "border-[#30d158] bg-[#30d158] text-black"
                            : "border-white/25 bg-[#2c2c2e] text-white"
                        }`}
                      >
                        {g1Done ? <Check className="h-5 w-5 stroke-[3]" /> : `G${startGate}`}
                      </div>
                      <div className="mt-1.5 text-[11px] font-bold tracking-wide text-[#8e8e93]">
                        G{startGate} START
                      </div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-white">
                        {g1Done ? "00.000" : "—"}
                      </div>
                    </div>

                    {/* Bar 1 -> 2 */}
                    <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-white/10">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          g2Done
                            ? "w-full bg-[#30d158]"
                            : g2Active
                            ? "w-2/3 animate-pulse bg-[#ff9f0a]"
                            : "w-0"
                        }`}
                      />
                    </div>

                    {/* Middle Gate */}
                    <div className="flex flex-col items-center">
                      <div
                        className={`flex h-12 w-12 items-center justify-center rounded-full border-2 font-mono text-sm font-bold transition ${
                          g2Done
                            ? "border-[#ff9f0a] bg-[#ff9f0a] text-black"
                            : g2Active
                            ? "animate-pulse border-[#ff9f0a] bg-[#ff9f0a]/20 text-[#ff9f0a]"
                            : "border-white/25 bg-[#2c2c2e] text-neutral-300"
                        }`}
                      >
                        {g2Done ? <Check className="h-5 w-5 stroke-[3]" /> : `G${midGate}`}
                      </div>
                      <div className="mt-1.5 flex items-center gap-1 text-[11px] font-bold tracking-wide text-[#ff9f0a]">
                        <span>G{midGate} SPLIT</span>
                        {midOffline && (
                          <span className="rounded bg-red-500/20 px-1 py-0.5 text-[9px] text-red-400">
                            OFF
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-white">
                        {split1Display !== null ? formatClockMs(split1Display) : "—"}
                      </div>
                    </div>

                    {/* Bar 2 -> 3 */}
                    <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-white/10">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          g3Done
                            ? "w-full bg-[#30d158]"
                            : g3Active
                            ? "w-2/3 animate-pulse bg-[#30d158]"
                            : "w-0"
                        }`}
                      />
                    </div>

                    {/* Finish Gate */}
                    <div className="flex flex-col items-center">
                      <div
                        className={`flex h-12 w-12 items-center justify-center rounded-full border-2 font-mono text-sm font-bold transition ${
                          g3Done
                            ? "border-[#30d158] bg-[#30d158] text-black shadow-[0_0_20px_rgba(48,209,88,0.45)]"
                            : g3Active
                            ? "animate-pulse border-[#30d158] bg-[#30d158]/20 text-[#30d158]"
                            : "border-white/25 bg-[#2c2c2e] text-neutral-300"
                        }`}
                      >
                        {g3Done ? <Check className="h-5 w-5 stroke-[3]" /> : `G${finishGate}`}
                      </div>
                      <div className="mt-1.5 text-[11px] font-bold tracking-wide text-[#30d158]">
                        G{finishGate} FINISH
                      </div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-white">
                        {displayMs > 0 ? formatClockMs(displayMs) : "—"}
                      </div>
                    </div>
                  </div>
                </div>
              ) : isTwoGate ? (
                <div className="mb-8 rounded-2xl border border-white/10 bg-black/40 p-5">
                  <div className="flex items-center justify-between gap-4">
                    <div className="flex flex-col items-center">
                      <div
                        className={`flex h-12 w-12 items-center justify-center rounded-full border-2 font-mono text-sm font-bold transition ${
                          g1Done
                            ? "border-[#30d158] bg-[#30d158] text-black"
                            : "border-white/25 bg-[#2c2c2e] text-white"
                        }`}
                      >
                        {g1Done ? <Check className="h-5 w-5 stroke-[3]" /> : `G${startGate}`}
                      </div>
                      <div className="mt-1.5 text-[11px] font-bold tracking-wide text-[#8e8e93]">
                        G{startGate} START
                      </div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-white">
                        {g1Done ? "00.000" : "—"}
                      </div>
                    </div>

                    <div className="relative h-2 flex-1 overflow-hidden rounded-full bg-white/10">
                      <div
                        className={`h-full rounded-full transition-all duration-300 ${
                          g3Done
                            ? "w-full bg-[#30d158]"
                            : g3Active
                            ? "w-2/3 animate-pulse bg-[#30d158]"
                            : "w-0"
                        }`}
                      />
                    </div>

                    <div className="flex flex-col items-center">
                      <div
                        className={`flex h-12 w-12 items-center justify-center rounded-full border-2 font-mono text-sm font-bold transition ${
                          g3Done
                            ? "border-[#30d158] bg-[#30d158] text-black shadow-[0_0_20px_rgba(48,209,88,0.45)]"
                            : g3Active
                            ? "animate-pulse border-[#30d158] bg-[#30d158]/20 text-[#30d158]"
                            : "border-white/25 bg-[#2c2c2e] text-neutral-300"
                        }`}
                      >
                        {g3Done ? <Check className="h-5 w-5 stroke-[3]" /> : `G${finishGate}`}
                      </div>
                      <div className="mt-1.5 text-[11px] font-bold tracking-wide text-[#30d158]">
                        G{finishGate} FINISH
                      </div>
                      <div className="font-mono text-xs font-semibold tabular-nums text-white">
                        {displayMs > 0 ? formatClockMs(displayMs) : "—"}
                      </div>
                    </div>
                  </div>
                </div>
              ) : (
                <div className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/40 px-4 py-1.5 text-xs font-semibold text-[#64d2ff]">
                  <span>{courseLabel}</span>
                  <span className="text-[#8e8e93]">· ผ่านเกตเดิม 2 ครั้ง (เริ่ม–จบ)</span>
                </div>
              )}

              <div className="text-xs font-semibold uppercase tracking-widest text-[#8e8e93]">
                {runningIso ? "กำลังจับเวลา" : "เวลาล่าสุด"}
              </div>
              <div
                className={`mt-2 font-mono text-7xl font-extralight tracking-tight tabular-nums sm:text-8xl ${
                  runningIso ? "text-[#30d158]" : "text-white"
                }`}
              >
                {formatStopwatchMs(displayMs)}
              </div>
            </div>

            <div className="mt-8 grid gap-4 border-t border-white/10 pt-6 sm:grid-cols-2">
              <div className="rounded-2xl border border-[#0a84ff]/35 bg-[#0a84ff]/12 p-4">
                <div className="text-xs font-bold text-[#0a84ff]">NOW RUNNING</div>
                <div className="mt-1 text-2xl font-bold text-white">
                  {runningEntry
                    ? runnerMap.get(runningEntry.runner_id)?.display_name ?? "—"
                    : "ว่าง"}
                </div>
              </div>
              <div className="rounded-2xl bg-[#2c2c2e] p-4">
                <div className="text-xs font-bold text-[#ff9f0a]">ON DECK (ถัดไป)</div>
                <div className="mt-1 text-2xl font-bold text-white">
                  {onDeckEntry
                    ? runnerMap.get(onDeckEntry.runner_id)?.display_name ?? "—"
                    : "ว่าง"}
                </div>
              </div>
            </div>

            {waitingEntries.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-[#8e8e93]">
                <span className="font-semibold text-white">คิวถัดไป:</span>
                {waitingEntries.map((q, idx) => (
                  <span key={q.id} className="rounded-full bg-[#2c2c2e] px-3 py-1 text-white">
                    {idx + 1}. {runnerMap.get(q.runner_id)?.display_name ?? "—"}
                  </span>
                ))}
              </div>
            )}
          </section>

          {/* Gate Sections + QR Join */}
          <section className="flex flex-col justify-between gap-6 lg:col-span-5">
            <div className="rounded-3xl border border-white/10 bg-[#1c1c1e] p-6">
              <div className="mb-4 flex items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-bold tracking-tight text-white">
                    GATE SECTIONS
                  </h2>
                  <p className="text-xs text-[#8e8e93]">ช่วงเวลาแต่ละเกตตามการตั้งค่า</p>
                </div>
                <span className="rounded-full bg-[#0a84ff]/15 px-2.5 py-1 font-mono text-xs font-bold text-[#64d2ff]">
                  {courseLabel}
                </span>
              </div>

              <div className="space-y-3">
                {isThreeGate && (
                  <>
                    {/* Section 1: G1 -> G2 */}
                    <div
                      className={`flex items-center justify-between rounded-2xl border px-4 py-4 transition ${
                        g2Active
                          ? "border-[#ff9f0a]/60 bg-[#ff9f0a]/14 shadow-[0_0_24px_rgba(255,159,10,0.18)]"
                          : "border-white/10 bg-[#2c2c2e]"
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold tracking-wide text-[#ff9f0a]">
                          SECTION 1 · G{startGate} → G{midGate}
                        </div>
                        <div className="mt-0.5 text-xs text-[#8e8e93]">
                          {g2Active
                            ? `กำลังวิ่งไปเกต ${midGate}`
                            : split1Display !== null
                            ? `ผ่านเกต ${midGate} (~Hybrid)`
                            : `รอผ่านเกต ${midGate}`}
                        </div>
                      </div>
                      <div className="font-mono text-3xl font-bold tabular-nums text-white">
                        {split1Display !== null ? formatClockMs(split1Display) : "—"}
                      </div>
                    </div>

                    {/* Section 2: G2 -> G3 */}
                    <div
                      className={`flex items-center justify-between rounded-2xl border px-4 py-4 transition ${
                        g3Active
                          ? "border-[#64d2ff]/60 bg-[#64d2ff]/14 shadow-[0_0_24px_rgba(100,210,255,0.18)]"
                          : "border-white/10 bg-[#2c2c2e]"
                      }`}
                    >
                      <div>
                        <div className="text-xs font-bold tracking-wide text-[#64d2ff]">
                          SECTION 2 · G{midGate} → G{finishGate}
                        </div>
                        <div className="mt-0.5 text-xs text-[#8e8e93]">
                          {g3Active
                            ? `กำลังเข้าเส้นชัยเกต ${finishGate}`
                            : split2Display !== null
                            ? "ช่วงปลาย"
                            : `รอผ่านเกต ${midGate}`}
                        </div>
                      </div>
                      <div className="font-mono text-3xl font-bold tabular-nums text-white">
                        {split2Display !== null ? formatClockMs(split2Display) : "—"}
                      </div>
                    </div>

                    {/* Total: G1 -> G3 */}
                    <div
                      className={`rounded-2xl border px-4 py-4 transition ${
                        g3Done
                          ? "border-[#30d158]/50 bg-[#30d158]/12"
                          : "border-white/10 bg-[#2c2c2e]"
                      }`}
                    >
                      <div className="flex items-center justify-between">
                        <div>
                          <div className="text-xs font-bold tracking-wide text-[#30d158]">
                            TOTAL · G{startGate} → G{finishGate}
                          </div>
                          <div className="mt-0.5 text-xs text-[#8e8e93]">
                            {isRunning ? "กำลังจับเวลารวม" : "เวลารวม (µs)"}
                          </div>
                        </div>
                        <div className="font-mono text-3xl font-bold tabular-nums text-[#30d158]">
                          {displayMs > 0 ? formatStopwatchMs(displayMs) : "—"}
                        </div>
                      </div>
                      {latestRun && (
                        <div className="mt-2.5 flex flex-wrap gap-3 border-t border-white/10 pt-2 text-xs text-[#bf5af2]">
                          <span>{formatPace(latestRun.pace_sec_per_km)}</span>
                          <span className="text-[#8e8e93]">·</span>
                          <span className="text-[#64d2ff]">
                            {formatSpeed(latestRun.avg_speed_ms)}
                          </span>
                        </div>
                      )}
                    </div>
                  </>
                )}

                {isTwoGate && (
                  <div
                    className={`rounded-2xl border px-5 py-5 transition ${
                      g3Active || g3Done
                        ? "border-[#30d158]/50 bg-[#30d158]/12"
                        : "border-white/10 bg-[#2c2c2e]"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold tracking-wide text-[#30d158]">
                          SECTION 1 · G{startGate} → G{finishGate}
                        </div>
                        <div className="mt-0.5 text-xs text-[#8e8e93]">
                          {g3Active
                            ? `กำลังวิ่งไป G${finishGate}`
                            : "เวลารวม (µs)"}
                        </div>
                      </div>
                      <div className="font-mono text-3xl font-bold tabular-nums text-white">
                        {displayMs > 0 ? formatStopwatchMs(displayMs) : "—"}
                      </div>
                    </div>
                    {latestRun && (
                      <div className="mt-3 flex flex-wrap gap-3 border-t border-white/10 pt-2.5 text-xs">
                        <span className="font-medium text-[#bf5af2]">
                          {formatPace(latestRun.pace_sec_per_km)}
                        </span>
                        <span className="text-[#8e8e93]">·</span>
                        <span className="font-medium text-[#64d2ff]">
                          {formatSpeed(latestRun.avg_speed_ms)}
                        </span>
                      </div>
                    )}
                  </div>
                )}

                {isSingleGate && (
                  <div className="rounded-2xl border border-white/10 bg-[#2c2c2e] px-5 py-5">
                    <div className="flex items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold tracking-wide text-[#64d2ff]">
                          SINGLE GATE · {startGate ? `G${startGate} → G${startGate}` : "แยกแต่ละเกต"}
                        </div>
                        <div className="mt-0.5 text-xs text-[#8e8e93]">
                          ผ่านเกตเดิม 2 ครั้ง (เริ่ม–จบ)
                        </div>
                      </div>
                      <div className="font-mono text-3xl font-bold tabular-nums text-white">
                        {displayMs > 0 ? formatStopwatchMs(displayMs) : "—"}
                      </div>
                    </div>
                    {latestRun && (
                      <div className="mt-3 flex flex-wrap gap-3 border-t border-white/10 pt-2.5 text-xs">
                        <span className="font-medium text-[#bf5af2]">
                          {formatPace(latestRun.pace_sec_per_km)}
                        </span>
                        <span className="text-[#8e8e93]">·</span>
                        <span className="font-medium text-[#64d2ff]">
                          {formatSpeed(latestRun.avg_speed_ms)}
                        </span>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Active Gates Status Row */}
              <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-white/10 pt-4">
                <span className="text-[11px] font-semibold uppercase tracking-wide text-[#8e8e93]">
                  สถานะเกต:
                </span>
                {activeGateIds.map((gid) => {
                  const online = isGateOnline(gid);
                  return (
                    <span
                      key={gid}
                      className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 font-mono text-xs font-semibold ${
                        online
                          ? "bg-[#30d158]/15 text-[#30d158]"
                          : "bg-[#2c2c2e] text-[#8e8e93]"
                      }`}
                    >
                      <span
                        className={`h-2 w-2 rounded-full ${
                          online ? "bg-[#30d158]" : "bg-[#636366]"
                        }`}
                      />
                      G{gid} {online ? "ON" : "OFF"}
                    </span>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-4 rounded-3xl bg-white p-5 text-[#1d1d1f]">
              <div>
                <div className="text-xs font-bold text-[var(--accent-text)]">SCAN TO JOIN & TRACK</div>
                <div className="mt-1 text-lg font-bold">สแกนเข้าคิว & ดูผลบนมือถือ</div>
                <div className="mt-1 font-mono text-sm font-semibold text-[var(--label-2)]">
                  รหัสงาน: {session.code}
                </div>
              </div>
              <QrCodeBox value={joinUrl} size={132} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
