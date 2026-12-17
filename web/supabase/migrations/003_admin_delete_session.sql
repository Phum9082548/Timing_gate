create or replace function public.tg_admin_delete_session(p_session_id uuid, p_pin text)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  perform public._tg_assert_admin(p_session_id, p_pin);
  delete from public.tg_sessions where id = p_session_id;
end;
$$;

grant execute on function public.tg_admin_delete_session(uuid, text) to anon, authenticated;
