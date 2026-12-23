-- #3672: a session that has ended reads nothing more through the database's API. A page asks public.session_person whether
-- its session is still there (ADR 0069); a request made with the token alone was answered until the token ran out, up to an
-- hour after signing out on every device or a password link. The API asks this before each request, one row by its key,
-- beside the check of an Outside assistant's token it already makes.
create function public.check_request() returns void
language plpgsql stable security definer set search_path = '' as $$
declare claims jsonb := nullif(current_setting('request.jwt.claims', true), '')::jsonb;
begin
 perform public.check_outside_assistant();
 -- Whether the session has ended is what these two are asked, and each answers it: no one.
 if current_setting('request.path', true) in ('/rpc/session_person', '/rpc/outside_assistant_started') then return; end if;
 -- The server's own key and a request with no sign-in name no session.
 if coalesce(claims ->> 'session_id', '') = '' then return; end if;
 if not exists(select 1 from auth.sessions s where s.id = (claims ->> 'session_id')::uuid and s.user_id = (claims ->> 'sub')::uuid
  and (s.not_after is null or s.not_after > now())) then
  -- PostgREST answers this code as 401.
  raise exception 'sessionEnded' using errcode = 'PT401';
 end if;
end $$;
revoke all on function public.check_request() from public;
grant execute on function public.check_request() to anon, authenticated, service_role;

alter role authenticator set pgrst.db_pre_request = 'public.check_request';
notify pgrst, 'reload config';
