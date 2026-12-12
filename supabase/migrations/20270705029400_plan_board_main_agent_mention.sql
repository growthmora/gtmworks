-- #2940: a card comment's @ list offers the main Agent first when the person chose none in AI Settings, so the Agents the
-- Add-on reads say which one is the Company's main Agent (`main`, public.hermes_agents.is_default). Only the Company the
-- Add-on's transaction names is seen, as before (20270619013840_plan_board_agent_mentions.sql); the column is added at
-- the end, so the view keeps its grants.
create or replace view plan_board.agents with (security_barrier) as
 select a.company_id, a.id as agent_id, a.name, coalesce(l.colour,'slate') as colour, a.is_default as main
 from public.hermes_agents a left join public.agent_looks l on l.agent_id=a.id and l.company_id=a.company_id
 where a.company_id=nullif(current_setting('plan_board.company',true),'')::uuid;
