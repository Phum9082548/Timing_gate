"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import type { Session } from "@/lib/types";
import { ArrowRight, Tv } from "lucide-react";

export default function BoardIndexPage() {
  const router = useRouter();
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

  return (
    <main className="mx-auto max-w-md px-5 py-12">
      <h1 className="flex items-center gap-2 text-2xl font-bold tracking-tight text-[#1d1d1f]">
        <Tv className="h-6 w-6 text-[var(--accent-text)]" /> เลือกสนามสำหรับจอ Display Board
      </h1>
      <div className="mt-6 space-y-2.5">
        {sessions.map((s) => (
          <button
            key={s.id}
            type="button"
            onClick={() => router.push(`/board/${s.code}`)}
            className="flex w-full items-center justify-between rounded-2xl border border-[var(--separator)] bg-white p-4 text-left shadow-2xs transition hover:border-[#007aff]"
          >
            <div>
              <div className="font-semibold text-[#1d1d1f]">{s.title}</div>
              <div className="text-xs text-[var(--label-2)]">
                {s.code} · {s.distance_m} ม.
              </div>
            </div>
            <ArrowRight className="h-4 w-4 text-[var(--accent-text)]" />
          </button>
        ))}
        {sessions.length === 0 && (
          <p className="text-sm text-[var(--label-2)]">ยังไม่มี Session ที่เปิดอยู่</p>
        )}
      </div>
    </main>
  );
}
