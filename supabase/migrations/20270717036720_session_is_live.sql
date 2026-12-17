-- #3672: whether the session the request's token names is still live, which a page asks instead of the auth server
-- (docs/adr/0069-a-page-checks-its-sign-in-with-the-database-not-the-auth-server.md). The token itself is checked by the API before this runs: its signature with the
-- install's secret, which the app never holds, and its expiry. This answers what only the auth server's tables know, as
-- its own check of a signed-in person did: the session is still there (a sign-out, everywhere or here, deletes it), it is
-- not past its end, and the person is not shut out (a closed account is banned, delete_my_account) nor deleted. The
-- token's audience is the signed-in one. It changes nothing.
create function public.session_is_live() returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(auth.jwt()->>'aud','')='authenticated' and exists(
  select 1 from auth.sessions s join auth.users u on u.id=s.user_id
  where s.user_id=auth.uid()
   and s.id=nullif(auth.jwt()->>'session_id','')::uuid
   and (s.not_after is null or s.not_after>now())
   and (u.banned_until is null or u.banned_until<=now())
   and u.deleted_at is null);
$$;
revoke all on function public.session_is_live() from public,anon,service_role;
grant execute on function public.session_is_live() to authenticated;
