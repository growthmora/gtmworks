-- #3168: one Update now attempt has one identity, from the request to its result (ADR 0023, ADR 0066). The request
-- returns its state, its attempt and its generation from one call, so the browser follows what that one committed request
-- wrote; and the install's generation counts its restores, which the row carries and install_update tells the browser, so
-- a go-back to an older database never makes every later read look stale.
alter table public.install_updates
 add column generation integer not null default 0 check(generation >= 0);
-- The install owner reads the generation beside the attempt: it changes only when a restore replaces the database.
create or replace function public.install_update() returns json language sql stable security definer set search_path='' as $$
 select case when public.is_install_owner() then
  (select json_build_object('button',coalesce(u.button,true),'state',coalesce(u.state,'idle'),'version',u.version,'changedAt',u.changed_at,
    'attempt',coalesce(u.attempt,0),'generation',coalesce(u.generation,0),
    'stage',case when u.stage is not null then json_build_object('name',u.stage,'done',u.stage_done,'total',u.stage_total,'unit',u.stage_unit,'at',u.stage_at) end,
    'recovery',u.recovery,'reason',u.reason)
   from (select 1) one left join public.install_updates u on u.singleton)
 end;
$$;
-- A request that is recorded starts a new attempt, with no stage and no outcome yet; asking again while one waits or runs
-- changes nothing, so it is the same attempt. It answers that one request's state, attempt and generation together, so a
-- request recorded between two calls can never be paired with another attempt (#3168). The previous release's
-- request_install_update() stays beside it until the cutover, so the release that still serves records a request it reads.
create function public.request_install_update_receipt() returns json language plpgsql security definer set search_path='' as $$
declare now_state text; now_attempt integer; now_generation integer;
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
 select state, attempt, generation into now_state, now_attempt, now_generation from public.install_updates;
 return json_build_object('state',now_state,'attempt',now_attempt,'generation',now_generation);
end $$;
revoke all on function public.request_install_update_receipt() from public, anon, service_role;
grant execute on function public.request_install_update_receipt() to authenticated;
