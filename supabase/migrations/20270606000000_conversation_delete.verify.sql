-- #1261: a Conversation deleted leaves one Activity log row of its own source; its check and its deletion are signed-in
-- only, run as the owner with an empty search path, and keep to the person's own Conversations. No table is added.
select json_build_object(
 'source_kept',(select position('conversation_deletes' in pg_get_constraintdef(oid))>0
  from pg_constraint where conrelid='public.company_log'::regclass and conname='company_log_source_check'),
 'signed_in_only',has_function_privilege('authenticated','public.delete_conversation(uuid,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.delete_conversation(uuid,uuid,text,text)','execute')
  and not has_function_privilege('service_role','public.delete_conversation(uuid,uuid,text,text)','execute')
  and has_function_privilege('authenticated','public.conversation_deletable(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.conversation_deletable(uuid,uuid)','execute')
  and not has_function_privilege('service_role','public.conversation_deletable(uuid,uuid)','execute'),
 'run_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""'] and position('conversation_can_act' in pg_get_functiondef(oid))>0)
  from pg_proc where oid in ('public.delete_conversation(uuid,uuid,text,text)'::regprocedure,'public.conversation_deletable(uuid,uuid)'::regprocedure)),
 'sequence_closed',not has_sequence_privilege('authenticated','public.conversation_delete_log_ids','usage')
);
