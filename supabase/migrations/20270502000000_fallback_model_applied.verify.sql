-- #937: a move to the Fallback model is logged without reading the stored choice, still by the worker alone, and the
-- stored choice and its functions are kept for the removal spec.
select json_build_object(
 'reads_no_stored_choice',position('company_fallback_models' in pg_get_functiondef('public.record_fallback_move(uuid,text,text,text,text,text)'::regprocedure))=0,
 'worker_only',has_function_privilege('service_role','public.record_fallback_move(uuid,text,text,text,text,text)','execute')
  and not has_function_privilege('authenticated','public.record_fallback_move(uuid,text,text,text,text,text)','execute'),
 'choice_kept',to_regclass('public.company_fallback_models') is not null
  and to_regprocedure('public.set_company_fallback_model(uuid,text,text)') is not null
  and to_regprocedure('public.fallback_model_work()') is not null
);
