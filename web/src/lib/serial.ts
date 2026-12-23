import { getMiddleGate, HARDWARE_DEFAULTS } from "./format";
import type {
  GateLive,
  HardwareSettingsState,
  LinkGapStats,
  LinkQuality,
  PulseInstallStats,
} from "./types";

export interface SerialPortInfoLike {
  usbVendorId?: number;
  usbProductId?: number;
}

export interface SerialPortLike {
  readable: ReadableStream<Uint8Array> | null;
  writable: WritableStream<Uint8Array> | null;
  open(options: { baudRate: number }): Promise<void>;
  close(): Promise<void>;
  getInfo(): SerialPortInfoLike;
  setSignals?(signals: {
    dataTerminalReady?: boolean;
    requestToSend?: boolean;
    break?: boolean;
  }): Promise<void>;
}

export interface NavigatorWithSerial {
  serial?: {
    requestPort(): Promise<SerialPortLike>;
    getPorts(): Promise<SerialPortLike[]>;
  };
}

export interface ParsedRunEvent {
  hw_uid: string;
  finish_gate: number;
  origin_gate: number;
  epoch: number;
  boot: number;
  seq: number;
  duration_us: number;
  duration_ms: number;
}

export interface ParsedBeamEdge {
  gate_id: number;
  epoch: number;
  boot: number;
  seq: number;
  stamp_us: number;
}

export interface ParsedSplitEvent {
  gate_id: number;
  start_gate: number;
  finish_gate: number;
  split_ms: number;
}

export interface HardwareSnapshot {
  connected: boolean;
  simulated: boolean;
  usbStale: boolean;
  masterAt: number | null;
  epoch: number;
  singleGateOnly: boolean;
  selectedGate: number;
  linkDiagnostic: string;
  linkAt: number | null;
  notice: string;
  gates: Record<number, GateLive>;
  quality: Record<number, LinkQuality>;
  links: Record<number, LinkGapStats>;
  pulses: Record<number, PulseInstallStats>;
  runningSince: Record<number, number>;
  flashes: Record<number, number>;
  settings: HardwareSettingsState;
}

const TIMEOUT_MS = 3000;

export function createInitialHardwareSnapshot(): HardwareSnapshot {
  return {
    connected: false,
    simulated: false,
    usbStale: false,
    masterAt: null,
    epoch: 0,
    singleGateOnly: false,
    selectedGate: 1,
    linkDiagnostic: "",
    linkAt: null,
    notice: "",
    gates: {},
    quality: {},
    links: {},
    pulses: {},
    runningSince: {},
    flashes: {},
    settings: {
      active: [...HARDWARE_DEFAULTS],
      appliedMask: 0,
      syncedMask: 0,
      settingsSeen: false,
      pairSinceMs: null,
      pairResultMs: 0,
      pairSplit1Ms: null,
      pairLastSplit1Ms: null,
      pairLastSplit2Ms: null,
    },
  };
}

export function isGateLive(
  snapshot: HardwareSnapshot,
  gateId: number,
  now: number
): boolean {
  const g = snapshot.gates[gateId];
  if (!snapshot.connected || !g || snapshot.usbStale) return false;
  const l = snapshot.links[gateId];
  const lastReply = l && l.at >= g.at ? l.at - l.age : g.at;
  return now - lastReply < TIMEOUT_MS;
}

export class Phase3ProtocolState {
  snapshot: HardwareSnapshot = createInitialHardwareSnapshot();
  private seenRunUids = new Set<string>();
  private onRunCallback?: (run: ParsedRunEvent) => void;
  private onEdgeCallback?: (edge: ParsedBeamEdge) => void;
  private onSplitCallback?: (split: ParsedSplitEvent) => void;

  setCallbacks(cbs: {
    onRun?: (run: ParsedRunEvent) => void;
    onEdge?: (edge: ParsedBeamEdge) => void;
    onSplit?: (split: ParsedSplitEvent) => void;
  }) {
    this.onRunCallback = cbs.onRun;
    this.onEdgeCallback = cbs.onEdge;
    this.onSplitCallback = cbs.onSplit;
  }

