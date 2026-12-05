-- #890: the Company's listening language is not a setting a change proposal may name; every other listed setting still
-- is (but the two write approvals, unlisted by #1483), no proposal for it waits or is being applied, and every new row is
-- still held to the list.
select json_build_object(
 'listening_language_unlisted',not public.agent_change_listed('setting','stt.language'),
 'others_listed',(select bool_and(public.agent_change_listed('setting',s)) from unnest(array['delegation.model','delegation.provider',
   'delegation.max_concurrent_children','delegation.reasoning_effort','delegation.max_spawn_depth','memory.memory_enabled',
   'memory.memory_char_limit','display.personality','timezone',
   'agent.reasoning_effort','tts.speed']) s),
 'none_waiting',not exists(select 1 from public.agent_change_proposals
   where change='setting' and setting='stt.language' and state in ('waiting','applying')),
 'still_checked',exists(select 1 from pg_constraint where conrelid='public.agent_change_proposals'::regclass
   and conname='agent_change_proposals_listed' and position('agent_change_listed' in pg_get_constraintdef(oid))>0),
 'helper_private',(select bool_and(not has_function_privilege(r,'public.agent_change_listed(text,text)','execute'))
   from unnest(array['anon','authenticated','service_role']) r)
);
