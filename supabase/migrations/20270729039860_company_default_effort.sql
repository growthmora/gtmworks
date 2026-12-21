-- #3986: the Company's default thinking level for a new Agent, kept in gtmworks itself (ADR 0073): the Engine has no
-- setting that gives a new profile a level. Low, Medium and High, Medium until the Owner chooses another; every Member
-- reads it, the Owner alone changes it. When gtmworks creates an Agent's profile, it writes this level into the profile's
-- own `agent.reasoning_effort` setting, so "a new agent starts at this level" holds by construction.

alter table public.companies add column default_effort text not null default 'medium'
 constraint companies_default_effort_check check (default_effort in ('low','medium','high'));

create function public.set_company_default_effort(c uuid, effort text) returns text
language plpgsql security definer set search_path='' as $$
begin
 if c is null or not public.is_company_owner(c) then raise exception 'companyEffortNotAllowed' using errcode='42501'; end if;
 if effort is null or effort not in ('low','medium','high') then raise exception 'companyEffortInvalid' using errcode='22023'; end if;
 update public.companies set default_effort=effort where id=c;
 if not found then raise exception 'companyEffortInvalid' using errcode='22023'; end if;
 return effort;
end $$;
revoke all on function public.set_company_default_effort(uuid,text) from public, anon, service_role;
grant execute on function public.set_company_default_effort(uuid,text) to authenticated;