  reset(keepConnected = false, simulated = false) {
    const prev = this.snapshot;
    this.snapshot = createInitialHardwareSnapshot();
    this.snapshot.connected = keepConnected;
    this.snapshot.simulated = simulated;
    if (keepConnected) {
      this.snapshot.notice = prev.notice;
    }
  }

  refreshStale(now = performance.now()): boolean {
    const stale =
      this.snapshot.connected &&
      this.snapshot.masterAt !== null &&
      now - this.snapshot.masterAt >= TIMEOUT_MS;
    if (stale !== this.snapshot.usbStale) {
      this.snapshot.usbStale = stale;
      return true;
    }
    return false;
  }

  feedLine(rawText: string, now = performance.now()): boolean {
    const text = rawText.trim();
    if (!text) return false;

    if (text.startsWith("[MASTER] TimingGateV3")) {
      const conn = this.snapshot.connected;
      const sim = this.snapshot.simulated;
      this.reset(conn, sim);
      this.snapshot.masterAt = now;
      this.snapshot.notice = "Master เริ่มเครื่องใหม่ · ตรวจโหมดก่อนจับเวลา";
      return true;
    }

    if (text === "D,1") {
      this.snapshot.selectedGate = 1;
      this.snapshot.singleGateOnly = true;
      return true;
    }

    if (text.startsWith("[LINK]") || text.startsWith("[RF]")) {
      if (text.startsWith("[LINK]")) {
        this.snapshot.linkDiagnostic = text;
        this.snapshot.linkAt = now;
      }
      this.snapshot.masterAt = now;
      this.snapshot.usbStale = false;
      return true;
    }

    const [type, ...parts] = text.split(",");
    const v = parts.map(Number);
    if (v.some((x) => !Number.isFinite(x))) return false;

    if (type === "C") {
      if (
        v.length !== 8 ||
        !v.every((n) => Number.isSafeInteger(n) && n >= 0) ||
        v[0] > 3 ||
        v[1] > 3 ||
        !v[0] !== !v[1] ||
        v.slice(2, 5).some((n) => n > 131071) ||
        v[5] > 14 ||
        v[6] > 14
      ) {
        return false;
      }
      this.snapshot.masterAt = now;
      this.snapshot.usbStale = false;
      const incoming = v.slice(0, 5);
      const changed = String(this.snapshot.settings.active) !== String(incoming);
      if (changed) {
        this.snapshot.settings.pairResultMs = 0;
        this.snapshot.settings.pairSplit1Ms = null;
        this.snapshot.settings.pairLastSplit1Ms = null;
        this.snapshot.settings.pairLastSplit2Ms = null;
      }
      const wasRunning = this.snapshot.settings.pairSinceMs !== null;
      const nowRunning = v[7] > 0;
      this.snapshot.settings.active = incoming;
      this.snapshot.settings.appliedMask = v[5];
      this.snapshot.settings.syncedMask = v[6];
      this.snapshot.settings.settingsSeen = true;
      this.snapshot.settings.pairSinceMs = v[7] ? now - (v[7] - 1) : null;
      if (!wasRunning && nowRunning) {
        this.snapshot.settings.pairSplit1Ms = null;
      }
      return true;
    }

    if (type === "X") {
      const code = v[0];
      const msg =
        [
          "ยกเลิกรอบเพราะเกตหลุดหรือเริ่มใหม่",
          "ตั้งค่าไม่สำเร็จ · ตรวจโหมดติดตั้ง",
          "ข้ามเหตุการณ์เพราะยังเทียบเวลาไม่ได้",
          "รอเกตทั้งสองยืนยันก่อนเริ่ม",
        ][code] || "ตรวจการตั้งค่า";
      this.snapshot.notice = msg;
      if (code === 0 || code === 2) {
        this.snapshot.settings.pairSinceMs = null;
        this.snapshot.settings.pairSplit1Ms = null;
      }
      return true;
    }

    if (type === "M" && v.length === 1) {
      this.snapshot.masterAt = now;
      this.snapshot.usbStale = false;
      if (this.snapshot.epoch !== v[0]) {
        this.snapshot.settings.pairSinceMs = null;
        this.snapshot.settings.pairResultMs = 0;
        this.snapshot.settings.pairSplit1Ms = null;
        this.snapshot.settings.pairLastSplit1Ms = null;
        this.snapshot.settings.pairLastSplit2Ms = null;
        this.snapshot.settings.syncedMask = 0;
        this.snapshot.flashes = {};
        this.snapshot.pulses = {};
        this.snapshot.runningSince = {};
        for (const key of Object.keys(this.snapshot.gates)) {
          const id = Number(key);
          if (this.snapshot.gates[id]) {
            this.snapshot.gates[id] = { ...this.snapshot.gates[id], result: 0 };
          }
        }
      }
      if (v[0] && this.snapshot.notice === "รอเกตทั้งสองยืนยันก่อนเริ่ม") {
        this.snapshot.notice = "";
      }
      this.snapshot.epoch = v[0];
      return true;
    }

    const id = v[0];
    if (![1, 2, 3].includes(id)) return false;

    if (type === "P" && v.length === 4 && !this.snapshot.epoch && v.every((n) => Number.isSafeInteger(n) && n >= 0)) {
      const [, boot, count, us] = v;
      const previous = this.snapshot.pulses[id];
      if (previous && previous.boot !== boot) {
        this.snapshot.notice = `เกต ${id} เริ่มเครื่องใหม่ · ตรวจแนวลำแสงก่อนจับเวลา`;
      }
      if (previous && previous.boot === boot && count > previous.count) {
        this.snapshot.flashes[id] = now + 500;
      }
      this.snapshot.pulses[id] = { boot, count, us };
      return true;
    }

    if (type === "L" && v.length === 4 && parts.every((p) => /^\d+$/.test(p)) && v.every(Number.isSafeInteger)) {
      const [, age, maxGap, outages] = v;
      if (age > maxGap) return false;
      this.snapshot.masterAt = now;
      this.snapshot.usbStale = false;
      this.snapshot.links[id] = { age, maxGap, outages, at: now };
      return true;
    }

    if (type === "Q" && v.length >= 8 && v.length <= 10) {
      const [, rx, total, ok, samples, rate, retries, pa, channel, gatePA] = v;
      if (
        !parts.every((p) => /^\d+$/.test(p)) ||
        !v.every(Number.isSafeInteger) ||
        rx > total ||
        samples > 20 ||
        ok > samples ||
        retries > 15 ||
        pa > 3 ||
        (channel !== undefined && channel > 125) ||
        (gatePA !== undefined && gatePA > 3)
      ) {
        return false;
      }
      this.snapshot.masterAt = now;
      this.snapshot.usbStale = false;
      const prevWeak = this.snapshot.quality[id]?.weak ?? false;
      const weak = samples > 0 && ok * 100 < samples * (prevWeak ? 95 : 85);
      this.snapshot.quality[id] = {
        rx,
        total,
        ok,
        samples,
        rate,
        retries,
        pa,
        channel,
        gatePA,
        weak,
        at: now,
      };
      return true;
    }

    if (type === "B" && v.length === 1) {
      this.snapshot.notice = `เกต ${id} เริ่มเครื่องใหม่ระหว่างจับเวลา · ยกเลิกรอบที่ยังไม่จบ`;
      delete this.snapshot.pulses[id];
      delete this.snapshot.flashes[id];
      delete this.snapshot.runningSince[id];
      return true;
    }

    if (type === "G" && v.length === 9) {
      this.snapshot.masterAt = now;
      this.snapshot.usbStale = false;
      const [, beam, valid, mv, ma, pct, path, loss, gateEpoch] = v;
      const prevBeam = this.snapshot.gates[id]?.beam ?? 0;
      this.snapshot.gates[id] = {
        id,
        beam,
        valid,
        mv,
        ma,
        pct,
        path,
        loss,
        epoch: gateEpoch,
        at: now,
        result: this.snapshot.gates[id]?.result,
      };
      if (loss) {
        delete this.snapshot.runningSince[id];
      }
      const startG = this.snapshot.settings.active[0];
      const finishG = this.snapshot.settings.active[1];
      const midG = getMiddleGate(startG, finishG);
      if (
        midG === id &&
        this.snapshot.epoch !== 0 &&
        this.snapshot.settings.pairSinceMs !== null &&
        this.snapshot.settings.pairSplit1Ms === null &&
        prevBeam === 0 &&
        beam === 1
      ) {
        const splitMs = Math.max(1, now - this.snapshot.settings.pairSinceMs);
        this.snapshot.settings.pairSplit1Ms = splitMs;
        this.snapshot.flashes[id] = now + 500;
        this.onSplitCallback?.({
          gate_id: id,
          start_gate: startG,
          finish_gate: finishG,
          split_ms: splitMs,
        });
      }
      return true;
    }

    if (type === "E" && v.length === 5 && v[1] === this.snapshot.epoch) {
      this.snapshot.flashes[id] = now + 500;
      if (v[3] % 2) {
        this.snapshot.runningSince[id] = now;
      } else {
        delete this.snapshot.runningSince[id];
      }
      this.onEdgeCallback?.({
        gate_id: id,
        epoch: v[1],
        boot: v[2],
        seq: v[3],
        stamp_us: v[4],
      });
      return true;
    }

    if (type === "R" && (v.length === 5 || (v.length === 6 && [1, 2, 3].includes(v[5])))) {
      const [, sessionEpoch, boot, seq, us, origin] = v;
      const uid = `${id}/${sessionEpoch}/${boot}/${seq}`;
      if (origin && sessionEpoch === this.snapshot.epoch) {
        const totalMs = us / 1000;
        const split1 = this.snapshot.settings.pairSplit1Ms;
        if (split1 !== null && split1 > 0 && split1 < totalMs) {
          this.snapshot.settings.pairLastSplit1Ms = split1;
          this.snapshot.settings.pairLastSplit2Ms = Math.max(0, totalMs - split1);
        } else {
          this.snapshot.settings.pairLastSplit1Ms = null;
          this.snapshot.settings.pairLastSplit2Ms = null;
        }
        this.snapshot.settings.pairSinceMs = null;
        this.snapshot.settings.pairSplit1Ms = null;
        this.snapshot.settings.pairResultMs = totalMs;
      }
      if (sessionEpoch === this.snapshot.epoch && this.snapshot.gates[id]) {
        this.snapshot.gates[id] = {
          ...this.snapshot.gates[id],
          result: us / 1000,
        };
      }
      if (!this.seenRunUids.has(uid)) {
        this.seenRunUids.add(uid);
        this.onRunCallback?.({
          hw_uid: uid,
          finish_gate: id,
          origin_gate: origin ?? 0,
          epoch: sessionEpoch,
          boot,
          seq,
          duration_us: us,
          duration_ms: us / 1000,
        });
      }
      return true;
    }

    return false;
  }
}

