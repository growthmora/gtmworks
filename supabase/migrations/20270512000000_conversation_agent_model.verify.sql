-- #1095, the first step: the previous release's send keeps its signature and its grants, and the four columns and the
-- two functions stay. This file runs against the final schema, after the cutover removed the send's two answer fields;
-- the cutover's own verify checks that removal. Nothing was dropped on the way.
select json_build_object(
 'send_signature_kept',to_regprocedure('public.start_engine_conversation(uuid,uuid,uuid,text)') is not null,
 'send_grant_kept',has_function_privilege('authenticated','public.start_engine_conversation(uuid,uuid,uuid,text)','execute'),
 'previous_release_can_pick',to_regprocedure('public.set_conversation_model(uuid,uuid,jsonb)') is not null,
 'previous_release_can_refuse',to_regprocedure('public.refuse_conversation_model(uuid,uuid,jsonb)') is not null,
 'columns_kept',(select count(*)=4 from pg_attribute where attrelid='public.conversations'::regclass
  and attname in ('model','model_before','good_morning','good_morning_day') and not attisdropped)
);
