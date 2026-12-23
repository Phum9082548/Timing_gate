"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSupabase } from "@/lib/supabase";
import {
  HardwareSimulator,
  Phase3ProtocolState,
  createInitialHardwareSnapshot,
  isGateLive,
  type HardwareSnapshot,
  type NavigatorWithSerial,
  type ParsedRunEvent,
  type ParsedSplitEvent,
  type SerialPortLike,
} from "@/lib/serial";
import { enqueueOutbox, loadOutbox, removeOutboxByHwUid } from "@/lib/outbox";
import { buildCsvDownload, formatPace, formatStopwatchMs, getMiddleGate } from "@/lib/format";
import type { QueueEntry, RunRecord, Runner, Session } from "@/lib/types";
import { SessionGate } from "@/components/admin/SessionGate";
import { AdminSidebar, type AdminView } from "@/components/admin/AdminSidebar";
import { LiveControlView } from "@/components/admin/LiveControlView";
import { HistoryView } from "@/components/admin/HistoryView";
import { LeaderboardTab } from "@/components/admin/LeaderboardTab";
import { HardwareSettingsTab } from "@/components/admin/HardwareSettingsTab";
import { AddRunnerModal } from "@/components/admin/AddRunnerModal";
import { QrCodeBox } from "@/components/QrCodeBox";
import { usePublicOrigin } from "@/lib/publicOrigin";
import { RefreshCw, Terminal } from "lucide-react";
import {
  HardwareLogPanel,
  type HardwareLogEntry,
  type HardwareLogLevel,
  type HardwareLogSource,
} from "@/components/admin/HardwareLogPanel";

const VIEW_TITLES: Record<AdminView, string> = {
  control: "ควบคุมสนาม",
  history: "ประวัติทุกรอบ",
  leaderboard: "อันดับรวม",
  settings: "ตั้งค่าฮาร์ดแวร์",
};

