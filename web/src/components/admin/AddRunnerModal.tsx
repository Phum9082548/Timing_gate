"use client";

import { useState } from "react";
import { Upload, UserPlus, X } from "lucide-react";
import { parseRunnerCsv } from "@/lib/format";

interface AddRunnerModalProps {
  open: boolean;
  dark: boolean;
  onClose: () => void;
  onAddRunnersBatch: (
    list: Array<{ bib_no?: string; display_name: string; gender?: string; age_group?: string }>,
    enqueue: boolean
  ) => Promise<void>;
}

export function AddRunnerModal({
  open,
  dark,
  onClose,
  onAddRunnersBatch,
}: AddRunnerModalProps) {
  const [tab, setTab] = useState<"single" | "csv">("single");
  const [name, setName] = useState("");
  const [bib, setBib] = useState("");
  const [gender, setGender] = useState("");
  const [ageGroup, setAgeGroup] = useState("");
  const [enqueueNew, setEnqueueNew] = useState(true);
  const [csvText, setCsvText] = useState("");
  const [busy, setBusy] = useState(false);

  if (!open) return null;

  const parsedCsv = parseRunnerCsv(csvText);
  const cardClass = dark
    ? "bg-[#1c1c1e] border border-white/10 text-white"
    : "bg-white border border-[#e5e5ea] text-[#1d1d1f]";
  const inputClass = dark
    ? "border-white/15 bg-[#2c2c2e] text-white"
    : "border-[#e5e5ea] bg-[#f5f5f7] text-[#1d1d1f]";
  const pillBg = dark ? "bg-white/10 text-neutral-200" : "bg-[#f2f2f7] text-[#1d1d1f]";

  async function handleSingle(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try {
      await onAddRunnersBatch(
        [{ display_name: name.trim(), bib_no: bib.trim(), gender, age_group: ageGroup.trim() }],
        enqueueNew
      );
      setName("");
      setBib("");
      setAgeGroup("");
      onClose();
    } finally {
      setBusy(false);
    }
  }

  async function handleCsvFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvText(await file.text());
  }

  async function handleCsvSubmit() {
    if (!parsedCsv.length) return;
    setBusy(true);
    try {
      await onAddRunnersBatch(parsedCsv, enqueueNew);
      setCsvText("");
      onClose();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
      <div className={`w-full max-w-lg rounded-3xl p-6 shadow-2xl ${cardClass}`}>
        <div className="mb-4 flex items-center justify-between">
          <h3 className="text-lg font-bold">เพิ่มนักวิ่งใหม่</h3>
          <button type="button" onClick={onClose} className={`rounded-full p-1.5 ${pillBg}`}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Segmented Control */}
        <div className={`mb-5 grid grid-cols-2 rounded-xl p-1 ${pillBg}`}>
          <button
            type="button"
            onClick={() => setTab("single")}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
              tab === "single"
                ? dark
                  ? "bg-[#3a3a3c] text-white shadow-xs"
                  : "bg-white text-[#1d1d1f] shadow-xs"
                : "opacity-70"
            }`}
          >
            <UserPlus className="h-3.5 w-3.5" /> เพิ่มทีละคน
          </button>
          <button
            type="button"
            onClick={() => setTab("csv")}
            className={`flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition ${
              tab === "csv"
                ? dark
                  ? "bg-[#3a3a3c] text-white shadow-xs"
                  : "bg-white text-[#1d1d1f] shadow-xs"
                : "opacity-70"
            }`}
          >
            <Upload className="h-3.5 w-3.5" /> นำเข้า CSV (หลายคน)
          </button>
        </div>

        {tab === "single" ? (
          <form onSubmit={handleSingle} className="space-y-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="ชื่อ-สกุล หรือ ชื่อเล่น *"
              required
              autoFocus
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${inputClass}`}
            />
            <div className="grid grid-cols-2 gap-3">
              <input
                type="text"
                value={bib}
                onChange={(e) => setBib(e.target.value)}
                placeholder="เลข Bib (ถ้ามี)"
                className={`rounded-xl border px-3.5 py-2.5 text-sm outline-none ${inputClass}`}
              />
              <select
                value={gender}
                onChange={(e) => setGender(e.target.value)}
                className={`rounded-xl border px-3.5 py-2.5 text-sm outline-none ${inputClass}`}
              >
                <option value="">ไม่ระบุเพศ</option>
                <option value="ชาย">ชาย</option>
                <option value="หญิง">หญิง</option>
                <option value="อื่นๆ">อื่นๆ</option>
              </select>
            </div>
            <input
              type="text"
              value={ageGroup}
              onChange={(e) => setAgeGroup(e.target.value)}
              placeholder="อายุ หรือ รุ่นอายุ (เช่น 22 ปี, U18)"
              className={`w-full rounded-xl border px-3.5 py-2.5 text-sm outline-none ${inputClass}`}
            />
            <label className="flex items-center gap-2 pt-1 text-xs">
              <input
                type="checkbox"
                checked={enqueueNew}
                onChange={(e) => setEnqueueNew(e.target.checked)}
              />
              ส่งเข้าคิววิ่งทันที
            </label>
            <button
              type="submit"
              disabled={busy}
              className="mt-2 w-full rounded-full bg-[#007aff] py-2.5 text-sm font-semibold text-white hover:bg-[#0062cc] disabled:opacity-50"
            >
              {busy ? "กำลังเพิ่ม..." : "เพิ่มนักวิ่ง"}
            </button>
          </form>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span>รูปแบบ: bib, ชื่อ, เพศ, อายุ/รุ่น</span>
              <label className="cursor-pointer rounded-full bg-[#007aff]/12 px-3 py-1 font-semibold text-[#007aff]">
                เลือกไฟล์ .csv
                <input type="file" accept=".csv,text/csv" onChange={handleCsvFile} className="hidden" />
              </label>
            </div>
            <textarea
              rows={5}
              value={csvText}
              onChange={(e) => setCsvText(e.target.value)}
              placeholder={`101,สมชาย ใจดี,ชาย,22 ปี\n102,พิมพ์ใจ รักวิ่ง,หญิง,19 ปี`}
              className={`w-full rounded-xl border p-3 font-mono text-xs outline-none ${inputClass}`}
            />
            <label className="flex items-center gap-2 text-xs">
              <input
                type="checkbox"
                checked={enqueueNew}
                onChange={(e) => setEnqueueNew(e.target.checked)}
              />
              นำเข้าแล้วส่งเข้าคิวทั้งหมดเลย
            </label>
            <button
              type="button"
              disabled={busy || parsedCsv.length === 0}
              onClick={handleCsvSubmit}
              className="w-full rounded-full bg-[#007aff] py-2.5 text-sm font-semibold text-white disabled:opacity-40"
            >
              นำเข้า {parsedCsv.length} รายชื่อ
            </button>
          </div>
        )}
      </div>
    </div>
  );
}
