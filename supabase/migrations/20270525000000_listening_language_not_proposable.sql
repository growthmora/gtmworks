-- #890: since #863 the language every Agent listens in (`stt.language`) is the Company's, set once on Settings → Voice
-- and written to every profile (lib/company-speech.mjs). A change proposal for it would write one Agent's profile alone,
-- so it leaves the list of settings a proposal may name: agent_propose_change keeps it as refused at once, like any
-- other unlisted setting, and the constraint agent_change_proposals_listed no longer lets it wait or be approved.
--
-- A proposal for it still waiting is refused first, answered by nobody, so no Owner can approve it. One claimed for an
-- Engine write that was never confirmed (applying) is refused too, its claim given up, and kept as maybe applied: its
-- write may have reached the profile, as answer_agent_change says of a declined one. Change proposals are switched off
-- (#887, #930) and no app writes an approved one any more; this keeps the database's own rule true until the removal
-- spec drops the table (ADR 0036 item 6).
--
-- An approved or declined proposal for it stays as it was: it is history. agent_change_proposals_listed reads the list
-- this narrows, so it is made again with the same rule, NOT VALID: every row written from here on is checked, and the
-- rows already kept are not checked again, so a backup that holds one still restores.
--
-- ADR 0023: this only narrows a list under the same signature. The previous release calls agent_change_listed with
-- the same arguments and meaning, so it runs against this unchanged.

update public.agent_change_proposals
 set state='refused',claimed_by=null,claimed_at=null,claim_token=null,approved_value=null,maybe_applied=(state='applying')
 where change='setting' and setting='stt.language' and state in ('waiting','applying');

create or replace function public.agent_change_listed(change text, setting text) returns boolean language sql immutable set search_path='' as $$
 select case change
  when 'model' then setting is null
  when 'instructions' then setting is null
  when 'toolset' then setting='delegation'
  when 'setting' then setting in ('delegation.model','delegation.provider','delegation.max_concurrent_children','delegation.reasoning_effort',
   'delegation.max_spawn_depth','memory.memory_enabled','memory.memory_char_limit','memory.write_approval','skills.write_approval',
   'display.personality','timezone','agent.reasoning_effort','tts.speed')
  else false end;
$$;
revoke all on function public.agent_change_listed(text,text) from public,anon,authenticated,service_role;

alter table public.agent_change_proposals drop constraint agent_change_proposals_listed,
 add constraint agent_change_proposals_listed check (state='refused' or (public.agent_change_listed(change,setting) and public.agent_change_value_valid(change,value))) not valid;
