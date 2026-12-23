"use client";

import { useMemo, useState } from "react";
import { ArrowRightLeft, Ban, Undo2, Sparkles, Trash2 } from "lucide-react";
import type { RunRecord, Runner } from "@/lib/types";
import { formatPace, formatSpeed, formatStopwatchMs } from "@/lib/format";

interface HistoryViewProps {
  runners: Runner[];
  runs: RunRecord[];
  dark: boolean;
  onVoidRun: (runId: string, makeVoid: boolean) => Promise<void>;
  onDeleteRun: (runId: string) => Promise<void>;
  onAssignRun: (runId: string, runnerId: string) => Promise<void>;
}

export function HistoryView({
  runners,
  runs,
  dark,
  onVoidRun,
  onDeleteRun,
  onAssignRun,
}: HistoryViewProps) {
  const [assigningRun, setAssigningRun] = useState<RunRecord | null>(null);
  const [deletingRun, setDeletingRun] = useState<RunRecord | null>(null);
  const [busyDelete, setBusyDelete] = useState(false);

  const runnerMap = useMemo(() => {
    const m = new Map<string, Runner>();
    for (const r of runners) m.set(r.id, r);
    return m;
  }, [runners]);

  const cardClass = "bg-[var(--bg-cell)] border border-[var(--separator)] text-[var(--label)]";
  const subText = "text-[var(--label-2)]";
  const pillBg = "bg-[var(--fill-2)] text-[var(--label)]";

  return (
    <section className={`rounded-[22px] p-6 shadow-2xs ${cardClass}`}>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-[17px] font-semibold">ประวัติการวิ่งทุกรอบ ({runs.length})</h2>
          <p className={`mt-0.5 text-[13px] ${subText}`}>
            เปลี่ยนเจ้าของเวลา, ยกเลิกชั่วคราว (Void) หรือลบสถิติที่เซนเซอร์พลาดได้ถาวร
          </p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-[15px]">
          <thead>
            <tr className={`border-b border-[var(--separator)] text-[12px] ${subText}`}>
              <th className="py-2.5 pr-3 font-semibold">เวลา</th>
              <th className="py-2.5 pr-3 font-semibold">นักวิ่ง</th>
              <th className="py-2.5 pr-3 font-semibold">ระยะ</th>
              <th className="py-2.5 pr-3 font-semibold">ความเร็ว / Pace</th>
              <th className="py-2.5 pr-3 font-semibold">บันทึกเมื่อ</th>
              <th className="py-2.5 text-right font-semibold">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => {
              const owner = run.runner_id ? runnerMap.get(run.runner_id) : undefined;
              return (
                <tr
                  key={run.id}
                  className={`border-b border-[var(--separator)] last:border-b-0 ${
                    run.status === "void" ? "opacity-60" : ""
                  }`}
                >
                  <td className="py-3 pr-3 font-mono text-[16px] font-bold tabular-nums">
                    <span className={run.status === "void" ? "line-through" : ""}>
                      {formatStopwatchMs(Number(run.duration_ms))}
                    </span>
                    {run.is_pr && run.status === "valid" && (
                      <span className="ml-2 inline-flex items-center gap-0.5 rounded-full bg-amber-500/15 px-2 py-0.5 text-[11px] font-bold text-amber-800 dark:text-amber-300">
                        <Sparkles className="h-3 w-3" /> PR
                      </span>
                    )}
                    {run.status === "void" && (
                      <span className="ml-2 rounded-full bg-red-500/15 px-2 py-0.5 text-[11px] font-bold text-[var(--accent-red)]">
                        VOID
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-3 font-semibold">
                    {owner
                      ? `${owner.bib_no ? `#${owner.bib_no} ` : ""}${owner.display_name}`
                      : "— ยังไม่ระบุชื่อ —"}
                  </td>
                  <td className={`py-3 pr-3 text-[13px] tabular-nums ${subText}`}>
                    {run.distance_m} ม.
                  </td>
                  <td className={`py-3 pr-3 text-[13px] tabular-nums ${subText}`}>
                    {formatPace(run.pace_sec_per_km)} · {formatSpeed(run.avg_speed_ms)}
                  </td>
                  <td className={`py-3 pr-3 text-[13px] tabular-nums ${subText}`}>
                    {new Date(run.recorded_at).toLocaleTimeString("th-TH")}
                  </td>
                  <td className="py-3 text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAssigningRun(run)}
                        className={`inline-flex min-h-[32px] items-center gap-1 rounded-full px-3 py-1 text-[12px] font-semibold transition hover:opacity-80 ${pillBg}`}
                      >
                        <ArrowRightLeft className="h-3.5 w-3.5" /> เปลี่ยนคน
                      </button>
                      {run.status === "valid" ? (
                        <button
                          type="button"
                          onClick={() => void onVoidRun(run.id, true)}
                          className={`inline-flex min-h-[32px] items-center gap-1 rounded-full px-3 py-1 text-[12px] font-semibold transition hover:opacity-85 ${
                            dark
                              ? "bg-amber-500/18 text-amber-300"
                              : "bg-amber-500/14 text-[#9a5700]"
                          }`}
                        >
                          <Ban className="h-3.5 w-3.5" /> Void
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void onVoidRun(run.id, false)}
                          className={`inline-flex min-h-[32px] items-center gap-1 rounded-full px-3 py-1 text-[12px] font-semibold transition hover:opacity-85 ${
                            dark
                              ? "bg-[#30d158]/20 text-[#30d158]"
                              : "bg-[#248a3d]/12 text-[#248a3d]"
                          }`}
                        >
                          <Undo2 className="h-3.5 w-3.5" /> คืนค่า
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setDeletingRun(run)}
                        aria-label="ลบสถิตินี้"
                        title="ลบสถิติที่ผิด/เซนเซอร์พลาดถาวร"
                        className={`inline-flex min-h-[32px] items-center gap-1 rounded-full px-3 py-1 text-[12px] font-semibold transition hover:opacity-85 ${
                          dark
                            ? "bg-[#ff453a]/20 text-[#ff6961]"
                            : "bg-[#d70015]/10 text-[#d70015]"
                        }`}
                      >
                        <Trash2 className="h-3.5 w-3.5" /> ลบ
                      </button>
                    </div>
                  </td>
                </tr>
              );
            })}
            {runs.length === 0 && (
              <tr>
                <td colSpan={6} className={`py-10 text-center text-[15px] ${subText}`}>
                  ยังไม่มีประวัติการวิ่ง
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {/* Assign Runner Modal */}
      {assigningRun && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className={`w-full max-w-md rounded-[22px] p-6 shadow-2xl ${cardClass}`}>
            <h3 className="text-[17px] font-bold">
              เลือกเจ้าของเวลา {formatStopwatchMs(Number(assigningRun.duration_ms))}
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
                  className={`flex min-h-[44px] w-full items-center justify-between rounded-[12px] px-3.5 py-2.5 text-left text-[15px] font-medium transition ${pillBg} hover:bg-[var(--accent-fill)] hover:text-white`}
                >
                  <span>{r.display_name}</span>
                  <span className="text-[12px] opacity-80">เลือก</span>
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setAssigningRun(null)}
              className={`mt-4 min-h-[44px] w-full rounded-full py-2 text-[15px] font-semibold ${pillBg}`}
            >
              ปิด
            </button>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal (HIG alerts.md: destructive irreversible action) */}
      {deletingRun && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className={`w-full max-w-sm rounded-[22px] p-6 shadow-2xl ${cardClass}`}>
            <h3 className="text-[17px] font-bold">ลบสถิติรอบนี้ถาวร?</h3>
            <p className={`mt-2 text-[14px] leading-relaxed ${subText}`}>
              เวลา{" "}
              <span className="font-mono font-semibold text-[var(--label)] tabular-nums">
                {formatStopwatchMs(Number(deletingRun.duration_ms))}
              </span>{" "}
              จะถูกลบออกจากฐานข้อมูลและไม่สามารถกู้คืนได้ ระบบจะคำนวณ PR ใหม่ให้อัตโนมัติ
            </p>
            <div className="mt-5 grid grid-cols-2 gap-2.5">
              <button
                type="button"
                disabled={busyDelete}
                onClick={() => setDeletingRun(null)}
                className={`min-h-[44px] rounded-full text-[15px] font-semibold ${pillBg}`}
              >
                ยกเลิก
              </button>
              <button
                type="button"
                disabled={busyDelete}
                onClick={async () => {
                  setBusyDelete(true);
                  try {
                    await onDeleteRun(deletingRun.id);
                    setDeletingRun(null);
                  } finally {
                    setBusyDelete(false);
                  }
                }}
                className="min-h-[44px] rounded-full bg-[#d70015] text-[15px] font-semibold text-white transition hover:opacity-90 disabled:opacity-50"
              >
                {busyDelete ? "กำลังลบ..." : "ลบถาวร"}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
