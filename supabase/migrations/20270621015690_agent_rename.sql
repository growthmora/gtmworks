-- #1569: an Agent renamed from its page in Settings. The name to show is Hermes's (its profile's display_name, written by
-- gtmworks's plugin, the profile id kept); gtmworks keeps the same name in hermes_agents.name, which the `@` handle, the
-- sidebar and the Activity log read, so the two change together. A Manager and up who sees the Agent renames it, as they
-- change its About (check_agent_setting). The name is checked as the plugin's make tool checks it: trimmed, 1 to 64
-- characters, never one that looks like a secret; and no other Agent of the Company may have it, compared without case.
-- Past messages and old Activity log lines keep the name they were written with.

-- The checks for a named person: a Manager and up of the Company who sees the Agent, and the name as above. Reached only
-- through the two functions below, which say who the person is.
create function public.check_agent_rename(c uuid, agent uuid, new_name text, actor uuid) returns void
 language plpgsql stable security definer set search_path to ''
as $$
declare kept text:=btrim(coalesce(new_name,''));
begin
 if actor is null
  or not exists(select 1 from public.members m where m.company_id=c and m.person_id=actor and m.removed_at is null and m.role in ('owner','manager'))
  or not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  or not public.agent_visible_to(c,actor,agent)
  then raise exception 'agentSettingNotAllowed' using errcode='42501'; end if;
 if kept='' or length(kept)>64 or public.secret_like(kept) then raise exception 'agentNameInvalid' using errcode='22023'; end if;
 if exists(select 1 from public.hermes_agents a where a.company_id=c and a.id<>agent and lower(btrim(a.name))=lower(kept))
  then raise exception 'agentNameTaken' using errcode='23505'; end if;
end $$;

revoke all on function public.check_agent_rename(uuid,uuid,text,uuid) from public, anon, authenticated, service_role;

-- The checks alone, as the signed-in person, run before the Engine is written so a refused name changes nothing there either.
create function public.check_agent_name(c uuid, agent uuid, new_name text) returns void
 language plpgsql stable security definer set search_path to ''
as $$
begin
 perform public.check_agent_rename(c,agent,new_name,auth.uid());
end $$;

revoke all on function public.check_agent_name(uuid,uuid,text) from public, anon, service_role;
grant execute on function public.check_agent_name(uuid,uuid,text) to authenticated;

-- The rename itself, once the Engine holds the new name: the same checks again for the person the server names, the name
-- changed, and one row of the Company log naming that person, the old name and the new one. A name the Agent already has
-- changes and logs nothing. Only the server calls it (lib/agent-name.mjs), after the Engine's write: a person who could
-- call it would rename the Agent in gtmworks alone, its Engine profile keeping the old name (#2024 review).
create function public.rename_agent(c uuid, agent uuid, new_name text, actor uuid) returns text
 language plpgsql security definer set search_path to ''
as $$
declare kept text:=btrim(coalesce(new_name,'')); old text;
begin
 -- Two renames of one Company wait for each other, so two Agents never end with one name.
 perform pg_advisory_xact_lock(hashtextextended('agent_name:'||c::text,0));
 perform public.check_agent_rename(c,agent,new_name,actor);
 select a.name into old from public.hermes_agents a where a.id=agent and a.company_id=c for update;
 if old=kept then return kept; end if;
 update public.hermes_agents set name=kept where id=agent and company_id=c;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'agent',agent,'agent_setting_changed',
   jsonb_build_object('agent_name',kept,'field','name','old',old,'new',kept),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return kept;
end $$;

revoke all on function public.rename_agent(uuid,uuid,text,uuid) from public, anon, authenticated;
grant execute on function public.rename_agent(uuid,uuid,text,uuid) to service_role;
