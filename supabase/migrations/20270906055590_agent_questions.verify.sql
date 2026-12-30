-- #5559: nobody reads or writes the questions by themselves; a person answers and puts off their own through functions that run as
-- their owner, the server alone asks as an Agent and says an answer went, and the list of what waits holds them.
select json_build_object(
 'the_table_is_closed',(select bool_and(c.relrowsecurity and not has_table_privilege(r,c.oid,'select,insert,update,delete')) from pg_class c, unnest(array['anon','authenticated','service_role']) r where c.oid='public.agent_questions'::regclass),
 'a_person_answers_as_themselves',(select bool_and(has_function_privilege('authenticated',f,'execute') and not has_function_privilege('service_role',f,'execute') and not has_function_privilege('anon',f,'execute')
   and (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid=f))
  from unnest(array['public.agent_questions_waiting(uuid)','public.agent_questions_done(uuid)','public.agent_questions_in_chat(uuid,bigint[])','public.answer_agent_question(bigint,integer,text,uuid)','public.put_off_agent_question(bigint,timestamptz)']::regprocedure[]) f),
 'the_agents_door_is_the_servers',(select bool_and(has_function_privilege('service_role',f,'execute') and not has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute'))
  from unnest(array['public.agent_question_for_agent(jsonb,text,jsonb)','public.agent_question_sent(bigint,uuid,boolean)','public.whiteboard_for_agent(jsonb,text,jsonb)']::regprocedure[]) f),
 'what_waits_holds_them',(select prosrc like '%agent_questions_waiting%' from pg_proc where oid='public.waiting_list(uuid)'::regprocedure)
);
