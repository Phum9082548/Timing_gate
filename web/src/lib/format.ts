export function formatClockMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor(safe / 1000) % 60;
  const millis = safe % 1000;
  if (mins > 0) {
    return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
  }
  return `${String(secs).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

export function formatStopwatchMs(ms: number): string {
  const safe = Math.max(0, Math.floor(ms));
  const mins = Math.floor(safe / 60000);
  const secs = Math.floor(safe / 1000) % 60;
  const millis = safe % 1000;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${String(millis).padStart(3, "0")}`;
}

export function formatPace(secPerKm: number | null | undefined): string {
  if (secPerKm === null || secPerKm === undefined || !Number.isFinite(secPerKm) || secPerKm <= 0) {
    return "—";
  }
  const rounded = Math.round(secPerKm);
  const m = Math.floor(rounded / 60);
  const s = rounded % 60;
  return `${m}:${String(s).padStart(2, "0")} /km`;
}

export function formatSpeed(ms: number | null | undefined): string {
  if (ms === null || ms === undefined || !Number.isFinite(ms) || ms <= 0) return "—";
  const kmh = ms * 3.6;
  return `${ms.toFixed(2)} m/s (${kmh.toFixed(1)} km/h)`;
}

export function routeText(id: number, path: number): string {
  const a = (id % 3) + 1;
  const b = (a % 3) + 1;
  const via = [[], [a], [b], [a, b], [b, a]][path];
  return via ? ["Master", ...via.map((n) => `G${n}`), `G${id}`].join(" → ") : "—";
}

export const PA_NAMES = ["LOW", "MAX", "MIN", "HIGH"] as const;

export const HARDWARE_DEFAULTS = [0, 0, 8, 8, 8];

export const HARDWARE_FIELDS: Array<{
  key: "idle" | "hitColor" | "hold" | "brightness" | "effect" | "mute" | "lockout" | "strip";
  shift: number;
  mask: number;
}> = [
  { key: "idle", shift: 0, mask: 7 },
  { key: "hitColor", shift: 3, mask: 7 },
  { key: "hold", shift: 6, mask: 7 },
  { key: "brightness", shift: 9, mask: 3 },
  { key: "effect", shift: 11, mask: 1 },
  { key: "mute", shift: 12, mask: 1 },
  { key: "lockout", shift: 13, mask: 7 },
  { key: "strip", shift: 16, mask: 1 },
];

export function getGateBit(bits: number, shift: number, mask: number): number {
  return (bits >> shift) & mask;
}

export function setGateBit(bits: number, shift: number, mask: number, value: number): number {
  return (bits & ~(mask << shift)) | ((value & mask) << shift);
}

export function getMiddleGate(startGate: number, finishGate: number): number | null {
  if ((startGate === 1 && finishGate === 3) || (startGate === 3 && finishGate === 1)) {
    return 2;
  }
  return null;
}

export function courseName(startGate: number, finishGate: number): string {
  if (!startGate) return "แยกแต่ละเกต";
  if (startGate === finishGate) return `เกต ${startGate} เริ่มและจบ`;
  const mid = getMiddleGate(startGate, finishGate);
  if (mid !== null) return `เกต ${startGate} → เกต ${mid} → เกต ${finishGate}`;
  return `เกต ${startGate} → เกต ${finishGate}`;
}

export interface ParsedCsvRunner {
  bib_no: string;
  display_name: string;
  gender: string;
  age_group: string;
}

export function parseRunnerCsv(raw: string): ParsedCsvRunner[] {
  const lines = raw
    .replace(/^\uFEFF/, "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (!lines.length) return [];

  const rows: ParsedCsvRunner[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cols = lines[i].split(",").map((c) => c.trim().replace(/^"|"$/g, ""));
    if (i === 0 && /name|ชื่อ|bib/i.test(cols.join(" "))) {
      continue; // skip header row
    }
    // Support either:
    // 1) bib_no, display_name, gender, age_group
    // 2) display_name, gender, age_group
    // 3) display_name
    let bib_no = "";
    let display_name = "";
    let gender = "";
    let age_group = "";
    if (cols.length >= 2 && /^[0-9A-Za-z-]{1,12}$/.test(cols[0]) && cols[1]) {
      bib_no = cols[0];
      display_name = cols[1];
      gender = cols[2] ?? "";
      age_group = cols[3] ?? "";
    } else {
      display_name = cols[0] ?? "";
      gender = cols[1] ?? "";
      age_group = cols[2] ?? "";
    }
    if (!display_name) continue;
    rows.push({ bib_no, display_name, gender, age_group });
  }
  return rows;
}

export function buildCsvDownload(headers: string[], rows: Array<Array<string | number | null | undefined>>): string {
  const escape = (val: string | number | null | undefined) => {
    const str = val === null || val === undefined ? "" : String(val);
    if (/[",\n\r]/.test(str)) {
      return `"${str.replace(/"/g, '""')}"`;
    }
    return str;
  };
  const body = [headers.map(escape).join(","), ...rows.map((r) => r.map(escape).join(","))].join("\r\n");
  return "\uFEFF" + body;
}
