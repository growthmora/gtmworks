-- #1152: a key change that leaves the Company no key keeps each wait on an Agent's own profile as a clean-up, on an
-- install too, where this cutover is applied after 20270517000001_agent_profile_from_row_cutover.sql.
select json_build_object(
 'finish_keeps_own',position('agent_own_profile(c,w.agent_id) is null' in pg_get_functiondef('public.finish_provider_key_change(uuid,text,boolean,text[],boolean)'::regprocedure))>0
);
