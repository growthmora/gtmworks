-- #5331: a webhook's secret or address put into a Vercel project becomes one Activity log row, written once and only for an
-- Administrator. This file runs against the final schema.
with it as (select 'public.record_main_agent_webhook_sent(uuid,text,uuid,uuid,text,text,text,text,text[],double precision)' as name)
select json_build_object(
 'records',to_regprocedure(name) is not null and has_function_privilege('service_role',name,'execute')
  and not has_function_privilege('authenticated',name,'execute') and not has_function_privilege('anon',name,'execute'),
 'once_per_act',pg_get_functiondef(name::regprocedure) ~ 'details->>''act''=act',
 'administrator_only',pg_get_functiondef(name::regprocedure) ~ 'was_company_owner_at'
) from it;
