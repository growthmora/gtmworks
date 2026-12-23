-- #4324: a send in a Conversation that exists asks the one rule the retry asks.
select json_build_object(
 'a_send_asks_the_rule',position('conversation_may_send(c,conversation,auth.uid())' in pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))>0
);
