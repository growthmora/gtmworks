-- #890: the Company's listening language is not a setting a change proposal may name; every other listed setting still
-- is, and no proposal for it waits or is being applied.
select json_build_object(
 'listening_language_unlisted',not public.agent_change_listed('setting','stt.language'),
 'others_listed',(select bool_and(public.agent_change_listed('setting',s)) from unnest(array['delegation.model','delegation.provider',
   'delegation.max_concurrent_children','delegation.reasoning_effort','delegation.max_spawn_depth','memory.memory_enabled',
   'memory.memory_char_limit','memory.write_approval','skills.write_approval','display.personality','timezone',
   'agent.reasoning_effort','tts.speed']) s),
 'none_waiting',not exists(select 1 from public.agent_change_proposals
   where change='setting' and setting='stt.language' and state in ('waiting','applying')),
 'helper_private',(select bool_and(not has_function_privilege(r,'public.agent_change_listed(text,text)','execute'))
   from unnest(array['anon','authenticated','service_role']) r)
);
