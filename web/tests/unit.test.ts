import test from "node:test";
import assert from "node:assert/strict";
import {
  buildCsvDownload,
  courseName,
  formatClockMs,
  formatPace,
  formatSpeed,
  formatStopwatchMs,
  getGateBit,
  getMiddleGate,
  HARDWARE_DEFAULTS,
  HARDWARE_FIELDS,
  parseRunnerCsv,
  routeText,
  setGateBit,
} from "../src/lib/format.ts";
import {
  HardwareSimulator,
  isGateLive,
  Phase3ProtocolState,
  type ParsedRunEvent,
  type ParsedSplitEvent,
} from "../src/lib/serial.ts";
import {
  enqueueOutbox,
  loadOutbox,
  removeOutboxByHwUid,
  saveOutbox,
} from "../src/lib/outbox.ts";

test("TC-UNIT-01: formatClockMs and formatStopwatchMs", () => {
  assert.equal(formatClockMs(0), "00.000");
  assert.equal(formatClockMs(12543), "12.543");
  assert.equal(formatClockMs(65432), "01:05.432");
  assert.equal(formatClockMs(-50), "00.000");

  assert.equal(formatStopwatchMs(0), "00:00.000");
  assert.equal(formatStopwatchMs(12543), "00:12.543");
  assert.equal(formatStopwatchMs(65432), "01:05.432");
});

test("TC-UNIT-02: formatPace and formatSpeed", () => {
  assert.equal(formatPace(null), "—");
  assert.equal(formatPace(0), "—");
  assert.equal(formatPace(125), "2:05 /km");
  assert.equal(formatPace(180), "3:00 /km");

  assert.equal(formatSpeed(null), "—");
  assert.equal(formatSpeed(0), "—");
  assert.equal(formatSpeed(8.0), "8.00 m/s (28.8 km/h)");
});

test("TC-UNIT-03: routeText and courseName", () => {
  assert.equal(routeText(1, 0), "Master → G1");
  assert.equal(routeText(1, 1), "Master → G2 → G1");
  assert.equal(routeText(1, 2), "Master → G3 → G1");
  assert.equal(routeText(1, 3), "Master → G2 → G3 → G1");
  assert.equal(routeText(1, 4), "Master → G3 → G2 → G1");

  assert.equal(courseName(0, 0), "แยกแต่ละเกต");
  assert.equal(courseName(1, 1), "เกต 1 เริ่มและจบ");
  assert.equal(courseName(1, 2), "เกต 1 → เกต 2");
  assert.equal(courseName(1, 3), "เกต 1 → เกต 2 → เกต 3");
  assert.equal(getMiddleGate(1, 3), 2);
  assert.equal(getMiddleGate(3, 1), 2);
  assert.equal(getMiddleGate(1, 2), null);
});

test("TC-UNIT-04: 17-bit Phase 3 settings encoding and README vectors", () => {
  // README vector: 328 = green idle (0), red hit (1<<3 = 8), hold 5 (5<<6 = 320) -> 328
  assert.equal(getGateBit(328, 0, 7), 0);
  assert.equal(getGateBit(328, 3, 7), 1);
  assert.equal(getGateBit(328, 6, 7), 5);

  // README vector: 321 = red idle (1), green hit (0<<3 = 0), hold 5 (5<<6 = 320) -> 321
  assert.equal(getGateBit(321, 0, 7), 1);
  assert.equal(getGateBit(321, 3, 7), 0);
  assert.equal(getGateBit(321, 6, 7), 5);

  // Roundtrip every field on default bits = 8
  let bits = HARDWARE_DEFAULTS[2];
  const sampleValues = {
    idle: 4,
    hitColor: 2,
    hold: 5,
    brightness: 2,
    effect: 1,
    mute: 1,
    lockout: 4,
    strip: 1,
  };
  for (const f of HARDWARE_FIELDS) {
    bits = setGateBit(bits, f.shift, f.mask, sampleValues[f.key]);
  }
  for (const f of HARDWARE_FIELDS) {
    assert.equal(getGateBit(bits, f.shift, f.mask), sampleValues[f.key]);
  }
});

