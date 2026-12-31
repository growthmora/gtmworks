-- #5766: the updates window tells the install owner that the server's disk is nearly full, or that the updater on the host
-- has stopped. The updater writes both on the row it already writes as postgres: when it last ran, and the megabytes left on
-- the disk, with since when, while they are few. Nullable, so the release before runs on it unchanged.
alter table public.install_updates
 add column updater_ran_at timestamptz,
 add column disk_free_mb integer check (disk_free_mb >= 0),
 add column disk_low_at timestamptz;
-- An updater that never ran is not told here, as this row cannot tell it from one that has not come to it yet: gtmworks
-- install and gtmworks status do. What a stopped one last read of the disk is too old to tell.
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
    'pages',u.pages_waiting,
    'disk',case when u.disk_free_mb is not null and u.updater_ran_at > now()-interval '1 day' then json_build_object('freeMb',u.disk_free_mb,'since',u.disk_low_at) end,
    'updaterStopped',case when u.updater_ran_at <= now()-interval '1 day' then u.updater_ran_at end)
   from (select 1) one left join public.install_updates u on u.singleton)
 end;
$$;
