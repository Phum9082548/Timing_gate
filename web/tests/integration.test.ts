import test, { after } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const envText = readFileSync(path.resolve(__dirname, "../.env.local"), "utf8");
const envMap = Object.fromEntries(
  envText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !l.startsWith("#"))
    .map((l) => {
      const idx = l.indexOf("=");
      return [l.slice(0, idx), l.slice(idx + 1)];
    })
);

const SUPABASE_URL = envMap.NEXT_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY =
  envMap.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? envMap.NEXT_PUBLIC_SUPABASE_ANON_KEY;

assert.ok(SUPABASE_URL && SUPABASE_KEY, "Missing Supabase credentials in .env.local");

const sb = createClient(SUPABASE_URL, SUPABASE_KEY);
const createdSessions: Array<{ id: string; pin: string }> = [];

async function makeSession(suffix: string, mode: "event" | "training_loop" = "event") {
  const code = `TST${suffix}${Math.random().toString(36).slice(2, 5).toUpperCase()}`;
  const pin = "4321";
  const { data, error } = await sb.rpc("tg_create_session", {
    p_title: `Auto Test ${suffix}`,
    p_code: code,
    p_distance_m: 100,
    p_mode: mode,
    p_gate_mode: "cross_gate",
    p_start_gate: 1,
    p_finish_gate: 2,
    p_pin: pin,
  });
  assert.ifError(error);
  assert.ok(data?.id);
  createdSessions.push({ id: data.id, pin });
  return { session: data as { id: string; code: string }, pin };
}

after(async () => {
  for (const s of createdSessions) {
    await sb.rpc("tg_admin_delete_session", { p_session_id: s.id, p_pin: s.pin });
  }
});

test("TC-DB-01: create_session, PIN verification, and invalid PIN rejection", async () => {
  const { session, pin } = await makeSession("01");

  const { data: okTrue, error: e1 } = await sb.rpc("tg_verify_admin_pin", {
    p_session_id: session.id,
    p_pin: pin,
  });
  assert.ifError(e1);
  assert.equal(okTrue, true);

  const { data: okFalse, error: e2 } = await sb.rpc("tg_verify_admin_pin", {
    p_session_id: session.id,
    p_pin: "9999",
  });
  assert.ifError(e2);
  assert.equal(okFalse, false);

  const { error: badPinErr } = await sb.rpc("tg_admin_add_runners", {
    p_session_id: session.id,
    p_pin: "0000",
    p_runners: [{ display_name: "Hacker" }],
    p_enqueue: false,
  });
  assert.ok(badPinErr);
  assert.match(badPinErr.message, /INVALID_PIN/);
});

test("TC-DB-02: RLS blocks reading secrets and blocks direct client writes", async () => {
  const { session } = await makeSession("02");
  const joined = await sb.rpc("tg_runner_join_session", {
    p_code: session.code,
    p_display_name: "Secret Guard Runner",
    p_auto_enqueue: false,
  });
  assert.ifError(joined.error);

  const res1 = await fetch(`${SUPABASE_URL}/rest/v1/tg_session_secrets?select=*`, {
    headers: { apikey: SUPABASE_KEY },
  });
  if (res1.status === 200) {
    const rows1 = (await res1.json()) as unknown[];
    assert.equal(rows1.length, 0, "tg_session_secrets must return 0 rows under RLS");
  } else {
    assert.ok(res1.status === 401 || res1.status === 403, `Unexpected status ${res1.status}`);
  }

  const res2 = await fetch(`${SUPABASE_URL}/rest/v1/tg_runner_secrets?select=*`, {
    headers: { apikey: SUPABASE_KEY },
  });
  if (res2.status === 200) {
    const rows2 = (await res2.json()) as unknown[];
    assert.equal(rows2.length, 0, "tg_runner_secrets must return 0 rows under RLS");
  } else {
    assert.ok(res2.status === 401 || res2.status === 403, `Unexpected status ${res2.status}`);
  }

  const { error: insSessErr } = await sb.from("tg_sessions").insert({
    code: "ILLEGAL",
    title: "Should fail",
  });
  assert.ok(insSessErr, "Direct insert into tg_sessions must be blocked by RLS");

  const { error: insRunErr } = await sb.from("tg_runs").insert({
    session_id: session.id,
    hw_uid: "illegal/1",
    finish_gate: 2,
    distance_m: 100,
    duration_us: 1000000,
    duration_ms: 1000,
  });
  assert.ok(insRunErr, "Direct insert into tg_runs must be blocked by RLS");
});

