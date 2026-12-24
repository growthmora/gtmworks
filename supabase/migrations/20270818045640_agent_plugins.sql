-- #4564: an Administrator installs a plugin of Hermes's own catalogue for one Agent, switches it off or on, and removes it.
-- The plugin is the Engine's, in that Agent's own profile, and never a row here (ADR 0033): gtmworks keeps only the Activity
-- log's row of each act, under the Administrator's name, with the plugin's name and the Agent it is on. A plugin switched off
-- by itself because it did not run is a row of its own (`stopped`), whose actor is gtmworks, whoever had pressed.
create function public.log_agent_plugin(c uuid, agent uuid, act text, plugin text) returns void
language plpgsql security definer set search_path to '' as $$
declare held public.hermes_agents;
begin
 if not public.is_company_owner(c) then raise exception 'agentPluginNotAllowed' using errcode='42501'; end if;
 select * into held from public.hermes_agents a where a.company_id=c and a.id=log_agent_plugin.agent;
 if not found or act is null or act not in ('installed','on','off','removed','stopped') or plugin is null or plugin !~ '^[a-z0-9_-]{1,64}$'
  then raise exception 'agentPluginInvalid' using errcode='22023'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  select c,by.id,public.log_actor_kind(c,by.id),coalesce((select p.name from public.people p where p.id=by.id),'gtmworks'),'agent',held.id,'agent_plugin_'||act,
   jsonb_build_object('plugin',plugin,'agent_name',held.name),'hermes_agent_audit',nextval('public.agent_log_ids'),now()
  from (select case when act='stopped' then null else (select auth.uid()) end as id) by;
end $$;
revoke all on function public.log_agent_plugin(uuid,uuid,text,text) from public,anon,service_role;
grant execute on function public.log_agent_plugin(uuid,uuid,text,text) to authenticated;
