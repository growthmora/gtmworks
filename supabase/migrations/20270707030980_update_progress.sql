-- #3098: Update now's progress window. The updater on the host writes, on the row it already writes as postgres, the
-- stage the update it runs is in and, where the stage has a known total, the units of it done; and, when the update
-- failed, whether the previous version was kept, put back, or could not be confirmed, with a safe reason code. Nothing
-- of the host's log reaches the row: only these codes and counts, which the constraints below hold to. Each request is
-- an attempt with its own number, so the install owner's browser follows one attempt across pages and reloads and never
-- takes an earlier attempt's result for the one it asked for.
alter table public.install_updates
 add column attempt integer not null default 0 check(attempt >= 0),
 -- download, backup, install (the new release's installer: images and migrations), start (the Engines, `engines`
 -- counted) and check (the readiness checks, `checks` counted). On a failed update, the stage it failed in.
 add column stage text check(stage in ('download','backup','install','start','check')),
 add column stage_done integer check(stage_done >= 0),
 add column stage_total integer check(stage_total > 0),
 add column stage_unit text check(stage_unit in ('engines','checks')),
 add column stage_at timestamptz,
 -- kept: the update failed before it switched anything; restored: the previous version serves again (its own files,
 -- or the backup put back); unconfirmed: putting it back did not finish, or the machine stopped mid-update.
 add column recovery text check(recovery in ('kept','restored','unconfirmed')),
 -- space: not enough free space for the backup; interrupted: the update stopped before it ended (the machine or the
 -- updater stopped). Any other failure has no reason beyond its stage.
 add column reason text check(reason in ('space','interrupted')),
 -- A count names its unit and its total, and never passes it.
 add constraint install_updates_stage_count_check check(
  (stage_done is null and stage_total is null and stage_unit is null)
  or (stage_done is not null and stage_total is not null and stage_unit is not null and stage_done <= stage_total));

-- The install owner reads the attempt, its stage with its count, and how a failed one ended, beside what they read before.
create or replace function public.install_update() returns json language sql stable security definer set search_path='' as $$
 select case when public.is_install_owner() then
  (select json_build_object('button',coalesce(u.button,true),'state',coalesce(u.state,'idle'),'version',u.version,'changedAt',u.changed_at,
    'attempt',coalesce(u.attempt,0),
    'stage',case when u.stage is not null then json_build_object('name',u.stage,'done',u.stage_done,'total',u.stage_total,'unit',u.stage_unit,'at',u.stage_at) end,
    'recovery',u.recovery,'reason',u.reason)
   from (select 1) one left join public.install_updates u on u.singleton)
 end;
$$;
-- A request that is recorded starts a new attempt, with no stage and no outcome yet; asking again while one waits or runs
-- changes nothing, so it is the same attempt.
create or replace function public.request_install_update() returns text language plpgsql security definer set search_path='' as $$
declare now_state text;
begin
 if not public.is_install_owner() then
  raise exception 'updateNotAllowed' using errcode='42501';
 end if;
 insert into public.install_updates default values on conflict do nothing;
 if not (select button from public.install_updates) then raise exception 'updateButtonOff' using errcode='42501'; end if;
 if exists(select 1 from public.install_updates where state='failed' and changed_at > now() - interval '1 hour') then
  raise exception 'updateFailedRecently' using errcode='42501';
 end if;
 update public.install_updates set state='requested', requested_by=auth.uid(), changed_at=now(), attempt=attempt+1,
  stage=null, stage_done=null, stage_total=null, stage_unit=null, stage_at=null, recovery=null, reason=null
  where state not in ('requested','updating');
 select state into now_state from public.install_updates;
 return now_state;
end $$;
revoke all on function public.install_update(), public.request_install_update() from public, anon, service_role;
grant execute on function public.install_update(), public.request_install_update() to authenticated;
