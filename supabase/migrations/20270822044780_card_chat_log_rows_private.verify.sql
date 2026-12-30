-- #4478: no Activity log row of a private Conversation is left open on an old Card, and the log is permanent again.
select json_build_object(
 'card_chat_rows_private',not exists(select 1 from public.company_log where subject='card'
  and source in ('reply_cards','reply_card_answers','conversation_archives') and details->>'private' is null),
 'log_permanent',exists(select 1 from pg_trigger where tgrelid='public.company_log'::regclass and tgname='company_log_append_only' and tgenabled='O')
);
