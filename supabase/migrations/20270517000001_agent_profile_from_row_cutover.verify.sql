-- #1097, the cutover: no function named here reads agent_profiles or a switched-off flag, adopting an Agent writes no
-- profile record, and the table and columns stay. Nothing is dropped.
select json_build_object(
 'readers_on_the_row',not exists(select 1 from unnest(array[
   'public.company_engine_target(uuid)','public.company_app_agents(uuid)','public.company_agent_models(uuid)',
   'public.engine_tools_due()','public.company_key_profiles(uuid)','public.agent_key_wait_work()',
   'public.release_agent_key_wait(uuid,text,bigint)','public.finish_provider_key_change(uuid,text,boolean,text[],boolean)',
   'public.guard_agent_profile_agent()','public.is_company_lead(uuid,uuid)','public.keep_agent_profile_leftover()',
   'public.adopt_engine_agents(uuid,jsonb,uuid)','public.record_company_profile_made(uuid,text)']) f(sig)
  where pg_get_functiondef(f.sig::regprocedure) ~ '\m(agent_profiles|tools_confirmed|tools_pending|skills_shared|model_choice|subagents|learning_mode_choice)\M'),
 'look_without_template',position('template' in pg_get_functiondef('public.give_made_agent_look()'::regprocedure))=0,
 'models_grant',has_function_privilege('authenticated','public.company_agent_models(uuid)','execute'),
 'tools_due_grant',has_function_privilege('service_role','public.engine_tools_due()','execute')
  and not has_function_privilege('authenticated','public.engine_tools_due()','execute'),
 'columns_kept',(select count(*)=6 from pg_attribute where attrelid='public.agent_profiles'::regclass
  and attname in ('tools_confirmed','tools_pending','skills_shared','model_choice','subagents','learning_mode_choice') and not attisdropped)
);
