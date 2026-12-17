"use client";

import { useMemo, useState } from "react";
import type { HardwareSnapshot } from "@/lib/serial";
import { Check, Copy, Download, Terminal, Trash2, X } from "lucide-react";

export type HardwareLogLevel = "info" | "warn" | "error" | "rx" | "tx";
export type HardwareLogSource = "usb" | "serial" | "run" | "db" | "sim";

export interface HardwareLogEntry {
  id: number;
  ts: string;
  level: HardwareLogLevel;
  source: HardwareLogSource;
  message: string;
}

type LogFilter = "all" | "errors" | "serial" | "rundb";

interface HardwareLogPanelProps {
  open: boolean;
  onClose: () => void;
  logs: HardwareLogEntry[];
  errorCount: number;
  includeHeartbeat: boolean;
  onToggleHeartbeat: (next: boolean) => void;
  onClear: () => void;
  onSendCommand: (cmd: string) => void;
  hw: HardwareSnapshot;
  usbInfo: string;
  outboxCount: number;
  sessionCode: string;
  dark: boolean;
}

const LEVEL_STYLES: Record<HardwareLogLevel, string> = {
  error: "bg-red-500/15 text-red-500",
  warn: "bg-amber-500/15 text-amber-500",
  tx: "bg-blue-500/15 text-blue-500",
  rx: "bg-emerald-500/15 text-emerald-500",
  info: "bg-slate-500/15 text-slate-400",
};

