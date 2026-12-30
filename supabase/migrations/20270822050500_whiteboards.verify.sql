-- #5050: the whiteboards' two tables, their read policies, and the functions every write goes through.
select json_build_object(
 'tables',to_regclass('public.whiteboards') is not null and to_regclass('public.whiteboard_items') is not null,
 'rls',(select bool_and(relrowsecurity) from pg_class where oid in ('public.whiteboards'::regclass,'public.whiteboard_items'::regclass)),
 'read_policy',exists(select 1 from pg_policies where schemaname='public' and tablename='whiteboards' and policyname='whiteboards_read' and cmd='SELECT'
  and qual like '%is_member(company_id)%' and qual like '%shared%' and qual like '%made_by%' and qual not like '%is_company_owner%'),
 'no_direct_writes',(select bool_and(not has_table_privilege('authenticated',t,'insert') and not has_table_privilege('authenticated',t,'update')
  and not has_table_privilege('authenticated',t,'delete') and has_table_privilege('authenticated',t,'select') and not has_table_privilege('anon',t,'select'))
  from unnest(array['public.whiteboards','public.whiteboard_items']) t),
 'functions',(select bool_and(has_function_privilege('authenticated',f,'execute') and not has_function_privilege('anon',f,'execute'))
  from unnest(array['public.whiteboard_changes(uuid,bigint)','public.whiteboard_kinds(uuid,uuid[])','public.whiteboard_apply(uuid,jsonb,bigint)','public.whiteboard_make(uuid)','public.whiteboard_copy(uuid,text)',
   'public.whiteboard_share(uuid,boolean)','public.whiteboard_archive(uuid,boolean)','public.whiteboard_delete(uuid)','public.whiteboard_opened(uuid)','public.whiteboard_list(uuid)']) f),
 'inner_functions_closed',not has_function_privilege('authenticated','public.whiteboard_of(uuid)','execute')
  and not has_function_privilege('authenticated','public.whiteboard_to_change(uuid)','execute')
);
