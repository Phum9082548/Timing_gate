-- Timing Gate Phase 3 Web Platform Schema (tg_-prefixed for shared project safety)
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.tg_sessions (
  id uuid primary key default gen_random_uuid(),
  code text unique not null,
  title text not null,
  distance_m numeric(8,2) not null default 100 check (distance_m > 0),
  mode text not null default 'event' check (mode in ('event', 'training_loop')),
  gate_mode text not null default 'cross_gate' check (gate_mode in ('cross_gate', 'single_gate')),
  start_gate smallint not null default 1 check (start_gate between 0 and 3),
  finish_gate smallint not null default 2 check (finish_gate between 0 and 3),
  allow_self_queue boolean not null default true,
  auto_advance boolean not null default true,
  status text not null default 'active' check (status in ('active', 'closed')),
  live_state jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.tg_session_secrets (
  session_id uuid primary key references public.tg_sessions(id) on delete cascade,
  admin_pin_hash text not null
);

create table if not exists public.tg_runners (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.tg_sessions(id) on delete cascade,
  bib_no text,
  display_name text not null,
  gender text,
  age_group text,
  claimed_at timestamptz,
  created_at timestamptz not null default now()
);

create index if not exists idx_tg_runners_session on public.tg_runners(session_id, created_at);

create table if not exists public.tg_runner_secrets (
  runner_id uuid primary key references public.tg_runners(id) on delete cascade,
  share_token text unique not null
);

create table if not exists public.tg_queue_entries (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.tg_sessions(id) on delete cascade,
  runner_id uuid not null references public.tg_runners(id) on delete cascade,
  position integer not null,
  status text not null default 'waiting' check (status in ('waiting', 'on_deck', 'running', 'done', 'skipped')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create unique index if not exists idx_tg_queue_one_active_per_runner
  on public.tg_queue_entries(session_id, runner_id)
  where status in ('waiting', 'on_deck', 'running');

create index if not exists idx_tg_queue_session_status_pos
  on public.tg_queue_entries(session_id, status, position);

create table if not exists public.tg_runs (
  id uuid primary key default gen_random_uuid(),
  session_id uuid not null references public.tg_sessions(id) on delete cascade,
  runner_id uuid references public.tg_runners(id) on delete set null,
  queue_entry_id uuid references public.tg_queue_entries(id) on delete set null,
  hw_uid text unique not null,
  origin_gate smallint not null default 0,
  finish_gate smallint not null,
  distance_m numeric(8,2) not null,
  duration_us bigint not null check (duration_us >= 0),
  duration_ms numeric(10,3) not null,
  avg_speed_ms numeric(6,3),
  pace_sec_per_km numeric(8,2),
  is_pr boolean not null default false,
  status text not null default 'valid' check (status in ('valid', 'void', 'dnf')),
  void_reason text,
  recorded_at timestamptz not null default now()
);

create index if not exists idx_tg_runs_session_recorded
  on public.tg_runs(session_id, recorded_at desc);

create index if not exists idx_tg_runs_runner_recorded
  on public.tg_runs(runner_id, recorded_at desc);

create index if not exists idx_tg_runs_leaderboard
  on public.tg_runs(session_id, status, duration_us);

create table if not exists public.tg_device_telemetry (
  session_id uuid not null references public.tg_sessions(id) on delete cascade,
  gate_id smallint not null check (gate_id between 1 and 3),
  online boolean not null default false,
  beam_blocked boolean not null default false,
  power_valid boolean not null default false,
  voltage_mv integer not null default 0,
  current_ma integer not null default 0,
  battery_pct smallint not null default -1,
  route_path smallint not null default 0,
  link_ok_20 smallint not null default 0,
  link_samples_20 smallint not null default 0,
  pa_level smallint not null default 0,
  gate_pa_level smallint not null default 0,
  synced boolean not null default false,
  applied boolean not null default false,
  updated_at timestamptz not null default now(),
  primary key (session_id, gate_id)
);

-- Row Level Security
alter table public.tg_sessions enable row level security;
alter table public.tg_session_secrets enable row level security;
alter table public.tg_runners enable row level security;
alter table public.tg_runner_secrets enable row level security;
alter table public.tg_queue_entries enable row level security;
alter table public.tg_runs enable row level security;
alter table public.tg_device_telemetry enable row level security;

drop policy if exists "tg_sessions_public_read" on public.tg_sessions;
create policy "tg_sessions_public_read" on public.tg_sessions for select using (true);

drop policy if exists "tg_runners_public_read" on public.tg_runners;
create policy "tg_runners_public_read" on public.tg_runners for select using (true);

drop policy if exists "tg_queue_public_read" on public.tg_queue_entries;
create policy "tg_queue_public_read" on public.tg_queue_entries for select using (true);

drop policy if exists "tg_runs_public_read" on public.tg_runs;
create policy "tg_runs_public_read" on public.tg_runs for select using (true);

drop policy if exists "tg_telemetry_public_read" on public.tg_device_telemetry;
create policy "tg_telemetry_public_read" on public.tg_device_telemetry for select using (true);

-- Realtime publication (safe idempotent registration)
do $$
declare
  tbl text;
begin
  foreach tbl in array array['tg_sessions','tg_runners','tg_queue_entries','tg_runs','tg_device_telemetry'] loop
    if not exists (
      select 1 from pg_publication_tables
      where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = tbl
    ) then
      execute format('alter publication supabase_realtime add table public.%I', tbl);
    end if;
  end loop;
end $$;

-- Internal Helpers (never exposed to PUBLIC)
create or replace function public._tg_assert_admin(p_session_id uuid, p_pin text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
begin
  select admin_pin_hash into v_hash
  from public.tg_session_secrets
  where session_id = p_session_id;

  if v_hash is null then
    raise exception 'SESSION_NOT_FOUND';
  end if;

  if p_pin is null or crypt(p_pin, v_hash) <> v_hash then
    raise exception 'INVALID_PIN';
  end if;
end;
$$;

create or replace function public._tg_recompute_runner_pr(
  p_session_id uuid,
  p_runner_id uuid,
  p_distance_m numeric
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_best_id uuid;
begin
  if p_runner_id is null then
    return;
  end if;

  update public.tg_runs
  set is_pr = false
  where session_id = p_session_id
    and runner_id = p_runner_id
    and distance_m = p_distance_m
    and is_pr = true;

  select id into v_best_id
  from public.tg_runs
  where session_id = p_session_id
    and runner_id = p_runner_id
    and distance_m = p_distance_m
    and status = 'valid'
    and duration_us > 0
  order by duration_us asc, recorded_at asc
  limit 1;

  if v_best_id is not null then
    update public.tg_runs set is_pr = true where id = v_best_id;
  end if;
end;
$$;

create or replace function public._tg_normalize_queue(p_session_id uuid)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_running_id uuid;
  v_on_deck_id uuid;
  v_next_id uuid;
begin
  select id into v_running_id
  from public.tg_queue_entries
  where session_id = p_session_id and status = 'running'
  order by position asc, updated_at asc
  limit 1;

  if v_running_id is null then
    select id into v_next_id
    from public.tg_queue_entries
    where session_id = p_session_id and status = 'on_deck'
    order by position asc, updated_at asc
    limit 1;

    if v_next_id is null then
      select id into v_next_id
      from public.tg_queue_entries
      where session_id = p_session_id and status = 'waiting'
      order by position asc, created_at asc
      limit 1;
    end if;

    if v_next_id is not null then
      update public.tg_queue_entries
      set status = 'running', updated_at = now()
      where id = v_next_id;
    end if;
  end if;

  select id into v_on_deck_id
  from public.tg_queue_entries
  where session_id = p_session_id and status = 'on_deck'
  order by position asc, updated_at asc
  limit 1;

  if v_on_deck_id is null then
    select id into v_next_id
    from public.tg_queue_entries
    where session_id = p_session_id and status = 'waiting'
    order by position asc, created_at asc
    limit 1;

    if v_next_id is not null then
      update public.tg_queue_entries
      set status = 'on_deck', updated_at = now()
      where id = v_next_id;
    end if;
  end if;
end;
$$;

revoke all on function public._tg_assert_admin(uuid, text) from public;
revoke all on function public._tg_recompute_runner_pr(uuid, uuid, numeric) from public;
revoke all on function public._tg_normalize_queue(uuid) from public;

-- Public & Admin RPCs
create or replace function public.tg_create_session(
  p_title text,
  p_code text,
  p_distance_m numeric,
  p_mode text,
  p_gate_mode text,
  p_start_gate smallint,
  p_finish_gate smallint,
  p_pin text
)
returns public.tg_sessions
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_session public.tg_sessions;
  v_code text := upper(regexp_replace(coalesce(trim(p_code), ''), '[^A-Za-z0-9_-]', '', 'g'));
begin
  if length(trim(coalesce(p_title, ''))) = 0 then
    raise exception 'TITLE_REQUIRED';
  end if;
  if length(v_code) < 3 then
    v_code := upper(substr(encode(gen_random_bytes(3), 'hex'), 1, 6));
  end if;
  if length(coalesce(p_pin, '')) < 4 then
    raise exception 'PIN_TOO_SHORT';
  end if;

  insert into public.tg_sessions (
    code, title, distance_m, mode, gate_mode, start_gate, finish_gate
  ) values (
    v_code,
    trim(p_title),
    greatest(coalesce(p_distance_m, 100), 1),
    case when p_mode = 'training_loop' then 'training_loop' else 'event' end,
    case when p_gate_mode = 'single_gate' then 'single_gate' else 'cross_gate' end,
    coalesce(p_start_gate, 1),
    coalesce(p_finish_gate, 2)
  )
  returning * into v_session;

  insert into public.tg_session_secrets (session_id, admin_pin_hash)
  values (v_session.id, crypt(p_pin, gen_salt('bf')));

  return v_session;
end;
$$;

create or replace function public.tg_verify_admin_pin(p_session_id uuid, p_pin text)
returns boolean
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_hash text;
begin
  select admin_pin_hash into v_hash
  from public.tg_session_secrets
  where session_id = p_session_id;

  if v_hash is null or p_pin is null then
    return false;
  end if;
  return crypt(p_pin, v_hash) = v_hash;
end;
$$;

create or replace function public.tg_admin_update_session(
  p_session_id uuid,
  p_pin text,
  p_title text,
  p_distance_m numeric,
  p_mode text,
  p_gate_mode text,
  p_start_gate smallint,
  p_finish_gate smallint,
  p_allow_self_queue boolean,
  p_auto_advance boolean,
  p_status text
)
returns public.tg_sessions
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_session public.tg_sessions;
begin
  perform public._tg_assert_admin(p_session_id, p_pin);

  update public.tg_sessions
  set
    title = coalesce(nullif(trim(p_title), ''), title),
    distance_m = greatest(coalesce(p_distance_m, distance_m), 1),
    mode = case when p_mode in ('event', 'training_loop') then p_mode else mode end,
    gate_mode = case when p_gate_mode in ('cross_gate', 'single_gate') then p_gate_mode else gate_mode end,
    start_gate = coalesce(p_start_gate, start_gate),
    finish_gate = coalesce(p_finish_gate, finish_gate),
    allow_self_queue = coalesce(p_allow_self_queue, allow_self_queue),
    auto_advance = coalesce(p_auto_advance, auto_advance),
    status = case when p_status in ('active', 'closed') then p_status else status end
  where id = p_session_id
  returning * into v_session;

  return v_session;
end;
$$;

create or replace function public.tg_admin_add_runners(
  p_session_id uuid,
  p_pin text,
  p_runners jsonb,
  p_enqueue boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_item jsonb;
  v_runner public.tg_runners;
  v_token text;
  v_pos integer;
  v_out jsonb := '[]'::jsonb;
begin
  perform public._tg_assert_admin(p_session_id, p_pin);

  select coalesce(max(position), 0) into v_pos
  from public.tg_queue_entries
  where session_id = p_session_id;

  for v_item in select * from jsonb_array_elements(coalesce(p_runners, '[]'::jsonb)) loop
    if length(trim(coalesce(v_item->>'display_name', ''))) = 0 then
      continue;
    end if;

    insert into public.tg_runners (session_id, bib_no, display_name, gender, age_group)
    values (
      p_session_id,
      nullif(trim(v_item->>'bib_no'), ''),
      trim(v_item->>'display_name'),
      nullif(trim(v_item->>'gender'), ''),
      nullif(trim(v_item->>'age_group'), '')
    )
    returning * into v_runner;

    v_token := encode(gen_random_bytes(16), 'hex');
    insert into public.tg_runner_secrets (runner_id, share_token)
    values (v_runner.id, v_token);

    if p_enqueue then
      v_pos := v_pos + 1;
      insert into public.tg_queue_entries (session_id, runner_id, position, status)
      values (p_session_id, v_runner.id, v_pos, 'waiting');
    end if;

    v_out := v_out || jsonb_build_object(
      'id', v_runner.id,
      'bib_no', v_runner.bib_no,
      'display_name', v_runner.display_name,
      'gender', v_runner.gender,
      'age_group', v_runner.age_group,
      'share_token', v_token
    );
  end loop;

  if p_enqueue then
    perform public._tg_normalize_queue(p_session_id);
  end if;

  return v_out;
end;
$$;

create or replace function public.tg_admin_list_runner_tokens(p_session_id uuid, p_pin text)
returns table(runner_id uuid, share_token text)
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._tg_assert_admin(p_session_id, p_pin);
  return query
  select r.id as runner_id, rs.share_token
  from public.tg_runners r
  join public.tg_runner_secrets rs on rs.runner_id = r.id
  where r.session_id = p_session_id;
end;
$$;

create or replace function public.tg_admin_enqueue_runner(
  p_session_id uuid,
  p_pin text,
  p_runner_id uuid,
  p_slot text default 'waiting'
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_existing public.tg_queue_entries;
  v_min_pos integer;
  v_max_pos integer;
  v_entry public.tg_queue_entries;
  v_slot text := case when p_slot in ('waiting','on_deck','running') then p_slot else 'waiting' end;
begin
  perform public._tg_assert_admin(p_session_id, p_pin);

  select coalesce(min(position), 100), coalesce(max(position), 0)
  into v_min_pos, v_max_pos
  from public.tg_queue_entries
  where session_id = p_session_id and status in ('waiting','on_deck','running');

  select * into v_existing
  from public.tg_queue_entries
  where session_id = p_session_id
    and runner_id = p_runner_id
    and status in ('waiting','on_deck','running')
  limit 1;

  if v_slot = 'running' then
    update public.tg_queue_entries
    set status = 'on_deck', updated_at = now()
    where session_id = p_session_id and status = 'running'
      and (v_existing.id is null or id <> v_existing.id);

    -- If more than one on_deck now, demote older on_deck to waiting
    update public.tg_queue_entries
    set status = 'waiting', updated_at = now()
    where session_id = p_session_id and status = 'on_deck'
      and id not in (
        select id from public.tg_queue_entries
        where session_id = p_session_id and status = 'on_deck'
        order by updated_at desc limit 1
      );
  elsif v_slot = 'on_deck' then
    update public.tg_queue_entries
    set status = 'waiting', updated_at = now()
    where session_id = p_session_id and status = 'on_deck'
      and (v_existing.id is null or id <> v_existing.id);
  end if;

  if v_existing.id is not null then
    update public.tg_queue_entries
    set status = v_slot,
        position = case when v_slot = 'waiting' then position else v_min_pos - 1 end,
        updated_at = now()
    where id = v_existing.id
    returning * into v_entry;
  else
    insert into public.tg_queue_entries (session_id, runner_id, position, status)
    values (
      p_session_id,
      p_runner_id,
      case when v_slot = 'waiting' then v_max_pos + 1 else v_min_pos - 1 end,
      v_slot
    )
    returning * into v_entry;
  end if;

  perform public._tg_normalize_queue(p_session_id);
  return to_jsonb(v_entry);
end;
$$;

create or replace function public.tg_admin_queue_action(
  p_session_id uuid,
  p_pin text,
  p_action text,
  p_entry_id uuid default null,
  p_direction text default null
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_entry public.tg_queue_entries;
  v_swap public.tg_queue_entries;
  v_max_pos integer;
  v_mode text;
  v_pos integer;
begin
  perform public._tg_assert_admin(p_session_id, p_pin);
  select mode into v_mode from public.tg_sessions where id = p_session_id;

  if p_action = 'advance' then
    select * into v_entry
    from public.tg_queue_entries
    where session_id = p_session_id and status = 'running'
    limit 1;

    if v_entry.id is not null then
      update public.tg_queue_entries set status = 'done', updated_at = now() where id = v_entry.id;
      if v_mode = 'training_loop' then
        select coalesce(max(position), 0) + 1 into v_max_pos from public.tg_queue_entries where session_id = p_session_id;
        insert into public.tg_queue_entries (session_id, runner_id, position, status)
        values (p_session_id, v_entry.runner_id, v_max_pos, 'waiting');
      end if;
    end if;
    perform public._tg_normalize_queue(p_session_id);
    return;
  end if;

  if p_action = 'clear_done' then
    delete from public.tg_queue_entries
    where session_id = p_session_id and status in ('done', 'skipped');
    return;
  end if;

  if p_entry_id is null then
    return;
  end if;

  select * into v_entry from public.tg_queue_entries where id = p_entry_id and session_id = p_session_id;
  if v_entry.id is null then
    return;
  end if;

  if p_action = 'promote_running' then
    perform public.tg_admin_enqueue_runner(p_session_id, p_pin, v_entry.runner_id, 'running');
    return;
  elsif p_action = 'promote_on_deck' then
    perform public.tg_admin_enqueue_runner(p_session_id, p_pin, v_entry.runner_id, 'on_deck');
    return;
  elsif p_action = 'skip' then
    update public.tg_queue_entries set status = 'skipped', updated_at = now() where id = v_entry.id;
  elsif p_action = 'remove' then
    delete from public.tg_queue_entries where id = v_entry.id;
  elsif p_action = 'requeue' then
    select coalesce(max(position), 0) + 1 into v_max_pos from public.tg_queue_entries where session_id = p_session_id;
    update public.tg_queue_entries set status = 'waiting', position = v_max_pos, updated_at = now() where id = v_entry.id;
  elsif p_action in ('move_up', 'move_down') then
    if p_action = 'move_up' then
      select * into v_swap
      from public.tg_queue_entries
      where session_id = p_session_id and status = 'waiting' and position < v_entry.position
      order by position desc limit 1;
    else
      select * into v_swap
      from public.tg_queue_entries
      where session_id = p_session_id and status = 'waiting' and position > v_entry.position
      order by position asc limit 1;
    end if;

    if v_swap.id is not null then
      v_pos := v_entry.position;
      update public.tg_queue_entries set position = v_swap.position, updated_at = now() where id = v_entry.id;
      update public.tg_queue_entries set position = v_pos, updated_at = now() where id = v_swap.id;
    end if;
  end if;

  perform public._tg_normalize_queue(p_session_id);
end;
$$;

create or replace function public.tg_admin_record_run(
  p_session_id uuid,
  p_pin text,
  p_hw_uid text,
  p_origin_gate smallint,
  p_finish_gate smallint,
  p_duration_us bigint,
  p_recorded_at timestamptz default now()
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_existing public.tg_runs;
  v_session public.tg_sessions;
  v_running public.tg_queue_entries;
  v_runner_name text;
  v_run public.tg_runs;
  v_ms numeric(10,3);
  v_speed numeric(6,3);
  v_pace numeric(8,2);
  v_max_pos integer;
begin
  perform public._tg_assert_admin(p_session_id, p_pin);

  select * into v_existing from public.tg_runs where hw_uid = p_hw_uid limit 1;
  if v_existing.id is not null then
    select display_name into v_runner_name from public.tg_runners where id = v_existing.runner_id;
    return jsonb_build_object('run', to_jsonb(v_existing), 'duplicate', true, 'runner_name', v_runner_name);
  end if;

  select * into v_session from public.tg_sessions where id = p_session_id;

  select * into v_running
  from public.tg_queue_entries
  where session_id = p_session_id and status = 'running'
  order by position asc, updated_at asc
  limit 1;

  if v_running.id is not null then
    select display_name into v_runner_name from public.tg_runners where id = v_running.runner_id;
  end if;

  v_ms := round((p_duration_us::numeric / 1000.0), 3);
  if p_duration_us > 0 then
    v_speed := round((v_session.distance_m / (p_duration_us::numeric / 1000000.0)), 3);
    v_pace := round(((p_duration_us::numeric / 1000000.0) * (1000.0 / v_session.distance_m)), 2);
  else
    v_speed := null;
    v_pace := null;
  end if;

  insert into public.tg_runs (
    session_id, runner_id, queue_entry_id, hw_uid, origin_gate, finish_gate,
    distance_m, duration_us, duration_ms, avg_speed_ms, pace_sec_per_km,
    is_pr, status, recorded_at
  ) values (
    p_session_id, v_running.runner_id, v_running.id, p_hw_uid,
    coalesce(p_origin_gate, 0), p_finish_gate, v_session.distance_m,
    p_duration_us, v_ms, v_speed, v_pace, false, 'valid', coalesce(p_recorded_at, now())
  )
  returning * into v_run;

  if v_running.runner_id is not null then
    perform public._tg_recompute_runner_pr(p_session_id, v_running.runner_id, v_session.distance_m);
    select * into v_run from public.tg_runs where id = v_run.id;
  end if;

  if v_session.auto_advance and v_running.id is not null then
    update public.tg_queue_entries set status = 'done', updated_at = now() where id = v_running.id;
    if v_session.mode = 'training_loop' then
      select coalesce(max(position), 0) + 1 into v_max_pos from public.tg_queue_entries where session_id = p_session_id;
      insert into public.tg_queue_entries (session_id, runner_id, position, status)
      values (p_session_id, v_running.runner_id, v_max_pos, 'waiting');
    end if;
    perform public._tg_normalize_queue(p_session_id);
  end if;

  return jsonb_build_object('run', to_jsonb(v_run), 'duplicate', false, 'runner_name', v_runner_name);
end;
$$;

create or replace function public.tg_admin_void_run(
  p_session_id uuid,
  p_pin text,
  p_run_id uuid,
  p_void boolean,
  p_reason text default null,
  p_restore_runner boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_run public.tg_runs;
begin
  perform public._tg_assert_admin(p_session_id, p_pin);

  update public.tg_runs
  set status = case when p_void then 'void' else 'valid' end,
      void_reason = case when p_void then nullif(trim(p_reason), '') else null end
  where id = p_run_id and session_id = p_session_id
  returning * into v_run;

  if v_run.id is null then
    raise exception 'RUN_NOT_FOUND';
  end if;

  if v_run.runner_id is not null then
    perform public._tg_recompute_runner_pr(p_session_id, v_run.runner_id, v_run.distance_m);
    if p_void and p_restore_runner then
      perform public.tg_admin_enqueue_runner(p_session_id, p_pin, v_run.runner_id, 'running');
    end if;
  end if;

  select * into v_run from public.tg_runs where id = v_run.id;
  return to_jsonb(v_run);
end;
$$;

create or replace function public.tg_admin_assign_run(
  p_session_id uuid,
  p_pin text,
  p_run_id uuid,
  p_runner_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_old_runner_id uuid;
  v_run public.tg_runs;
begin
  perform public._tg_assert_admin(p_session_id, p_pin);

  select runner_id into v_old_runner_id
  from public.tg_runs
  where id = p_run_id and session_id = p_session_id;

  update public.tg_runs
  set runner_id = p_runner_id
  where id = p_run_id and session_id = p_session_id
  returning * into v_run;

  if v_run.id is null then
    raise exception 'RUN_NOT_FOUND';
  end if;

  if v_old_runner_id is not null then
    perform public._tg_recompute_runner_pr(p_session_id, v_old_runner_id, v_run.distance_m);
  end if;
  if p_runner_id is not null then
    perform public._tg_recompute_runner_pr(p_session_id, p_runner_id, v_run.distance_m);
  end if;

  select * into v_run from public.tg_runs where id = v_run.id;
  return to_jsonb(v_run);
end;
$$;

create or replace function public.tg_admin_upsert_telemetry(
  p_session_id uuid,
  p_pin text,
  p_gates jsonb,
  p_live_state jsonb
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_item jsonb;
begin
  perform public._tg_assert_admin(p_session_id, p_pin);

  update public.tg_sessions
  set live_state = coalesce(p_live_state, '{}'::jsonb)
  where id = p_session_id;

  for v_item in select * from jsonb_array_elements(coalesce(p_gates, '[]'::jsonb)) loop
    insert into public.tg_device_telemetry (
      session_id, gate_id, online, beam_blocked, power_valid,
      voltage_mv, current_ma, battery_pct, route_path,
      link_ok_20, link_samples_20, pa_level, gate_pa_level,
      synced, applied, updated_at
    ) values (
      p_session_id,
      (v_item->>'gate_id')::smallint,
      coalesce((v_item->>'online')::boolean, false),
      coalesce((v_item->>'beam_blocked')::boolean, false),
      coalesce((v_item->>'power_valid')::boolean, false),
      coalesce((v_item->>'voltage_mv')::integer, 0),
      coalesce((v_item->>'current_ma')::integer, 0),
      coalesce((v_item->>'battery_pct')::smallint, -1),
      coalesce((v_item->>'route_path')::smallint, 0),
      coalesce((v_item->>'link_ok_20')::smallint, 0),
      coalesce((v_item->>'link_samples_20')::smallint, 0),
      coalesce((v_item->>'pa_level')::smallint, 0),
      coalesce((v_item->>'gate_pa_level')::smallint, 0),
      coalesce((v_item->>'synced')::boolean, false),
      coalesce((v_item->>'applied')::boolean, false),
      now()
    )
    on conflict (session_id, gate_id) do update set
      online = excluded.online,
      beam_blocked = excluded.beam_blocked,
      power_valid = excluded.power_valid,
      voltage_mv = excluded.voltage_mv,
      current_ma = excluded.current_ma,
      battery_pct = excluded.battery_pct,
      route_path = excluded.route_path,
      link_ok_20 = excluded.link_ok_20,
      link_samples_20 = excluded.link_samples_20,
      pa_level = excluded.pa_level,
      gate_pa_level = excluded.gate_pa_level,
      synced = excluded.synced,
      applied = excluded.applied,
      updated_at = now();
  end loop;
end;
$$;

create or replace function public.tg_runner_join_session(
  p_code text,
  p_display_name text,
  p_bib_no text default null,
  p_gender text default null,
  p_age_group text default null,
  p_auto_enqueue boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_session public.tg_sessions;
  v_runner public.tg_runners;
  v_token text;
  v_max_pos integer;
begin
  select * into v_session
  from public.tg_sessions
  where upper(code) = upper(trim(p_code)) and status = 'active'
  limit 1;

  if v_session.id is null then
    raise exception 'SESSION_NOT_FOUND';
  end if;
  if length(trim(coalesce(p_display_name, ''))) = 0 then
    raise exception 'NAME_REQUIRED';
  end if;

  insert into public.tg_runners (session_id, bib_no, display_name, gender, age_group, claimed_at)
  values (
    v_session.id,
    nullif(trim(p_bib_no), ''),
    trim(p_display_name),
    nullif(trim(p_gender), ''),
    nullif(trim(p_age_group), ''),
    now()
  )
  returning * into v_runner;

  v_token := encode(gen_random_bytes(16), 'hex');
  insert into public.tg_runner_secrets (runner_id, share_token)
  values (v_runner.id, v_token);

  if p_auto_enqueue and v_session.allow_self_queue then
    select coalesce(max(position), 0) + 1 into v_max_pos
    from public.tg_queue_entries
    where session_id = v_session.id;

    insert into public.tg_queue_entries (session_id, runner_id, position, status)
    values (v_session.id, v_runner.id, v_max_pos, 'waiting');
    perform public._tg_normalize_queue(v_session.id);
  end if;

  return jsonb_build_object(
    'session', to_jsonb(v_session),
    'runner', to_jsonb(v_runner),
    'share_token', v_token
  );
end;
$$;

create or replace function public.tg_runner_claim_profile(
  p_code text,
  p_runner_id uuid,
  p_auto_enqueue boolean default true
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_session public.tg_sessions;
  v_runner public.tg_runners;
  v_token text;
  v_max_pos integer;
begin
  select * into v_session
  from public.tg_sessions
  where upper(code) = upper(trim(p_code)) and status = 'active'
  limit 1;

  if v_session.id is null then
    raise exception 'SESSION_NOT_FOUND';
  end if;

  update public.tg_runners
  set claimed_at = now()
  where id = p_runner_id
    and session_id = v_session.id
    and claimed_at is null
  returning * into v_runner;

  if v_runner.id is null then
    raise exception 'ALREADY_CLAIMED_OR_NOT_FOUND';
  end if;

  select share_token into v_token
  from public.tg_runner_secrets
  where runner_id = v_runner.id;

  if p_auto_enqueue and v_session.allow_self_queue then
    if not exists (
      select 1 from public.tg_queue_entries
      where session_id = v_session.id and runner_id = v_runner.id
        and status in ('waiting','on_deck','running')
    ) then
      select coalesce(max(position), 0) + 1 into v_max_pos
      from public.tg_queue_entries
      where session_id = v_session.id;

      insert into public.tg_queue_entries (session_id, runner_id, position, status)
      values (v_session.id, v_runner.id, v_max_pos, 'waiting');
      perform public._tg_normalize_queue(v_session.id);
    end if;
  end if;

  return jsonb_build_object(
    'session', to_jsonb(v_session),
    'runner', to_jsonb(v_runner),
    'share_token', v_token
  );
end;
$$;

create or replace function public.tg_runner_get_by_token(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_runner public.tg_runners;
  v_session public.tg_sessions;
begin
  select r.* into v_runner
  from public.tg_runner_secrets rs
  join public.tg_runners r on r.id = rs.runner_id
  where rs.share_token = trim(coalesce(p_token, ''))
  limit 1;

  if v_runner.id is null then
    return null;
  end if;

  select * into v_session from public.tg_sessions where id = v_runner.session_id;
  return jsonb_build_object('session', to_jsonb(v_session), 'runner', to_jsonb(v_runner));
end;
$$;

create or replace function public.tg_runner_self_enqueue(p_token text)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_runner public.tg_runners;
  v_session public.tg_sessions;
  v_entry public.tg_queue_entries;
  v_max_pos integer;
begin
  select r.* into v_runner
  from public.tg_runner_secrets rs
  join public.tg_runners r on r.id = rs.runner_id
  where rs.share_token = trim(coalesce(p_token, ''))
  limit 1;

  if v_runner.id is null then
    raise exception 'INVALID_TOKEN';
  end if;

  select * into v_session from public.tg_sessions where id = v_runner.session_id;
  if v_session.status <> 'active' or not v_session.allow_self_queue then
    raise exception 'SELF_QUEUE_DISABLED';
  end if;

  select * into v_entry
  from public.tg_queue_entries
  where session_id = v_session.id and runner_id = v_runner.id
    and status in ('waiting','on_deck','running')
  limit 1;

  if v_entry.id is null then
    select coalesce(max(position), 0) + 1 into v_max_pos
    from public.tg_queue_entries
    where session_id = v_session.id;

    insert into public.tg_queue_entries (session_id, runner_id, position, status)
    values (v_session.id, v_runner.id, v_max_pos, 'waiting')
    returning * into v_entry;

    perform public._tg_normalize_queue(v_session.id);
    select * into v_entry from public.tg_queue_entries where id = v_entry.id;
  end if;

  return to_jsonb(v_entry);
end;
$$;

create or replace function public.tg_runner_leave_queue(p_token text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_runner_id uuid;
  v_session_id uuid;
begin
  select r.id, r.session_id into v_runner_id, v_session_id
  from public.tg_runner_secrets rs
  join public.tg_runners r on r.id = rs.runner_id
  where rs.share_token = trim(coalesce(p_token, ''))
  limit 1;

  if v_runner_id is null then
    raise exception 'INVALID_TOKEN';
  end if;

  delete from public.tg_queue_entries
  where session_id = v_session_id
    and runner_id = v_runner_id
    and status = 'waiting';
end;
$$;

grant execute on function public.tg_create_session(text, text, numeric, text, text, smallint, smallint, text) to anon, authenticated;
grant execute on function public.tg_verify_admin_pin(uuid, text) to anon, authenticated;
grant execute on function public.tg_admin_update_session(uuid, text, text, numeric, text, text, smallint, smallint, boolean, boolean, text) to anon, authenticated;
grant execute on function public.tg_admin_add_runners(uuid, text, jsonb, boolean) to anon, authenticated;
grant execute on function public.tg_admin_list_runner_tokens(uuid, text) to anon, authenticated;
grant execute on function public.tg_admin_enqueue_runner(uuid, text, uuid, text) to anon, authenticated;
grant execute on function public.tg_admin_queue_action(uuid, text, text, uuid, text) to anon, authenticated;
grant execute on function public.tg_admin_record_run(uuid, text, text, smallint, smallint, bigint, timestamptz) to anon, authenticated;
grant execute on function public.tg_admin_void_run(uuid, text, uuid, boolean, text, boolean) to anon, authenticated;
grant execute on function public.tg_admin_assign_run(uuid, text, uuid, uuid) to anon, authenticated;
grant execute on function public.tg_admin_upsert_telemetry(uuid, text, jsonb, jsonb) to anon, authenticated;
grant execute on function public.tg_runner_join_session(text, text, text, text, text, boolean) to anon, authenticated;
grant execute on function public.tg_runner_claim_profile(text, uuid, boolean) to anon, authenticated;
grant execute on function public.tg_runner_get_by_token(text) to anon, authenticated;
grant execute on function public.tg_runner_self_enqueue(text) to anon, authenticated;
grant execute on function public.tg_runner_leave_queue(text) to anon, authenticated;
