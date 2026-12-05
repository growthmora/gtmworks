-- #1479 (spec #1460, ADR 0046; B79, B80, G67): a person pins one of their Conversations to the top of their list, and
-- sees it unread while its Agent replied, asked or finished since they last read it. Both are about the person, so they
-- are kept on gtmworks's own row for the Conversation, which is already that person's alone (conversations_read): when
-- they pinned it, and when they last read it. The time of the Conversation's last activity stays the Engine session's
-- own, read with the sidebar's session-list reads (lib/conversation-list.ts); a Conversation is unread while that time is
-- newer than `read_at`, or while `read_at` is empty (marked unread). Nothing of the Conversation's messages is kept here.
--
-- Only adds (ADR 0023): the previous release reads neither column. Every Conversation made before this one counts as read
-- now, so an update does not mark a person's whole list unread.

alter table public.conversations
 add column pinned_at timestamptz,
 add column read_at timestamptz default now();

-- The signed-in Member pins or unpins their own Conversations of the Company. A pin keeps the time it was first made; an
-- unpin clears it. Another person's row, or a row of another Company, is not touched. Answers the ids it changed.
create function public.pin_conversations(c uuid, chats uuid[], pinned boolean) returns setof uuid
language sql security definer set search_path='' as $$
 update public.conversations v set pinned_at=case when pin_conversations.pinned then coalesce(v.pinned_at, now()) end
  where v.company_id=c and v.person_id=auth.uid() and v.id=any(chats) and public.is_member(c)
   and public.can_see_agent(c, v.agent_id)
  returning v.id;
$$;
revoke all on function public.pin_conversations(uuid,uuid[],boolean) from public, anon, authenticated, service_role;
grant execute on function public.pin_conversations(uuid,uuid[],boolean) to authenticated;

-- The signed-in Member read their own Conversations (opened one, or marked them read), or marked them unread. Read is
-- now, and a read time never moves back; unread empties it, so the Conversation stays unread until it is read again.
-- Answers the ids it changed.
create function public.read_conversations(c uuid, chats uuid[], seen boolean) returns setof uuid
language sql security definer set search_path='' as $$
 update public.conversations v set read_at=case when read_conversations.seen then greatest(coalesce(v.read_at, now()), now()) end
  where v.company_id=c and v.person_id=auth.uid() and v.id=any(chats) and public.is_member(c)
   and public.can_see_agent(c, v.agent_id)
  returning v.id;
$$;
revoke all on function public.read_conversations(uuid,uuid[],boolean) from public, anon, authenticated, service_role;
grant execute on function public.read_conversations(uuid,uuid[],boolean) to authenticated;
