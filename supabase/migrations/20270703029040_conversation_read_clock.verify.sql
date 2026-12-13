-- #2904: a person's read mark takes the reading server's own time too. The function is #3028's now, which keeps that
-- time beside the activity time each Conversation was shown with (20270706030280_conversation_read_shown.verify.sql).
select json_build_object(
 'server_now_kept',(select count(*)=1 from pg_proc where proname='read_conversations' and pronamespace='public'::regnamespace
  and 'server_now'=any(proargnames))
);
