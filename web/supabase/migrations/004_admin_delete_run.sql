create or replace function public.tg_admin_delete_run(
  p_session_id uuid,
  p_pin text,
  p_run_id uuid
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

  delete from public.tg_runs
  where id = p_run_id and session_id = p_session_id
  returning * into v_run;

  if v_run.id is null then
    raise exception 'RUN_NOT_FOUND';
  end if;

  if v_run.runner_id is not null then
    perform public._tg_recompute_runner_pr(p_session_id, v_run.runner_id, v_run.distance_m);
  end if;

  return jsonb_build_object('deleted', true, 'id', v_run.id);
end;
$$;

grant execute on function public.tg_admin_delete_run(uuid, text, uuid) to anon, authenticated;