export default function AdminPage() {
  const [session, setSession] = useState<Session | null>(null);
  const [pin, setPin] = useState<string>("");
  const [activeView, setActiveView] = useState<AdminView>("control");
  const [dark, setDark] = useState(false);

  useEffect(() => {
    try {
      if (window.localStorage.getItem("tg.admin.dark") === "1") {
        setDark(true);
      }
    } catch {}
  }, []);

  const [runners, setRunners] = useState<Runner[]>([]);
  const [queue, setQueue] = useState<QueueEntry[]>([]);
  const [runs, setRuns] = useState<RunRecord[]>([]);
  const [tokenMap, setTokenMap] = useState<Record<string, string>>({});
  const [outboxCount, setOutboxCount] = useState(0);

  const [selectedGate, setSelectedGate] = useState(1);
  const [addRunnerOpen, setAddRunnerOpen] = useState(false);
  const [sessionQrOpen, setSessionQrOpen] = useState(false);
  const publicOrigin = usePublicOrigin();

  const protocolRef = useRef<Phase3ProtocolState>(new Phase3ProtocolState());
  const simulatorRef = useRef<HardwareSimulator | null>(null);
  const portRef = useRef<SerialPortLike | null>(null);
  const readerRef = useRef<ReadableStreamDefaultReader<Uint8Array> | null>(null);
  const knownPortRef = useRef<SerialPortLike | null>(null);

  const [hw, setHw] = useState<HardwareSnapshot>(() => createInitialHardwareSnapshot());
  const [nowPerf, setNowPerf] = useState<number>(0);
  const [hasKnownCh343, setHasKnownCh343] = useState(false);
  const [serialSupported, setSerialSupported] = useState(false);

  const [logOpen, setLogOpen] = useState(false);
  const [logs, setLogs] = useState<HardwareLogEntry[]>([]);
  const [includeHeartbeat, setIncludeHeartbeat] = useState(false);
  const includeHeartbeatRef = useRef(false);
  const logIdRef = useRef(1);
  const [usbInfo, setUsbInfo] = useState("—");
  const lastTelemetryErrRef = useRef<string>("");
  const pushTelemetryRef = useRef<() => void>(() => {});

  const toggleIncludeHeartbeat = useCallback((next: boolean) => {
    includeHeartbeatRef.current = next;
    setIncludeHeartbeat(next);
  }, []);

  const pushLog = useCallback(
    (level: HardwareLogLevel, source: HardwareLogSource, message: string) => {
      const now = new Date();
      const ts = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(
        2,
        "0"
      )}:${String(now.getSeconds()).padStart(2, "0")}.${String(now.getMilliseconds()).padStart(
        3,
        "0"
      )}`;
      const entry: HardwareLogEntry = {
        id: logIdRef.current++,
        ts,
        level,
        source,
        message,
      };
      setLogs((prev) => [entry, ...prev].slice(0, 400));
      if (level === "error") {
        console.error("[TimingGate]", source, message);
      } else if (level === "warn") {
        console.warn("[TimingGate]", source, message);
      }
    },
    []
  );

  const logIncomingLine = useCallback(
    (raw: string, parsed: boolean, isSim: boolean) => {
      const text = raw.trim();
      if (!text) return;
      const src: HardwareLogSource = isSim ? "sim" : "serial";
      if (!parsed) {
        pushLog("warn", src, `[UNPARSED] ${text}`);
        return;
      }
      if (
        text.startsWith("M,") ||
        text.startsWith("C,") ||
        text.startsWith("G,") ||
        text.startsWith("Q,") ||
        text.startsWith("L,")
      ) {
        if (includeHeartbeatRef.current) {
          pushLog("rx", src, text);
        }
        return;
      }
      if (text.startsWith("X,")) {
        const notice = protocolRef.current.snapshot.notice;
        pushLog("error", src, `${text} -> ${notice}`);
        return;
      }
      if (text.startsWith("B,")) {
        pushLog("warn", src, `Gate reboot: ${text}`);
        return;
      }
      if (
        text.startsWith("R,") ||
        text.startsWith("E,") ||
        text.startsWith("P,") ||
        text === "D,1" ||
        text.startsWith("[MASTER]") ||
        text.startsWith("[LINK]") ||
        text.startsWith("[RF]")
      ) {
        pushLog("rx", src, text);
      }
    },
    [pushLog]
  );

  const refreshData = useCallback(
    async (sessionId: string) => {
      const sb = getSupabase();
      const [rRes, qRes, runsRes] = await Promise.all([
        sb.from("tg_runners").select("*").eq("session_id", sessionId).order("created_at", { ascending: true }),
        sb.from("tg_queue_entries").select("*").eq("session_id", sessionId).order("position", { ascending: true }),
        sb
          .from("tg_runs")
          .select("*")
          .eq("session_id", sessionId)
          .order("recorded_at", { ascending: false })
          .limit(250),
      ]);
      if (rRes.error) pushLog("error", "db", `refreshData(tg_runners): ${rRes.error.message}`);
      if (qRes.error) pushLog("error", "db", `refreshData(tg_queue_entries): ${qRes.error.message}`);
      if (runsRes.error) pushLog("error", "db", `refreshData(tg_runs): ${runsRes.error.message}`);
      if (rRes.data) setRunners(rRes.data as Runner[]);
      if (qRes.data) setQueue(qRes.data as QueueEntry[]);
      if (runsRes.data) setRuns(runsRes.data as RunRecord[]);
    },
    [pushLog]
  );

  const flushOutbox = useCallback(async () => {
    if (!session || !pin) return;
    const pending = loadOutbox().filter((item) => item.session_id === session.id);
    setOutboxCount(pending.length);
    if (!pending.length) return;
    const sb = getSupabase();
    let flushedCount = 0;
    for (const item of pending) {
      try {
        const { error } = await sb.rpc("tg_admin_record_run", {
          p_session_id: item.session_id,
          p_pin: pin,
          p_hw_uid: item.hw_uid,
          p_origin_gate: item.origin_gate,
          p_finish_gate: item.finish_gate,
          p_duration_us: item.duration_us,
          p_recorded_at: item.recorded_at,
        });
        if (error) {
          pushLog("error", "db", `flushOutbox(${item.hw_uid}): ${error.message}`);
          continue;
        }
        removeOutboxByHwUid(item.hw_uid);
        flushedCount += 1;
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        pushLog("error", "db", `flushOutbox(${item.hw_uid}): ${msg}`);
        break;
      }
    }
    if (flushedCount > 0) {
      pushLog("info", "db", `ซิงค์ข้อมูลค้างจาก Outbox สำเร็จ ${flushedCount} รายการ`);
    }
    setOutboxCount(loadOutbox().filter((item) => item.session_id === session.id).length);
    await refreshData(session.id);
  }, [session, pin, refreshData, pushLog]);

  const handleIncomingRun = useCallback(
    async (ev: ParsedRunEvent) => {
      pushTelemetryRef.current();
      pushLog(
        "info",
        "run",
        `รับรอบวิ่ง ${ev.hw_uid} (${ev.duration_ms.toFixed(3)} ms, เกต ${ev.origin_gate} -> ${ev.finish_gate})`
      );
      if (!session || !pin) return;
      const recordedAt = new Date().toISOString();
      try {
        const { error } = await getSupabase().rpc("tg_admin_record_run", {
          p_session_id: session.id,
          p_pin: pin,
          p_hw_uid: ev.hw_uid,
          p_origin_gate: ev.origin_gate,
          p_finish_gate: ev.finish_gate,
          p_duration_us: ev.duration_us,
          p_recorded_at: recordedAt,
        });
        if (error) throw new Error(error.message);
        pushLog("info", "db", `บันทึกรอบ ${ev.hw_uid} ลงฐานข้อมูลสำเร็จ`);
        await refreshData(session.id);
      } catch (e) {
        const msg = e instanceof Error ? e.message : String(e);
        pushLog("error", "db", `tg_admin_record_run failed: ${msg} · เก็บลง Outbox ชั่วคราว`);
        const next = enqueueOutbox({
          hw_uid: ev.hw_uid,
          session_id: session.id,
          origin_gate: ev.origin_gate,
          finish_gate: ev.finish_gate,
          duration_us: ev.duration_us,
          recorded_at: recordedAt,
        });
        setOutboxCount(next.filter((x) => x.session_id === session.id).length);
      }
    },
    [session, pin, refreshData, pushLog]
  );

  const handleIncomingSplit = useCallback(
    (ev: ParsedSplitEvent) => {
      pushLog(
        "info",
        "run",
        `ผ่านเกตกลาง G${ev.gate_id} (Split 1: ${ev.split_ms.toFixed(0)} ms)`
      );
      pushTelemetryRef.current();
    },
    [pushLog]
  );

  useEffect(() => {
    protocolRef.current.setCallbacks({
      onRun: (ev) => void handleIncomingRun(ev),
      onSplit: (ev) => handleIncomingSplit(ev),
    });
  }, [handleIncomingRun, handleIncomingSplit]);

  useEffect(() => {
    const nav = navigator as unknown as NavigatorWithSerial;
    setSerialSupported(Boolean(nav.serial));
    if (nav.serial?.getPorts) {
      nav.serial
        .getPorts()
        .then((ports) => {
          const ch343 = ports.filter((d) => {
            const info = d.getInfo();
            return info.usbVendorId === 0x1a86 && info.usbProductId === 0x55d3;
          });
          if (ch343.length === 1) {
            knownPortRef.current = ch343[0];
            setHasKnownCh343(true);
          }
        })
        .catch(() => {});
    }
    return () => simulatorRef.current?.stop();
  }, []);

  useEffect(() => {
    if (!hw.connected) return;
    const timer = setInterval(() => {
      const now = performance.now();
      setNowPerf(now);
      if (protocolRef.current.refreshStale(now)) {
        if (protocolRef.current.snapshot.usbStale) {
          pushLog("warn", "usb", "Master ไม่ตอบสนองเกิน 3 วินาที (USB stale)");
        } else {
          pushLog("info", "usb", "Master กลับมาตอบสนองปกติ (USB recovered)");
        }
        setHw({ ...protocolRef.current.snapshot });
      }
    }, 100);
    return () => clearInterval(timer);
  }, [hw.connected, pushLog]);

  useEffect(() => {
    if (!session) return;
    const sessionId = session.id;
    void refreshData(sessionId);
    setOutboxCount(loadOutbox().filter((x) => x.session_id === sessionId).length);

    const sb = getSupabase();
    const channel = sb
      .channel(`admin-session-${sessionId}`)
      .on(
        "postgres_changes",
        { event: "UPDATE", schema: "public", table: "tg_sessions", filter: `id=eq.${sessionId}` },
        (payload) => {
          const next = payload.new as Partial<Session> | null | undefined;
          if (next && typeof next.id === "string" && next.id.length > 0) {
            setSession((prev) => (prev && prev.id === next.id ? { ...prev, ...next } : prev));
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tg_runners", filter: `session_id=eq.${sessionId}` },
        () => void refreshData(sessionId)
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tg_queue_entries", filter: `session_id=eq.${sessionId}` },
        () => void refreshData(sessionId)
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "tg_runs", filter: `session_id=eq.${sessionId}` },
        () => void refreshData(sessionId)
      )
      .subscribe();

    const onOnline = () => void flushOutbox();
    window.addEventListener("online", onOnline);
    return () => {
      window.removeEventListener("online", onOnline);
      sb.removeChannel(channel);
    };
  }, [session?.id, refreshData, flushOutbox]);

  const pushTelemetryNow = useCallback(() => {
    if (!session || !pin) return;
    const snap = protocolRef.current.snapshot;
    if (!snap.connected) return;
    const now = performance.now();
    let gateOnlineMask = 0;
    let gateBeamMask = 0;
    const gateRows = [1, 2, 3].map((id) => {
      const g = snap.gates[id];
      const q = snap.quality[id];
      const online = isGateLive(snap, id, now);
      const beamBlocked = Boolean(g?.beam);
      if (online) gateOnlineMask |= 1 << id;
      if (beamBlocked) gateBeamMask |= 1 << id;
      return {
        gate_id: id,
        online,
        beam_blocked: beamBlocked,
        power_valid: Boolean(g?.valid),
        voltage_mv: g?.mv ?? 0,
        current_ma: g?.ma ?? 0,
        battery_pct: g?.pct ?? -1,
        route_path: g?.path ?? 0,
        link_ok_20: q?.ok ?? 0,
        link_samples_20: q?.samples ?? 0,
        pa_level: q?.pa ?? 0,
        gate_pa_level: q?.gatePA ?? 0,
        synced: Boolean(snap.settings.syncedMask & (1 << id)),
        applied: Boolean(snap.settings.appliedMask & (1 << id)),
      };
    });

    const pairRunningSinceIso =
      snap.settings.pairSinceMs !== null
        ? new Date(Date.now() - Math.max(0, now - snap.settings.pairSinceMs)).toISOString()
        : null;

    const startGate = snap.settings.active[0];
    const finishGate = snap.settings.active[1];

    void getSupabase()
      .rpc("tg_admin_upsert_telemetry", {
        p_session_id: session.id,
        p_pin: pin,
        p_gates: gateRows,
        p_live_state: {
          master_online: snap.connected && !snap.usbStale,
          timing_mode: snap.epoch !== 0,
          epoch: snap.epoch,
          applied_mask: snap.settings.appliedMask,
          synced_mask: snap.settings.syncedMask,
          pair_running_since_iso: pairRunningSinceIso,
          pair_last_ms: snap.settings.pairResultMs || null,
          course_start_gate: startGate,
          course_finish_gate: finishGate,
          course_mid_gate: getMiddleGate(startGate, finishGate),
          pair_split1_ms: snap.settings.pairSplit1Ms,
          pair_last_split1_ms: snap.settings.pairLastSplit1Ms,
          pair_last_split2_ms: snap.settings.pairLastSplit2Ms,
          gate_online_mask: gateOnlineMask,
          gate_beam_mask: gateBeamMask,
          last_event_at: new Date().toISOString(),
        },
      })
      .then(({ error }) => {
        if (error) {
          if (error.message !== lastTelemetryErrRef.current) {
            lastTelemetryErrRef.current = error.message;
            pushLog("error", "db", `tg_admin_upsert_telemetry: ${error.message}`);
          }
        } else {
          lastTelemetryErrRef.current = "";
        }
      });
  }, [session, pin, pushLog]);

  useEffect(() => {
    pushTelemetryRef.current = pushTelemetryNow;
  }, [pushTelemetryNow]);

  useEffect(() => {
    if (!session || !pin) return;
    const timer = setInterval(() => {
      pushTelemetryNow();
    }, 1200);
    return () => clearInterval(timer);
  }, [session, pin, pushTelemetryNow]);

  async function sendCommand(cmd: string) {
    const isSim = protocolRef.current.snapshot.simulated;
    pushLog("tx", isSim ? "sim" : "serial", `TX: ${cmd.replace(/\r?\n/g, "\\n")}`);
    if (isSim && simulatorRef.current) {
      simulatorRef.current.sendCommand(cmd);
      return;
    }
    const port = portRef.current;
    if (!port?.writable || port.writable.locked) {
      pushLog("warn", "usb", `ส่งคำสั่งไม่สำเร็จ (พอร์ตไม่พร้อมหรือถูกล็อก): ${cmd.trim()}`);
      return;
    }
    const writer = port.writable.getWriter();
    try {
      await writer.write(new TextEncoder().encode(cmd));
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      pushLog("error", "usb", `เขียนคำสั่งผ่าน USB ไม่สำเร็จ: ${msg}`);
    } finally {
      writer.releaseLock();
    }
  }

  async function connectUsb(useKnown = false) {
    const nav = navigator as unknown as NavigatorWithSerial;
    if (!nav.serial) {
      pushLog("error", "usb", "เบราว์เซอร์นี้ไม่รองรับ Web Serial API");
      return;
    }
    simulatorRef.current?.stop();
    simulatorRef.current = null;

    let device: SerialPortLike | null = null;
    let opened = false;
    let connectErrMsg: string | null = null;
    let noDataTimer: ReturnType<typeof setTimeout> | null = null;
    let rxBytes = 0;
    try {
      device = useKnown && knownPortRef.current ? knownPortRef.current : await nav.serial.requestPort();
      const info = device.getInfo();
      const vid =
        info.usbVendorId !== undefined
          ? info.usbVendorId.toString(16).toUpperCase().padStart(4, "0")
          : "????";
      const pid =
        info.usbProductId !== undefined
          ? info.usbProductId.toString(16).toUpperCase().padStart(4, "0")
          : "????";
      const vidPid = `VID:${vid} PID:${pid}`;
      const isEspNativeUsb = info.usbVendorId === 0x303a && info.usbProductId === 0x1001;
      setUsbInfo(vidPid);
      pushLog("info", "usb", `เปิดพอร์ต USB (${vidPid}) ที่ 115200 baud...`);

      await device.open({ baudRate: 115200 });
      opened = true;
      portRef.current = device;
      if (typeof device.setSignals === "function") {
        try {
          await device.setSignals({ dataTerminalReady: true, requestToSend: false });
          pushLog("info", "usb", "ตั้งสัญญาณ DTR=ON, RTS=OFF สำเร็จ");
        } catch (sigErr) {
          const sigMsg = sigErr instanceof Error ? sigErr.message : String(sigErr);
          pushLog("warn", "usb", `ตั้งสัญญาณ DTR/RTS ไม่สำเร็จ: ${sigMsg}`);
        }
      }

      const reader = device.readable?.getReader();
      if (!reader) throw new Error("Readable stream unavailable");
      readerRef.current = reader;
      protocolRef.current.reset(true, false);
      setHw({ ...protocolRef.current.snapshot });

      // Wait briefly so ESP32-S3 USB-CDC / UART bridge finishes settling before sending '?'
      await new Promise((resolve) => setTimeout(resolve, 250));
      if (portRef.current !== device) return;

      pushLog("info", "usb", "เชื่อมต่อ USB สำเร็จ · ส่งคำสั่ง ?");
      await sendCommand("?");

      noDataTimer = setTimeout(() => {
        if (rxBytes === 0 && portRef.current === device) {
          const hint = isEspNativeUsb
            ? "พบพอร์ต ESP32-S3 Native USB (303A:1001) แต่ไม่มีข้อมูลส่งกลับ · ลองย้ายสายไปช่อง UART หรือแฟลชเฟิร์มแวร์แบบเปิด USB CDC On Boot"
            : "เชื่อมต่อได้แต่ยังไม่ได้รับข้อมูล (0 bytes) เกิน 3.5 วินาที · ตรวจว่าแฟลช TimingGateMaster.ino แล้วและไม่มี Serial Monitor เปิดค้าง";
          pushLog("warn", "usb", hint);
          protocolRef.current.snapshot.notice = hint;
          setHw({ ...protocolRef.current.snapshot });
        }
      }, 3500);

      const decoder = new TextDecoder();
      let buffer = "";
      while (true) {
        const { value, done } = await reader.read();
        if (done) {
          pushLog("warn", "usb", "USB stream ปิดการเชื่อมต่อ (EOF)");
          break;
        }
        if (value && value.byteLength > 0) {
          const isFirstChunk = rxBytes === 0;
          rxBytes += value.byteLength;
          if (isFirstChunk) {
            if (noDataTimer) {
              clearTimeout(noDataTimer);
              noDataTimer = null;
            }
            pushLog("info", "usb", `รับข้อมูลชุดแรกจาก USB (${value.byteLength} bytes)`);
          }
        }
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split("\n");
        buffer = lines.pop() ?? "";
        let changed = false;
        let urgentTelemetry = false;
        const now = performance.now();
        for (const entry of lines) {
          const prevRunning = protocolRef.current.snapshot.settings.pairSinceMs !== null;
          const prevEpoch = protocolRef.current.snapshot.epoch;
          const ok = protocolRef.current.feedLine(entry, now);
          logIncomingLine(entry, ok, false);
          if (ok) {
            changed = true;
            const curRunning = protocolRef.current.snapshot.settings.pairSinceMs !== null;
            const curEpoch = protocolRef.current.snapshot.epoch;
            if (curRunning !== prevRunning || curEpoch !== prevEpoch) {
              urgentTelemetry = true;
            }
          }
        }
        if (changed) setHw({ ...protocolRef.current.snapshot });
        if (urgentTelemetry) pushTelemetryRef.current();
        if (buffer.length > 4096) buffer = "";
      }
    } catch (e) {
      const msg = e instanceof Error ? e.message : "เชื่อมต่อ USB ไม่สำเร็จ";
      if (String(msg).includes("No port selected")) {
        pushLog("info", "usb", "ผู้ใช้ยกเลิกการเลือกพอร์ต USB");
      } else {
        connectErrMsg = `อ่านพอร์ตไม่ได้: ${msg}`;
        pushLog("error", "usb", connectErrMsg);
      }
    } finally {
      if (noDataTimer) {
        clearTimeout(noDataTimer);
        noDataTimer = null;
      }
      if (readerRef.current) {
        try {
          readerRef.current.releaseLock();
        } catch {}
        readerRef.current = null;
      }
      portRef.current = null;
      if (opened && device) {
        try {
          await device.close();
        } catch {}
      }
      protocolRef.current.reset(false, false);
      if (connectErrMsg) {
        protocolRef.current.snapshot.notice = connectErrMsg;
      }
      setUsbInfo("—");
      setHw({ ...protocolRef.current.snapshot });
    }
  }

  async function disconnectUsb() {
    pushLog("info", "usb", "ผู้ใช้สั่งตัดการเชื่อมต่อ USB");
    if (readerRef.current) {
      try {
        await readerRef.current.cancel();
      } catch {}
    }
  }

  function toggleSimulator() {
    if (protocolRef.current.snapshot.simulated) {
      simulatorRef.current?.stop();
      simulatorRef.current = null;
      protocolRef.current.reset(false, false);
      setHw({ ...protocolRef.current.snapshot });
      pushLog("info", "sim", "หยุดโหมดจำลองฮาร์ดแวร์");
      return;
    }
    protocolRef.current.reset(true, true);
    pushLog("info", "sim", "เริ่มโหมดจำลองฮาร์ดแวร์ (Simulator)");
    const sim = new HardwareSimulator((line) => {
      const prevRunning = protocolRef.current.snapshot.settings.pairSinceMs !== null;
      const prevEpoch = protocolRef.current.snapshot.epoch;
      const ok = protocolRef.current.feedLine(line, performance.now());
      logIncomingLine(line, ok, true);
      if (ok) {
        setHw({ ...protocolRef.current.snapshot });
        const curRunning = protocolRef.current.snapshot.settings.pairSinceMs !== null;
        const curEpoch = protocolRef.current.snapshot.epoch;
        if (curRunning !== prevRunning || curEpoch !== prevEpoch) {
          pushTelemetryRef.current();
        }
      }
    });
    simulatorRef.current = sim;
    sim.start();
    if (session && session.gate_mode === "cross_gate") {
      sim.sendCommand(`!${session.start_gate},${session.finish_gate},8,8,8\n`);
    }
    setHw({ ...protocolRef.current.snapshot });
  }

  async function loadTokens() {
    if (!session || !pin) return;
    const { data, error } = await getSupabase().rpc("tg_admin_list_runner_tokens", {
      p_session_id: session.id,
      p_pin: pin,
    });
    if (error) {
      pushLog("error", "db", `tg_admin_list_runner_tokens: ${error.message}`);
      return;
    }
    if (Array.isArray(data)) {
      const next: Record<string, string> = {};
      for (const row of data as Array<{ runner_id: string; share_token: string }>) {
        next[row.runner_id] = row.share_token;
      }
      setTokenMap(next);
    }
  }

  async function updateSession(patch: Partial<Session>) {
    if (!session || !pin) return;
    const { data, error } = await getSupabase().rpc("tg_admin_update_session", {
      p_session_id: session.id,
      p_pin: pin,
      p_title: patch.title ?? session.title,
      p_distance_m: patch.distance_m ?? session.distance_m,
      p_mode: patch.mode ?? session.mode,
      p_gate_mode: patch.gate_mode ?? session.gate_mode,
      p_start_gate: patch.start_gate ?? session.start_gate,
      p_finish_gate: patch.finish_gate ?? session.finish_gate,
      p_allow_self_queue: patch.allow_self_queue ?? session.allow_self_queue,
      p_auto_advance: patch.auto_advance ?? session.auto_advance,
      p_status: patch.status ?? session.status,
    });
    if (error) {
      pushLog("error", "db", `tg_admin_update_session: ${error.message}`);
      return;
    }
    if (data) setSession(data as Session);
  }

  function exportCsvNow() {
    if (!session) return;
    const runnerMap = new Map<string, Runner>();
    for (const r of runners) runnerMap.set(r.id, r);
    const best = new Map<string, { run: RunRecord; count: number }>();
    for (const run of runs) {
      if (run.status !== "valid" || !run.runner_id || run.duration_us <= 0) continue;
      if (Number(run.distance_m) !== Number(session.distance_m)) continue;
      const cur = best.get(run.runner_id);
      if (!cur) best.set(run.runner_id, { run, count: 1 });
      else {
        cur.count += 1;
        if (run.duration_us < cur.run.duration_us) cur.run = run;
      }
    }
    const sorted = Array.from(best.entries()).sort(
      (a, b) => a[1].run.duration_us - b[1].run.duration_us
    );
    const csv = buildCsvDownload(
      ["อันดับ", "Bib", "ชื่อนักวิ่ง", "เพศ", "รุ่นอายุ", "ระยะ(m)", "เวลาที่ดีที่สุด", "Pace", "จำนวนรอบ"],
      sorted.map(([rid, info], idx) => {
        const r = runnerMap.get(rid);
        return [
          idx + 1,
          r?.bib_no ?? "",
          r?.display_name ?? "",
          r?.gender ?? "",
          r?.age_group ?? "",
          info.run.distance_m,
          formatStopwatchMs(Number(info.run.duration_ms)),
          formatPace(info.run.pace_sec_per_km),
          info.count,
        ];
      })
    );
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `timing-gate-${session.code}-${session.distance_m}m.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const unassignedCount = useMemo(
    () => runs.filter((r) => !r.runner_id && r.status === "valid").length,
    [runs]
  );

  const errorCount = useMemo(
    () => logs.filter((l) => l.level === "error").length,
    [logs]
  );

  if (!session) {
    return (
      <SessionGate
        onUnlocked={(unlocked, adminPin) => {
          setSession(unlocked);
          setPin(adminPin);
        }}
      />
    );
  }

  const joinUrl = `${publicOrigin.origin}/join/${session.code}`;

  return (
    <div
      className={`min-h-screen bg-[var(--bg-grouped)] text-[var(--label)] lg:flex ${
        dark ? "tg-dark" : ""
      }`}
    >
      <AdminSidebar
        session={session}
        activeView={activeView}
        onChangeView={setActiveView}
        hw={hw}
        nowPerf={nowPerf}
        selectedGate={selectedGate}
        onSelectGate={setSelectedGate}
        unassignedCount={unassignedCount}
        hasKnownCh343={hasKnownCh343}
        serialSupported={serialSupported}
        dark={dark}
        onConnectUsb={(k) => void connectUsb(Boolean(k))}
        onDisconnectUsb={() => void disconnectUsb()}
        onToggleSim={toggleSimulator}
        onSendCommand={(c) => void sendCommand(c)}
        onOpenAddRunner={() => setAddRunnerOpen(true)}
        onOpenSessionQr={() => setSessionQrOpen(true)}
        onSwitchSession={() => {
          sessionStorage.removeItem("tg.admin.sessionId");
          sessionStorage.removeItem("tg.admin.pin");
          setSession(null);
          setPin("");
        }}
      />

      <div className="flex-1">
        {/* Top Toolbar (floating glass layer per HIG liquid-glass.md) */}
        <header className="tg-glass sticky top-0 z-20 flex flex-wrap items-center justify-between gap-3 border-b px-6 py-3.5">
          <h1 className="text-[18px] font-bold tracking-tight">{VIEW_TITLES[activeView]}</h1>

          {/* Segmented Distance Pill: 100 ม. | 200 ม. | 400 ม. */}
          <div className="inline-flex rounded-[12px] bg-[var(--fill-2)] p-1">
            {[100, 200, 400].map((d) => {
              const active = Number(session.distance_m) === d;
              return (
                <button
                  key={d}
                  type="button"
                  onClick={() => void updateSession({ distance_m: d })}
                  className={`min-h-[30px] rounded-[9px] px-3.5 py-1 text-[13px] font-semibold transition ${
                    active
                      ? dark
                        ? "bg-[#48484a] text-white shadow-2xs"
                        : "bg-white text-black shadow-2xs"
                      : "text-[var(--label-2)] hover:text-[var(--label)]"
                  }`}
                >
                  {d} ม.
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {outboxCount > 0 && (
              <button
                type="button"
                onClick={() => void flushOutbox()}
                className="inline-flex min-h-[34px] items-center gap-1 rounded-full bg-[#c93400] px-3.5 py-1.5 text-[12px] font-semibold text-white"
              >
                <RefreshCw className="h-3.5 w-3.5" /> ซิงค์ค้าง {outboxCount}
              </button>
            )}
            <button
              type="button"
              onClick={() => setLogOpen((v) => !v)}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition ${
                logOpen
                  ? "bg-[var(--accent-fill)] text-white"
                  : "bg-[var(--fill-2)] text-[var(--label)] hover:opacity-80"
              }`}
            >
              <Terminal className="h-3.5 w-3.5" />
              Log ฮาร์ดแวร์
              {errorCount > 0 && (
                <span className="rounded-full bg-[#d70015] px-1.5 py-0.5 text-[11px] font-bold text-white tabular-nums">
                  {errorCount}
                </span>
              )}
            </button>
            <button
              type="button"
              onClick={() =>
                setDark((d) => {
                  const next = !d;
                  try {
                    window.localStorage.setItem("tg.admin.dark", next ? "1" : "0");
                  } catch {}
                  return next;
                })
              }
              className="min-h-[34px] rounded-full bg-[var(--fill-2)] px-3.5 py-1.5 text-[12px] font-semibold text-[var(--label)] transition hover:opacity-80"
            >
              {dark ? "โหมดสว่าง" : "โหมดมืด"}
            </button>
            <button
              type="button"
              onClick={exportCsvNow}
              className="min-h-[34px] rounded-full bg-[var(--accent-fill)] px-4 py-1.5 text-[12px] font-semibold text-white transition hover:bg-[var(--accent-fill-hover)]"
            >
              ส่งออก CSV
            </button>
          </div>
        </header>

        <main className="mx-auto max-w-5xl p-6">
          {activeView === "control" && (
            <LiveControlView
              session={session}
              hw={hw}
              nowPerf={nowPerf}
              simulator={simulatorRef.current}
              runners={runners}
              queue={queue}
              runs={runs}
              tokenMap={tokenMap}
              dark={dark}
              onSendCommand={(c) => void sendCommand(c)}
              onUpdateSession={updateSession}
              onLoadTokens={loadTokens}
              onQueueAction={async (action, entryId) => {
                const { error } = await getSupabase().rpc("tg_admin_queue_action", {
                  p_session_id: session.id,
                  p_pin: pin,
                  p_action: action,
                  p_entry_id: entryId ?? null,
                });
                if (error) pushLog("error", "db", `tg_admin_queue_action(${action}): ${error.message}`);
                await refreshData(session.id);
              }}
              onEnqueueRunner={async (runnerId, slot = "waiting") => {
                const { error } = await getSupabase().rpc("tg_admin_enqueue_runner", {
                  p_session_id: session.id,
                  p_pin: pin,
                  p_runner_id: runnerId,
                  p_slot: slot,
                });
                if (error) pushLog("error", "db", `tg_admin_enqueue_runner(${slot}): ${error.message}`);
                await refreshData(session.id);
              }}
              onVoidRun={async (runId, makeVoid, restoreRunner = false) => {
                const { error } = await getSupabase().rpc("tg_admin_void_run", {
                  p_session_id: session.id,
                  p_pin: pin,
                  p_run_id: runId,
                  p_void: makeVoid,
                  p_restore_runner: restoreRunner,
                });
                if (error) pushLog("error", "db", `tg_admin_void_run: ${error.message}`);
                await refreshData(session.id);
              }}
              onDeleteRun={async (runId) => {
                const { error } = await getSupabase().rpc("tg_admin_delete_run", {
                  p_session_id: session.id,
                  p_pin: pin,
                  p_run_id: runId,
                });
                if (error) {
                  pushLog("error", "db", `tg_admin_delete_run: ${error.message}`);
                  throw new Error(error.message);
                }
                pushLog("info", "db", `ลบสถิติรอบ ${runId.slice(0, 8)} ถาวรแล้ว`);
                await refreshData(session.id);
              }}
              onAssignRun={async (runId, runnerId) => {
                const { error } = await getSupabase().rpc("tg_admin_assign_run", {
                  p_session_id: session.id,
                  p_pin: pin,
                  p_run_id: runId,
                  p_runner_id: runnerId,
                });
                if (error) pushLog("error", "db", `tg_admin_assign_run: ${error.message}`);
                await refreshData(session.id);
              }}
            />
          )}

          {activeView === "history" && (
            <HistoryView
              runners={runners}
              runs={runs}
              dark={dark}
              onVoidRun={async (runId, makeVoid) => {
                const { error } = await getSupabase().rpc("tg_admin_void_run", {
                  p_session_id: session.id,
                  p_pin: pin,
                  p_run_id: runId,
                  p_void: makeVoid,
                  p_restore_runner: false,
                });
                if (error) pushLog("error", "db", `tg_admin_void_run: ${error.message}`);
                await refreshData(session.id);
              }}
              onDeleteRun={async (runId) => {
                const { error } = await getSupabase().rpc("tg_admin_delete_run", {
                  p_session_id: session.id,
                  p_pin: pin,
                  p_run_id: runId,
                });
                if (error) {
                  pushLog("error", "db", `tg_admin_delete_run: ${error.message}`);
                  throw new Error(error.message);
                }
                pushLog("info", "db", `ลบสถิติรอบ ${runId.slice(0, 8)} ถาวรแล้ว`);
                await refreshData(session.id);
              }}
              onAssignRun={async (runId, runnerId) => {
                const { error } = await getSupabase().rpc("tg_admin_assign_run", {
                  p_session_id: session.id,
                  p_pin: pin,
                  p_run_id: runId,
                  p_runner_id: runnerId,
                });
                if (error) pushLog("error", "db", `tg_admin_assign_run: ${error.message}`);
                await refreshData(session.id);
              }}
            />
          )}

          {activeView === "leaderboard" && (
            <LeaderboardTab session={session} runners={runners} runs={runs} dark={dark} />
          )}

          {activeView === "settings" && (
            <HardwareSettingsTab
              session={session}
              hw={hw}
              nowPerf={nowPerf}
              dark={dark}
              onSendCommand={(c) => void sendCommand(c)}
              onUpdateSession={updateSession}
            />
          )}
        </main>
      </div>

      {/* Add Runner / CSV Modal */}
      <AddRunnerModal
        open={addRunnerOpen}
        dark={dark}
        onClose={() => setAddRunnerOpen(false)}
        onAddRunnersBatch={async (list, enqueue) => {
          const { data, error } = await getSupabase().rpc("tg_admin_add_runners", {
            p_session_id: session.id,
            p_pin: pin,
            p_runners: list,
            p_enqueue: enqueue,
          });
          if (error) {
            pushLog("error", "db", `tg_admin_add_runners: ${error.message}`);
            return;
          }
          if (Array.isArray(data)) {
            setTokenMap((prev) => {
              const next = { ...prev };
              for (const item of data as Array<{ id: string; share_token: string }>) {
                next[item.id] = item.share_token;
              }
              return next;
            });
          }
          await refreshData(session.id);
        }}
      />

      {/* Session Check-in QR Modal */}
      {sessionQrOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-xs">
          <div
            className={`w-full max-w-sm rounded-3xl border p-6 text-center shadow-2xl ${
              dark
                ? "border-white/10 bg-[#1c1c1e] text-white"
                : "border-[#e5e5ea] bg-white text-[#1d1d1f]"
            }`}
          >
            <h3 className="text-lg font-bold">QR เช็กอินหน้าสนาม ({session.code})</h3>
            <p className="mt-1 text-xs text-[var(--label-2)]">
              ให้นักวิ่งสแกนเพื่อกรอกชื่อเข้าคิวเอง หรือ Claim ชื่อจาก CSV
            </p>
            {publicOrigin.isLan && (
              <p className="mt-1.5 text-[11px] font-medium text-[#007aff]">
                {publicOrigin.lanIp
                  ? `ใช้ IP เครื่อง (${publicOrigin.lanIp}) · มือถือต้องต่อ Wi-Fi เดียวกัน`
                  : "กำลังค้นหา LAN IP สำหรับมือถือ..."}
              </p>
            )}
            <div className="mt-4 flex flex-col items-center gap-3">
              <QrCodeBox value={joinUrl} size={210} />
              <code
                className={`rounded-lg px-3 py-1 text-xs ${
                  dark ? "bg-[#2c2c2e] text-neutral-200" : "bg-[#f2f2f7] text-[#1d1d1f]"
                }`}
              >
                {joinUrl}
              </code>
              <button
                type="button"
                onClick={() => navigator.clipboard?.writeText(joinUrl)}
                className="rounded-full bg-[#007aff] px-4 py-1.5 text-xs font-semibold text-white"
              >
                คัดลอกลิงก์เช็กอิน
              </button>
            </div>
            <button
              type="button"
              onClick={() => setSessionQrOpen(false)}
              className={`mt-4 w-full rounded-full py-2 text-sm font-semibold ${
                dark ? "bg-[#2c2c2e] text-white" : "bg-[#f2f2f7] text-[#1d1d1f]"
              }`}
            >
              ปิด
            </button>
          </div>
        </div>
      )}

      <HardwareLogPanel
        open={logOpen}
        onClose={() => setLogOpen(false)}
        logs={logs}
        errorCount={errorCount}
        includeHeartbeat={includeHeartbeat}
        onToggleHeartbeat={toggleIncludeHeartbeat}
        onClear={() => setLogs([])}
        onSendCommand={(c) => void sendCommand(c)}
        hw={hw}
        usbInfo={usbInfo}
        outboxCount={outboxCount}
        sessionCode={session.code}
        dark={dark}
      />
    </div>
  );
}
