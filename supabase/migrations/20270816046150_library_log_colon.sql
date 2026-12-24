-- #4615: an Agent may name a file or a folder with a colon ("Report 10:30.md"), and the Library shows, opens and deletes it.
-- The log of a Library change takes its path too; every other rule of the path stays as it was.
create or replace function public.log_library_change(c uuid, agent uuid, act text, root text, path text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $_$
begin
 perform public.check_library_change(c,agent);
 if act is null or act not in ('deleted','uploaded','folder_made') or root is null or root not in ('images','videos','work')
  or (act<>'deleted' and root<>'work')
  or path is null or char_length(path) not between 1 and 1200 or path ~ '[[:cntrl:]\\]'
  or path ~ '(^|/)\.' or path ~ '(^/|/$|//)'
  then raise exception 'agentLibraryInvalid' using errcode='22023'; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select name from public.people where id=auth.uid()),
   'agent',agent,'agent_library_'||act,
   jsonb_build_object('agent_name',(select name from public.hermes_agents where id=agent),'root',root,'path',path),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
end $_$;
