-- #1473 (ADR 0046 items 1 and 7): a private Conversation's Turns move from Runs onto the Engine's own chat socket, behind a
-- switch of each Company that is on only for the test Company until the spec's seven tasks pass there. It is the install
-- owner's to turn on, in the database, for the one Company: no screen turns it on, and no person's request reads it.
--
-- A Conversation's first Turn on the socket makes its session, and the Engine names it (session.create answers its stored
-- id), where a Run took the id the database chose. The server then writes that id on the row, once, in place of the id
-- the database chose and nothing was made under: hold_conversation_session, as hold_conversation_run, for the server
-- alone, for the Conversation's own person while they may write. A row that already holds that id (two tabs' first sends
-- at once, each holding the chosen id) answers held; one holding any other id is left as it is.
--
-- Only adds (ADR 0023): a column with a default and one function; the previous release reads neither.
alter table public.companies add column conversation_socket boolean not null default false;
comment on column public.companies.conversation_socket is 'Whether its private Conversations'' Turns run on the Engine''s socket (#1473, ADR 0046): the test Company first.';

create or replace function public.hold_conversation_session(conversation uuid, person uuid, held text, session text) returns boolean
 language sql security definer set search_path='' as $$
 with written as (
  update public.conversations v set hermes_session_id=session
  where v.id=conversation and v.person_id=person and v.hermes_session_id in (held,session) and session ~ '^[A-Za-z0-9_.:-]{1,200}$'
   and exists(select 1 from public.members m where m.company_id=v.company_id and m.person_id=person and m.removed_at is null and m.role<>'viewer')
  returning 1)
 select exists(select 1 from written);
$$;
revoke all on function public.hold_conversation_session(uuid,uuid,text,text) from public,anon,authenticated;
grant execute on function public.hold_conversation_session(uuid,uuid,text,text) to service_role;
