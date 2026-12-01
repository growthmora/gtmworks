-- #1136 (spec #1124): the main Agent removes an Agent for an Administrator, after asking once. gtmworks's plugin inside
-- the Engine deletes the Agent's profile with the Engine's own delete_profile, the call Settings' removal makes (#1099),
-- and keeps the act (lib/engine/gtmworks-plugin/acts.py); gtmworks reads it (lib/agent-acts.mjs) and asks for this one
-- call, which ends where remove_agent_for_good ends: the Activity log's agent_removed row, with the Administrator as the
-- actor, then every Conversation with the Agent, then its row. Its Look keeps its name (keep_removed_agent).
--
-- This step only adds: two functions and their grants. No table, column or row changes, and the previous release never
-- calls them.

-- Whether a person held an Administrator's role in a Company when an act was asked (the act's own time, from the plugin's
-- record): the role the member audit last gave them by then, and not removed by then. An act that really happened is
-- carried out after they stopped being one, as record_main_agent_setting logs one.
create function public.was_company_owner_at(c uuid, actor uuid, acted_at double precision) returns boolean
 language sql stable security definer set search_path='' as $$
 select actor is not null and acted_at is not null
  and exists(select 1 from public.members m where m.company_id=c and m.person_id=actor)
  and coalesce(
   (select coalesce(a.after_data->>'role',a.before_data->>'role') from public.member_audit a
     where a.company_id=c and a.person_id=actor and a.created_at <= to_timestamp(acted_at)
     order by a.created_at desc, a.id desc limit 1),
   (select m.role::text from public.members m where m.company_id=c and m.person_id=actor)
  ) = 'owner'
  and not exists(select 1 from public.members m where m.company_id=c and m.person_id=actor
   and m.removed_at is not null and m.removed_at <= to_timestamp(acted_at));
$$;
revoke all on function public.was_company_owner_at(uuid,uuid,double precision) from public, anon, authenticated;

-- One removal the main Agent carried out, once however often the plugin's record is read: `act` is the plugin's own id
-- for it, and the same id removes and writes nothing a second time. The profile is already gone from the Engine, so an
-- Agent gtmworks never listed (made and removed before a read added it) is still logged, by the name the act kept, and
-- an Agent Settings removed meanwhile is not removed again. Never the main Agent; never another Company's Agent.
create function public.record_main_agent_removal(c uuid, act text, actor uuid, agent uuid, agent_name text,
  acted_at double precision) returns boolean
 language plpgsql security definer set search_path='' as $$
declare current_agent public.hermes_agents; v uuid;
begin
 if c is null or agent is null or act is null or act !~ '^[0-9a-f]{32}$' then raise exception 'removalInvalid' using errcode='22023'; end if;
 -- The same lock as remove_agent_for_good and adopt_engine_agents: a removal and an adoption of one Agent never interleave.
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 if exists(select 1 from public.company_log g
   where g.company_id=c and g.source='hermes_agent_audit' and g.details ? 'act' and g.details->>'act'=act) then return false; end if;
 if not public.was_company_owner_at(c,actor,acted_at) then raise exception 'removalNotAllowed' using errcode='42501'; end if;
 select * into current_agent from public.hermes_agents where id=agent;
 if current_agent.id is not null and current_agent.company_id<>c then raise exception 'removalAgentUnknown' using errcode='P0002'; end if;
 if current_agent.id is not null and (current_agent.is_default or current_agent.id=public.company_profile_keeper(c))
  then raise exception 'hermesMainAgent' using errcode='P0001'; end if;
 if current_agent.id is null and exists(select 1 from public.company_log g
   where g.company_id=c and g.agent_id=agent and g.action='agent_removed') then return false; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'agent',agent,public.log_agent_action('REMOVE_HERMES_AGENT'),
   jsonb_strip_nulls(jsonb_build_object('agent_name',coalesce(current_agent.name,nullif(left(btrim(coalesce(agent_name,'')),100),'')),'act',act)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 if current_agent.id is null then return true; end if;
 -- As remove_agent_for_good: every Conversation with the Agent, then its row.
 for v in select x.id from public.conversations x where x.company_id=c and x.agent_id=agent order by x.id loop
  begin
   delete from public.conversations x where x.id=v;
  exception when foreign_key_violation then null;
  end;
 end loop;
 delete from public.hermes_agents where id=agent;
 return true;
end $$;
revoke all on function public.record_main_agent_removal(uuid,text,uuid,uuid,text,double precision) from public, anon, authenticated;
grant execute on function public.record_main_agent_removal(uuid,text,uuid,uuid,text,double precision) to service_role;
