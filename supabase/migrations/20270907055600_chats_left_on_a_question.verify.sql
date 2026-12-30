-- #5560: a person reads and marks their own chats through functions that run as their owner, and nobody else's door opens on them.
select json_build_object(
 'a_person_marks_as_themselves',(select bool_and(has_function_privilege('authenticated',f,'execute') and not has_function_privilege('service_role',f,'execute') and not has_function_privilege('anon',f,'execute')
   and (select prosecdef and proconfig @> array['search_path=""'] from pg_proc where oid=f))
  from unnest(array['public.chats_left_known(uuid)','public.chat_question_not_needed(uuid,uuid,bigint)']::regprocedure[]) f),
 'the_mark_is_written_by_that_function_alone',(select not has_column_privilege('authenticated','public.conversations','question_not_needed','update'))
);
