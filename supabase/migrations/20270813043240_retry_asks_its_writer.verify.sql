-- #4324: a rate limit's retry asks the rule a send asks, and only the server asks it for a message's writer.
select json_build_object(
 'the_rule_asks_who_may_act',position('conversation_can_act(c, conversation, person)' in pg_get_functiondef('public.conversation_may_send(uuid,uuid,uuid)'::regprocedure))>0,
 'a_retry_asks_the_rule',position('conversation_may_send(' in pg_get_functiondef('public.conversation_writer_may_send(uuid,bigint,text)'::regprocedure))>0,
 'one_writing_rule',position('conversation_can_write(c, auth.uid())' in pg_get_functiondef('public.conversation_can_write(uuid)'::regprocedure))>0,
 'the_servers_alone',has_function_privilege('service_role','public.conversation_writer_may_send(uuid,bigint,text)','execute')
  and not has_function_privilege('authenticated','public.conversation_writer_may_send(uuid,bigint,text)','execute')
  and not has_function_privilege('anon','public.conversation_writer_may_send(uuid,bigint,text)','execute')
  and not has_function_privilege('authenticated','public.conversation_may_send(uuid,uuid,uuid)','execute')
  and not has_function_privilege('authenticated','public.conversation_can_write(uuid,uuid)','execute')
);
