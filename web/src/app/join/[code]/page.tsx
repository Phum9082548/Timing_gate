"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import type { Runner, Session } from "@/lib/types";
import { ArrowRight, Search, UserPlus, Sparkles } from "lucide-react";

export default function JoinSessionPage() {
  const params = useParams<{ code: string }>();
  const router = useRouter();
  const code = (params?.code ?? "").toUpperCase();

  const [session, setSession] = useState<Session | null>(null);
  const [unclaimedRunners, setUnclaimedRunners] = useState<Runner[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [savedToken, setSavedToken] = useState<string | null>(null);

  const [mode, setMode] = useState<"register" | "claim">("register");
  const [name, setName] = useState("");
  const [bib, setBib] = useState("");
  const [gender, setGender] = useState("");
  const [ageGroup, setAgeGroup] = useState("");
  const [autoEnqueue, setAutoEnqueue] = useState(true);
  const [search, setSearch] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    const tok = localStorage.getItem(`tg.token.${code}`);
    if (tok) setSavedToken(tok);

    async function load() {
      try {
        const sb = getSupabase();
        const { data: sData, error: sErr } = await sb
          .from("tg_sessions")
          .select("*")
          .ilike("code", code)
          .maybeSingle();
        if (!active) return;
        if (sErr) throw sErr;
        if (!sData) {
          setError(`ไม่พบรหัสสนาม "${code}"`);
          setLoading(false);
          return;
        }
        const sess = sData as Session;
        setSession(sess);

        const { data: rData } = await sb
          .from("tg_runners")
          .select("*")
          .eq("session_id", sess.id)
          .is("claimed_at", null)
          .order("bib_no", { ascending: true });
        if (active && rData) {
          const list = rData as Runner[];
          setUnclaimedRunners(list);
          if (list.length > 0) setMode("claim");
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "โหลดข้อมูลไม่สำเร็จ");
      } finally {
        if (active) setLoading(false);
      }
    }
    if (code) void load();
    return () => {
      active = false;
    };
  }, [code]);

  const filteredUnclaimed = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return unclaimedRunners;
    return unclaimedRunners.filter(
      (r) =>
        r.display_name.toLowerCase().includes(q) ||
        (r.bib_no && r.bib_no.toLowerCase().includes(q))
    );
  }, [unclaimedRunners, search]);

  async function handleJoin(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim() || !session) return;
    setBusy(true);
    setError("");
    try {
      const { data, error: err } = await getSupabase().rpc("tg_runner_join_session", {
        p_code: session.code,
        p_display_name: name.trim(),
        p_bib_no: bib.trim() || null,
        p_gender: gender || null,
        p_age_group: ageGroup.trim() || null,
        p_auto_enqueue: autoEnqueue,
      });
      if (err) throw err;
      const token = (data as { share_token: string }).share_token;
      localStorage.setItem(`tg.token.${session.code}`, token);
      router.push(`/r/${token}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "ลงทะเบียนไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  async function handleClaim(runner: Runner) {
    if (!session) return;
    setBusy(true);
    setError("");
    try {
      const { data, error: err } = await getSupabase().rpc("tg_runner_claim_profile", {
        p_code: session.code,
        p_runner_id: runner.id,
        p_auto_enqueue: autoEnqueue,
      });
      if (err) throw err;
      const token = (data as { share_token: string }).share_token;
      localStorage.setItem(`tg.token.${session.code}`, token);
      router.push(`/r/${token}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "ไม่สามารถยืนยันรายชื่อนี้ได้");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto max-w-md px-5 py-20 text-center text-sm text-[var(--label-2)]">
        กำลังโหลดข้อมูลสนาม {code}...
      </main>
    );
  }

  if (!session) {
    return (
      <main className="mx-auto max-w-md px-5 py-20 text-center">
        <p className="font-semibold text-[#ff3b30]">{error || "ไม่พบสนาม"}</p>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md px-4 py-8">
      <div className="mb-5 rounded-3xl border border-[var(--separator)] bg-white p-6 shadow-2xs">
        <span className="rounded-full bg-[#007aff]/10 px-2.5 py-0.5 text-xs font-semibold text-[var(--accent-text)]">
          {session.code} · {session.distance_m} ม.
        </span>
        <h1 className="mt-2 text-xl font-bold text-[#1d1d1f]">{session.title}</h1>
        <p className="mt-1 text-xs text-[var(--label-2)]">
          ลงทะเบียนครั้งเดียว ดูคิวและผลเวลาของคุณได้ทันทีบนมือถือ
        </p>
      </div>

      {savedToken && (
        <button
          type="button"
          onClick={() => router.push(`/r/${savedToken}`)}
          className="mb-5 flex w-full items-center justify-between rounded-2xl bg-[var(--accent-fill)] p-4 text-left text-white shadow-xs"
        >
          <div>
            <div className="flex items-center gap-1.5 text-sm font-bold">
              <Sparkles className="h-4 w-4" /> เปิดหน้าผลวิ่งเดิมของคุณ
            </div>
            <div className="text-xs text-white/85">พบโปรไฟล์ที่บันทึกไว้ในเครื่องนี้แล้ว</div>
          </div>
          <ArrowRight className="h-5 w-5" />
        </button>
      )}

      {error && (
        <div className="mb-4 rounded-2xl bg-red-50 px-4 py-3 text-sm text-[#ff3b30]">
          {error}
        </div>
      )}

      {unclaimedRunners.length > 0 && (
        <div className="mb-4 grid grid-cols-2 rounded-2xl bg-[#e5e5ea]/80 p-1">
          <button
            type="button"
            onClick={() => setMode("claim")}
            className={`flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold transition ${
              mode === "claim" ? "bg-white text-[#1d1d1f] shadow-2xs" : "text-[#6e6e73]"
            }`}
          >
            <Search className="h-3.5 w-3.5" /> มีชื่ออยู่แล้ว ({unclaimedRunners.length})
          </button>
          <button
            type="button"
            onClick={() => setMode("register")}
            className={`flex items-center justify-center gap-1 rounded-xl py-2 text-xs font-semibold transition ${
              mode === "register" ? "bg-white text-[#1d1d1f] shadow-2xs" : "text-[#6e6e73]"
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" /> ลงทะเบียนใหม่
          </button>
        </div>
      )}

      {mode === "claim" && unclaimedRunners.length > 0 ? (
        <div className="space-y-3 rounded-3xl border border-[var(--separator)] bg-white p-5 shadow-2xs">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="พิมพ์ชื่อ หรือ เลข Bib ของคุณ..."
            className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
          />
          {session.allow_self_queue && (
            <label className="flex items-center gap-2 text-xs text-[var(--label-2)]">
              <input
                type="checkbox"
                checked={autoEnqueue}
                onChange={(e) => setAutoEnqueue(e.target.checked)}
              />
              ยืนยันแล้วต่อคิววิ่งรอบถัดไปทันที
            </label>
          )}
          <div className="max-h-80 space-y-2 overflow-y-auto">
            {filteredUnclaimed.map((r) => (
              <button
                key={r.id}
                type="button"
                disabled={busy}
                onClick={() => handleClaim(r)}
                className="flex w-full items-center justify-between rounded-2xl bg-[#f5f5f7] px-4 py-3 text-left transition hover:bg-[#007aff]/10"
              >
                <div>
                  <div className="font-semibold text-[#1d1d1f]">
                    {r.bib_no ? `#${r.bib_no} ` : ""}
                    {r.display_name}
                  </div>
                  <div className="text-xs text-[var(--label-2)]">
                    {[r.gender, r.age_group].filter(Boolean).join(" · ") || "แตะเพื่อเลือก"}
                  </div>
                </div>
                <ArrowRight className="h-4 w-4 text-[var(--accent-text)]" />
              </button>
            ))}
          </div>
        </div>
      ) : (
        <form
          onSubmit={handleJoin}
          className="space-y-4 rounded-3xl border border-[var(--separator)] bg-white p-5 shadow-2xs"
        >
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--label-2)]">
              ชื่อ-สกุล หรือ ชื่อเล่น *
            </label>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="เช่น ต้น, สมชาย ใจดี"
              required
              className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-3 text-base outline-none"
            />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--label-2)]">เลข Bib</label>
              <input
                type="text"
                value={bib}
                onChange={(e) => setBib(e.target.value)}
                placeholder="เช่น 101"
                className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--label-2)]">เพศ</label>
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
              >
                <option value="">ไม่ระบุ</option>
                <option value="ชาย">ชาย</option>
                <option value="หญิง">หญิง</option>
                <option value="อื่นๆ">อื่นๆ</option>
              </select>
            </div>
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-[var(--label-2)]">
              อายุ / รุ่นอายุ (เลือกใส่ได้)
            </label>
            <input
              type="text"
              value={ageGroup}
              onChange={(e) => setAgeGroup(e.target.value)}
              placeholder="เช่น 22 ปี, U18"
              className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
            />
          </div>
          {session.allow_self_queue && (
            <label className="flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={autoEnqueue}
                onChange={(e) => setAutoEnqueue(e.target.checked)}
              />
              ลงทะเบียนแล้วเข้าคิววิ่งทันที
            </label>
          )}
          <button
            type="submit"
            disabled={busy || session.status === "closed"}
            className="flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent-fill)] py-3.5 text-base font-semibold text-white hover:bg-[var(--accent-fill-hover)] disabled:opacity-50"
          >
            {busy ? "กำลังสร้างบัตรนักวิ่ง..." : "ยืนยันและเปิดหน้าติดตามผล"}
            <ArrowRight className="h-5 w-5" />
          </button>
        </form>
      )}
    </main>
  );
}