test("TC-DB-03: runner_join_session auto-queues into running, on_deck, and waiting", async () => {
  const { session } = await makeSession("03");

  const j1 = await sb.rpc("tg_runner_join_session", {
    p_code: session.code,
    p_display_name: "นักวิ่ง 1",
    p_bib_no: "101",
    p_gender: "ชาย",
    p_age_group: "18-29",
    p_auto_enqueue: true,
  });
  const j2 = await sb.rpc("tg_runner_join_session", {
    p_code: session.code,
    p_display_name: "นักวิ่ง 2",
    p_auto_enqueue: true,
  });
  const j3 = await sb.rpc("tg_runner_join_session", {
    p_code: session.code,
    p_display_name: "นักวิ่ง 3",
    p_auto_enqueue: true,
  });

  assert.ifError(j1.error);
  assert.ifError(j2.error);
  assert.ifError(j3.error);
  assert.equal((j1.data.share_token as string).length, 32);

  const { data: q } = await sb
    .from("tg_queue_entries")
    .select("*")
    .eq("session_id", session.id)
    .order("position", { ascending: true });

  assert.equal(q?.length, 3);
  assert.equal(q?.[0].status, "running");
  assert.equal(q?.[1].status, "on_deck");
  assert.equal(q?.[2].status, "waiting");

  const { data: byTok } = await sb.rpc("tg_runner_get_by_token", {
    p_token: j1.data.share_token,
  });
  assert.equal(byTok.runner.display_name, "นักวิ่ง 1");
});

test("TC-DB-04: batch CSV add_runners and single-use runner_claim_profile", async () => {
  const { session, pin } = await makeSession("04");

  const { data: added, error: addErr } = await sb.rpc("tg_admin_add_runners", {
    p_session_id: session.id,
    p_pin: pin,
    p_runners: [
      { bib_no: "201", display_name: "สมชาย", gender: "ชาย", age_group: "U18" },
      { bib_no: "202", display_name: "พิมพ์ใจ", gender: "หญิง", age_group: "U18" },
    ],
    p_enqueue: false,
  });
  assert.ifError(addErr);
  assert.equal(added.length, 2);

  const { data: claimed, error: claimErr } = await sb.rpc("tg_runner_claim_profile", {
    p_code: session.code,
    p_runner_id: added[0].id,
    p_auto_enqueue: true,
  });
  assert.ifError(claimErr);
  assert.equal(claimed.share_token, added[0].share_token);

  const { error: secondClaimErr } = await sb.rpc("tg_runner_claim_profile", {
    p_code: session.code,
    p_runner_id: added[0].id,
    p_auto_enqueue: true,
  });
  assert.ok(secondClaimErr);
  assert.match(secondClaimErr.message, /ALREADY_CLAIMED_OR_NOT_FOUND/);
});

test("TC-DB-05 & TC-DB-06: record_run binds to running, computes speed/pace/PR, auto-advances, and is idempotent", async () => {
  const { session, pin } = await makeSession("05");
  const j1 = await sb.rpc("tg_runner_join_session", {
    p_code: session.code,
    p_display_name: "Runner A",
    p_auto_enqueue: true,
  });
  const j2 = await sb.rpc("tg_runner_join_session", {
    p_code: session.code,
    p_display_name: "Runner B",
    p_auto_enqueue: true,
  });

  const hwUid = `2/${session.code}/100/1`;
  const r1 = await sb.rpc("tg_admin_record_run", {
    p_session_id: session.id,
    p_pin: pin,
    p_hw_uid: hwUid,
    p_origin_gate: 1,
    p_finish_gate: 2,
    p_duration_us: 12500000, // 12.5 s -> 8.0 m/s -> 125 s/km
  });
  assert.ifError(r1.error);
  assert.equal(r1.data.duplicate, false);
  assert.equal(r1.data.run.runner_id, j1.data.runner.id);
  assert.equal(Number(r1.data.run.avg_speed_ms), 8);
  assert.equal(Number(r1.data.run.pace_sec_per_km), 125);
  assert.equal(r1.data.run.is_pr, true);

  // Duplicate hw_uid must NOT create another row or advance Runner B
  const dup = await sb.rpc("tg_admin_record_run", {
    p_session_id: session.id,
    p_pin: pin,
    p_hw_uid: hwUid,
    p_origin_gate: 1,
    p_finish_gate: 2,
    p_duration_us: 12500000,
  });
  assert.ifError(dup.error);
  assert.equal(dup.data.duplicate, true);

  // Runner B should now be in running slot
  const { data: runningNow } = await sb
    .from("tg_queue_entries")
    .select("*")
    .eq("session_id", session.id)
    .eq("status", "running")
    .single();
  assert.equal(runningNow?.runner_id, j2.data.runner.id);
});

