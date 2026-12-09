-- #2134: when an Outside assistant's OAuth session began, so /mcp can end a connection 30 days after it started (ADR 0051).
-- Supabase Auth keeps the session and gtmworks reads only its start, from the person's own token's session id. The browser
-- session's 30-day timebox is Auth's; the OAuth session's is gtmworks's to enforce at its own door.
create function public.outside_assistant_started() returns timestamptz
language sql stable security definer set search_path='' as $$
 select s.created_at from auth.sessions s
 where s.user_id=auth.uid()
  and s.id=nullif(current_setting('request.jwt.claims',true)::jsonb->>'session_id','')::uuid;
$$;
revoke all on function public.outside_assistant_started() from public,anon;
grant execute on function public.outside_assistant_started() to authenticated;