test("TC-UNIT-05: parseRunnerCsv handles Thai UTF-8 BOM, headers, bib, and name-only", () => {
  const csv = [
    "\uFEFFbib_no,display_name,gender,age_group",
    "101,สมชาย ใจดี,ชาย,18-29",
    "\"102\",\"พิมพ์ใจ รักวิ่ง\",หญิง,U18",
    "ก้องเกียรติ,ชาย,27 ปี",
    "ณิชา",
  ].join("\r\n");

  const parsed = parseRunnerCsv(csv);
  assert.equal(parsed.length, 4);
  assert.deepEqual(parsed[0], {
    bib_no: "101",
    display_name: "สมชาย ใจดี",
    gender: "ชาย",
    age_group: "18-29",
  });
  assert.deepEqual(parsed[1], {
    bib_no: "102",
    display_name: "พิมพ์ใจ รักวิ่ง",
    gender: "หญิง",
    age_group: "U18",
  });
  assert.deepEqual(parsed[2], {
    bib_no: "",
    display_name: "ก้องเกียรติ",
    gender: "ชาย",
    age_group: "27 ปี",
  });
  assert.deepEqual(parsed[3], {
    bib_no: "",
    display_name: "ณิชา",
    gender: "",
    age_group: "",
  });
});

test("TC-UNIT-06: buildCsvDownload prepends UTF-8 BOM and escapes commas/quotes", () => {
  const out = buildCsvDownload(["อันดับ", "ชื่อ"], [[1, 'สมชาย, "ต้น"']]);
  assert.ok(out.startsWith("\uFEFF"));
  assert.ok(out.includes('"สมชาย, ""ต้น"""'));
});

test("TC-UNIT-07: Phase3ProtocolState parses M, C, G, Q (85%/95% hysteresis), L, P, B, X, D,1", () => {
  const proto = new Phase3ProtocolState();
  proto.snapshot.connected = true;

  assert.equal(proto.feedLine("[MASTER] TimingGateV3 | CH12", 100), true);
  assert.match(proto.snapshot.notice, /Master เริ่มเครื่องใหม่/);

  assert.equal(proto.feedLine("M,555", 200), true);
  assert.equal(proto.snapshot.epoch, 555);

  assert.equal(proto.feedLine("C,1,2,328,321,8,6,6,250", 300), true);
  assert.deepEqual(proto.snapshot.settings.active, [1, 2, 328, 321, 8]);
  assert.equal(proto.snapshot.settings.appliedMask, 6);
  assert.equal(proto.snapshot.settings.syncedMask, 6);
  assert.ok(proto.snapshot.settings.pairSinceMs !== null);

  assert.equal(proto.feedLine("G,1,0,1,12100,150,88,0,0,555", 400), true);
  assert.equal(proto.snapshot.gates[1].mv, 12100);
  assert.equal(proto.snapshot.gates[1].pct, 88);

  // Q hysteresis: 16/20 = 80% (< 85% -> weak=true); 18/20 = 90% (< 95% -> stays weak); 19/20 = 95% -> weak=false
  proto.feedLine("Q,1,100,100,16,20,10,0,2,12,2", 450);
  assert.equal(proto.snapshot.quality[1].weak, true);
  proto.feedLine("Q,1,120,120,18,20,10,0,2,12,2", 460);
  assert.equal(proto.snapshot.quality[1].weak, true);
  proto.feedLine("Q,1,140,140,19,20,10,0,2,12,2", 470);
  assert.equal(proto.snapshot.quality[1].weak, false);

  assert.equal(proto.feedLine("L,1,15,400,1", 480), true);
  assert.equal(proto.snapshot.links[1].outages, 1);

  assert.equal(proto.feedLine("B,1", 490), true);
  assert.match(proto.snapshot.notice, /เกต 1 เริ่มเครื่องใหม่/);

  assert.equal(proto.feedLine("X,0", 500), true);
  assert.equal(proto.snapshot.settings.pairSinceMs, null);

  assert.equal(proto.feedLine("D,1", 510), true);
  assert.equal(proto.snapshot.singleGateOnly, true);

  // Install pulse P only accepted when epoch == 0
  proto.feedLine("M,0", 600);
  assert.equal(proto.feedLine("P,1,999,5,12345", 610), true);
  assert.equal(proto.snapshot.pulses[1].count, 5);
});

