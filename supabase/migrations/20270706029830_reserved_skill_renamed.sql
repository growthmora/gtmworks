-- #2983 (vault decision 0192, option a): at the first start after an update, a Skill that holds a name gtmworks reserves for a
-- shared Skill (an Agent's own, or an Administrator's hub Skill on a profile or in the Company's shared space) is renamed
-- to <name>-own in the Engine, its text kept, so the shared Skill loads for every Agent (lib/engine/gtmworks-plugin/
-- reserved.py). One Activity log line tells the Company's Administrators which Skill was renamed and why: the worker
-- (lib/profile-cleanup.mjs) asks this function to write it once, under the Agent whose profile held it, or the Company for
-- its shared space. The row names the two Skill names and nothing of the Skill's text.
-- This step only adds a function and its grant, which the previous release never calls.
create function public.record_reserved_skill_renamed(c uuid, profile text, old_name text, new_name text)
returns boolean language plpgsql security definer set search_path = '' as $$
declare agent public.hermes_agents; shared boolean;
begin
 if c is null or profile is null or profile !~ '^(co|ag|cs)-[0-9a-f]{32}$'
  or old_name is null or old_name not in ('company-knowledge','business-lines','task-drafts')
  or new_name is null or new_name !~ ('^'||old_name||'-own(-[0-9]{1,3})?$')
  then raise exception 'reservedRenameInvalid' using errcode='22023'; end if;
 if not exists(select 1 from public.companies co where co.id=c) then raise exception 'companyNotFound' using errcode='P0002'; end if;
 shared := profile=public.shared_space_profile(c);
 if not shared then
  select * into agent from public.hermes_agents a where a.company_id=c and a.profile=record_reserved_skill_renamed.profile;
  if not found then raise exception 'reservedRenameAgentUnknown' using errcode='P0002'; end if;
 end if;
 -- One rename is one line: a start that writes it again (a retry after an answer that was lost) adds nothing.
 perform pg_advisory_xact_lock(hashtextextended('reserved_skill_renamed:'||c::text||':'||profile||':'||new_name,0));
 if exists(select 1 from public.company_log g where g.company_id=c and g.action='reserved_skill_renamed'
   and g.details->>'profile'=profile and g.details->>'renamed_to'=new_name) then return false; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,null,'system','gtmworks',case when shared then 'company' else 'agent' end,agent.id,'reserved_skill_renamed',
   jsonb_strip_nulls(jsonb_build_object('skill',old_name,'renamed_to',new_name,'profile',profile,'agent_name',agent.name,'private','owners')),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return true;
end $$;

revoke all on function public.record_reserved_skill_renamed(uuid,text,text,text) from public, anon, authenticated;
grant execute on function public.record_reserved_skill_renamed(uuid,text,text,text) to service_role;
