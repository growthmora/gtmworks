-- #2983: a Skill renamed off a reserved name is one Activity log line for the Company's Administrators, written once, only
-- by the worker's service role, naming the two Skill names and nothing of the Skill's text. This file runs against the
-- final schema.
select json_build_object(
 'records',to_regprocedure('public.record_reserved_skill_renamed(uuid,text,text,text)') is not null
  and has_function_privilege('service_role','public.record_reserved_skill_renamed(uuid,text,text,text)','execute')
  and not has_function_privilege('authenticated','public.record_reserved_skill_renamed(uuid,text,text,text)','execute')
  and not has_function_privilege('anon','public.record_reserved_skill_renamed(uuid,text,text,text)','execute'),
 'once',pg_get_functiondef('public.record_reserved_skill_renamed(uuid,text,text,text)'::regprocedure)
  ~ 'renamed_to''=new_name',
 'administrators',pg_get_functiondef('public.record_reserved_skill_renamed(uuid,text,text,text)'::regprocedure)
  ~ '''private'',''owners'''
);
