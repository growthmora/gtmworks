-- #1260: a person who can open an Agent's Library deletes a file or an empty folder of its generated images or videos
-- folder. The file is the Engine's (ADR 0033): gtmworks keeps no copy and no row of it. This step checks who may delete
-- before the Engine is asked, and keeps the Activity log's row naming who did it, the Agent, the folder and the path in
-- it, never a file's content.
--
-- This step only adds: two functions and their grants. No table, and the previous release writes neither.

-- Who may change an Agent's Library: an active Administrator or Manager of the Company who sees the Agent, the people who open
-- it (lib/route-permissions.mjs). Asked before the Engine is written.
create function public.check_library_change(c uuid, agent uuid) returns void
 language plpgsql stable security definer set search_path='' as $$
begin
 if not public.can_manage_company(c)
  or not exists(select 1 from public.hermes_agents a where a.id=agent and a.company_id=c)
  or not public.agent_visible_to(c,auth.uid(),agent)
  then raise exception 'agentLibraryNotAllowed' using errcode='42501'; end if;
end $$;
revoke all on function public.check_library_change(uuid,uuid) from public,anon,service_role;
grant execute on function public.check_library_change(uuid,uuid) to authenticated;

-- What was changed, once the Engine holds the change: one row of the Company's log under the person's name, on the
-- Agent, with the Library folder (`images`, `videos` or `work`) and the path inside it. A path is the relative names the
-- Library shows, at most 1,200 characters (nine names of 128 and their slashes): never absolute, never `..`, never a hidden name or a control character.
-- `deleted` is the one act this release writes.
create function public.log_library_change(c uuid, agent uuid, act text, root text, path text) returns void
 language plpgsql security definer set search_path='' as $$
begin
 perform public.check_library_change(c,agent);
 if act is distinct from 'deleted' or root is null or root not in ('images','videos','work')
  or path is null or char_length(path) not between 1 and 1200 or path ~ '[[:cntrl:]\\:]'
  or path ~ '(^|/)\.' or path ~ '(^/|/$|//)'
  then raise exception 'agentLibraryInvalid' using errcode='22023'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select name from public.people where id=auth.uid()),
   'agent',agent,'agent_library_'||act,
   jsonb_build_object('agent_name',(select name from public.hermes_agents where id=agent),'root',root,'path',path),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
end $$;
revoke all on function public.log_library_change(uuid,uuid,text,text,text) from public,anon,service_role;
grant execute on function public.log_library_change(uuid,uuid,text,text,text) to authenticated;
