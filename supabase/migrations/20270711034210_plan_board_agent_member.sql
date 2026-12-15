-- #3421: the Agent an Engine profile is, for gtmworks's route of a member Agent's Plan board tools (spec #3414, ADR 0068).
-- The Engine's gtmworks plugin calls that route with its Company's one key (the Engine's own, kept in the Engine's
-- environment) and names the profile its tool runs in; gtmworks reads here which Agent that profile is, in which Company,
-- while the Company's Plan board is on, and the Add-on then answers as that Agent from its member rows alone. An Agent
-- removed (its row deleted) is no profile here, so its reach ends with it. No per-Agent credential exists.
create function public.plan_board_agent_member(asked text)
returns table(agent_id uuid, company_id uuid, slug text, turned_on timestamptz)
language sql stable security definer set search_path to '' as $$
 select a.id, a.company_id, c.slug, o.changed_at
 from public.hermes_agents a
 join public.companies c on c.id=a.company_id
 join public.company_addons o on o.company_id=a.company_id and o.addon='plan-board' and o.turned_on
 join public.install_addons i on i.addon=o.addon and i.version is not null
 where asked ~ '^[a-zA-Z0-9_-]{1,100}$' and a.profile=asked;
$$;
revoke all on function public.plan_board_agent_member(text) from public;
grant execute on function public.plan_board_agent_member(text) to service_role;