test("TC-UNIT-08: Phase3ProtocolState parses R events and deduplicates hw_uid", () => {
  const proto = new Phase3ProtocolState();
  proto.snapshot.connected = true;
  const received: ParsedRunEvent[] = [];
  proto.setCallbacks({ onRun: (ev) => received.push(ev) });

  proto.feedLine("M,777", 100);
  proto.feedLine("R,2,777,9001,1,11450000,1", 200);
  proto.feedLine("R,2,777,9001,1,11450000,1", 250); // duplicate replay
  proto.feedLine("R,1,777,9002,2,12900000", 300); // single-gate

  assert.equal(received.length, 2);
  assert.equal(received[0].hw_uid, "2/777/9001/1");
  assert.equal(received[0].origin_gate, 1);
  assert.equal(received[0].finish_gate, 2);
  assert.equal(received[0].duration_us, 11450000);
  assert.equal(received[1].hw_uid, "1/777/9002/2");
  assert.equal(received[1].origin_gate, 0);
});

test("TC-UNIT-09: refreshStale and isGateLive detect 3000ms USB/gate timeout", () => {
  const proto = new Phase3ProtocolState();
  proto.snapshot.connected = true;
  proto.feedLine("G,1,0,1,12000,100,80,0,0,0", 1000);
  assert.equal(isGateLive(proto.snapshot, 1, 2500), true);
  assert.equal(isGateLive(proto.snapshot, 1, 4100), false);

  assert.equal(proto.refreshStale(2500), false);
  assert.equal(proto.refreshStale(4000), true);
  assert.equal(proto.snapshot.usbStale, true);
});

test("TC-UNIT-10: HardwareSimulator simulates G1->G2 start/finish, single-gate, and X,0 abort", () => {
  const proto = new Phase3ProtocolState();
  proto.snapshot.connected = true;
  proto.snapshot.simulated = true;
  const runs: ParsedRunEvent[] = [];
  proto.setCallbacks({ onRun: (r) => runs.push(r) });

  const sim = new HardwareSimulator((line) => {
    proto.feedLine(line, performance.now());
  });
  sim.start();
  sim.sendCommand("!1,2,8,8,8\n");
  sim.sendCommand("t");
  assert.notEqual(proto.snapshot.epoch, 0);

  sim.triggerCrossGateStart();
  assert.ok(proto.snapshot.settings.pairSinceMs !== null);
  sim.triggerCrossGateFinish(11234);
  assert.equal(runs.length, 1);
  assert.equal(runs[0].origin_gate, 1);
  assert.equal(runs[0].finish_gate, 2);
  assert.equal(runs[0].duration_us, 11234000);

  sim.triggerCrossGateStart();
  sim.triggerAbortedRun();
  assert.equal(proto.snapshot.settings.pairSinceMs, null);

  sim.sendCommand("i");
  sim.sendCommand("!0,0,8,8,8\n");
  sim.sendCommand("t");
  sim.triggerSingleGatePass(1);
  sim.triggerSingleGatePass(1, 13456);
  assert.equal(runs.length, 2);
  assert.equal(runs[1].origin_gate, 0);
  assert.equal(runs[1].finish_gate, 1);
  assert.equal(runs[1].duration_us, 13456000);

  sim.stop();
});