export class HardwareSimulator {
  private timer: ReturnType<typeof setInterval> | null = null;
  private emit: (line: string) => void;
  private epoch = 0;
  private startGate = 1;
  private finishGate = 2;
  private settings = [8, 8, 8];
  private rxCount = 0;
  private seq = 0;
  private boot = 900100;
  private pairRunningSincePerf: number | null = null;
  private singleRunningSincePerf: number | null = null;
  private beamBlocked: Record<number, boolean> = { 1: false, 2: false, 3: false };

  constructor(emit: (line: string) => void) {
    this.emit = emit;
  }

  start() {
    this.stop();
    this.emit("[MASTER] TimingGateV3 | SIMULATOR | CH12 250kbps");
    this.tick();
    this.timer = setInterval(() => this.tick(), 500);
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    this.pairRunningSincePerf = null;
    this.singleRunningSincePerf = null;
  }

  sendCommand(cmd: string) {
    const trimmed = cmd.trim();
    if (!trimmed) return;
    if (trimmed.startsWith("!")) {
      const nums = trimmed.slice(1).split(",").map(Number);
      if (nums.length === 5 && nums.every(Number.isFinite) && this.epoch === 0) {
        this.startGate = nums[0];
        this.finishGate = nums[1];
        this.settings = nums.slice(2, 5);
        this.tick();
      }
      return;
    }
    if (trimmed === "i") {
      this.epoch = 0;
      this.pairRunningSincePerf = null;
      this.singleRunningSincePerf = null;
      this.emit(`M,${this.epoch}`);
      this.tick();
    } else if (trimmed === "t") {
      this.epoch = Math.floor(Date.now() / 1000) || 1;
      this.seq = 0;
      this.pairRunningSincePerf = null;
      this.singleRunningSincePerf = null;
      this.emit(`M,${this.epoch}`);
      this.tick();
    } else if (trimmed === "u" || trimmed === "?") {
      this.tick();
    }
  }

