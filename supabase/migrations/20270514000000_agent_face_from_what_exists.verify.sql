-- #1092, the first step: the two functions keep their signatures and grants, nothing is dropped, and the previous
-- release's reader still answers. This file runs against the final schema, after the cutover changed the reads.
select json_build_object(
 'signatures_kept',to_regprocedure('public.agent_face_states(uuid)') is not null
  and to_regprocedure('public.agent_work(uuid)') is not null
  and to_regprocedure('public.see_agent_failure(uuid,uuid,uuid,bigint)') is not null,
 'grants_kept',has_function_privilege('authenticated','public.agent_face_states(uuid)','execute')
  and has_function_privilege('authenticated','public.agent_work(uuid)','execute')
  and has_function_privilege('authenticated','public.see_agent_failure(uuid,uuid,uuid,bigint)','execute'),
 'marks_kept',(select count(*)=2 from pg_attribute where attrelid='public.agent_reader_marks'::regclass
  and attname in ('failure_seen_at','woken_at') and not attisdropped),
 'tables_kept',to_regclass('public.routine_runs_open') is not null and to_regclass('public.agent_handovers') is not null
  and to_regclass('public.agent_key_waits') is not null
);
