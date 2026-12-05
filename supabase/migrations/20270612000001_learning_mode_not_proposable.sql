-- #1483: every Agent learns by itself. The Engine's two write approvals (`memory.write_approval`, `skills.write_approval`)
-- are held off for every profile by the install's managed configuration (scripts/engine-managed.yml), so a change
-- proposal for either would name a setting no write can change. They leave the list of settings a proposal may name:
-- agent_propose_change keeps one as refused at once, like any other unlisted setting, and the constraint
-- agent_change_proposals_listed no longer lets one wait or be approved.
--
-- A proposal for either still waiting is refused, answered by nobody, so no Owner can approve it. One claimed for an
-- Engine write that was never confirmed (applying) is refused too, its claim given up, and kept as maybe applied: its
-- write may have reached the profile, as answer_agent_change says of a declined one. No row is deleted.
--
-- An approved or declined proposal for either stays as it was: it is history. agent_change_proposals_listed reads the
-- list this narrows, so it is made again with the same rule, NOT VALID: every row written from here on is checked, and
-- the rows already kept are not checked again, so a backup that holds one still restores.
--
-- ADR 0023: this only narrows a list under the same signature. The previous release calls agent_change_listed with
-- the same arguments and meaning, so it runs against this unchanged.

update public.agent_change_proposals
 set state='refused',claimed_by=null,claimed_at=null,claim_token=null,approved_value=null,maybe_applied=(state='applying')
 where change='setting' and setting in ('memory.write_approval','skills.write_approval') and state in ('waiting','applying');

create or replace function public.agent_change_listed(change text, setting text) returns boolean language sql immutable set search_path='' as $$
 select case change
  when 'model' then setting is null
  when 'instructions' then setting is null
  when 'toolset' then setting='delegation'
  when 'setting' then setting in ('delegation.model','delegation.provider','delegation.max_concurrent_children','delegation.reasoning_effort',
   'delegation.max_spawn_depth','memory.memory_enabled','memory.memory_char_limit',
   'display.personality','timezone','agent.reasoning_effort','tts.speed')
  else false end;
$$;
revoke all on function public.agent_change_listed(text,text) from public,anon,authenticated,service_role;

alter table public.agent_change_proposals drop constraint agent_change_proposals_listed,
 add constraint agent_change_proposals_listed check (state='refused' or (public.agent_change_listed(change,setting) and public.agent_change_value_valid(change,value))) not valid;
