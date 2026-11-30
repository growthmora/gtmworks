-- #1030 (spec #1017, ADR 0037): Good morning is a Routine of the main Agent with "send the result to the team chat" on,
-- and its own machinery leaves the product. The first start after the update turns that switch on, once, for each
-- Company's existing Good morning job (lib/good-morning-switch.mjs): this table holds one row for every Company there is
-- now, and the worker marks it done once the job is switched or found missing, so a later start, and a switch a person
-- turns off afterwards, are left alone. A Company made after this update has no row: gtmworks makes it no job.
-- The worker's "Running Routines" loop read its Agents through Good morning's own functions; it gets a list of its own.
--
-- Only adds (ADR 0023): the three tables of the machinery, the copies of Routine results and every function the
-- previous release calls stay, unread by product code (tests/removed-off.test.mjs). Nothing is dropped.

create table public.good_morning_switches (
 company_id uuid primary key references public.companies(id) on delete cascade,
 done_at timestamptz
);
alter table public.good_morning_switches enable row level security;
revoke all on table public.good_morning_switches from anon, authenticated, service_role;
insert into public.good_morning_switches(company_id) select c.id from public.companies c on conflict do nothing;

-- Each Company still to switch, with its main Agent on its own profile and the Agent's name and speciality, which the
-- team chat is made with when the job is switched on. A Company whose main Agent is not on its own profile yet waits.
create function public.good_morning_switch_work() returns table(company_id uuid, agent_id uuid, profile text, name text, speciality text)
language sql stable security definer set search_path='' as $_$
 select s.company_id,a.id,a.profile,a.name,a.speciality from public.good_morning_switches s
 join public.hermes_agents a on a.company_id=s.company_id and a.is_default and a.profile ~ '^(co|ag)-[0-9a-f]{32}$'
 where s.done_at is null order by s.company_id;
$_$;
revoke all on function public.good_morning_switch_work() from public, anon, authenticated, service_role;
grant execute on function public.good_morning_switch_work() to service_role;

-- The Company's switch is done: true the first time, false when it was done already or has no row.
create function public.record_good_morning_switch(c uuid) returns boolean
language sql security definer set search_path='' as $$
 with done as (update public.good_morning_switches s set done_at=now() where s.company_id=c and s.done_at is null returning 1)
 select exists(select 1 from done);
$$;
revoke all on function public.record_good_morning_switch(uuid) from public, anon, authenticated, service_role;
grant execute on function public.record_good_morning_switch(uuid) to service_role;

-- Every Agent on a profile of its own, by Company, its main Agent first: the Agents whose running Routines the worker
-- reads (#699), as Good morning's own list gave them before.
create function public.routine_agents() returns table(company_id uuid, agent_id uuid, profile text)
language sql stable security definer set search_path='' as $_$
 select a.company_id,a.id,a.profile from public.hermes_agents a where a.profile ~ '^(co|ag)-[0-9a-f]{32}$'
 order by a.company_id,a.is_default desc,a.name,a.id;
$_$;
revoke all on function public.routine_agents() from public, anon, authenticated, service_role;
grant execute on function public.routine_agents() to service_role;
