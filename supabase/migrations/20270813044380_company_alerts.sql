-- #4438: an alert for a Company's Administrators: something stopped the Agents and needs a person. It is kept here, not in
-- the Plan board Add-on's notifications, whose every row needs a board and which a Company without the Plan board has none
-- of. What is wrong is read from the Company's Engine by the worker (lib/company-alerts.mjs) and kept nowhere: a row says
-- only that the Administrators were told of a fault, in which words, when, and when it was over.
-- `kind` is what sort of fault, `subject` which one of that sort (for `ai_account`, the provider's id), `reason` which
-- words say it and `names` what they name. A new kind is a new value of the first check and its own reasons.
create table public.company_alerts (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 kind text not null constraint company_alerts_kind_check check (kind in ('ai_account')),
 subject text not null constraint company_alerts_subject_check check (char_length(subject) between 1 and 200 and subject !~ '[[:cntrl:]]'),
 reason text not null constraint company_alerts_reason_check check (reason in ('quota','signed_out','key_refused')),
 names text[] not null constraint company_alerts_names_check check (cardinality(names) between 1 and 64 and array_position(names,null) is null),
 raised_at timestamptz not null default now(),
 ended_at timestamptz constraint company_alerts_ended_check check (ended_at>=raised_at),
 unique (company_id,id)
);
comment on table public.company_alerts is 'What a Company''s Administrators were told stopped its Agents: one open row per fault, ended when the fault is over and then kept, so a fault that comes back is a new one (#4438).';
-- One alert per fault: while one is open, no second row of the same fault can be made.
create unique index company_alerts_open on public.company_alerts(company_id,kind,subject) where ended_at is null;
create table public.company_alert_reads (
 company_id uuid not null references public.companies(id) on delete cascade,
 alert_id uuid not null,
 person_id uuid not null references public.people(id) on delete cascade,
 read_at timestamptz not null default now(),
 primary key (alert_id,person_id),
 foreign key (company_id,alert_id) references public.company_alerts(company_id,id) on delete cascade
);
comment on table public.company_alert_reads is 'Which Administrator read which alert; reading one never ends it (#4438).';
create index company_alert_reads_alert on public.company_alert_reads(company_id,alert_id);
create index company_alert_reads_person on public.company_alert_reads(person_id);
-- Reached through the functions below only: no Role reads either table itself.
alter table public.company_alerts enable row level security;
alter table public.company_alert_reads enable row level security;
revoke all on table public.company_alerts,public.company_alert_reads from public,anon,authenticated,service_role;

-- What the worker checks: each Company with an Engine, whether its AI is on, its Agents on a profile of their own Company,
-- its Provider accounts' switches and names, and its open alerts.
create function public.company_alerts_work() returns table(company_id uuid, ai_on boolean, agents jsonb, accounts jsonb, alerts jsonb)
 language sql stable security definer set search_path='' as $$
 select c.id,c.ai_enabled,
  coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'profile',a.profile) order by a.is_default desc,a.name,a.id)
   from public.hermes_agents a join public.company_profiles p on p.company_id=a.company_id
   where a.company_id=c.id and (a.profile=p.profile or a.profile=public.agent_engine_profile(a.id))),'[]'::jsonb),
  coalesce((select jsonb_agg(jsonb_build_object('provider',o.provider,'account',o.account,'enabled',o.enabled,'name',o.name) order by o.provider,o.account)
   from public.provider_order o where o.company_id=c.id),'[]'::jsonb),
  coalesce((select jsonb_agg(jsonb_build_object('kind',l.kind,'subject',l.subject,'reason',l.reason,'names',l.names) order by l.raised_at,l.id)
   from public.company_alerts l where l.company_id=c.id and l.ended_at is null),'[]'::jsonb)
 from public.companies c where c.engine_id is not null order by c.id;
$$;
revoke all on function public.company_alerts_work() from public,anon,authenticated;
grant execute on function public.company_alerts_work() to service_role;

-- The worker's answer for one kind of fault: the faults there are now, each raised once or its open alert's words brought up
-- to date, and the subjects whose fault is over. Answers the alerts it raised, and never one that was open already.
create function public.keep_company_alerts(c uuid, k text, faults jsonb, over text[]) returns setof uuid
 language plpgsql security definer set search_path='' as $$
begin
 update public.company_alerts a set ended_at=now()
  where a.company_id=c and a.kind=k and a.ended_at is null and a.subject=any(over);
 update public.company_alerts a set reason=f.reason,names=f.names
  from jsonb_to_recordset(faults) as f(subject text,reason text,names text[])
  where a.company_id=c and a.kind=k and a.ended_at is null and a.subject=f.subject and (a.reason,a.names) is distinct from (f.reason,f.names);
 return query insert into public.company_alerts(company_id,kind,subject,reason,names)
  select c,k,f.subject,f.reason,f.names from jsonb_to_recordset(faults) as f(subject text,reason text,names text[])
  on conflict (company_id,kind,subject) where ended_at is null do nothing returning id;
end $$;
revoke all on function public.keep_company_alerts(uuid,text,jsonb,text[]) from public,anon,authenticated;
grant execute on function public.keep_company_alerts(uuid,text,jsonb,text[]) to service_role;

-- The open alerts of a Company, newest first, for an Administrator of that Company and nobody else.
create function public.administrator_alerts(c uuid) returns table(id uuid, kind text, subject text, reason text, names text[], raised_at timestamptz, read boolean)
 language plpgsql stable security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'alertsNotAllowed' using errcode='42501'; end if;
 return query select a.id,a.kind,a.subject,a.reason,a.names,a.raised_at,
   exists(select 1 from public.company_alert_reads r where r.alert_id=a.id and r.person_id=auth.uid())
  from public.company_alerts a where a.company_id=c and a.ended_at is null order by a.raised_at desc,a.id;
end $$;
revoke all on function public.administrator_alerts(uuid) from public,anon,service_role;
grant execute on function public.administrator_alerts(uuid) to authenticated;

-- An Administrator marks one open alert of their Company read or unread for themselves, or every one (`alert` null).
create function public.mark_administrator_alerts(c uuid, alert uuid, is_read boolean) returns void
 language plpgsql security definer set search_path='' as $$
begin
 if not public.is_company_owner(c) then raise exception 'alertsNotAllowed' using errcode='42501'; end if;
 if is_read then
  insert into public.company_alert_reads(company_id,alert_id,person_id) select a.company_id,a.id,auth.uid() from public.company_alerts a
   where a.company_id=c and a.ended_at is null and (alert is null or a.id=alert) on conflict do nothing;
 else
  delete from public.company_alert_reads r using public.company_alerts a
   where r.alert_id=a.id and r.person_id=auth.uid() and a.company_id=c and a.ended_at is null and (alert is null or a.id=alert);
 end if;
end $$;
revoke all on function public.mark_administrator_alerts(uuid,uuid,boolean) from public,anon,service_role;
grant execute on function public.mark_administrator_alerts(uuid,uuid,boolean) to authenticated;
