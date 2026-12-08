-- #1568: every save an Agent makes by itself is in the Activity log (ADR 0046), under the Agent's name. gtmworks's plugin
-- keeps each one as an act on the Agent's own profile (lib/engine/gtmworks-plugin/saves.py): a Skill it learned, improved
-- or removed with Hermes's skill_manage, or a note it saved to one of its memory stores with Hermes's memory tool. The
-- reader (lib/agent-acts.mjs) asks this function to write the row once; the Agent is the one whose Engine profile the act
-- was kept on. The row names the Skill, or the store, and never a note's text.
-- This step only adds a function and its grant, which the previous release never calls.
create function public.record_agent_save(c uuid, act text, profile text, saved text, name text, acted_at double precision default null)
returns boolean language plpgsql security definer set search_path = '' as $$
declare agent public.hermes_agents;
begin
 if c is null or act is null or act !~ '^[0-9a-f]{32}$' then raise exception 'saveInvalid' using errcode='22023'; end if;
 if saved is null or saved not in ('skill_learned','skill_improved','skill_removed','memory_saved')
  or name is null or (saved='memory_saved' and name not in ('memory','user'))
  or (saved<>'memory_saved' and name !~ '^[a-z0-9][a-z0-9._-]{0,63}$')
  then raise exception 'saveInvalid' using errcode='22023'; end if;
 select * into agent from public.hermes_agents a where a.company_id=c and a.profile=record_agent_save.profile;
 if not found then raise exception 'saveAgentUnknown' using errcode='P0002'; end if;
 -- A Conversation's live read and the slow pass can read the same act at once: the lock makes the check and the insert one
 -- decision, so the second caller answers false instead of writing the row twice.
 perform pg_advisory_xact_lock(hashtextextended('agent_save:'||act,0));
 if exists(select 1 from public.company_log g
   where g.company_id=c and g.source='hermes_agent_audit' and g.details ? 'act' and g.details->>'act'=act) then return false; end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,agent.id,'agent',agent.name,'agent',agent.id,'agent_'||saved,
   jsonb_build_object('agent_name',agent.name,case when saved='memory_saved' then 'store' else 'skill' end,name,'act',act),
   'hermes_agent_audit',nextval('public.agent_log_ids'),
   -- When the Agent saved it, which a later read (the slow pass) must not move; a time ahead of now is never taken.
   least(coalesce(to_timestamp(acted_at),now()),now()));
 return true;
end $$;

revoke all on function public.record_agent_save(uuid,text,text,text,text,double precision) from public, anon, authenticated;
grant execute on function public.record_agent_save(uuid,text,text,text,text,double precision) to service_role;
