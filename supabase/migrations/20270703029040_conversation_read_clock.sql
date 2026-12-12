-- #2904: a Conversation read now is read on the clock its activity was timed by.
--
-- A Conversation is unread while its last activity is newer than its person's `read_at` (#1479, lib/sidebar.mjs). That
-- activity is often the time the web server heard a Turn's Step or word (#2050, lib/engine/turns/events.mjs), taken from
-- the web server's clock, while `read_at` was the database's `now()`. A web server whose clock ran ahead of the
-- database's, by any skew between the two machines, left a Conversation its person had just read marked unread: every
-- word it heard was "newer" than the read. A read now takes the time of the server that reads too, and keeps the later
-- of the two clocks.
--
-- `server_now` is the reading server's own time (none counts as the database's: least() would take the hour's cap for
-- it). It counts at most an hour past the database's own, so a clock badly wrong never hides a later reply for long; it
-- is the signed-in person's own row alone, so a wrong time misleads nobody else.
--
-- The first step of a change of arguments (ADR 0023): the previous release calls read_conversations(uuid,uuid[],boolean)
-- while it serves, so this release's overload is added beside it, and 20270703029041_conversation_read_clock_cutover.sql
-- removes the old one once this release's app answers.
create function public.read_conversations(c uuid, chats uuid[], seen boolean, server_now timestamptz) returns setof uuid
language sql security definer set search_path='' as $$
 update public.conversations v set read_at=case when read_conversations.seen
   then greatest(coalesce(v.read_at, now()), now(),
    least(coalesce(read_conversations.server_now, now()), now()+interval '1 hour')) end
  where v.company_id=c and v.person_id=auth.uid() and v.id=any(chats) and public.is_member(c)
   and public.can_see_agent(c, v.agent_id)
  returning v.id;
$$;
revoke all on function public.read_conversations(uuid,uuid[],boolean,timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.read_conversations(uuid,uuid[],boolean,timestamptz) to authenticated;
