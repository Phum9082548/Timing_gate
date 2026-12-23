"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import type { QueueEntry, RunRecord, Runner, Session } from "@/lib/types";
import { formatPace, formatStopwatchMs } from "@/lib/format";
import { Clock, Disc, ChevronRight, PersonStanding } from "lucide-react";

type MobileTab = "stopwatch" | "summary";

export default function RunnerTrackerPage() {
  const params = useParams<{ token: string }>();
  const token = params?.token ?? "";

  const [tab, setTab] = useState<MobileTab>("stopwatch");
  const [session, setSession] = useState<Session | null>(null);
  const [runner, setRunner] = useState<Runner | null>(null);
  const [allRunners, setAllRunners] = useState<Runner[]>([]);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [copied, setCopied] = useState(false);
  const [busyQueue, setBusyQueue] = useState(false);
  const [nowMs, setNowMs] = useState(Date.now());
  const touchStartX = useRef<number | null>(null);

  const loadSessionSnapshot = useCallback(async (sessionId: string) => {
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
        .order("recorded_at", { ascending: false }),
    ]);
    if (rRes.data) setAllRunners(rRes.data as Runner[]);
    if (qRes.data) setQueue(qRes.data as QueueEntry[]);
    if (runsRes.data) setRuns(runsRes.data as RunRecord[]);
  }, []);

  useEffect(() => {
    let active = true;
    async function init() {
      try {
        const sb = getSupabase();
        const { data, error: err } = await sb.rpc("tg_runner_get_by_token", {
          p_token: token,
        });
        if (!active) return;
        if (err) throw err;
        if (!data) {
          setError("ลิงก์นักวิ่งไม่ถูกต้อง หรือหมดอายุ");
          setLoading(false);
          return;
        }
        const payload = data as { session: Session; runner: Runner };
        setSession(payload.session);
        setRunner(payload.runner);
        localStorage.setItem(`tg.token.${payload.session.code}`, token);
        await loadSessionSnapshot(payload.session.id);
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ");
      } finally {
        if (active) setLoading(false);
      }
    }
    if (token) void init();
    return () => {
      active = false;
    };
  }, [token, loadSessionSnapshot]);

  useEffect(() => {
    if (!session) return;
    const sessionId = session.id;
    const sb = getSupabase();
    const ch = sb
      .channel(`runner-live-${sessionId}`)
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
        { event: "*", schema: "public", table: "tg_queue_entries", filter: `session_id=eq.${sessionId}` },
        () => void loadSessionSnapshot(sessionId)
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tg_runs", filter: `session_id=eq.${sessionId}` },
        () => void loadSessionSnapshot(sessionId)
      )
      .subscribe();

    return () => {
      sb.removeChannel(ch);
    };
  }, [session?.id, loadSessionSnapshot]);

  useEffect(() => {
    if (!session?.live_state?.pair_running_since_iso) return;
    const timer = setInterval(() => setNowMs(Date.now()), 50);
    return () => clearInterval(timer);
  }, [session?.live_state?.pair_running_since_iso]);

  const runnerMap = useMemo(() => {
    const m = new Map<string, Runner>();
    for (const r of allRunners) m.set(r.id, r);
    return m;
  }, [allRunners]);

  const myRuns = useMemo(() => {
    if (!runner) return [];
    return runs.filter((r) => r.runner_id === runner.id);
  }, [runs, runner]);

  const latestRun = myRuns[0] ?? null;

  const { fastestId, slowestId, bestRun, avgPaceSec, totalDistanceM } = useMemo(() => {
    if (!myRuns.length) {
      return {
        fastestId: null,
        slowestId: null,
        bestRun: null,
        avgPaceSec: null,
        totalDistanceM: 0,
      };
    }
    let fast = myRuns[0];
    let slow = myRuns[0];
    let totalSec = 0;
    let totalDist = 0;
    for (const r of myRuns) {
      if (r.duration_us < fast.duration_us) fast = r;
      if (r.duration_us > slow.duration_us) slow = r;
      totalSec += r.duration_us / 1_000_000;
      totalDist += Number(r.distance_m);
    }
    const pace = totalDist > 0 ? totalSec * (1000 / totalDist) : null;
    return {
      fastestId: fast.id,
      slowestId: myRuns.length >= 2 && slow.id !== fast.id ? slow.id : null,
      bestRun: fast,
      avgPaceSec: pace,
      totalDistanceM: totalDist,
    };
  }, [myRuns]);

  const prsByDist = useMemo(() => {
    const map = new Map<number, number>();
    for (const r of myRuns) {
      const d = Number(r.distance_m);
      const cur = map.get(d);
      if (cur === undefined || r.duration_us < cur) map.set(d, r.duration_us);
    }
    return map;
  }, [myRuns]);

  const myRank = useMemo(() => {
    if (!runner || !bestRun) return null;
    const bestByRunner = new Map<string, number>();
    for (const r of runs) {
      if (!r.runner_id || r.duration_us <= 0) continue;
      const cur = bestByRunner.get(r.runner_id);
      if (cur === undefined || r.duration_us < cur) bestByRunner.set(r.runner_id, r.duration_us);
    }
    const sorted = Array.from(bestByRunner.entries()).sort((a, b) => a[1] - b[1]);
    const idx = sorted.findIndex(([id]) => id === runner.id);
    return idx >= 0 ? { rank: idx + 1, total: sorted.length } : null;
  }, [runs, runner, bestRun]);

  const runningEntry = queue.find((q) => q.status === "running") ?? null;
  const onDeckEntry = queue.find((q) => q.status === "on_deck") ?? null;
  const waitingEntries = queue
    .filter((q) => q.status === "waiting")
    .sort((a, b) => a.position - b.position);

  const myQueueEntry =
    queue.find(
      (q) =>
        runner &&
        q.runner_id === runner.id &&
        (q.status === "running" || q.status === "on_deck" || q.status === "waiting")
    ) ?? null;

  let aheadCount = 0;
  if (myQueueEntry) {
    if (myQueueEntry.status === "on_deck") {
      aheadCount = runningEntry ? 1 : 0;
    } else if (myQueueEntry.status === "waiting") {
      aheadCount =
        (runningEntry ? 1 : 0) +
        (onDeckEntry ? 1 : 0) +
        waitingEntries.findIndex((q) => q.id === myQueueEntry.id);
    }
  }

  const runningSinceIso = session?.live_state?.pair_running_since_iso;
  const liveClockMs =
    myQueueEntry?.status === "running" && runningSinceIso
      ? Math.max(0, nowMs - new Date(runningSinceIso).getTime())
      : latestRun
      ? Number(latestRun.duration_ms)
      : 0;

  async function handleSelfEnqueue() {
    if (!session) return;
    setBusyQueue(true);
    try {
      await getSupabase().rpc("tg_runner_self_enqueue", { p_token: token });
      await loadSessionSnapshot(session.id);
    } finally {
      setBusyQueue(false);
    }
  }

  async function handleLeaveQueue() {
    if (!session) return;
    setBusyQueue(true);
    try {
      await getSupabase().rpc("tg_runner_leave_queue", { p_token: token });
      await loadSessionSnapshot(session.id);
    } finally {
      setBusyQueue(false);
    }
  }

  function downloadShareCard() {
    if (!latestRun || !runner || !session) {
      navigator.clipboard?.writeText(window.location.href);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
      return;
    }
    const canvas = document.createElement("canvas");
    canvas.width = 900;
    canvas.height = 1100;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 900, 1100);
    ctx.fillStyle = "#a4ff00";
    ctx.font = "bold 28px sans-serif";
    ctx.fillText(`TIMING GATE · ${session.code}`, 70, 100);

    ctx.fillStyle = "#ffffff";
    ctx.font = "bold 52px sans-serif";
    ctx.fillText(runner.display_name, 70, 175);

    ctx.fillStyle = "#8e8e93";
    ctx.font = "30px sans-serif";
    ctx.fillText(`${session.title} (${session.distance_m} ม.)`, 70, 225);

    ctx.fillStyle = "#ffffff";
    ctx.font = "200 144px monospace";
    ctx.fillText(formatStopwatchMs(Number(latestRun.duration_ms)), 70, 440);

    if (latestRun.is_pr) {
      ctx.fillStyle = "#ff9f0a";
      ctx.font = "bold 34px sans-serif";
      ctx.fillText("★ NEW PR", 70, 520);
    }

    ctx.fillStyle = "#e5e5ea";
    ctx.font = "34px sans-serif";
    ctx.fillText(`Avg Pace: ${formatPace(latestRun.pace_sec_per_km)}`, 70, 650);
    if (myRank) ctx.fillText(`Rank: #${myRank.rank} of ${myRank.total}`, 70, 710);

    const a = document.createElement("a");
    a.href = canvas.toDataURL("image/png");
    a.download = `timing-gate-${session.code}-${runner.display_name}.png`;
    a.click();
  }

  if (loading) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black text-sm text-[#8e8e93]">
        กำลังโหลด...
      </div>
    );
  }

  if (error || !session || !runner) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black px-5 text-center text-sm font-semibold text-[#ff453a]">
        {error || "ไม่พบข้อมูลนักวิ่ง"}
      </div>
    );
  }

  const queueSubtitle = myQueueEntry
    ? myQueueEntry.status === "running"
      ? `${runner.display_name} · ${session.distance_m} ม. · พร้อมตัดแสง Gate ${
          session.gate_mode === "cross_gate" ? session.start_gate : 1
        }`
      : myQueueEntry.status === "on_deck"
      ? `${runner.display_name} · ${session.distance_m} ม. · ถัดไป เตรียมที่จุดสตาร์ท`
      : `${runner.display_name} · ${session.distance_m} ม. · อีก ${aheadCount} คิว (${
          runningEntry ? runnerMap.get(runningEntry.runner_id)?.display_name ?? "-" : "-"
        } กำลังวิ่ง)`
    : `${runner.display_name} · ${session.distance_m} ม. · ${
        myRuns.length ? `วิ่งแล้ว ${myRuns.length} รอบ` : "แตะเข้าคิวเพื่อเริ่มจับเวลา"
      }`;

  // Ring progress ratios for Apple Fitness card
  const lapsPct = Math.min(1, myRuns.length / 10);
  const pacePct = bestRun ? Math.min(1, Math.max(0.25, 1 - ((bestRun.pace_sec_per_km ?? 240) - 100) / 300)) : 0.08;
  const distPct = Math.min(1, totalDistanceM / 1000);
  const recentBars = [...myRuns].slice(0, 8).reverse();

  return (
    <div
      className="min-h-screen bg-black text-white"
      onTouchStart={(e) => {
        touchStartX.current = e.touches[0]?.clientX ?? null;
      }}
      onTouchEnd={(e) => {
        if (touchStartX.current === null) return;
        const dx = (e.changedTouches[0]?.clientX ?? 0) - touchStartX.current;
        touchStartX.current = null;
        if (dx < -60) setTab("summary");
        else if (dx > 60) setTab("stopwatch");
      }}
    >
      <main className="mx-auto max-w-md px-5 pb-32 pt-6">
        {tab === "stopwatch" ? (
          <div>
            <h1 className="text-center text-base font-semibold tracking-tight">นาฬิกาจับเวลา</h1>

            {/* Giant Ultralight Apple Stopwatch */}
            <div className="mt-10 text-center">
              <div className="font-mono text-[68px] font-extralight leading-none tracking-tight tabular-nums">
                {formatStopwatchMs(liveClockMs)}
              </div>
              <p className="mt-3 text-xs text-[#8e8e93]">{queueSubtitle}</p>
            </div>

            {/* Iconic 2 Circular iOS Buttons + Page Dots */}
            <div className="mt-10 flex items-center justify-between px-2">
              <button
                type="button"
                onClick={downloadShareCard}
                className="flex h-[74px] w-[74px] items-center justify-center rounded-full bg-[#2c2c2e] text-sm font-medium text-white ring-2 ring-[#2c2c2e] ring-offset-2 ring-offset-black transition active:scale-95"
              >
                {copied ? "คัดลอก" : myRuns.length ? "แชร์" : "ลิงก์"}
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  aria-label="หน้าจับเวลา"
                  onClick={() => setTab("stopwatch")}
                  className="h-2 w-2 rounded-full bg-white"
                />
                <button
                  type="button"
                  aria-label="หน้าสรุปผล"
                  onClick={() => setTab("summary")}
                  className="h-2 w-2 rounded-full bg-[#48484a]"
                />
              </div>

              {myQueueEntry?.status === "waiting" ? (
                <button
                  type="button"
                  disabled={busyQueue}
                  onClick={handleLeaveQueue}
                  className="flex h-[74px] w-[74px] items-center justify-center rounded-full bg-[#341212] text-sm font-medium text-[#ff453a] ring-2 ring-[#341212] ring-offset-2 ring-offset-black transition active:scale-95 disabled:opacity-50"
                >
                  ออกคิว
                </button>
              ) : myQueueEntry?.status === "running" ? (
                <div className="flex h-[74px] w-[74px] items-center justify-center rounded-full bg-[#0d3b1e] text-sm font-semibold text-[#30d158] ring-2 ring-[#30d158]/60 ring-offset-2 ring-offset-black">
                  พร้อมวิ่ง
                </div>
              ) : myQueueEntry?.status === "on_deck" ? (
                <div className="flex h-[74px] w-[74px] items-center justify-center rounded-full bg-[#3a2804] text-sm font-semibold text-[#ff9f0a] ring-2 ring-[#ff9f0a]/50 ring-offset-2 ring-offset-black">
                  ถัดไป
                </div>
              ) : (
                <button
                  type="button"
                  disabled={busyQueue || !session.allow_self_queue || session.status !== "active"}
                  onClick={handleSelfEnqueue}
                  className="flex h-[74px] w-[74px] items-center justify-center rounded-full bg-[#0a2f17] text-sm font-medium text-[#30d158] ring-2 ring-[#0a2f17] ring-offset-2 ring-offset-black transition active:scale-95 disabled:opacity-40"
                >
                  เข้าคิว
                </button>
              )}
            </div>

            {/* Clean Apple Lap List */}
            <div className="mt-8 border-t border-white/15">
              {myRuns.map((r, idx) => {
                const isFast = r.id === fastestId && myRuns.length >= 2;
                const isSlow = r.id === slowestId;
                const rowColor = isFast
                  ? "text-[#30d158]"
                  : isSlow
                  ? "text-[#ff453a]"
                  : "text-white";
                return (
                  <div
                    key={r.id}
                    className={`flex items-center justify-between border-b border-white/12 py-3.5 text-sm tabular-nums ${rowColor}`}
                  >
                    <span className="font-medium">รอบ {myRuns.length - idx}</span>
                    <span className={isFast || isSlow ? "" : "text-[#8e8e93]"}>
                      {formatPace(r.pace_sec_per_km).replace("/km", "/กม.")}
                    </span>
                    <span className="font-mono text-base font-medium">
                      {formatStopwatchMs(Number(r.duration_ms))}
                    </span>
                  </div>
                );
              })}

              {myRuns.length === 0 && (
                <p className="py-10 text-center text-xs text-[#8e8e93]">
                  ยังไม่มีรอบวิ่ง · เมื่อผ่านเกตจบ เวลาจะแสดงที่นี่ทันที
                </p>
              )}
            </div>
          </div>
        ) : (
          /* Tab 2: Apple Fitness Summary (matching runner_summary.png) */
          <div className="space-y-3.5">
            <h1 className="mb-4 text-center text-base font-semibold tracking-tight">สรุปผล</h1>

            {/* Activity Rings Card */}
            <section className="rounded-3xl bg-[#1c1c1e] p-5">
              <div className="mb-3 text-sm font-semibold">สรุปการวิ่ง</div>
              <div className="flex items-center gap-6">
                <svg viewBox="0 0 120 120" className="h-28 w-28 shrink-0 -rotate-90">
                  {/* Outer Ring: Laps */}
                  <circle cx="60" cy="60" r="50" fill="none" stroke="#360917" strokeWidth="11" />
                  <circle
                    cx="60"
                    cy="60"
                    r="50"
                    fill="none"
                    stroke="#fa114f"
                    strokeWidth="11"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 50}
                    strokeDashoffset={2 * Math.PI * 50 * (1 - Math.max(0.06, lapsPct))}
                  />
                  {/* Middle Ring: Best Pace */}
                  <circle cx="60" cy="60" r="36" fill="none" stroke="#223604" strokeWidth="11" />
                  <circle
                    cx="60"
                    cy="60"
                    r="36"
                    fill="none"
                    stroke="#a4ff00"
                    strokeWidth="11"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 36}
                    strokeDashoffset={2 * Math.PI * 36 * (1 - pacePct)}
                  />
                  {/* Inner Ring: Distance */}
                  <circle cx="60" cy="60" r="22" fill="none" stroke="#052f38" strokeWidth="11" />
                  <circle
                    cx="60"
                    cy="60"
                    r="22"
                    fill="none"
                    stroke="#00e5ff"
                    strokeWidth="11"
                    strokeLinecap="round"
                    strokeDasharray={2 * Math.PI * 22}
                    strokeDashoffset={2 * Math.PI * 22 * (1 - Math.max(0.08, distPct))}
                  />
                </svg>

                <div className="space-y-2.5 tabular-nums">
                  <div>
                    <div className="text-[12px] text-[#a1a1a6]">รอบวิ่ง</div>
                    <div className="text-xl font-bold leading-tight text-[#fa114f]">
                      {myRuns.length}/10 <span className="text-xs font-semibold">LAPS</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#a1a1a6]">เพซเร็วสุด</div>
                    <div className="text-xl font-bold leading-tight text-[#a4ff00]">
                      {bestRun ? formatPace(bestRun.pace_sec_per_km).replace(" /km", "") : "—"}
                      <span className="ml-1 text-xs font-semibold">/KM</span>
                    </div>
                  </div>
                  <div>
                    <div className="text-[12px] text-[#a1a1a6]">ระยะรวม</div>
                    <div className="text-xl font-bold leading-tight text-[#00e5ff]">
                      {totalDistanceM} <span className="text-xs font-semibold">M</span>
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* 2x2 Apple Fitness Grid */}
            <div className="grid grid-cols-2 gap-3">
              {/* Avg Pace */}
              <div className="rounded-3xl bg-[#1c1c1e] p-4">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>Avg Pace</span>
                  <ChevronRight className="h-3.5 w-3.5 text-[#a4ff00]" />
                </div>
                <div className="mt-1 text-[12px] text-[#a1a1a6]">วันนี้</div>
                <div className="mt-1 text-xl font-bold text-[#bf5af2] tabular-nums">
                  {avgPaceSec ? formatPace(avgPaceSec).replace(" /km", "") : "—"}
                  <span className="ml-1 text-xs">/KM</span>
                </div>
                <div className="mt-4 flex h-12 items-end gap-1.5">
                  {(recentBars.length ? recentBars : [null, null, null, null]).map((r, i) => {
                    const h = r
                      ? Math.max(25, Math.min(100, 115 - ((r.pace_sec_per_km ?? 180) - 100) / 3))
                      : 15;
                    return (
                      <div
                        key={r ? r.id : i}
                        className={`flex-1 rounded-full ${r ? "bg-[#bf5af2]" : "bg-[#2c2c2e]"}`}
                        style={{ height: `${h}%` }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Total Distance */}
              <div className="rounded-3xl bg-[#1c1c1e] p-4">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>ระยะสะสม</span>
                  <ChevronRight className="h-3.5 w-3.5 text-[#a4ff00]" />
                </div>
                <div className="mt-1 text-[12px] text-[#a1a1a6]">วันนี้</div>
                <div className="mt-1 text-xl font-bold text-[#32ade6] tabular-nums">
                  {totalDistanceM}
                  <span className="ml-1 text-xs">M</span>
                </div>
                <div className="mt-4 flex h-12 items-end gap-1.5">
                  {(recentBars.length ? recentBars : [null, null, null, null]).map((r, i) => {
                    const h = r ? Math.min(100, 35 + i * 12) : 15;
                    return (
                      <div
                        key={r ? r.id : i}
                        className={`flex-1 rounded-full ${r ? "bg-[#32ade6]" : "bg-[#2c2c2e]"}`}
                        style={{ height: `${h}%` }}
                      />
                    );
                  })}
                </div>
              </div>

              {/* Latest Run */}
              <div className="rounded-3xl bg-[#1c1c1e] p-4">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>รอบล่าสุด</span>
                  <ChevronRight className="h-3.5 w-3.5 text-[#a4ff00]" />
                </div>
                <div className="mt-3 flex h-9 w-9 items-center justify-center rounded-full bg-[#223604] text-[#a4ff00]">
                  <PersonStanding className="h-5 w-5" />
                </div>
                <div className="mt-2 text-xs text-[#e5e5ea]">
                  วิ่ง {latestRun ? latestRun.distance_m : session.distance_m} ม.
                </div>
                <div className="mt-0.5 text-xl font-bold text-[#a4ff00] tabular-nums">
                  {latestRun ? (Number(latestRun.duration_ms) / 1000).toFixed(2) : "—"}
                  <span className="ml-1 text-xs">SEC</span>
                </div>
                <div className="mt-1 text-[12px] text-[#a1a1a6]">
                  {latestRun
                    ? new Date(latestRun.recorded_at).toLocaleTimeString("th-TH", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })
                    : "รอผลรอบแรก"}
                </div>
              </div>

              {/* PRs */}
              <div className="rounded-3xl bg-[#1c1c1e] p-4">
                <div className="flex items-center justify-between text-xs font-semibold">
                  <span>สถิติ PR</span>
                  <ChevronRight className="h-3.5 w-3.5 text-[#a4ff00]" />
                </div>
                <div className="mt-3 space-y-2.5 text-xs tabular-nums">
                  {[100, 200, 400].map((d) => {
                    const bestUs = prsByDist.get(d);
                    return (
                      <div key={d} className="flex items-center justify-between">
                        <span className="text-[#8e8e93]">{d} ม.</span>
                        <span className="font-bold text-[#ff9f0a]">
                          {bestUs ? `${(bestUs / 1_000_000).toFixed(2)} วิ` : "—"}
                        </span>
                      </div>
                    );
                  })}
                  {myRank && (
                    <div className="flex items-center justify-between border-t border-white/10 pt-2">
                      <span className="text-[#8e8e93]">อันดับ</span>
                      <span className="font-bold text-white">
                        #{myRank.rank}/{myRank.total}
                      </span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={downloadShareCard}
              className="w-full rounded-2xl bg-[#1c1c1e] py-3 text-xs font-semibold text-[#a4ff00]"
            >
              {copied ? "คัดลอกลิงก์ส่วนตัวแล้ว" : "บันทึกรูปการ์ดสถิติไว้แชร์"}
            </button>
          </div>
        )}
      </main>

      {/* Floating Glass Pill Bottom Tab Bar (matching runner_stopwatch.png & runner_summary.png) */}
      <div className="fixed inset-x-0 bottom-5 z-40 flex justify-center px-5">
        <div className="grid w-full max-w-[270px] grid-cols-2 rounded-full border border-white/12 bg-[#1c1c1e]/90 p-1 shadow-2xl backdrop-blur-xl">
          <button
            type="button"
            onClick={() => setTab("stopwatch")}
            className={`flex flex-col items-center gap-0.5 rounded-full min-h-[44px] py-2 text-[12px] font-medium transition ${
              tab === "stopwatch" ? "bg-white/12 text-[#ff9f0a]" : "text-[#8e8e93]"
            }`}
          >
            <Clock className="h-4 w-4" />
            <span>จับเวลา</span>
          </button>
          <button
            type="button"
            onClick={() => setTab("summary")}
            className={`flex flex-col items-center gap-0.5 rounded-full min-h-[44px] py-2 text-[12px] font-medium transition ${
              tab === "summary" ? "bg-white/12 text-[#a4ff00]" : "text-[#8e8e93]"
            }`}
          >
            <Disc className="h-4 w-4" />
            <span>สรุปผล</span>
          </button>
        </div>
      </div>
    </div>
  );
}
