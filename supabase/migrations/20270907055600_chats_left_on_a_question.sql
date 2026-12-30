-- #5560 (ADR 0103): the chats that ended on a question nobody answered are read from the Engine as the Inbox opens, and no word of them
-- is kept. What is about the person is: which reply of a chat they marked as not needed, by the number the chat draws that message
-- under, on their own Conversation's row beside its pin and its read mark. A later reply has another number, so it is listed again.
alter table public.conversations add column question_not_needed bigint constraint conversations_question_not_needed check (question_not_needed >= 0);
comment on column public.conversations.question_not_needed is 'The reply of this Conversation its person marked as not needed among the chats that ended on a question (#5560): the number the chat draws that message under; no word of it is kept.';

-- What gtmworks knows of the signed-in person's own chats that the list leaves out: the reply they marked, and whether a question an
-- Agent left there (#5559) still stands, put off or not. By the chat's id, and only chats that have either.
create function public.chats_left_known(c uuid) returns jsonb language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_object_agg(k.id,jsonb_build_object('not_needed',k.question_not_needed,'kept',k.kept)),'{}'::jsonb) from (
  select v.id, v.question_not_needed, exists(select 1 from public.agent_questions q where q.conversation_id = v.id and public.agent_question_stands(q) = 'open') as kept
   from public.conversations v where v.company_id = c and v.person_id = auth.uid() and public.is_member(c)) k
  where k.kept or k.question_not_needed is not null;
$$;
revoke all on function public.chats_left_known(uuid) from public, anon, service_role;
grant execute on function public.chats_left_known(uuid) to authenticated;

-- "Not needed", for the reply the row showed: whether the chat is theirs to mark.
create function public.chat_question_not_needed(c uuid, chat uuid, message bigint) returns boolean language plpgsql security definer set search_path = '' as $$
begin
 update public.conversations v set question_not_needed = chat_question_not_needed.message
  where v.id = chat and v.company_id = c and v.person_id = auth.uid() and public.is_member(c) and public.can_see_agent(c, v.agent_id);
 return found;
end $$;
revoke all on function public.chat_question_not_needed(uuid,uuid,bigint) from public, anon, service_role;
grant execute on function public.chat_question_not_needed(uuid,uuid,bigint) to authenticated;