test("TC-UNIT-11: outbox deduplicates by hw_uid and flushes cleanly", () => {
  const store = new Map<string, string>();
  (globalThis as unknown as { window: unknown }).window = {
    localStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => store.set(k, v),
    },
  };

  saveOutbox([]);
  enqueueOutbox({
    hw_uid: "2/1/1/1",
    session_id: "s1",
    origin_gate: 1,
    finish_gate: 2,
    duration_us: 10000000,
    recorded_at: "2026-12-18T00:00:00.000Z",
  });
  enqueueOutbox({
    hw_uid: "2/1/1/1",
    session_id: "s1",
    origin_gate: 1,
    finish_gate: 2,
    duration_us: 10000000,
    recorded_at: "2026-12-18T00:00:00.000Z",
  });
  assert.equal(loadOutbox().length, 1);

  removeOutboxByHwUid("2/1/1/1");
  assert.equal(loadOutbox().length, 0);
});

test("TC-UNIT-12: Hybrid G1->G2->G3 split detection, abort reset, and simulator", () => {
  const proto = new Phase3ProtocolState();
  proto.snapshot.connected = true;
  const splits: ParsedSplitEvent[] = [];
  const runs: ParsedRunEvent[] = [];
  proto.setCallbacks({
    onSplit: (ev) => splits.push(ev),
    onRun: (ev) => runs.push(ev),
  });

  proto.feedLine("M,888", 100);
  proto.feedLine("C,1,3,8,8,8,14,14,1", 1000);
  proto.feedLine("G,2,0,1,12000,150,85,0,0,888", 2000);
  assert.equal(splits.length, 0);

  // Rising edge on G2 beam triggers Split 1 once
  proto.feedLine("G,2,1,1,12000,150,85,0,0,888", 5500);
  proto.feedLine("G,2,1,1,12000,150,85,0,0,888", 5700);
  assert.equal(splits.length, 1);
  assert.equal(splits[0].gate_id, 2);
  assert.equal(splits[0].split_ms, 4500);
  assert.equal(proto.snapshot.settings.pairSplit1Ms, 4500);

  // Finish on G3 locks Split 1 + Split 2 summing to total duration
  proto.feedLine("R,3,888,9001,1,12000000,1", 13000);
  assert.equal(runs.length, 1);
  assert.equal(proto.snapshot.settings.pairResultMs, 12000);
  assert.equal(proto.snapshot.settings.pairLastSplit1Ms, 4500);
  assert.equal(proto.snapshot.settings.pairLastSplit2Ms, 7500);
  assert.equal(proto.snapshot.settings.pairSplit1Ms, null);

  // Finish without G2 beam clears last split values
  proto.feedLine("C,1,3,8,8,8,14,14,1", 14000);
  proto.feedLine("R,3,888,9001,2,11500000,1", 25000);
  assert.equal(proto.snapshot.settings.pairLastSplit1Ms, null);
  assert.equal(proto.snapshot.settings.pairLastSplit2Ms, null);

  // Abort X,0 clears in-flight split
  proto.feedLine("C,1,3,8,8,8,14,14,1", 30000);
  proto.feedLine("G,2,0,1,12000,150,85,0,0,888", 30500);
  proto.feedLine("G,2,1,1,12000,150,85,0,0,888", 33000);
  assert.equal(proto.snapshot.settings.pairSplit1Ms, 3000);
  proto.feedLine("X,0", 34000);
  assert.equal(proto.snapshot.settings.pairSplit1Ms, null);

  // HardwareSimulator 3-gate flow
  const simProto = new Phase3ProtocolState();
  simProto.snapshot.connected = true;
  simProto.snapshot.simulated = true;
  const sim = new HardwareSimulator((line) => {
    simProto.feedLine(line, performance.now());
  });
  sim.start();
  sim.sendCommand("!1,3,8,8,8\n");
  sim.sendCommand("t");
  sim.triggerCrossGateStart();
  sim.triggerCrossGateSplit(2);
  sim.triggerCrossGateFinish(10500);
  assert.equal(simProto.snapshot.settings.pairResultMs, 10500);
  assert.ok(simProto.snapshot.settings.pairLastSplit1Ms !== null);
  assert.ok(simProto.snapshot.settings.pairLastSplit2Ms !== null);
  assert.equal(
    (simProto.snapshot.settings.pairLastSplit1Ms ?? 0) +
      (simProto.snapshot.settings.pairLastSplit2Ms ?? 0),
    10500
  );
  sim.stop();
});
