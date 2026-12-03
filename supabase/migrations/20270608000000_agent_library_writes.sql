-- #1263: a person who can open an Agent's Library uploads a file to its work folder, makes a folder there, and deletes a
-- file or an empty folder there, through gtmworks's plugin in the work sandbox. The files are the Engine's sandbox's
-- (ADR 0033): gtmworks keeps no copy and no row of them. Who may is check_library_change, as for a deletion in the
-- generated folders (#1260); log_library_change now also takes the two acts only the work folder has, `uploaded` and
-- `folder_made`, each one row of the Company log naming who, the Agent, the folder and the path, never a file's content.
--
-- Only adds (ADR 0023): no table; the one act the previous release sends, `deleted`, is accepted exactly as before.
create or replace function public.log_library_change(c uuid, agent uuid, act text, root text, path text) returns void
 language plpgsql security definer set search_path='' as $$
begin
 perform public.check_library_change(c,agent);
 if act is null or act not in ('deleted','uploaded','folder_made') or root is null or root not in ('images','videos','work')
  or (act<>'deleted' and root<>'work')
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