  triggerCrossGateStart() {
    if (!this.epoch) return;
    this.beamBlocked[this.startGate || 1] = true;
    this.pairRunningSincePerf = performance.now();
    this.tick();
    setTimeout(() => {
      this.beamBlocked[this.startGate || 1] = false;
      this.tick();
    }, 220);
  }

  triggerCrossGateSplit(midGate = 2) {
    if (!this.epoch || this.pairRunningSincePerf === null) return;
    this.beamBlocked[midGate] = true;
    this.tick();
    setTimeout(() => {
      this.beamBlocked[midGate] = false;
      this.tick();
    }, 220);
  }

  triggerCrossGateFinish(forcedMs?: number) {
    if (!this.epoch) return;
    const finish = this.finishGate || 2;
    const origin = this.startGate || 1;
    const elapsedMs =
      forcedMs ??
      (this.pairRunningSincePerf !== null
        ? Math.max(800, performance.now() - this.pairRunningSincePerf)
        : 11200 + Math.random() * 2800);
    const us = Math.round(elapsedMs * 1000);
    this.seq += 1;
    this.pairRunningSincePerf = null;
    this.beamBlocked[finish] = true;
    this.tick();
    this.emit(
      `R,${finish},${this.epoch},${this.boot},${this.seq},${us}${origin !== finish ? `,${origin}` : ""}`
    );
    setTimeout(() => {
      this.beamBlocked[finish] = false;
      this.tick();
    }, 220);
  }

