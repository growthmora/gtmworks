-- #5044 (ADR 0072): the old Activity log rows of a handover asked in a private Conversation that was tied to a Card are
-- read by its person and the Company's Administrators alone, as company_log_read already keeps a row marked `private`.
--
-- From 20270324000000_handover_card to 20270515000000_waiting_list_from_what_exists, the handover functions wrote such a
-- row (`agent_handed_to`, with the job's words) on the Conversation's Card with no `private` mark, so every Member who
-- sees both Agents reads it, as 20270822044780_card_chat_log_rows_private says of the Card's other rows. The teller is
-- the person whose Conversation holds the handover; with that gone, the row is the Administrators' alone. A Channel's
-- handover names its Channel (20270515000000 wrote it on the older ones too), which already closes it: not touched.
--
-- The log is append-only for everyone (company_log_append_only), so its guard is off for this one update only.
alter table public.company_log disable trigger company_log_append_only;
update public.company_log l set details=l.details||jsonb_strip_nulls(jsonb_build_object('private',true,'teller',
  (select v.person_id from public.agent_handovers h join public.conversations v on v.id=h.conversation_id and v.company_id=h.company_id
   where h.id=l.source_id and h.company_id=l.company_id)))
 where l.subject='card' and l.source='agent_handovers' and l.details->>'channel_id' is null and l.details->>'private' is null;
alter table public.company_log enable trigger company_log_append_only;