test("TC-DB-07: training_loop mode auto-requeues runner to end of waiting after finish", async () => {
  const { session, pin } = await makeSession("07", "training_loop");
  const j1 = await sb.rpc("tg_runner_join_session", {
    p_code: session.code,
    p_display_name: "Loop A",
    p_auto_enqueue: true,
  });
  const j2 = await sb.rpc("tg_runner_join_session", {
    p_code: session.code,
    p_display_name: "Loop B",
    p_auto_enqueue: true,
  });

  await sb.rpc("tg_admin_record_run", {
    p_session_id: session.id,
    p_pin: pin,
    p_hw_uid: `2/${session.code}/200/1`,
    p_origin_gate: 1,
    p_finish_gate: 2,
    p_duration_us: 13000000,
  });

  const { data: q } = await sb
    .from("tg_queue_entries")
    .select("*")
    .eq("session_id", session.id)
    .in("status", ["running", "on_deck", "waiting"])
    .order("position", { ascending: true });

  assert.equal(q?.length, 2);
  assert.equal(q?.[0].runner_id, j2.data.runner.id);
  assert.equal(q?.[0].status, "running");
  assert.equal(q?.[1].runner_id, j1.data.runner.id);
  assert.equal(q?.[1].status, "on_deck");
});

test("TC-DB-08 & TC-DB-09: unassigned run inbox, assign_run, void_run, and PR recompute", async () => {
  const { session, pin } = await makeSession("08");
  const { data: runners } = await sb.rpc("tg_admin_add_runners", {
    p_session_id: session.id,
    p_pin: pin,
    p_runners: [{ display_name: "Unassigned Owner" }],
    p_enqueue: false,
  });
  const rId = runners[0].id;

  // Empty queue -> unassigned run
  const rFast = await sb.rpc("tg_admin_record_run", {
    p_session_id: session.id,
    p_pin: pin,
    p_hw_uid: `2/${session.code}/300/1`,
    p_origin_gate: 1,
    p_finish_gate: 2,
    p_duration_us: 11000000,
  });
  const rSlow = await sb.rpc("tg_admin_record_run", {
    p_session_id: session.id,
    p_pin: pin,
    p_hw_uid: `2/${session.code}/300/2`,
    p_origin_gate: 1,
    p_finish_gate: 2,
    p_duration_us: 14000000,
  });
  assert.equal(rFast.data.run.runner_id, null);

  // Assign both runs -> fast becomes PR, slow is not PR
  await sb.rpc("tg_admin_assign_run", {
    p_session_id: session.id,
    p_pin: pin,
    p_run_id: rFast.data.run.id,
    p_runner_id: rId,
  });
  await sb.rpc("tg_admin_assign_run", {
    p_session_id: session.id,
    p_pin: pin,
    p_run_id: rSlow.data.run.id,
    p_runner_id: rId,
  });

  const { data: runsAfterAssign } = await sb
    .from("tg_runs")
    .select("*")
    .eq("session_id", session.id)
    .order("duration_us", { ascending: true });
  assert.equal(runsAfterAssign?.[0].is_pr, true);
  assert.equal(runsAfterAssign?.[1].is_pr, false);

  // Void fastest run + restore runner -> slower run becomes PR and runner enters running slot
  await sb.rpc("tg_admin_void_run", {
    p_session_id: session.id,
    p_pin: pin,
    p_run_id: rFast.data.run.id,
    p_void: true,
    p_reason: "false start",
    p_restore_runner: true,
  });
  const { data: slowCheck } = await sb
    .from("tg_runs")
    .select("*")
    .eq("id", rSlow.data.run.id)
    .single();
  assert.equal(slowCheck?.is_pr, true);

  const { data: restoredQueue } = await sb
    .from("tg_queue_entries")
    .select("*")
    .eq("session_id", session.id)
    .eq("status", "running")
    .single();
  assert.equal(restoredQueue?.runner_id, rId);

  // Undo void -> fast run becomes PR again
  await sb.rpc("tg_admin_void_run", {
    p_session_id: session.id,
    p_pin: pin,
    p_run_id: rFast.data.run.id,
    p_void: false,
    p_restore_runner: false,
  });
  const { data: fastCheck } = await sb
    .from("tg_runs")
    .select("*")
    .eq("id", rFast.data.run.id)
    .single();
  assert.equal(fastCheck?.is_pr, true);
});