  triggerSingleGatePass(gateId = 1, forcedMs?: number) {
    if (!this.epoch) return;
    this.seq += 1;
    this.beamBlocked[gateId] = true;
    if (this.seq % 2 === 1) {
      this.singleRunningSincePerf = performance.now();
      this.emit(`E,${gateId},${this.epoch},${this.boot},${this.seq},${Math.round(performance.now() * 1000)}`);
    } else {
      const elapsedMs =
        forcedMs ??
        (this.singleRunningSincePerf !== null
          ? Math.max(800, performance.now() - this.singleRunningSincePerf)
          : 12100 + Math.random() * 2200);
      const us = Math.round(elapsedMs * 1000);
      this.singleRunningSincePerf = null;
      this.emit(`E,${gateId},${this.epoch},${this.boot},${this.seq},${Math.round(performance.now() * 1000)}`);
      this.emit(`R,${gateId},${this.epoch},${this.boot},${this.seq},${us}`);
    }
    this.tick();
    setTimeout(() => {
      this.beamBlocked[gateId] = false;
      this.tick();
    }, 200);
  }

  triggerAbortedRun() {
    if (!this.epoch) return;
    this.pairRunningSincePerf = null;
    this.singleRunningSincePerf = null;
    this.emit("X,0");
    this.tick();
  }

  private tick() {
    this.rxCount += 1;
    const elapsed =
      this.pairRunningSincePerf !== null
        ? Math.floor(performance.now() - this.pairRunningSincePerf) + 1
        : 0;
    this.emit(`M,${this.epoch}`);
    this.emit(
      `C,${this.startGate},${this.finishGate},${this.settings[0]},${this.settings[1]},${this.settings[2]},14,${this.epoch ? 14 : 0},${elapsed}`
    );
    for (const id of [1, 2, 3]) {
      const mv = 11920 - id * 45;
      const pct = 86 - id * 3;
      this.emit(
        `G,${id},${this.beamBlocked[id] ? 1 : 0},1,${mv},185,${pct},0,0,${this.epoch}`
      );
      this.emit(`Q,${id},${this.rxCount * 10},${this.rxCount * 10},20,20,20,0,2,12,2`);
      this.emit(`L,${id},12,480,0`);
    }
  }
}
