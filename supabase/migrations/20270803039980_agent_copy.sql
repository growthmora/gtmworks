-- #3998: copying an Agent from one Company to another. Each Company writes one line of its Activity log for the act:
-- the source Company for an export, with the signed-in Administrator and the time; the destination Company for an
-- import, which also adds the new Agent's row in the same call, refuses another Agent's name, and waits for the
-- Company's Provider keys when it holds one. A direct request by anyone but an Administrator is refused in the
-- database again, after the route's own Role check.

create or replace function public.log_agent_action(action text) returns text
language sql immutable set search_path='' as $$
 select case action when 'ATTACH_HERMES_AGENT' then 'agent_added' when 'DEFAULT_HERMES_AGENT' then 'agent_made_main'
  when 'REMOVE_HERMES_AGENT' then 'agent_removed' when 'PROVIDE_BUNDLED_HERMES_AGENT' then 'agent_provided'
  when 'MOVE_COMPANY_PROFILE' then 'agent_own_profile' when 'REQUEST_HERMES_AGENT' then 'agent_requested'
  when 'MOVE_AGENT_PROFILE' then 'agent_own_space' when 'MAIN_MADE_HERMES_AGENT' then 'agent_made_by_main'
  when 'FOUND_HERMES_AGENT' then 'agent_found' when 'EXPORT_HERMES_AGENT' then 'agent_exported'
  when 'IMPORT_HERMES_AGENT' then 'agent_imported' else lower(action) end;
$$;

create function public.log_agent_export(c uuid, a uuid) returns void
language plpgsql security definer set search_path='' as $$
declare current_agent public.hermes_agents;
begin
 if c is null or a is null or auth.uid() is null or not public.is_company_owner(c) then
  raise exception 'agentExportNotAllowed' using errcode='42501';
 end if;
 select * into current_agent from public.hermes_agents h where h.id=a and h.company_id=c;
 if not found then raise exception 'agentExportNotFound' using errcode='P0002'; end if;
 perform public.log_agent_event(c,auth.uid(),null,a,'EXPORT_HERMES_AGENT','{}');
end $$;
revoke all on function public.log_agent_export(uuid,uuid) from public,anon,service_role;
grant execute on function public.log_agent_export(uuid,uuid) to authenticated;

create function public.import_hermes_agent(c uuid, agent uuid, agent_name text) returns text
language plpgsql security definer set search_path='' as $$
declare kept text:=btrim(coalesce(agent_name,''));
begin
 if c is null or agent is null or auth.uid() is null or not public.is_company_owner(c) then
  raise exception 'agentImportNotAllowed' using errcode='42501';
 end if;
 if kept='' or length(kept)>64 or public.secret_like(kept) then
  raise exception 'agentImportInvalid' using errcode='22023';
 end if;
 -- The same name lock as a rename, then the roster lock: two imports never make two Agents with one name, and an
 -- existing Agent is never overwritten.
 perform pg_advisory_xact_lock(hashtextextended('agent_name:'||c::text,0));
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 if exists(select 1 from public.hermes_agents h where h.company_id=c and lower(btrim(h.name))=lower(kept)) then
  raise exception 'agentImportTaken' using errcode='23505';
 end if;
 if exists(select 1 from public.hermes_agents h where h.id=agent) then
  raise exception 'agentImportInvalid' using errcode='22023';
 end if;
 insert into public.hermes_agents(id,company_id,profile,name,requested_by)
  values(agent,c,public.agent_engine_profile(agent),kept,auth.uid());
 if public.company_holds_provider_key(c) then
  insert into public.agent_key_waits(agent_id,company_id) values(agent,c);
 end if;
 perform public.log_agent_event(c,auth.uid(),null,agent,'IMPORT_HERMES_AGENT','{}');
 return kept;
end $$;
revoke all on function public.import_hermes_agent(uuid,uuid,text) from public,anon,service_role;
grant execute on function public.import_hermes_agent(uuid,uuid,text) to authenticated;
