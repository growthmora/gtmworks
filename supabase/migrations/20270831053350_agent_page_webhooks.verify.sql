-- #5335: an act on a webhook on an Agent's page becomes one Activity log row, written once and only for an Administrator. This
-- file runs against the final schema.
select json_build_object(
 'records',to_regprocedure('public.log_webhook_change(uuid,uuid,text,text,uuid)') is not null
  and has_function_privilege('authenticated','public.log_webhook_change(uuid,uuid,text,text,uuid)','execute')
  and not has_function_privilege('anon','public.log_webhook_change(uuid,uuid,text,text,uuid)','execute'),
 'once_per_change',pg_get_functiondef('public.log_webhook_change(uuid,uuid,text,text,uuid)'::regprocedure) ~ 'details->>''change''=change',
 'administrator_only',pg_get_functiondef('public.log_webhook_change(uuid,uuid,text,text,uuid)'::regprocedure) ~ 'is_company_owner'
);
