"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import type { QueueEntry, RunRecord, Runner, Session } from "@/lib/types";
import { formatPace, formatStopwatchMs } from "@/lib/format";
import { QrCodeBox } from "@/components/QrCodeBox";
import { usePublicOrigin } from "@/lib/publicOrigin";

export default function TracksideBoardPage() {
  const params = useParams<{ code: string }>();
  const code = (params?.code ?? "").toUpperCase();

  const [session, setSession] = useState<Session | null>(null);
  const [runners, setRunners] = useState<Runner[]>([]);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [nowMs, setNowMs] = useState(Date.now());
  const publicOrigin = usePublicOrigin();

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

  const top5 = useMemo(() => {
    const best = new Map<string, RunRecord>();
    for (const r of runs) {
      if (!r.runner_id || r.duration_us <= 0) continue;
      const prev = best.get(r.runner_id);
      if (!prev || r.duration_us < prev.duration_us) best.set(r.runner_id, r);
    }
    return Array.from(best.values())
      .sort((a, b) => a.duration_us - b.duration_us)
      .slice(0, 5);
  }, [runs]);

  if (!session) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-black text-sm text-[#8e8e93]">
        กำลังโหลดจอสนาม {code}...
      </div>
    );
  }

  const runningIso = session.live_state?.pair_running_since_iso;
  const displayMs = runningIso
    ? Math.max(0, nowMs - new Date(runningIso).getTime())
    : runs[0]
    ? Number(runs[0].duration_ms)
    : session.live_state?.pair_last_ms ?? 0;

  const joinUrl = `${publicOrigin.origin}/join/${session.code}`;

  return (
    <div className="min-h-screen bg-black p-6 text-white lg:p-10">
      <div className="mx-auto max-w-7xl space-y-6">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
          <div>
            <div className="text-sm font-semibold text-[#0a84ff]">
              {session.code} · {session.distance_m} เมตร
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
          </div>
        </header>

        <div className="grid gap-6 lg:grid-cols-12">
          {/* Giant Clock & Current Runner */}
          <section className="flex flex-col justify-between rounded-3xl border border-white/10 bg-[#1c1c1e] p-8 lg:col-span-7">
            <div>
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

          {/* Top 5 + QR Join */}
          <section className="flex flex-col justify-between gap-6 lg:col-span-5">
            <div className="rounded-3xl border border-white/10 bg-[#1c1c1e] p-6">
              <h2 className="mb-4 text-base font-bold tracking-tight text-[#ff9f0a]">
                TOP 5 FASTEST
              </h2>
              <div className="space-y-2.5">
                {top5.map((r, idx) => {
                  const owner = r.runner_id ? runnerMap.get(r.runner_id) : undefined;
                  return (
                    <div
                      key={r.id}
                      className="flex items-center justify-between rounded-2xl bg-[#2c2c2e] px-4 py-3"
                    >
                      <div className="flex items-center gap-3">
                        <span
                          className={`font-mono text-base font-bold ${
                            idx === 0 ? "text-[#ff453a]" : "text-[#8e8e93]"
                          }`}
                        >
                          #{idx + 1}
                        </span>
                        <div>
                          <div className="font-semibold text-white">
                            {owner?.bib_no ? `#${owner.bib_no} ` : ""}
                            {owner?.display_name ?? "ไม่ระบุ"}
                          </div>
                          <div className="text-xs font-medium text-[#bf5af2]">
                            {formatPace(r.pace_sec_per_km)}
                          </div>
                        </div>
                      </div>
                      <div
                        className={`font-mono text-xl font-bold tabular-nums ${
                          idx === 0 ? "text-[#30d158]" : "text-white"
                        }`}
                      >
                        {formatStopwatchMs(Number(r.duration_ms))}
                      </div>
                    </div>
                  );
                })}
                {top5.length === 0 && (
                  <p className="py-6 text-center text-sm text-[#8e8e93]">ยังไม่มีสถิติ</p>
                )}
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
