-- #1096 (spec #1089, vault decision 0096): the main Agent is the Company's own Agent, always. The mark is written
-- once, when the Company's own profile is attached: the Agent on that profile is the main one, and no other Agent can
-- carry the mark. No screen or route moves it any more, and removing the main Agent is refused.
--
-- This first step only adds (ADR 0023): this release's route removes another Agent through a new two-argument function,
-- while the previous release keeps its four-argument function and its leased call exactly as they were, so it still
-- serves during an update. The cutover (20270513000003_main_agent_companys_own_cutover.sql) removes those signatures,
-- puts a moved mark back, adds the rule that refuses a main Agent off the Company's own profile, and refuses a removal
-- of the main Agent at the database.
--
-- An install whose Company has no Agent on its own profile cannot be put right; the installer refuses that update
-- before it changes anything and names the Company (scripts/install.sh).

-- Removing an Agent, for this release's route. The main Agent is the Company's own and is refused. This function is new,
-- so the previous release's app, which calls the four-argument one below, never sees it.
create function public.manage_hermes_agent(c uuid, a uuid) returns void
 language plpgsql security definer set search_path='' as $function$
declare current_agent public.hermes_agents; actor text;
begin
 if auth.uid() is null or not public.is_company_owner(c) then raise exception 'hermesNotAllowed' using errcode='42501'; end if;
 -- This install has few assignment writes; one lock serializes profile sharing and company defaults together.
 perform pg_advisory_xact_lock(hashtextextended('hermes_agents',0));
 select * into current_agent from public.hermes_agents where id=a and company_id=c;
 if current_agent.id is null then raise exception 'hermesAgentNotFound' using errcode='P0002'; end if;
 if current_agent.is_default or current_agent.profile=public.company_engine_profile(c) then raise exception 'hermesMainAgent' using errcode='P0001'; end if;
 select name into actor from public.people where id=auth.uid();
 perform public.log_agent_event(c,auth.uid(),actor,a,'REMOVE_HERMES_AGENT','{}');
 delete from public.hermes_agents where id=a;
end;
$function$;
revoke all on function public.manage_hermes_agent(uuid,uuid) from public,anon,service_role;
grant execute on function public.manage_hermes_agent(uuid,uuid) to authenticated;
