-- #1095, the cutover: the send answers no model for a Conversation, its four columns stay, and the previous release's
-- two functions still answer. Nothing is dropped.
select json_build_object(
 'send_names_no_model',position('existing.model' in pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))=0
  and position('model_before' in pg_get_functiondef('public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure))=0,
 'previous_release_can_pick',to_regprocedure('public.set_conversation_model(uuid,uuid,jsonb)') is not null,
 'previous_release_can_refuse',to_regprocedure('public.refuse_conversation_model(uuid,uuid,jsonb)') is not null,
 'columns_kept',(select count(*)=4 from pg_attribute where attrelid='public.conversations'::regclass
  and attname in ('model','model_before','good_morning','good_morning_day') and not attisdropped)
);
