-- #2297 (#2020): an Agent's name is judged by public.secret_like only when it is written new (check_agent_rename), never
-- when it is already stored. An Agent whose name passed an older, narrower list and matches a wider one had that name
-- copied into every new row of the Activity log (`agent_name`), and a rename wrote it into the row's `old`. The rule #2020
-- decided applies: text already stored is exempt from the wider check, but it is not copied onward.
--  - rename_agent leaves the name before the rename out of `old` when it matches, with the `withheld_old` mark the log
--    already reads (#2020).
--  - The rest (the log's trigger that leaves a matching name out of every new row, and adopt_engine_agents) is the cutover
--    that follows this file (ADR 0023): the release an update replaces reads a row with no `agent_name` as an unassigned
--    Task or a cleared setting, so rows are written that way only once this release's app answers.

create or replace function public.rename_agent(c uuid, agent uuid, new_name text, actor uuid) returns text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare kept text:=btrim(coalesce(new_name,'')); old text;
begin
 -- Two renames of one Company wait for each other, so two Agents never end with one name.
 perform pg_advisory_xact_lock(hashtextextended('agent_name:'||c::text,0));
 perform public.check_agent_rename(c,agent,new_name,actor);
 select a.name into old from public.hermes_agents a where a.id=agent and a.company_id=c for update;
 if old=kept then return kept; end if;
 update public.hermes_agents set name=kept where id=agent and company_id=c;
 -- A name the Agent had before the list grew is stored already and is not copied: the row says it was withheld.
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,actor,public.log_actor_kind(c,actor),(select name from public.people where id=actor),
   'agent',agent,'agent_setting_changed',
   jsonb_strip_nulls(jsonb_build_object('agent_name',kept,'field','name',
    'old',case when public.secret_like(old) then null else old end,
    'withheld_old',case when public.secret_like(old) then true end,'new',kept)),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now());
 return kept;
end $$;
