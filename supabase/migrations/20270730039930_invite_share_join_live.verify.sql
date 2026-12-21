-- #3993: the open link names its Company, Role, maker, Agents and label; a pending link names its Agents; and the maker's
-- joins answer only to the Administrator who made them. All stay security definer with an empty search path, and the
-- link's secret is still only its hash.
select json_build_object(
 'open_names_who_and_what',(select proargnames @> array['company','role','inviter','agents','label'] from pg_proc where oid='public.invite_link_open(text)'::regprocedure)
  and has_function_privilege('service_role','public.invite_link_open(text)','execute')
  and not has_function_privilege('authenticated','public.invite_link_open(text)','execute')
  and position('l.used_at is null and l.cancelled_at is null and l.ends_at>now()' in pg_get_functiondef('public.invite_link_open(text)'::regprocedure))>0,
 'pending_names_agents',(select proargnames @> array['agents'] from pg_proc where oid='public.pending_invite_links(uuid)'::regprocedure)
  and has_function_privilege('authenticated','public.pending_invite_links(uuid)','execute')
  and position('is_company_owner' in pg_get_functiondef('public.pending_invite_links(uuid)'::regprocedure))>0
  and position('company_link_agents' in pg_get_functiondef('public.pending_invite_links(uuid)'::regprocedure))>0,
 'joins_are_the_makers_own',has_function_privilege('authenticated','public.invite_link_joins(uuid)','execute')
  and not has_function_privilege('anon','public.invite_link_joins(uuid)','execute')
  and not has_function_privilege('service_role','public.invite_link_joins(uuid)','execute')
  and position('is_company_owner' in pg_get_functiondef('public.invite_link_joins(uuid)'::regprocedure))>0
  and position('made_by=auth.uid()' in pg_get_functiondef('public.invite_link_joins(uuid)'::regprocedure))>0,
 'still_hashed',not exists(select 1 from information_schema.columns where table_schema='public' and table_name='company_links' and column_name in ('secret','code','token'))
);
