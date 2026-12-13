-- #3028: a Conversation just read stays read when the Engine's clock runs ahead (was #2947).
--
-- A Conversation is unread while its last activity is newer than its person's `read_at` (#1479, lib/sidebar.mjs). That
-- activity is the Engine session's own time, taken from the Engine's clock (lib/sidebar.mjs conversationAt), while a read
-- took the later of the database's and the web server's (#2904). An Engine whose clock ran ahead of both left a
-- Conversation its person had just read marked unread. A read now also takes the activity time the person was shown for
-- each Conversation (`shown`, the sidebar's `at`, in the order of `chats`), so a read is never older than what it read,
-- whichever clock timed it. It is the signed-in person's own row alone, so a wrong time misleads nobody else; a later
-- activity is timed by the same clock, so it is still newer than the read.
--
-- The first step of a change of arguments (ADR 0023): the previous release calls
-- read_conversations(uuid,uuid[],boolean,timestamptz) while it serves, so this release's overload is added beside it,
-- and 20270706030281_conversation_read_shown_cutover.sql removes the old one once this release's app answers.
create function public.read_conversations(c uuid, chats uuid[], seen boolean, server_now timestamptz, shown timestamptz[]) returns setof uuid
language sql security definer set search_path='' as $$
 update public.conversations v set read_at=case when read_conversations.seen
   then greatest(coalesce(v.read_at, now()), now(),
    least(coalesce(read_conversations.server_now, now()), now()+interval '1 hour'), s.at) end
  from (select distinct on (one.id) one.id, one.at from unnest(read_conversations.chats, read_conversations.shown) as one(id, at)
   order by one.id, one.at desc nulls last) s
  where v.id=s.id and v.company_id=c and v.person_id=auth.uid() and public.is_member(c)
   and public.can_see_agent(c, v.agent_id)
  returning v.id;
$$;
revoke all on function public.read_conversations(uuid,uuid[],boolean,timestamptz,timestamptz[]) from public, anon, authenticated, service_role;
grant execute on function public.read_conversations(uuid,uuid[],boolean,timestamptz,timestamptz[]) to authenticated;