export function HardwareLogPanel({
  open,
  onClose,
  logs,
  errorCount,
  includeHeartbeat,
  onToggleHeartbeat,
  onClear,
  onSendCommand,
  hw,
  usbInfo,
  outboxCount,
  sessionCode,
  dark,
}: HardwareLogPanelProps) {
  const [filter, setFilter] = useState<LogFilter>("all");
  const [copied, setCopied] = useState(false);

  const filteredLogs = useMemo(() => {
    return logs.filter((entry) => {
      if (filter === "errors") return entry.level === "error" || entry.level === "warn";
      if (filter === "serial") {
        return (
          entry.level === "tx" ||
          entry.level === "rx" ||
          entry.source === "usb" ||
          entry.source === "serial" ||
          entry.source === "sim"
        );
      }
      if (filter === "rundb") return entry.source === "run" || entry.source === "db";
      return true;
    });
  }, [logs, filter]);

  if (!open) return null;

  const connLabel = hw.simulated ? "Sim" : hw.connected ? "USB" : "Offline";
  const connBadgeClass = hw.simulated
    ? "bg-purple-500/15 text-purple-500"
    : hw.connected
    ? "bg-emerald-500/15 text-emerald-500"
    : dark
    ? "bg-white/10 text-neutral-300"
    : "bg-[#f2f2f7] text-[#6e6e73]";

  function buildPlainTextReport() {
    const header = [
      `Timing Gate Log Export`,
      `Session: ${sessionCode}`,
      `Exported: ${new Date().toISOString()}`,
      `Connection: ${connLabel} | USB: ${usbInfo} | Epoch: ${hw.epoch} | Stale: ${hw.usbStale ? "YES" : "NO"} | Outbox: ${outboxCount} | Errors: ${errorCount}`,
      `Filter: ${filter} (${filteredLogs.length}/${logs.length} entries)`,
      `---`,
    ];
    const lines = filteredLogs.map(
      (entry) => `[${entry.ts}] [${entry.level.toUpperCase()}] [${entry.source}] ${entry.message}`
    );
    return [...header, ...lines].join("\n");
  }

  async function handleCopy() {
    try {
      await navigator.clipboard?.writeText(buildPlainTextReport());
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {}
  }

  function handleDownload() {
    const text = buildPlainTextReport();
    const blob = new Blob([text], { type: "text/plain;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `timing-gate-log-${sessionCode || "session"}.txt`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const panelClass = dark
    ? "border-white/15 bg-[#1c1c1e] text-white"
    : "border-[#d1d1d6] bg-white text-[#1d1d1f]";
  const subBarClass = dark ? "border-white/10 bg-[#141416]" : "border-[#e5e5ea] bg-[#fbfbfd]";
  const pillBase = dark
    ? "bg-white/10 text-neutral-200 hover:bg-white/15"
    : "bg-[#f2f2f7] text-[#1d1d1f] hover:bg-[#e5e5ea]";

  return (
    <div className="fixed inset-x-0 bottom-0 z-40 p-3 sm:p-4 pointer-events-none">
      <div
        className={`pointer-events-auto mx-auto max-w-6xl overflow-hidden rounded-2xl border shadow-2xl ${panelClass}`}
      >
        {/* Header Bar */}
        <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5 ${subBarClass}`}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1.5 text-sm font-bold">
              <Terminal className="h-4 w-4 text-[#007aff]" />
              Log ฮาร์ดแวร์ & Error
            </span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${connBadgeClass}`}>
              {connLabel}
            </span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] font-mono ${pillBase}`}>
              {usbInfo}
            </span>
            <span className={`rounded-full px-2 py-0.5 text-[11px] tabular-nums ${pillBase}`}>
              Epoch: {hw.epoch}
            </span>
            {hw.usbStale && (
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-500">
                USB Stale
              </span>
            )}
            {outboxCount > 0 && (
              <span className="rounded-full bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold text-amber-500">
                Outbox: {outboxCount}
              </span>
            )}
            <span
              className={`rounded-full px-2 py-0.5 text-[11px] font-semibold tabular-nums ${
                errorCount > 0 ? "bg-red-500/20 text-red-500" : pillBase
              }`}
            >
              Error: {errorCount}
            </span>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="ปิดหน้าต่าง Log"
            className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium ${pillBase}`}
          >
            <X className="h-3.5 w-3.5" /> ปิด
          </button>
        </div>

        {/* Toolbar */}
        <div className={`flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 ${subBarClass}`}>
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                ["all", "ทั้งหมด"],
                ["errors", "Error / Warn"],
                ["serial", "Serial (TX/RX)"],
                ["rundb", "Run / DB"],
              ] as const
            ).map(([key, label]) => {
              const active = filter === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => setFilter(key)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    active ? "bg-[#007aff] text-white" : pillBase
                  }`}
                >
                  {label}
                </button>
              );
            })}

            <label className="ml-2 inline-flex cursor-pointer items-center gap-1.5 text-xs select-none">
              <input
                type="checkbox"
                checked={includeHeartbeat}
                onChange={(e) => onToggleHeartbeat(e.target.checked)}
                className="h-3.5 w-3.5 rounded accent-[#007aff]"
              />
              <span className={dark ? "text-neutral-300" : "text-[#6e6e73]"}>
                รวม Raw Heartbeat (M/C/G/Q/L)
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {hw.connected && (
              <button
                type="button"
                onClick={() => onSendCommand("?")}
                className={`rounded-full px-2.5 py-1 font-mono text-xs font-semibold ${pillBase}`}
              >
                ส่ง ?
              </button>
            )}
            <button
              type="button"
              onClick={() => void handleCopy()}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${pillBase}`}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-500" /> : <Copy className="h-3.5 w-3.5" />}
              {copied ? "คัดลอกแล้ว" : "คัดลอก Log"}
            </button>
            <button
              type="button"
              onClick={handleDownload}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${pillBase}`}
            >
              <Download className="h-3.5 w-3.5" /> ดาวน์โหลด .txt
            </button>
            <button
              type="button"
              onClick={onClear}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-medium ${pillBase}`}
            >
              <Trash2 className="h-3.5 w-3.5" /> ล้าง Log
            </button>
          </div>
        </div>

        {/* Log List */}
        <div
          className={`max-h-72 overflow-y-auto px-4 py-2 font-mono text-xs ${
            dark ? "bg-[#111113]" : "bg-[#fafafa]"
          }`}
        >
          {filteredLogs.length === 0 ? (
            <div className={`py-8 text-center text-xs ${dark ? "text-neutral-500" : "text-[#86868b]"}`}>
              ยังไม่มีรายการ Log ในตัวกรองนี้
            </div>
          ) : (
            <ul className="divide-y divide-black/5 dark:divide-white/5">
              {filteredLogs.map((entry) => (
                <li key={entry.id} className="flex items-start gap-2 py-1.5 leading-relaxed">
                  <span className={`shrink-0 tabular-nums ${dark ? "text-neutral-500" : "text-[#86868b]"}`}>
                    {entry.ts}
                  </span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold uppercase ${LEVEL_STYLES[entry.level]}`}
                  >
                    {entry.level}
                  </span>
                  <span
                    className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] uppercase ${
                      dark ? "bg-white/5 text-neutral-300" : "bg-[#e5e5ea]/70 text-[#3a3a3c]"
                    }`}
                  >
                    {entry.source}
                  </span>
                  <span className="min-w-0 break-all whitespace-pre-wrap">{entry.message}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
