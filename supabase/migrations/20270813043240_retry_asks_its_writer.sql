-- #4324: a message a provider's rate limit ended waits for the limit's reset, up to days, and is then sent again by the server
-- with no page open and no session of its writer. The database is asked again at that moment whether the writer may still
-- send, by the rule a send passes: an active Member, not a Viewer; their own Conversation, or any for an Administrator; an
-- Agent they see. The rule for a Conversation that exists is one function, conversation_may_send, which
-- start_engine_conversation asks too (20270813043241, a cutover, as the one that made that function last is).

-- Who writes in a Company, for a person named; the one a session's person is asked through reads the same rule.
create function public.conversation_can_write(c uuid, person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role<>'viewer');
$$;
revoke all on function public.conversation_can_write(uuid, uuid) from public;

create or replace function public.conversation_can_write(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.conversation_can_write(c, auth.uid());
$$;

create function public.conversation_may_send(c uuid, conversation uuid, person uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select public.conversation_can_write(c, person) and public.conversation_can_act(c, conversation, person)
  and exists(select 1 from public.conversations v join public.hermes_agents a on a.id=v.agent_id and a.company_id=v.company_id
   where v.id=conversation and v.company_id=c and public.agent_visible_to(c, person, a.id));
$$;
revoke all on function public.conversation_may_send(uuid, uuid, uuid) from public;

-- Whether the writer of the message on the Engine's row may send in its Conversation now: who conversation_writers names for
-- the row, else the Conversation's owner, as the thread names an unmapped message's writer. The server's alone.
create function public.conversation_writer_may_send(conversation uuid, message_row bigint) returns boolean
language sql stable security definer set search_path = '' as $$
 select coalesce((select public.conversation_may_send(v.company_id, v.id, coalesce(
   (select w.person_id from public.conversation_writers w where w.conversation_id=v.id and w.message_row=conversation_writer_may_send.message_row
    order by w.created_at desc limit 1), v.person_id))
  from public.conversations v where v.id=conversation_writer_may_send.conversation), false);
$$;
revoke all on function public.conversation_writer_may_send(uuid, bigint) from public;
grant execute on function public.conversation_writer_may_send(uuid, bigint) to service_role;
