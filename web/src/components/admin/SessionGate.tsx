"use client";

import { useEffect, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import type { Session } from "@/lib/types";
import { Lock, Plus, ArrowRight } from "lucide-react";

interface SessionGateProps {
  onUnlocked: (session: Session, pin: string) => void;
}

export function SessionGate({ onUnlocked }: SessionGateProps) {
  const onUnlockedRef = useRef(onUnlocked);
  onUnlockedRef.current = onUnlocked;

  const [sessions, setSessions] = useState<Session[]>([]);
  const [loading, setLoading] = useState(true);
  const [tab, setTab] = useState<"unlock" | "create">("create");
  const [selectedId, setSelectedId] = useState<string>("");
  const [unlockPin, setUnlockPin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const [title, setTitle] = useState("ซ้อมจับเวลา 100 เมตร");
  const [code, setCode] = useState("");
  const [distanceM, setDistanceM] = useState("100");
  const [mode, setMode] = useState<"event" | "training_loop">("event");
  const [gateMode, setGateMode] = useState<"cross_gate" | "single_gate">("cross_gate");
  const [startGate, setStartGate] = useState("1");
  const [finishGate, setFinishGate] = useState("2");
  const [pin, setPin] = useState("1234");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const sb = getSupabase();
        const { data, error: err } = await sb
          .from("tg_sessions")
          .select("*")
          .order("created_at", { ascending: false })
          .limit(20);
        if (!active) return;
        if (err) {
          setError(err.message);
        } else if (data && data.length > 0) {
          setSessions(data as Session[]);
          setSelectedId(data[0].id);
          setTab("unlock");

          const savedId = sessionStorage.getItem("tg.admin.sessionId");
          const savedPin = sessionStorage.getItem("tg.admin.pin");
          if (savedId && savedPin) {
            const match = (data as Session[]).find((s) => s.id === savedId);
            if (match) {
              const { data: ok } = await sb.rpc("tg_verify_admin_pin", {
                p_session_id: match.id,
                p_pin: savedPin,
              });
              if (ok && active) {
                onUnlockedRef.current(match, savedPin);
                return;
              }
            }
          }
        }
      } catch (e) {
        if (active) setError(e instanceof Error ? e.message : "เชื่อมต่อ Supabase ไม่ได้");
      } finally {
        if (active) setLoading(false);
      }
    }
    load();
    return () => {
      active = false;
    };
  }, []);

  async function handleUnlock(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    const target = sessions.find((s) => s.id === selectedId);
    if (!target) return;
    setBusy(true);
    try {
      const sb = getSupabase();
      const { data: ok, error: err } = await sb.rpc("tg_verify_admin_pin", {
        p_session_id: target.id,
        p_pin: unlockPin,
      });
      if (err) throw err;
      if (!ok) {
        setError("รหัส PIN ไม่ถูกต้อง");
        return;
      }
      sessionStorage.setItem("tg.admin.sessionId", target.id);
      sessionStorage.setItem("tg.admin.pin", unlockPin);
      onUnlocked(target, unlockPin);
    } catch (e) {
      setError(e instanceof Error ? e.message : "ตรวจสอบ PIN ไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError("");
    if (pin.trim().length < 4) {
      setError("ตั้ง PIN อย่างน้อย 4 ตัวอักษร");
      return;
    }
    setBusy(true);
    try {
      const sb = getSupabase();
      const sGate = gateMode === "cross_gate" ? Number(startGate) : 0;
      const fGate = gateMode === "cross_gate" ? Number(finishGate) : 1;
      const { data, error: err } = await sb.rpc("tg_create_session", {
        p_title: title.trim(),
        p_code: code.trim(),
        p_distance_m: Number(distanceM) || 100,
        p_mode: mode,
        p_gate_mode: gateMode,
        p_start_gate: sGate,
        p_finish_gate: fGate,
        p_pin: pin.trim(),
      });
      if (err) throw err;
      const created = data as Session;
      sessionStorage.setItem("tg.admin.sessionId", created.id);
      sessionStorage.setItem("tg.admin.pin", pin.trim());
      onUnlocked(created, pin.trim());
    } catch (e) {
      setError(e instanceof Error ? e.message : "สร้าง Session ไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <div className="mx-auto max-w-lg px-5 py-24 text-center text-sm text-[var(--label-2)]">
        กำลังโหลดรายการสนาม...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl px-5 py-12">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#1d1d1f]">Timing Gate</h1>
          <p className="text-sm text-[var(--label-2)]">เลือกสนามเดิมหรือสร้างสนามวิ่งใหม่</p>
        </div>
        <span className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-xs font-medium text-[#248a3d] shadow-2xs">
          <span className="h-2 w-2 rounded-full bg-[#34c759]" /> Supabase Connected
        </span>
      </div>

      {sessions.length > 0 && (
        <div className="mb-5 grid grid-cols-2 rounded-2xl bg-[#e5e5ea]/80 p-1">
          <button
            type="button"
            onClick={() => {
              setTab("unlock");
              setError("");
            }}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-medium transition ${
              tab === "unlock" ? "bg-white text-[#1d1d1f] shadow-2xs" : "text-[#6e6e73]"
            }`}
          >
            <Lock className="h-3.5 w-3.5" /> เข้าสนามเดิม ({sessions.length})
          </button>
          <button
            type="button"
            onClick={() => {
              setTab("create");
              setError("");
            }}
            className={`flex items-center justify-center gap-1.5 rounded-xl py-2 text-sm font-medium transition ${
              tab === "create" ? "bg-white text-[#1d1d1f] shadow-2xs" : "text-[#6e6e73]"
            }`}
          >
            <Plus className="h-3.5 w-3.5" /> สร้างสนามใหม่
          </button>
        </div>
      )}

      {error && (
        <div className="mb-4 rounded-2xl bg-red-50 px-4 py-3 text-sm text-[#ff3b30]">
          {error}
        </div>
      )}

      {tab === "unlock" && sessions.length > 0 ? (
        <form
          onSubmit={handleUnlock}
          className="space-y-4 rounded-3xl border border-[var(--separator)] bg-white p-6 shadow-2xs"
        >
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--label-2)]">เลือกสนาม</label>
            <select
              value={selectedId}
              onChange={(e) => setSelectedId(e.target.value)}
              className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
            >
              {sessions.map((s) => (
                <option key={s.id} value={s.id}>
                  [{s.code}] {s.title} · {s.distance_m} ม.
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--label-2)]">รหัส PIN ผู้ดูแล</label>
            <input
              type="password"
              value={unlockPin}
              onChange={(e) => setUnlockPin(e.target.value)}
              placeholder="กรอก PIN (เช่น 1234)"
              required
              className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent-fill)] py-3 text-sm font-semibold text-white hover:bg-[var(--accent-fill-hover)] disabled:opacity-60"
          >
            {busy ? "กำลังตรวจสอบ..." : "เปิดควบคุมสนาม"} <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      ) : (
        <form
          onSubmit={handleCreate}
          className="space-y-4 rounded-3xl border border-[var(--separator)] bg-white p-6 shadow-2xs"
        >
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[var(--label-2)]">ชื่องาน / รอบซ้อม</label>
              <input
                type="text"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
                className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--label-2)]">รหัสงานสั้น</label>
              <input
                type="text"
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                placeholder="เว้นว่างเพื่อสุ่มอัตโนมัติ"
                className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm uppercase outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--label-2)]">ระยะทาง (เมตร)</label>
              <input
                type="number"
                min="1"
                step="0.5"
                value={distanceM}
                onChange={(e) => setDistanceM(e.target.value)}
                required
                className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--label-2)]">รูปแบบคิว</label>
              <select
                value={mode}
                onChange={(e) => setMode(e.target.value as "event" | "training_loop")}
                className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
              >
                <option value="event">แข่ง / ทดสอบ</option>
                <option value="training_loop">ซ้อมวนรอบ</option>
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-[var(--label-2)]">รูปแบบเกต</label>
              <select
                value={gateMode}
                onChange={(e) => setGateMode(e.target.value as "cross_gate" | "single_gate")}
                className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
              >
                <option value="cross_gate">วิ่งข้ามเกต (G1 → G2)</option>
                <option value="single_gate">เกตเดียว</option>
              </select>
            </div>
            {gateMode === "cross_gate" && (
              <>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--label-2)]">เกตเริ่ม</label>
                  <select
                    value={startGate}
                    onChange={(e) => setStartGate(e.target.value)}
                    className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
                  >
                    <option value="1">เกต 1</option>
                    <option value="2">เกต 2</option>
                    <option value="3">เกต 3</option>
                  </select>
                </div>
                <div>
                  <label className="mb-1 block text-xs font-medium text-[var(--label-2)]">เกตจบ</label>
                  <select
                    value={finishGate}
                    onChange={(e) => setFinishGate(e.target.value)}
                    className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
                  >
                    <option value="1">เกต 1</option>
                    <option value="2">เกต 2</option>
                    <option value="3">เกต 3</option>
                  </select>
                </div>
              </>
            )}
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-[var(--label-2)]">PIN ผู้ดูแล</label>
              <input
                type="text"
                value={pin}
                onChange={(e) => setPin(e.target.value)}
                required
                minLength={4}
                className="w-full rounded-xl border border-[var(--separator)] bg-[#f5f5f7] px-3.5 py-2.5 text-sm outline-none"
              />
            </div>
          </div>
          <button
            type="submit"
            disabled={busy}
            className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[var(--accent-fill)] py-3 text-sm font-semibold text-white hover:bg-[var(--accent-fill-hover)] disabled:opacity-60"
          >
            {busy ? "กำลังสร้าง..." : "สร้างสนามและเริ่มใช้งาน"} <ArrowRight className="h-4 w-4" />
          </button>
        </form>
      )}
    </div>
  );
}
