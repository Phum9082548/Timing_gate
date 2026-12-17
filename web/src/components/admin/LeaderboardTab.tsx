"use client";

import { useMemo, useState } from "react";
import type { RunRecord, Runner, Session } from "@/lib/types";
import { formatPace, formatStopwatchMs } from "@/lib/format";

interface LeaderboardTabProps {
  session: Session;
  runners: Runner[];
  runs: RunRecord[];
  dark: boolean;
}

const BAR_COLORS = ["bg-[#ff2d55]", "bg-[#248a3d]", "bg-[#007aff]", "bg-[#30b0c7]"];

export function LeaderboardTab({ session, runners, runs, dark }: LeaderboardTabProps) {
  const [genderFilter, setGenderFilter] = useState("ALL");
  const [ageFilter, setAgeFilter] = useState("ALL");

  const genders = useMemo(
    () => Array.from(new Set(runners.map((r) => r.gender).filter(Boolean) as string[])),
    [runners]
  );
  const ageGroups = useMemo(
    () => Array.from(new Set(runners.map((r) => r.age_group).filter(Boolean) as string[])),
    [runners]
  );

  const ranked = useMemo(() => {
    const runnerMap = new Map<string, Runner>();
    for (const r of runners) runnerMap.set(r.id, r);

    const bestByRunner = new Map<string, { best: RunRecord; count: number }>();
    for (const run of runs) {
      if (run.status !== "valid" || !run.runner_id || run.duration_us <= 0) continue;
      if (Number(run.distance_m) !== Number(session.distance_m)) continue;
      const existing = bestByRunner.get(run.runner_id);
      if (!existing) {
        bestByRunner.set(run.runner_id, { best: run, count: 1 });
      } else {
        existing.count += 1;
        if (run.duration_us < existing.best.duration_us) {
          existing.best = run;
        }
      }
    }

    return Array.from(bestByRunner.entries())
      .map(([runnerId, info]) => ({
        runner: runnerMap.get(runnerId),
        best: info.best,
        attempts: info.count,
      }))
      .filter((x) => {
        if (!x.runner) return false;
        if (genderFilter !== "ALL" && x.runner.gender !== genderFilter) return false;
        if (ageFilter !== "ALL" && x.runner.age_group !== ageFilter) return false;
        return true;
      })
      .sort((a, b) => a.best.duration_us - b.best.duration_us);
  }, [runners, runs, session.distance_m, genderFilter, ageFilter]);

  const leaderUs = ranked[0]?.best.duration_us ?? 1;
  const cardClass = dark
    ? "bg-[#1c1c1e] border border-white/10 text-white"
    : "bg-white border border-[#e5e5ea] text-[#1d1d1f]";
  const segWrap = dark ? "bg-[#2c2c2e]" : "bg-[#e5e5ea]/75";
  const subText = dark ? "text-neutral-400" : "text-[#86868b]";

  const segBtn = (active: boolean) =>
    `rounded-lg px-3 py-1 text-xs font-medium transition ${
      active
        ? dark
          ? "bg-[#48484a] text-white shadow-2xs"
          : "bg-white text-[#1d1d1f] shadow-2xs"
        : subText
    }`;

  return (
    <div className="space-y-5">
      {/* Segmented Filters matching admin_leaderboard.png */}
      <div className="flex flex-wrap items-center gap-3">
        <div className={`inline-flex rounded-xl p-1 ${segWrap}`}>
          <button
            type="button"
            onClick={() => setGenderFilter("ALL")}
            className={segBtn(genderFilter === "ALL")}
          >
            ทุกเพศ
          </button>
          {(genders.length > 0 ? genders : ["ชาย", "หญิง"]).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => setGenderFilter(g)}
              className={segBtn(genderFilter === g)}
            >
              {g}
            </button>
          ))}
        </div>

        {ageGroups.length > 0 && (
          <div className={`inline-flex flex-wrap rounded-xl p-1 ${segWrap}`}>
            <button
              type="button"
              onClick={() => setAgeFilter("ALL")}
              className={segBtn(ageFilter === "ALL")}
            >
              ทุกอายุ
            </button>
            {ageGroups.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => setAgeFilter(a)}
                className={segBtn(ageFilter === a)}
              >
                {a}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Leaderboard Card Table */}
      <section className={`rounded-3xl p-6 shadow-2xs ${cardClass}`}>
        <div className="overflow-x-auto">
          <table className="w-full border-collapse text-left text-sm">
            <thead>
              <tr
                className={`border-b text-xs ${
                  dark ? "border-white/10" : "border-[#e5e5ea]"
                } ${subText}`}
              >
                <th className="pb-3 pr-4 font-medium">อันดับ</th>
                <th className="pb-3 pr-4 font-medium">นักวิ่ง</th>
                <th className="pb-3 pr-4 font-medium">Best Time</th>
                <th className="pb-3 pr-4 font-medium">Best Pace</th>
                <th className="pb-3 pr-4 font-medium">ส่วนต่าง</th>
                <th className="pb-3 font-medium">ระดับความเร็ว</th>
              </tr>
            </thead>
            <tbody>
              {ranked.map((item, idx) => {
                const diffSec = (item.best.duration_us - leaderUs) / 1_000_000;
                const ratio = Math.max(20, Math.min(100, (leaderUs / item.best.duration_us) * 100));
                const barColor = BAR_COLORS[Math.min(idx, BAR_COLORS.length - 1)];

                return (
                  <tr
                    key={item.runner!.id}
                    className={`border-b last:border-b-0 ${
                      dark ? "border-white/10" : "border-[#f2f2f7]"
                    }`}
                  >
                    <td
                      className={`py-4 pr-4 font-mono text-sm font-bold ${
                        idx === 0 ? "text-[#ff3b30]" : subText
                      }`}
                    >
                      {idx + 1}
                    </td>
                    <td className="py-4 pr-4">
                      <span className="font-semibold">{item.runner?.display_name}</span>
                      {(item.runner?.gender || item.runner?.age_group) && (
                        <span className={`ml-1.5 text-xs ${subText}`}>
                          ({[item.runner?.gender, item.runner?.age_group].filter(Boolean).join(" · ")})
                        </span>
                      )}
                    </td>
                    <td className="py-4 pr-4 font-mono text-sm font-bold tabular-nums">
                      {formatStopwatchMs(Number(item.best.duration_ms))}
                    </td>
                    <td className="py-4 pr-4 text-sm font-medium text-[#af52de] tabular-nums">
                      {formatPace(item.best.pace_sec_per_km)}
                    </td>
                    <td className={`py-4 pr-4 text-xs tabular-nums ${subText}`}>
                      {idx === 0 ? "ผู้นำ" : `+${diffSec.toFixed(2)} วิ`}
                    </td>
                    <td className="py-4">
                      <div
                        className={`h-2.5 w-32 overflow-hidden rounded-full ${
                          dark ? "bg-white/10" : "bg-[#f2f2f7]"
                        }`}
                      >
                        <div
                          className={`h-full rounded-full ${barColor}`}
                          style={{ width: `${ratio}%` }}
                        />
                      </div>
                    </td>
                  </tr>
                );
              })}
              {ranked.length === 0 && (
                <tr>
                  <td colSpan={6} className={`py-12 text-center text-sm ${subText}`}>
                    ยังไม่มีผลการวิ่งที่ระยะ {session.distance_m} ม.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
