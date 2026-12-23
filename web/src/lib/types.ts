export type SessionMode = "event" | "training_loop";
export type GateMode = "cross_gate" | "single_gate";
export type QueueStatus = "waiting" | "on_deck" | "running" | "done" | "skipped";
export type RunStatus = "valid" | "void" | "dnf";

export interface LiveState {
  master_online?: boolean;
  timing_mode?: boolean;
  epoch?: number;
  applied_mask?: number;
  synced_mask?: number;
  pair_running_since_iso?: string | null;
  pair_last_ms?: number | null;
  last_event_at?: string | null;
  course_start_gate?: number;
  course_finish_gate?: number;
  course_mid_gate?: number | null;
  pair_split1_ms?: number | null;
  pair_last_split1_ms?: number | null;
  pair_last_split2_ms?: number | null;
  gate_online_mask?: number;
  gate_beam_mask?: number;
}

export interface Session {
  id: string;
  code: string;
  title: string;
  distance_m: number;
  mode: SessionMode;
  gate_mode: GateMode;
  start_gate: number;
  finish_gate: number;
  allow_self_queue: boolean;
  auto_advance: boolean;
  status: "active" | "closed";
  live_state: LiveState;
  created_at: string;
}

export interface Runner {
  id: string;
  session_id: string;
  bib_no: string | null;
  display_name: string;
  gender: string | null;
  age_group: string | null;
  claimed_at: string | null;
  created_at: string;
}

export interface QueueEntry {
  id: string;
  session_id: string;
  runner_id: string;
  position: number;
  status: QueueStatus;
  created_at: string;
  updated_at: string;
}

export interface RunRecord {
  id: string;
  session_id: string;
  runner_id: string | null;
  queue_entry_id: string | null;
  hw_uid: string;
  origin_gate: number;
  finish_gate: number;
  distance_m: number;
  duration_us: number;
  duration_ms: number;
  avg_speed_ms: number | null;
  pace_sec_per_km: number | null;
  is_pr: boolean;
  status: RunStatus;
  void_reason: string | null;
  recorded_at: string;
}

export interface DeviceTelemetry {
  session_id: string;
  gate_id: number;
  online: boolean;
  beam_blocked: boolean;
  power_valid: boolean;
  voltage_mv: number;
  current_ma: number;
  battery_pct: number;
  route_path: number;
  link_ok_20: number;
  link_samples_20: number;
  pa_level: number;
  gate_pa_level: number;
  synced: boolean;
  applied: boolean;
  updated_at: string;
}

export interface OutboxRun {
  hw_uid: string;
  session_id: string;
  origin_gate: number;
  finish_gate: number;
  duration_us: number;
  recorded_at: string;
  runner_hint?: string | null;
}

export interface GateLive {
  id: number;
  beam: number;
  valid: number;
  mv: number;
  ma: number;
  pct: number;
  path: number;
  loss: number;
  epoch: number;
  at: number;
  result?: number;
}

export interface LinkQuality {
  rx: number;
  total: number;
  ok: number;
  samples: number;
  rate: number;
  retries: number;
  pa: number;
  channel?: number;
  gatePA?: number;
  weak: boolean;
  at: number;
}

export interface LinkGapStats {
  age: number;
  maxGap: number;
  outages: number;
  at: number;
}

export interface PulseInstallStats {
  boot: number;
  count: number;
  us: number;
}

export interface HardwareSettingsState {
  active: number[]; // [startGate, finishGate, g1Bits, g2Bits, g3Bits]
  appliedMask: number;
  syncedMask: number;
  settingsSeen: boolean;
  pairSinceMs: number | null;
  pairResultMs: number;
  pairSplit1Ms: number | null;
  pairLastSplit1Ms: number | null;
  pairLastSplit2Ms: number | null;
}
