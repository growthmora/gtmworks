-- #2391: the worker's listing of the names gtmworks keeps for Agents, so the install's pass over Agents can write a
-- profile's missing Engine name to show (display_name) from the name its Agent's row holds. The worker reads
-- hermes_agents only through a granted RPC; the name column is not granted to it. A new function, never a remake of one a
-- cutover makes: the installer applies a cutover after every other migration.
create function public.engine_agent_names() returns table(company_id uuid, profile text, name text)
language sql stable security definer set search_path='' as $$
 select a.company_id,a.profile,min(a.name) as name
 from public.hermes_agents a where a.profile ~ '^ag-[0-9a-f]{32}$'
 group by a.company_id,a.profile
 order by a.company_id,a.profile limit 500;
$$;
alter function public.engine_agent_names() owner to postgres;
revoke all on function public.engine_agent_names() from public;
grant execute on function public.engine_agent_names() to service_role;
