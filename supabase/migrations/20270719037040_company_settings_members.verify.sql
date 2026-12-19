-- Every function runs as its owner with an empty search path and only a signed-in person may call it; the activity table
-- is reached through its functions alone; the profile and AI writes check the Administrator; the logo bucket is private.
select json_build_object(
 'signed_in_only',(select bool_and(has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute') and not has_function_privilege('service_role',f,'execute'))
  from unnest(array['public.touch_member_activity(uuid)','public.company_last_active(uuid)','public.company_board_counts(uuid)','public.leave_company(uuid)',
   'public.update_company_profile(uuid,text,text,text)','public.set_company_logo(uuid,text)','public.set_company_ai(uuid,boolean)','public.set_my_choices(boolean,boolean)']) f)
  and has_function_privilege('authenticated','public.company_ai_on(uuid)','execute') and has_function_privilege('service_role','public.company_ai_on(uuid)','execute') and not has_function_privilege('anon','public.company_ai_on(uuid)','execute'),
 'run_as_owner',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc where oid=any(array['public.touch_member_activity(uuid)'::regprocedure,'public.company_last_active(uuid)'::regprocedure,
  'public.company_board_counts(uuid)'::regprocedure,'public.leave_company(uuid)'::regprocedure,'public.update_company_profile(uuid,text,text,text)'::regprocedure,
  'public.set_company_logo(uuid,text)'::regprocedure,'public.set_company_ai(uuid,boolean)'::regprocedure,'public.set_my_choices(boolean,boolean)'::regprocedure])),
 'activity_table_closed',(select relrowsecurity from pg_class where oid='public.member_activity'::regclass)
  and not has_table_privilege('authenticated','public.member_activity','select') and not has_table_privilege('authenticated','public.member_activity','insert'),
 'profile_checks_the_owner',position('is_company_owner' in pg_get_functiondef('public.update_company_profile(uuid,text,text,text)'::regprocedure))>0
  and position('is_company_owner' in pg_get_functiondef('public.set_company_ai(uuid,boolean)'::regprocedure))>0
  and position('is_company_owner' in pg_get_functiondef('public.set_company_logo(uuid,text)'::regprocedure))>0,
 'ai_on_by_default',(select column_default from information_schema.columns where table_schema='public' and table_name='companies' and column_name='ai_enabled')='true',
 'logos_private',(select not public from storage.buckets where id='company-logos')
);
