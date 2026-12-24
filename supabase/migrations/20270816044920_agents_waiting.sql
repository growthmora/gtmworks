-- #4492: an automatic update moves the pages first, and each Company's Agents take the new version by themselves once they
-- have finished. The updater on the host writes here, on the row it already writes as postgres, which Engines still wait
-- and why its last look left them (working, unread, backup, failed); null while none does. Nothing of what an Agent does.
alter table public.install_updates
 add column agents_waiting jsonb check (agents_waiting is null or jsonb_typeof(agents_waiting)='array');
-- The install owner reads it beside the update's state, by the Company's name. An Engine no Company is on is nobody's.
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
     join public.companies c on c.engine_id=e.id))
   from (select 1) one left join public.install_updates u on u.singleton)
 end;
$$;
