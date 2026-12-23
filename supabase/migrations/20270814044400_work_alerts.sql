-- #4440: an App that lost its connection, a Routine whose last run failed and a request from an outside system that an Agent
-- did not finish raise the alert of #4438, by its rules. What failed is read from the Engine (lib/company-work-faults.mjs);
-- here are three kinds more, one reason for each, and that an Administrator marked a request handled: it may never be sent
-- again, so its alert needs a way to end by hand, and must not come back while the Engine still tells of it.
-- `subject`: for `app` the App's key, for `routine` the Agent and the Routine, for `request` the Agent, the webhook and a
-- digest that names the request; never a word of what was sent.
alter table public.company_alerts drop constraint company_alerts_kind_check, drop constraint company_alerts_reason_check,
 add constraint company_alerts_kind_check check (kind in ('ai_account','app','routine','request')),
 add constraint company_alerts_reason_check check (reason in ('quota','signed_out','key_refused','disconnected','failed')),
 add column handled_at timestamptz,
 add column handled_by uuid references public.people(id) on delete set null,
 add constraint company_alerts_handled_check check (handled_at is null and handled_by is null or kind='request' and handled_at is not null and ended_at is not null);
create index company_alerts_handled_by on public.company_alerts(handled_by) where handled_by is not null;

-- What the worker checks, now with when each AI account's last alert ended: a Routine or a request that failed before then
-- failed with an account the Administrators were told of.
drop function public.company_alerts_work();
create function public.company_alerts_work() returns table(company_id uuid, ai_on boolean, agents jsonb, accounts jsonb, alerts jsonb, accounts_told jsonb)
 language sql stable security definer set search_path='' as $$
 select c.id,c.ai_enabled,
  coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'profile',a.profile) order by a.is_default desc,a.name,a.id)
   from public.hermes_agents a join public.company_profiles p on p.company_id=a.company_id
   where a.company_id=c.id and (a.profile=p.profile or a.profile=public.agent_engine_profile(a.id))),'[]'::jsonb),
  coalesce((select jsonb_agg(jsonb_build_object('provider',o.provider,'account',o.account,'enabled',o.enabled,'name',o.name) order by o.provider,o.account)
   from public.provider_order o where o.company_id=c.id),'[]'::jsonb),
  coalesce((select jsonb_agg(jsonb_build_object('kind',l.kind,'subject',l.subject,'reason',l.reason,'names',l.names) order by l.raised_at,l.id)
   from public.company_alerts l where l.company_id=c.id and l.ended_at is null),'[]'::jsonb),
  coalesce((select jsonb_object_agg(told.subject,told.ended_at) from (select l.subject,max(l.ended_at) as ended_at
   from public.company_alerts l where l.company_id=c.id and l.kind='ai_account' and l.ended_at is not null group by l.subject) told),'{}'::jsonb)
 from public.companies c where c.engine_id is not null order by c.id;
$$;
revoke all on function public.company_alerts_work() from public,anon,authenticated;
grant execute on function public.company_alerts_work() to service_role;

-- As #4438 made it, but a request an Administrator marked handled is never raised again.
create or replace function public.keep_company_alerts(c uuid, k text, faults jsonb, over text[]) returns setof uuid
 language plpgsql security definer set search_path='' as $$
begin
 update public.company_alerts a set ended_at=now()
  where a.company_id=c and a.kind=k and a.ended_at is null and a.subject=any(over);
 update public.company_alerts a set reason=f.reason,names=f.names
  from jsonb_to_recordset(faults) as f(subject text,reason text,names text[])
  where a.company_id=c and a.kind=k and a.ended_at is null and a.subject=f.subject and (a.reason,a.names) is distinct from (f.reason,f.names);
 return query insert into public.company_alerts(company_id,kind,subject,reason,names)
  select c,k,f.subject,f.reason,f.names from jsonb_to_recordset(faults) as f(subject text,reason text,names text[])
   where not exists (select 1 from public.company_alerts h where h.company_id=c and h.kind=k and h.subject=f.subject and h.handled_at is not null)
  on conflict (company_id,kind,subject) where ended_at is null do nothing returning id;
end $$;

-- An Administrator marks one failed request of their Company handled, which ends its alert for every Administrator. Any
-- other fault ends when it is put right, so only a request's alert is taken.
create function public.handle_administrator_alert(c uuid, alert uuid) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'alertsNotAllowed' using errcode='42501'; end if;
 update public.company_alerts a set ended_at=now(),handled_at=now(),handled_by=auth.uid()
  where a.company_id=c and a.id=alert and a.kind='request' and a.ended_at is null;
end $$;
revoke all on function public.handle_administrator_alert(uuid,uuid) from public,anon,service_role;
grant execute on function public.handle_administrator_alert(uuid,uuid) to authenticated;
