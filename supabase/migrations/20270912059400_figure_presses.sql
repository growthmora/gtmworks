-- #5940 (ADR 0102, ADR 0112): who pressed on the Numbers page for a Saved figure or a Target, and when. About people (ADR 0033, ADR
-- 0039): the figure, its question, its Target and its verdicts are the Engine's, kept by gtmworks's plugin, which holds this press's id
-- and nothing of the person. What was pressed is the act alone: no figure's name, and no number.
--
-- Only adds (ADR 0023): the previous release reads nothing of this table.
create table public.figure_presses (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 person_id uuid references public.people(id) on delete set null,
 act text not null check (act in ('switch_on','put_in_place','take_off','target','looks_after')),
 pressed_at timestamptz not null default now()
);
create index figure_presses_company on public.figure_presses(company_id);
create index figure_presses_person on public.figure_presses(person_id);
comment on table public.figure_presses is 'Who switched a Saved figure on, put a correction in place, set a Target or named who looks after one (#5940), and when. The Engine keeps the press''s id beside what it changed.';

alter table public.figure_presses enable row level security;
revoke all on table public.figure_presses from anon, authenticated, service_role;

-- An Administrator's press, written before the Engine is asked to act on it: one the Engine then refuses is named by nothing.
create function public.press_figure(c uuid, act text) returns uuid
language plpgsql security definer set search_path='' as $$
declare
 made uuid;
begin
 if c is null or not public.is_company_owner(c) then raise exception 'numbersNotAllowed' using errcode='42501'; end if;
 insert into public.figure_presses(company_id,person_id,act) values (c,auth.uid(),press_figure.act) returning id into made;
 return made;
end $$;
revoke all on function public.press_figure(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.press_figure(uuid,text) to authenticated;

-- Who made these presses, and when, for those who are shown the figures. A person whose account is gone has no name.
create function public.figure_pressed(c uuid, presses uuid[]) returns table(press uuid, person text, pressed_at timestamptz)
language sql stable security definer set search_path='' as $$
 select f.id,p.name,f.pressed_at from public.figure_presses f left join public.people p on p.id=f.person_id
  where f.company_id=c and f.id=any(presses) and public.can_manage_company(c);
$$;
revoke all on function public.figure_pressed(uuid,uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.figure_pressed(uuid,uuid[]) to authenticated;

-- A Company's Agents by the Engine's names for them, for the Agents' own tool (lib/agent-figures.mjs), which no person's session asks.
create function public.figure_agents(c uuid) returns table(profile text, name text)
language sql stable security definer set search_path='' as $$
 select p.profile,k.name from public.company_profiles p left join public.hermes_agents k on k.company_id=c and k.id=public.company_profile_keeper(c) where p.company_id=c
 union all
 select o.profile,a.name from public.hermes_agents a cross join lateral (select public.agent_own_profile(c,a.id) as profile) o where a.company_id=c and o.profile is not null;
$$;
revoke all on function public.figure_agents(uuid) from public, anon, authenticated, service_role;
grant execute on function public.figure_agents(uuid) to service_role;
