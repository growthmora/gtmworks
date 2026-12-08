-- #1568: an Agent's own save becomes the Activity log row under the Agent's name, written once, only by the worker's
-- service role, and holding the Skill's name or the memory store, never a note's text. This file runs against the final
-- schema.
select json_build_object(
 'records',to_regprocedure('public.record_agent_save(uuid,text,text,text,text,double precision)') is not null
  and has_function_privilege('service_role','public.record_agent_save(uuid,text,text,text,text,double precision)','execute')
  and not has_function_privilege('authenticated','public.record_agent_save(uuid,text,text,text,text,double precision)','execute')
  and not has_function_privilege('anon','public.record_agent_save(uuid,text,text,text,text,double precision)','execute'),
 'once_per_act',pg_get_functiondef('public.record_agent_save(uuid,text,text,text,text,double precision)'::regprocedure)
  ~ 'details->>''act''=act',
 'serialized',pg_get_functiondef('public.record_agent_save(uuid,text,text,text,text,double precision)'::regprocedure)
  ~ 'pg_advisory_xact_lock',
 'under_the_agent',pg_get_functiondef('public.record_agent_save(uuid,text,text,text,text,double precision)'::regprocedure)
  ~ 'agent\.id,''agent'',agent\.name',
 'no_note_text',pg_get_functiondef('public.record_agent_save(uuid,text,text,text,text,double precision)'::regprocedure)
  ~ 'name not in \(''memory'',''user''\)'
);
