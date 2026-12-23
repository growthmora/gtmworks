-- #950: the trigger stands on every change of a Member's Role or removal, and no open link outlives its maker's standing.
select json_build_object(
 'trigger_on',exists(select 1 from pg_trigger t where t.tgrelid='public.members'::regclass and t.tgname='member_ends_links' and t.tgenabled='O'),
 'nobody_calls_it',not has_function_privilege('authenticated','public.end_links_with_maker()','execute')
  and not has_function_privilege('service_role','public.end_links_with_maker()','execute'),
 'none_left',not exists(select 1 from public.company_links l where l.kind in ('invite','guest') and l.made_by is not null
  and l.used_at is null and l.cancelled_at is null and l.ends_at>now()
  and not exists(select 1 from public.members m where m.company_id=l.company_id and m.person_id=l.made_by and m.removed_at is null
   and (m.role='owner' or (l.kind='guest' and m.role<>'viewer'))))
);
