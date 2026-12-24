-- #4495: on the install that has it on, the pages move to a newer version while people and Agents work. The updater on the
-- host writes here, on the row it already writes as postgres, why the newest version's pages did not: a code of
-- scripts/get.sh pages_why, null while nothing holds them. Nullable, so the release before runs on it unchanged.
alter table public.install_updates
 add column pages_waiting text check (pages_waiting is null or pages_waiting ~ '^[a-z]{1,20}$');
-- The install owner reads it beside the update's state.
create or replace function public.install_update() returns json language sql stable security definer set search_path='' as $$
 select case when public.is_install_owner() then
  (select json_build_object('button',coalesce(u.button,true),'state',coalesce(u.state,'idle'),'version',u.version,'changedAt',u.changed_at,
    'attempt',coalesce(u.attempt,0),'generation',coalesce(u.generation,0),
    'stage',case when u.stage is not null then json_build_object('name',u.stage,'done',u.stage_done,'total',u.stage_total,'unit',u.stage_unit,'at',u.stage_at) end,
    'recovery',u.recovery,'reason',u.reason,
    'backup',case when u.backup_failed_at is not null then json_build_object('failedAt',u.backup_failed_at,'lastGoodAt',u.backup_good_at) end,
    'agents',(select json_agg(json_build_object('company',c.name,'why',w.one->>'why') order by c.name,c.id)
     from jsonb_array_elements(u.agents_waiting) w(one)
     join public.company_engines e on e.address='http://'||(w.one->>'engine')||':8642'
     join public.companies c on c.engine_id=e.id),
    'pages',u.pages_waiting)
   from (select 1) one left join public.install_updates u on u.singleton)
 end;
$$;
