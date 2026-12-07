-- #1569: an Agent renamed from its page in Settings. The name to show is Hermes's (its profile's display_name, written by
-- gtmworks's plugin, the profile id kept); gtmworks keeps the same name in hermes_agents.name, which the `@` handle, the
-- sidebar and the Activity log read, so the two change together. A Manager and up who sees the Agent renames it, as they
-- change its About (check_agent_setting). The name is checked as the plugin's make tool checks it: trimmed, 1 to 64
-- characters, never one that looks like a secret; and no other Agent of the Company may have it, compared without case.
-- Past messages and old Activity log lines keep the name they were written with.

-- The checks alone, run before the Engine is written so a refused name changes nothing there either.
create function public.check_agent_name(c uuid, agent uuid, new_name text) returns void
 language plpgsql stable security definer set search_path to ''
as $$
declare kept text:=btrim(coalesce(new_name,''));
begin
 perform public.check_agent_setting(c,agent);
 if kept='' or length(kept)>64 or public.secret_like(kept) then raise exception 'agentNameInvalid' using errcode='22023'; end if;
 if exists(select 1 from public.hermes_agents a where a.company_id=c and a.id<>agent and lower(btrim(a.name))=lower(kept))
  then raise exception 'agentNameTaken' using errcode='23505'; end if;
end $$;

revoke all on function public.check_agent_name(uuid,uuid,text) from public, anon, service_role;
grant execute on function public.check_agent_name(uuid,uuid,text) to authenticated;

-- The rename itself, once the Engine holds the new name: the same checks again, the name changed, and one row of the
-- Company log naming the person, the old name and the new one. A name the Agent already has changes and logs nothing.
create function public.rename_agent(c uuid, agent uuid, new_name text) returns text
 language plpgsql security definer set search_path to ''
as $$
declare kept text:=btrim(coalesce(new_name,'')); old text;
begin
 -- Two renames of one Company wait for each other, so two Agents never end with one name.
 perform pg_advisory_xact_lock(hashtextextended('agent_name:'||c::text,0));
 perform public.check_agent_name(c,agent,new_name);
 select a.name into old from public.hermes_agents a where a.id=agent and a.company_id=c for update;
 if old=kept then return kept; end if;
 update public.hermes_agents set name=kept where id=agent and company_id=c;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select name from public.people where id=auth.uid()),
   'agent',agent,'agent_setting_changed',
   jsonb_build_object('agent_name',kept,'field','name','old',old,'new',kept),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return kept;
end $$;

revoke all on function public.rename_agent(uuid,uuid,text) from public, anon, service_role;
grant execute on function public.rename_agent(uuid,uuid,text) to authenticated;