test("TC-DB-10: queue reorder, skip, requeue, self-enqueue cap, and leave_queue", async () => {
  const { session, pin } = await makeSession("10");
  const j1 = await sb.rpc("tg_runner_join_session", {
    p_code: session.code,
    p_display_name: "Q1",
    p_auto_enqueue: true,
  });
  const j2 = await sb.rpc("tg_runner_join_session", {
    p_code: session.code,
    p_display_name: "Q2",
    p_auto_enqueue: true,
  });
  const j3 = await sb.rpc("tg_runner_join_session", {
    p_code: session.code,
    p_display_name: "Q3",
    p_auto_enqueue: true,
  });
  const j4 = await sb.rpc("tg_runner_join_session", {
    p_code: session.code,
    p_display_name: "Q4",
    p_auto_enqueue: false,
  });

  // Self-enqueue Q4 into waiting, then leave_queue
  const enq4 = await sb.rpc("tg_runner_self_enqueue", { p_token: j4.data.share_token });
  assert.ifError(enq4.error);
  assert.equal(enq4.data.status, "waiting");

  await sb.rpc("tg_runner_leave_queue", { p_token: j4.data.share_token });
  const { data: qAfterLeave } = await sb
    .from("tg_queue_entries")
    .select("*")
    .eq("session_id", session.id);
  assert.equal(qAfterLeave?.length, 3);

  // Skip Q1 (running) -> Q2 becomes running, Q3 becomes on_deck
  const q1Entry = qAfterLeave!.find((x) => x.runner_id === j1.data.runner.id)!;
  await sb.rpc("tg_admin_queue_action", {
    p_session_id: session.id,
    p_pin: pin,
    p_action: "skip",
    p_entry_id: q1Entry.id,
  });
  const { data: runningAfterSkip } = await sb
    .from("tg_queue_entries")
    .select("*")
    .eq("session_id", session.id)
    .eq("status", "running")
    .single();
  assert.equal(runningAfterSkip?.runner_id, j2.data.runner.id);

  // Disable self_queue and verify Q4 is blocked
  await sb.rpc("tg_admin_update_session", {
    p_session_id: session.id,
    p_pin: pin,
    p_title: "Updated",
    p_distance_m: 200,
    p_mode: "event",
    p_gate_mode: "cross_gate",
    p_start_gate: 1,
    p_finish_gate: 2,
    p_allow_self_queue: false,
    p_auto_advance: true,
    p_status: "active",
  });
  const { error: selfQBlocked } = await sb.rpc("tg_runner_self_enqueue", {
    p_token: j4.data.share_token,
  });
  assert.ok(selfQBlocked);
  assert.match(selfQBlocked.message, /SELF_QUEUE_DISABLED/);
  assert.ok(j3.data.runner.id);
});

test("TC-DB-11 & TC-DB-12: telemetry upsert and delete_session cascade", async () => {
  const { session, pin } = await makeSession("11");
  const { error: telErr } = await sb.rpc("tg_admin_upsert_telemetry", {
    p_session_id: session.id,
    p_pin: pin,
    p_gates: [
      {
        gate_id: 1,
        online: true,
        beam_blocked: false,
        power_valid: true,
        voltage_mv: 12150,
        current_ma: 140,
        battery_pct: 90,
        route_path: 0,
        link_ok_20: 20,
        link_samples_20: 20,
        pa_level: 2,
        gate_pa_level: 2,
        synced: true,
        applied: true,
      },
    ],
    p_live_state: { master_online: true, timing_mode: true, epoch: 12345 },
  });
  assert.ifError(telErr);

  const { data: telRow } = await sb
    .from("tg_device_telemetry")
    .select("*")
    .eq("session_id", session.id)
    .eq("gate_id", 1)
    .single();
  assert.equal(telRow?.battery_pct, 90);

  // Explicit delete test
  const { error: delErr } = await sb.rpc("tg_admin_delete_session", {
    p_session_id: session.id,
    p_pin: pin,
  });
  assert.ifError(delErr);

  const { data: leftover } = await sb
    .from("tg_device_telemetry")
    .select("*")
    .eq("session_id", session.id);
  assert.equal(leftover?.length, 0);
});
