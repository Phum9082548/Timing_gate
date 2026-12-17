"use client";

import { useMemo, useState } from "react";
import { ArrowRightLeft, Ban, Undo2, Sparkles } from "lucide-react";
import type { RunRecord, Runner } from "@/lib/types";
import { formatPace, formatSpeed, formatStopwatchMs } from "@/lib/format";

interface HistoryViewProps {
  runners: Runner[];
  runs: RunRecord[];
  dark: boolean;
  onVoidRun: (runId: string, makeVoid: boolean) => Promise<void>;
  onAssignRun: (runId: string, runnerId: string) => Promise<void>;
}

export function HistoryView({
  runners,
  runs,
  dark,
  onVoidRun,
  onAssignRun,
}: HistoryViewProps) {
  const [assigningRun, setAssigningRun] = useState<RunRecord | null>(null);

  const runnerMap = useMemo(() => {
    const m = new Map<string, Runner>();
    for (const r of runners) m.set(r.id, r);
    return m;
  }, [runners]);

  const cardClass = dark
    ? "bg-[#1c1c1e] border border-white/10 text-white"
    : "bg-white border border-[#e5e5ea] text-[#1d1d1f]";
  const subText = dark ? "text-neutral-400" : "text-[#86868b]";
  const pillBg = dark ? "bg-white/10 text-neutral-200" : "bg-[#f2f2f7] text-[#1d1d1f]";

  return (
    <section className={`rounded-3xl p-6 shadow-2xs ${cardClass}`}>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="text-base font-semibold">ประวัติการวิ่งทุกรอบ ({runs.length})</h2>
          <p className={`text-xs ${subText}`}>กด &quot;เปลี่ยนคน&quot; หรือ &quot;Void&quot; ได้ตลอดเวลา</p>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left text-sm">
          <thead>
            <tr className={`border-b text-xs ${dark ? "border-white/10" : "border-[#e5e5ea]"} ${subText}`}>
              <th className="py-2.5 pr-3 font-medium">เวลา</th>
              <th className="py-2.5 pr-3 font-medium">นักวิ่ง</th>
              <th className="py-2.5 pr-3 font-medium">ระยะ</th>
              <th className="py-2.5 pr-3 font-medium">ความเร็ว / Pace</th>
              <th className="py-2.5 pr-3 font-medium">บันทึกเมื่อ</th>
              <th className="py-2.5 text-right font-medium">จัดการ</th>
            </tr>
          </thead>
          <tbody>
            {runs.map((run) => {
              const owner = run.runner_id ? runnerMap.get(run.runner_id) : undefined;
              return (
                <tr
                  key={run.id}
                  className={`border-b last:border-b-0 ${
                    dark ? "border-white/10" : "border-[#f2f2f7]"
                  } ${run.status === "void" ? "opacity-50" : ""}`}
                >
                  <td className="py-3 pr-3 font-mono text-base font-bold tabular-nums">
                    <span className={run.status === "void" ? "line-through" : ""}>
                      {formatStopwatchMs(Number(run.duration_ms))}
                    </span>
                    {run.is_pr && run.status === "valid" && (
                      <span className="ml-2 inline-flex items-center gap-0.5 rounded-full bg-amber-100 px-2 py-0.5 text-[10px] font-bold text-amber-900">
                        <Sparkles className="h-2.5 w-2.5" /> PR
                      </span>
                    )}
                    {run.status === "void" && (
                      <span className="ml-2 rounded-full bg-red-100 px-2 py-0.5 text-[10px] font-bold text-red-800">
                        VOID
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-3 font-semibold">
                    {owner
                      ? `${owner.bib_no ? `#${owner.bib_no} ` : ""}${owner.display_name}`
                      : "— ยังไม่ระบุชื่อ —"}
                  </td>
                  <td className={`py-3 pr-3 text-xs tabular-nums ${subText}`}>
                    {run.distance_m} ม.
                  </td>
                  <td className={`py-3 pr-3 text-xs tabular-nums ${subText}`}>
                    {formatPace(run.pace_sec_per_km)} · {formatSpeed(run.avg_speed_ms)}
                  </td>
                  <td className={`py-3 pr-3 text-xs tabular-nums ${subText}`}>
                    {new Date(run.recorded_at).toLocaleTimeString("th-TH")}
                  </td>
                  <td className="py-3 text-right">
                    <div className="inline-flex gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAssigningRun(run)}
                        className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${pillBg}`}
                      >
                        <ArrowRightLeft className="h-3 w-3" /> เปลี่ยนคน
                      </button>
                      {run.status === "valid" ? (
                        <button
                          type="button"
                          onClick={() => void onVoidRun(run.id, true)}
                          className="inline-flex items-center gap-1 rounded-full bg-[#ff3b30]/12 px-3 py-1 text-xs font-medium text-[#ff3b30]"
                        >
                          <Ban className="h-3 w-3" /> Void
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => void onVoidRun(run.id, false)}
                          className="inline-flex items-center gap-1 rounded-full bg-[#34c759]/15 px-3 py-1 text-xs font-medium text-[#248a3d]"
                        >
                          <Undo2 className="h-3 w-3" /> คืนค่า
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
            {runs.length === 0 && (
              <tr>
                <td colSpan={6} className={`py-10 text-center text-sm ${subText}`}>
                  ยังไม่มีประวัติการวิ่ง
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>

      {assigningRun && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div className={`w-full max-w-md rounded-3xl p-6 shadow-2xl ${cardClass}`}>
            <h3 className="text-base font-bold">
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
                  className={`flex w-full items-center justify-between rounded-xl px-3.5 py-2.5 text-left text-sm font-medium ${pillBg} hover:bg-[#007aff] hover:text-white`}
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
    </section>
  );
}
