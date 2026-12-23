-- #4493: the updater on the host takes a full backup every night (ADR 0057). When the last one failed, it writes on the
-- row it already writes as postgres when that was and when the last good full backup still on the server was taken; a full
-- backup made since clears both. Nothing of the host's log, and no name of an archive, reaches the row.
alter table public.install_updates
 add column backup_failed_at timestamptz,
 add column backup_good_at timestamptz;
-- The install owner reads it beside the update's state: nothing while the last nightly backup is a good one.
create or replace function public.install_update() returns json language sql stable security definer set search_path='' as $$
 select case when public.is_install_owner() then
  (select json_build_object('button',coalesce(u.button,true),'state',coalesce(u.state,'idle'),'version',u.version,'changedAt',u.changed_at,
    'attempt',coalesce(u.attempt,0),'generation',coalesce(u.generation,0),
    'stage',case when u.stage is not null then json_build_object('name',u.stage,'done',u.stage_done,'total',u.stage_total,'unit',u.stage_unit,'at',u.stage_at) end,
    'recovery',u.recovery,'reason',u.reason,
    'backup',case when u.backup_failed_at is not null then json_build_object('failedAt',u.backup_failed_at,'lastGoodAt',u.backup_good_at) end)
   from (select 1) one left join public.install_updates u on u.singleton)
 end;
$$;
