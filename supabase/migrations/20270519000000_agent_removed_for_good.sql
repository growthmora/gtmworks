-- #1099 (spec #1089), the first step (ADR 0023): removing an Agent removes it for good. gtmworks asks the Engine to delete
-- the Agent's profile first (its memory, Skills, Routines, keys and sessions go with its folder, as Hermes keeps them:
-- docs/engine-probes/profile-delete.md); once the Engine answers that it is gone, or that it has no such profile, one
-- call removes the Agent's row and the rows of its Conversations. This step only adds: the previous release's
-- manage_hermes_agent, the kept-profile trigger and the readers of agent_profile_leftovers keep their meaning until the
-- cutover (20270519000001_agent_removed_for_good_cutover.sql).

-- The profile the Engine deletes for an Agent an Owner removes, asked before the Engine is, with the refusals the removal
-- itself gives: an Owner only, an Agent of this Company, never the main Agent. Null for an Agent that keeps no profile of
-- its own, so nothing of another Agent's is ever deleted in its name.
create or replace function public.agent_to_remove(c uuid, a uuid) returns text
 language plpgsql stable security definer set search_path='' as $$
declare current_agent public.hermes_agents;
begin
 if auth.uid() is null or not public.is_company_owner(c) then raise exception 'hermesNotAllowed' using errcode='42501'; end if;
 select * into current_agent from public.hermes_agents where id=a and company_id=c;
 if current_agent.id is null then raise exception 'hermesAgentNotFound' using errcode='P0002'; end if;
 if current_agent.is_default or current_agent.id=public.company_profile_keeper(c) then raise exception 'hermesMainAgent' using errcode='P0001'; end if;
 return public.agent_own_profile(c,a);
end $$;
revoke all on function public.agent_to_remove(uuid,uuid) from public;
grant execute on function public.agent_to_remove(uuid,uuid) to authenticated;

-- The removal, once the Engine has let the profile go: the Activity log's entry, then every Conversation with the Agent,
-- then its row, in one act. The Agent's Look keeps its name (keep_removed_agent), so the Activity log and a Card's
-- history still draw it. A Conversation an older record still points at (a table switched off before this release) is
-- left as forget_conversations leaves one: its session went with the profile, so no list shows it.
create or replace function public.remove_agent_for_good(c uuid, a uuid) returns void
 language plpgsql security definer set search_path='' as $$
declare current_agent public.hermes_agents; actor text; v uuid;
begin
 if auth.uid() is null or not public.is_company_owner(c) then raise exception 'hermesNotAllowed' using errcode='42501'; end if;
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 select * into current_agent from public.hermes_agents where id=a and company_id=c;
 if current_agent.id is null then raise exception 'hermesAgentNotFound' using errcode='P0002'; end if;
 if current_agent.is_default or current_agent.id=public.company_profile_keeper(c) then raise exception 'hermesMainAgent' using errcode='P0001'; end if;
 select name into actor from public.people where id=auth.uid();
 perform public.log_agent_event(c,auth.uid(),actor,a,'REMOVE_HERMES_AGENT','{}');
 for v in select x.id from public.conversations x where x.company_id=c and x.agent_id=a order by x.id loop
  begin
   delete from public.conversations x where x.id=v;
  exception when foreign_key_violation then null;
  end;
 end loop;
 delete from public.hermes_agents where id=a;
end $$;
revoke all on function public.remove_agent_for_good(uuid,uuid) from public;
grant execute on function public.remove_agent_for_good(uuid,uuid) to authenticated;
