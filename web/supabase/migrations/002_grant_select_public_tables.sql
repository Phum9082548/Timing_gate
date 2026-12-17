grant usage on schema public to anon, authenticated;

grant select on table
  public.tg_sessions,
  public.tg_runners,
  public.tg_queue_entries,
  public.tg_runs,
  public.tg_device_telemetry
to anon, authenticated;
