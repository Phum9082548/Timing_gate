import type { OutboxRun } from "./types";

const OUTBOX_KEY = "timing-gate.outbox.v1";

export function loadOutbox(): OutboxRun[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem(OUTBOX_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveOutbox(items: OutboxRun[]): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(OUTBOX_KEY, JSON.stringify(items));
  } catch {
    // ignore quota errors
  }
}

export function enqueueOutbox(item: OutboxRun): OutboxRun[] {
  const current = loadOutbox();
  if (current.some((x) => x.hw_uid === item.hw_uid)) {
    return current;
  }
  const next = [...current, item];
  saveOutbox(next);
  return next;
}

export function removeOutboxByHwUid(hwUid: string): OutboxRun[] {
  const next = loadOutbox().filter((x) => x.hw_uid !== hwUid);
  saveOutbox(next);
  return next;
}
