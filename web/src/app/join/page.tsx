"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import type { Session } from "@/lib/types";
import { ArrowRight } from "lucide-react";

export default function JoinIndexPage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [sessions, setSessions] = useState<Session[]>([]);

  useEffect(() => {
    getSupabase()
      .from("tg_sessions")
      .select("*")
      .eq("status", "active")
      .order("created_at", { ascending: false })
      .limit(10)
      .then(({ data }) => {
        if (data) setSessions(data as Session[]);
      });
  }, []);

  function go(e: React.FormEvent) {
    e.preventDefault();
    const cleaned = code.trim().toUpperCase();
    if (cleaned) router.push(`/join/${cleaned}`);
  }

  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f]">เข้าร่วมสนามวิ่ง</h1>
      <p className="mt-1 text-sm text-[var(--label-2)]">กรอกรหัสงาน หรือแตะเลือกสนามด้านล่าง</p>

      <form onSubmit={go} className="mt-6 flex gap-2">
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          placeholder="รหัสงาน เช่น RUN100"
          className="flex-1 rounded-2xl border border-[var(--separator)] bg-white px-4 py-3 text-base uppercase outline-none"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1 rounded-2xl bg-[var(--accent-fill)] px-5 py-3 text-sm font-semibold text-white"
        >
          ไป <ArrowRight className="h-4 w-4" />
        </button>
      </form>

      {sessions.length > 0 && (
        <div className="mt-8 space-y-2.5">
          <div className="px-1 text-xs font-medium text-[var(--label-2)]">สนามที่เปิดอยู่ตอนนี้</div>
          {sessions.map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => router.push(`/join/${s.code}`)}
              className="flex w-full items-center justify-between rounded-2xl border border-[var(--separator)] bg-white p-4 text-left shadow-2xs transition hover:border-[#007aff]"
            >
              <div>
                <div className="font-semibold text-[#1d1d1f]">{s.title}</div>
                <div className="text-xs text-[var(--label-2)]">
                  รหัส {s.code} · {s.distance_m} ม.
                </div>
              </div>
              <ArrowRight className="h-4 w-4 text-[var(--accent-text)]" />
            </button>
          ))}
        </div>
      )}
    </main>
  );
}
