-- The curator's acts are held for an Owner or Manager (check_agent_setting) and logged as held changes.
select json_build_object(
 'curator_acts_held',pg_get_constraintdef((select oid from pg_constraint where conname='held_agent_changes_act_check' and conrelid='public.held_agent_changes'::regclass)) like '%curator_run%',
 'managers_checked',position('check_agent_setting' in pg_get_functiondef('public.hold_agent_change(uuid,uuid,text,text,text,text)'::regprocedure))>0,
 'hold_for_members',has_function_privilege('authenticated','public.hold_agent_change(uuid,uuid,text,text,text,text)','execute'),
 'hold_not_for_anon',not has_function_privilege('anon','public.hold_agent_change(uuid,uuid,text,text,text,text)','execute')
);
