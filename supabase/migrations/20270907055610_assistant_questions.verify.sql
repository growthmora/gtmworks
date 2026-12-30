-- #5561: an Outside assistant's questions are reached by the signed-in person's own token alone, the server's key and a request with no
-- sign-in reach none, the table stays closed, and every question has one asker.
select json_build_object(
 'the_table_is_closed',(select bool_and(c.relrowsecurity and not has_table_privilege(r,c.oid,'select,insert,update,delete')) from pg_class c, unnest(array['anon','authenticated','service_role']) r where c.oid='public.agent_questions'::regclass),
 'the_door_is_the_persons',(select bool_and(has_function_privilege('authenticated',f,'execute') and not has_function_privilege('service_role',f,'execute') and not has_function_privilege('anon',f,'execute')
   and (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid=f))
  from unnest(array['public.outside_assistant_question(uuid,text,jsonb)','public.forget_outside_assistant(uuid)']::regprocedure[]) f),
 'nobody_closes_anothers',(select bool_and(not has_function_privilege(r,'public.close_assistant_questions(uuid,uuid)','execute')) from unnest(array['anon','authenticated','service_role']) r),
 'an_assistant_answers_none',(select bool_and(prosrc like '%questionNotAnAssistants%') from pg_proc where oid in ('public.answer_agent_question(bigint,integer,text,uuid)'::regprocedure,'public.put_off_agent_question(bigint,timestamptz)'::regprocedure)),
 'one_asker_each',(select count(*)=1 from pg_constraint where conname='agent_questions_asker_check' and conrelid='public.agent_questions'::regclass)
);
