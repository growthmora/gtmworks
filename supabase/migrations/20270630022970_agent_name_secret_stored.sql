-- #2297 (#2020): an Agent's name is judged by public.secret_like only when it is written new (check_agent_rename), never
-- when it is already stored. An Agent whose name passed an older, narrower list and matches a wider one had that name
-- copied into every new row of the Activity log (`agent_name`), and a rename wrote it into the row's `old`. The rule #2020
-- decided applies: text already stored is exempt from the wider check, but it is not copied onward.
--  - One BEFORE INSERT trigger on the log is the only place that decides it, so no writer (log_agent_event, the journal
--    readers record_main_agent_*, the rows each Agent act inserts itself, and any later one) can copy a matching name:
--    the row's `agent_name` is left out and `withheld_agent_name` says one was there; an Agent that is the row's actor
--    (an Agent's own save, a change it proposed, a card it showed) has its name in `actor_name` too, which is left out the
--    same way with `withheld_actor_name`. A name written new is refused before its row is written (check_agent_rename),
--    so a row never meets it here.
--  - rename_agent leaves the name before the rename out of `old` when it matches, with the `withheld_old` mark the log
--    already reads (#2020).
--  - adopt_engine_agents does not store a name that matches (the cutover that follows this file, because an earlier cutover
--    makes that function, ADR 0023).

create function public.withhold_agent_name() returns trigger
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if jsonb_typeof(new.details->'agent_name')='string' and public.secret_like(new.details->>'agent_name') then
  new.details:=(new.details-'agent_name')||jsonb_build_object('withheld_agent_name',true);
 end if;
 if new.actor_kind='agent' and public.secret_like(new.actor_name) then
  new.actor_name:=null;
  new.details:=new.details||jsonb_build_object('withheld_actor_name',true);
 end if;
 return new;
end $$;
revoke all on function public.withhold_agent_name() from public;

create trigger company_log_withhold_agent_name before insert on public.company_log
 for each row when (new.details ? 'agent_name' or new.actor_kind='agent') execute function public.withhold_agent_name();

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
