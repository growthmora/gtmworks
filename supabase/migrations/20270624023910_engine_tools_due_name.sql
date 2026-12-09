-- #2391: the worker's listing of the profiles it serves carries each Agent's name, so the install's pass over Agents can
-- write a profile's missing Engine name to show (display_name) from the name gtmworks keeps for its Agent. The worker
-- reads hermes_agents only through this granted RPC; the name column is not granted to it.
drop function if exists public.engine_tools_due();
create function public.engine_tools_due() returns table(company_id uuid, profile text, name text)
language sql stable security definer set search_path='' as $$
 select due.company_id,due.profile,due.name from (
  select a.company_id,a.profile,min(a.name) as name
  from public.hermes_agents a where a.profile ~ '^(co|ag)-[0-9a-f]{32}$'
  group by a.company_id,a.profile) due
 order by md5(due.profile||date_trunc('minute',now())::text) limit 500;
$$;
alter function public.engine_tools_due() owner to postgres;
revoke all on function public.engine_tools_due() from public;
grant execute on function public.engine_tools_due() to service_role;
