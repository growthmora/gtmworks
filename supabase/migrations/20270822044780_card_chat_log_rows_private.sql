-- #4478 (ADR 0072): the old Activity log rows of a private Conversation that was tied to a Card are read by its person
-- and the Company's Administrators alone, as company_log_read already keeps a row marked `private`.
--
-- From 20270128000000_card_waits to 20270515000000_waiting_list_from_what_exists, log_chat_event wrote such a row (a
-- draft's or a review's title, a question with its answer, a step done, an archive or a restore) on the Conversation's
-- Card with no `private` mark, so every Member who sees the Agent reads it. No other writer put a row of these three
-- sources on a Card: a Channel's went on its Agent. Each row takes the mark and the teller log_chat_event gives it today.
-- A person's row is its own person's: only the Conversation's person could answer, finish a step or archive it. An
-- Agent's row is the person's whose Conversation holds the stored card; with that gone, it is the Administrators' alone.
--
-- The log is append-only for everyone (company_log_append_only), so its guard is off for this one update only.
alter table public.company_log disable trigger company_log_append_only;
update public.company_log l set details=l.details||jsonb_strip_nulls(jsonb_build_object('private',true,'teller',
  case when l.actor_kind='person' then l.actor_id else (select v.person_id from public.reply_cards r
   join public.conversations v on v.id=r.conversation_id where l.source='reply_cards' and r.id=l.source_id and r.company_id=l.company_id) end))
 where l.subject='card' and l.source in ('reply_cards','reply_card_answers','conversation_archives') and l.details->>'private' is null;
alter table public.company_log enable trigger company_log_append_only;
