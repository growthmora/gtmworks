-- #890: since #863 the language every Agent listens in (`stt.language`) is the Company's, set once on Settings → Voice
-- and written to every profile (lib/company-speech.mjs). A change proposal for it would write one Agent's profile alone,
-- so it leaves the list of settings a proposal may name: agent_propose_change keeps it as refused at once, like any
-- other unlisted setting, and the constraint agent_change_proposals_listed no longer lets it wait or be approved.
--
-- A proposal for it still waiting, or claimed and never confirmed, is refused first, answered by nobody, with its claim
-- given up, so no Owner can approve it. Change proposals are switched off (#887, #930) and no app writes an approved one
-- any more; this keeps the database's own rule true until the removal spec drops the table (ADR 0036 item 6).
--
-- ADR 0023: this only narrows a list under the same signature. The previous release calls agent_change_listed with
-- the same arguments and meaning, so it runs against this unchanged.

update public.agent_change_proposals
 set state='refused',claimed_by=null,claimed_at=null,claim_token=null,approved_value=null,maybe_applied=false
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
