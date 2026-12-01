-- #1074: the list of profiles to share is kept where no person reads it, only the worker lists and records it, and until
-- the cutover the work function says the list is not taken.
select json_build_object(
 'guarded',(select relrowsecurity from pg_class where oid='public.unshared_profiles'::regclass),
 'worker_only',has_function_privilege('service_role','public.unshared_profile_work()','execute')
  and has_function_privilege('service_role','public.record_profile_shared(text)','execute')
  and not has_function_privilege('authenticated','public.unshared_profile_work()','execute')
  and not has_function_privilege('authenticated','public.record_profile_shared(text)','execute')
  and not has_table_privilege('authenticated','public.unshared_profiles','select')
);
