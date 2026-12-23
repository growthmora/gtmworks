-- #4482: a writer's record keeps its message's uid, and only the server records, moves or asks about a writer.
select json_build_object(
 'the_uid_is_kept',exists(select 1 from information_schema.columns where table_schema='public' and table_name='conversation_writers' and column_name='message_uid' and data_type='text'),
 'one_question_of_a_writer',(select count(*)=1 from pg_proc where pronamespace='public'::regnamespace and proname='conversation_writer_may_send'),
 'the_servers_alone',(select bool_and(has_function_privilege('service_role',f,'execute') and not has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute'))
  from unnest(array['public.record_conversation_writer(uuid,uuid,uuid,uuid,bigint,text)','public.move_conversation_writer(uuid,bigint,text,bigint,text)','public.conversation_writer_may_send(uuid,bigint,text)']) f)
);
