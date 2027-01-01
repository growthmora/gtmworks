begin;
create extension if not exists pgtap with schema extensions;
-- Company isolation at the database (ADR 0004, #337): the Owner of Alder, a member of no other Company, can neither read
-- nor change PQ Learning's rows in any table that carries company_id. The matrix names every such table; a new one turns
-- the first test red until it is added here.
-- The old board's part of this test left with its tables (#1296).
-- A Guest's standing (#1371) is read and written by no role: its row is the Guest's own Company and person.
-- The seed has the Plan board on for PQ Learning (#1367); its row's key is the Company and the Add-on, so it is taken out
-- for the test to write its own.
delete from public.company_addons where company_id='10000000-0000-0000-0000-000000000001';
create temp table isolation_matrix(name text primary key, fixed jsonb not null default '{}');
insert into isolation_matrix(name) values
 ('agent_access_requests'),('agent_change_proposals'),('agent_looks'),('agent_reader_marks'),('agent_permission_allowed'),('agent_permission_revoked'),('agent_permission_revokes'),('agent_handovers'),('agent_key_waits'),('agent_morning_leases'),('agent_pauses'),('agent_profile_leftovers'),('agent_profiles'),
 ('agent_questions'),('agent_requests'),('agent_rules'),('agent_setting_owed'),
 ('channel_agents'),('channel_archives'),('channel_attachments'),('channel_invitees'),('channel_messages'),('channel_notes'),('channel_people'),('channel_permissions'),('channel_reads'),('channel_runs'),('channels'),
 ('addon_erasures'),('plan_board_file_drops'),('plan_board_file_writes'),('plan_board_mentions'),('plan_board_acts'),('company_addons'),('company_alerts'),('company_alert_reads'),('push_subscriptions'),('company_app_sign_ins'),('company_guests'),('company_link_agents'),('company_links'),('company_audit'),('company_key_holds'),('company_key_unfinished'),('company_knowledge_edits'),('company_log'),
 ('company_fallback_models'),('company_profile_keepers'),('company_profiles'),('company_provider_models'),('company_shared_spaces'),
 ('good_morning_results'),('good_mornings'),('good_morning_switches'),
 ('conversation_archives'),('conversation_attachments'),('conversation_label_marks'),('conversation_labels'),('conversation_messages'),('conversation_notes'),('conversation_queued_turns'),
 ('conversation_run_notes'),('conversation_run_reservations'),('conversation_run_ends'),('conversation_run_resets'),('conversation_run_ran_out'),('conversation_writers'),('conversations'),
 ('figure_presses'),('held_agent_changes'),('hermes_agents'),
 ('invitation_agent_access'),('kanban_cards'),('lead_agent_requests'),('lead_agent_temperaments'),('lead_made_agents'),
 ('member_activity'),('member_agent_access'),('member_audit'),('member_invitations'),('member_notes'),('members'),
 ('note_runs'),('numbers_layouts'),('open_tabs'),('screen_notes'),('provider_names'),('provider_order'),('reply_cards'),('role_permissions'),('routine_results'),('routine_runs_open'),('sidebar_views'),('standing_permissions'),('standing_permission_routines'),('standing_permission_runs'),('stopped_runs'),('team_chat_answers'),('team_chat_awaited'),('team_chat_mentions'),('team_chat_opens'),('team_chat_reactions'),('team_chat_stops'),('team_chat_writers'),
 ('unshared_profiles'),
 ('waiting_items'),
 ('whiteboards'),('whiteboard_items'),('whiteboard_agent_changes'),('whiteboard_marks'),
 ('work_projects');
-- Values a table's own checks need, as SQL (PQ Learning is 10000000-...-0001). The member row names a person of no
-- Company, as naming the caller would make them a member of PQ Learning, and a Contributor, so the Owner-only guard
-- does not answer before the policy does.
update isolation_matrix m set fixed = v.fixed::jsonb from (values
 -- A handover sits in one place: a Conversation's or a channel message's (#150); this row names a Conversation.
 ('agent_handovers', $${"conversation_id": "gen_random_uuid()"}$$),
 -- An Add-on of the catalogue (#1367).
 ('company_addons', $${"addon": "'plan-board'", "turned_on": "true"}$$),
 ('addon_erasures', $${"addon": "'plan-board'"}$$),
 -- A Plan board file waiting to go from storage (#1375) names the file.
 ('plan_board_file_drops', $${"file": "gen_random_uuid()"}$$),
 -- A Plan board file waiting to be written to storage (#1719) names the file and the one it is copied from.
 ('plan_board_file_writes', $${"file": "gen_random_uuid()", "source": "gen_random_uuid()"}$$),
 -- An AI act on a Plan card (#1385) is a summary asked on a card, on its board (named: a board act names none since #3420).
 ('plan_board_acts', $${"act": "'summary'", "board_id": "gen_random_uuid()", "card_id": "gen_random_uuid()", "list_id": "null"}$$),
 -- An Invite link (#950) is an invite with its label, a Role that is not Administrator, its hash and its end.
 ('company_links', $${"kind": "'invite'", "secret_hash": "repeat('ab', 32)", "label": "'Isolation'", "role": "'viewer'", "ends_at": "now() + interval '7 days'"}$$),
 -- A press for a figure (#5940) is one of its acts.
 ('figure_presses', $${"act": "'target'"}$$),
 -- A Run Stop found open (#478) sits in one place too; this row names a Conversation.
 ('stopped_runs', $${"conversation_id": "gen_random_uuid()", "run_id": "'isolation'"}$$),
 -- A channel's archive or restore (#675).
 ('channel_archives', $${"action": "'archived'"}$$),
 -- A Conversation's archive or restore (#674).
 ('conversation_archives', $${"action": "'archived'"}$$),
 -- A person's own label on their Conversations (#3908): a name and one of the eight face colours.
 ('conversation_labels', $${"name": "'Isolation'", "color": "'jade'"}$$),
 -- A proposal off the list is kept as refused (#19), which its checks allow with any value.
 ('agent_change_proposals', $${"change": "'model'", "state": "'refused'"}$$),
 -- Good morning's lease (#182) names who holds it and until when.
 ('agent_morning_leases', $${"holder": "gen_random_uuid()", "until": "now() + interval '1 minute'"}$$),
 -- What is paused (#5938), with when the Engine said so.
 ('agent_pauses', $${"read_at": "1"}$$),
 ('agent_profile_leftovers', $${"profile": "'ag-' || md5('isolation')"}$$),
 -- A message still to be told of (#5132) names its Run.
 ('team_chat_awaited', $${"run_id": "'run_isolation'"}$$),
 -- Which of a message's mentions a person's is (#5084), counted from 0.
 ('team_chat_mentions', $${"place": "0"}$$),
 ('unshared_profiles', $${"profile": "'ag-' || md5('isolation')"}$$),
 -- An entry a revoke took out (#166) names it and when.
 ('agent_permission_allowed', $${"entry": "'isolation'"}$$),
 ('agent_permission_revoked', $${"entry": "'isolation'", "revoked_at": "now()"}$$),
 -- A revoke's hold on an Agent (#166) names who holds it.
 ('agent_permission_revokes', $${"held_by": "'e3370000-0000-0000-0000-000000000001'", "held_until": "now()"}$$),
 ('channel_attachments', $${"channel_id": "'e3370000-0000-0000-0000-00000000000d'",
   "path": "'10000000-0000-0000-0000-000000000001/channels/e3370000-0000-0000-0000-00000000000d/isolation'"}$$),
 ('channel_messages', $${"author": "'person'", "send_key": "gen_random_uuid()"}$$),
 -- A held memory or skill change (#370) names its act; a memory one names no skill.
 ('held_agent_changes', $${"act": "'memory_reset'"}$$),
 -- A row a setting save owes (#1545) names its field or its setting, never both.
 ('agent_setting_owed', $${"field": "'about'"}$$),
 -- A channel's quiet line names its invited person or its Card (#207, #151); this row is an invitation's.
 ('channel_notes', $${"kind": "'invite'", "invitee_name": "'Mona'"}$$),
 ('channel_permissions', $${"state": "'open'",
   "content": "'{\"choices\": [\"once\", \"deny\"], \"command\": \"ls\", \"description\": \"isolation\"}'"}$$),
 ('channels', $${"kind": "'team'", "created_by": "'e3370000-0000-0000-0000-000000000001'", "create_key": "gen_random_uuid()",
   "name": "'isolation'"}$$),
 ('company_audit', $${"action": "'company_renamed'", "old_name": "'isolation'", "new_name": "'isolation'"}$$),
 -- The text before and after a Company knowledge edit (#3996) names a valid part and both texts.
 ('company_knowledge_edits', $${"part": "'voice'", "old_text": "'isolation'", "new_text": "'isolation'"}$$),
 ('company_key_unfinished', $${"profiles": "array['co-' || md5('isolation')]"}$$),
 ('company_log', $${"actor_kind": "'person'", "actor_id": "'e3370000-0000-0000-0000-000000000001'", "source": "'company_audit'",
   "subject": "'company'"}$$),
 -- An Agent's look (#696) and Lead's temperament for an Agent name values of their fixed lists.
 ('agent_looks', $${"auto_shape": "'circle'", "auto_colour": "'rose'", "auto_temperament": "'calm'"}$$),
 ('lead_agent_temperaments', $${"temperament": "'calm'"}$$),
 ('company_profiles', $${"profile": "'co-' || md5('isolation')", "tools_confirmed": "true"}$$),
 ('conversation_attachments', $${"conversation_id": "'e3370000-0000-0000-0000-00000000000c'",
   "path": "'10000000-0000-0000-0000-000000000001/conversations/e3370000-0000-0000-0000-00000000000c/isolation'"}$$),
 ('conversation_messages', $${"author": "'person'", "send_key": "gen_random_uuid()"}$$),
 ('conversation_run_ends', $${"outcome": "'completed'"}$$),
 -- An account that ran out on a Run (#731) names its provider, the Engine's id for the account and its place.
 ('conversation_run_ran_out', $${"provider": "'openai-codex'", "account": "'isolat'", "place": "1"}$$),
 -- An Administrators' alert (#4438) names its kind, its reason and at least one account.
 -- A browser a person allowed (#4439): its push address and keys.
 ('push_subscriptions', $${"endpoint": "'https://push.example.com/isolation'", "p256dh": "repeat('A', 87)", "auth": "repeat('A', 22)"}$$),
 ('company_alerts', $${"kind": "'ai_account'", "subject": "'openai-codex'", "reason": "'quota'", "names": "array['isolation']", "person_id": "null"}$$),
 -- A row beside a Card on the Engine's Kanban board (#836) names the Engine's task.
 ('kanban_cards', $${"task_id": "'t_isolation'"}$$),
 ('members', $${"person_id": "'e3370000-0000-0000-0000-000000000002'", "role": "'contributor'"}$$),
 -- A card sits in one place: a Conversation's or a channel message's (#148); this row names a Conversation, as the
 -- test's own Conversation row does.
 -- A Provider's name (#618) names its provider and the Engine's id for the account.
 ('provider_names', $${"provider": "'openai-codex'", "account": "'isolat'", "name": "'isolation'"}$$),
 -- A Provider's place and switch (#619) name it the same way.
 ('provider_order', $${"provider": "'openai-codex'", "account": "'isolat'", "place": "0"}$$),
 ('reply_cards', $${"kind": "'draft'", "state": "'shown'", "content": "'{\"line\": \"isolation\", \"rows\": []}'",
   "conversation_id": "'e3370000-0000-0000-0000-00000000000c'"}$$),
 -- A Routine result kept as it ended (#535) names its profile and its Routine's Engine id.
 ('routine_results', $${"profile": "'ag-' || md5('isolation')", "routine_id": "'abcdef'"}$$),
 -- A Routine the worker saw running (#699) names its profile, its Routine's Engine id and its start.
 ('routine_runs_open', $${"profile": "'ag-' || md5('isolation')", "routine_id": "'abcdef'", "started_at": "now()"}$$),
 ('company_provider_models', $${"entry": "'key-openrouter'", "model": "'openai/gpt-5.5'", "enabled": "false"}$$),
 -- The Company's Fallback model (#622) names a provider id and a model.
 ('company_fallback_models', $${"provider": "'anthropic'", "model": "'claude-sonnet-4-6'"}$$),
 -- A team chat message's writer (#1027) is named by the Engine's delivery id, whose check its shape holds.
 ('team_chat_writers', $${"delivery_id": "'0123456789abcdef0123456789abcdef'"}$$),
 ('screen_notes', $${"words": "'Isolation'", "picked_kind": "'page'"}$$),
 -- A whiteboard is somebody's, or the Company's (#5051).
 ('whiteboards', $${"shared": "true"}$$),
 -- A thing on a whiteboard (#5050) names its kind.
 ('whiteboard_items', $${"kind": "'topic'"}$$),
 -- A change an Agent made to one (#5051) names its key and its turn.
 ('whiteboard_agent_changes', $${"key": "'isolation'", "turn": "'isolation'"}$$),
 -- What a person said of a node (#5241) names what it was and the node's level; only a stop has no day.
 ('agent_questions', $${"client_id": "gen_random_uuid()", "assistant": "'Claude'", "key": "'isolation'", "answers": "array['Yes', 'No']", "pick": "'Yes'"}$$),
 ('standing_permissions', $${"kind": "'whiteboard'"}$$),
 ('standing_permission_routines', $${"routine_id": "'aaaaaa'", "print": "repeat('ab', 32)"}$$),
 ('standing_permission_runs', $${"run": "'isolation'"}$$),
 ('whiteboard_marks', $${"how": "'stopped'", "level": "'goal'"}$$),
 ('waiting_items', $${"card_id": "1"}$$)
) v(name, fixed) where m.name = v.name;
select plan((select 1 + 4 * count(*)::int from isolation_matrix));
select set_eq(
 $$select name from isolation_matrix$$,
 $$select c.relname::text from pg_class c join pg_namespace n on n.oid=c.relnamespace
   where n.nspname='public' and c.relkind in ('r','p')
     and exists (select 1 from pg_attribute a where a.attrelid=c.oid and a.attname='company_id' and not a.attisdropped)$$,
 'the isolation matrix names every public table with a company_id column');

insert into auth.users(id,email) values ('e3370000-0000-0000-0000-000000000001','isolation-owner@example.test'),
 ('e3370000-0000-0000-0000-000000000002','isolation-nobody@example.test');
insert into public.people(id,name) values ('e3370000-0000-0000-0000-000000000001','Owner of Alder only'),
 ('e3370000-0000-0000-0000-000000000002','Member of no Company');
insert into public.members(company_id,person_id,role) values
 ('10000000-0000-0000-0000-000000000003','e3370000-0000-0000-0000-000000000001','owner');

-- One row for `t` in `company`: every column that must be filled gets a plain value of its type, and person_id and every
-- required column naming a person name `person`, so the row is the caller's own in everything but its Company. Only a
-- refusal (42501) counts on insert: any other error means the row missed a check before any policy was asked.
create function pg_temp.made_row(t text, fixed jsonb, company uuid, person uuid) returns text language plpgsql as $$
declare cols text[] := '{}'; vals text[] := '{}'; a record; v text;
begin
 for a in
  select att.attname::text as name, format_type(att.atttypid, att.atttypmod) as type, ty.typtype,
   att.attnotnull and not att.atthasdef and att.attidentity = '' and att.attgenerated = '' as needed,
   exists (select 1 from pg_constraint k where k.conrelid = att.attrelid and k.contype = 'f' and att.attnum = any(k.conkey)
     and k.confrelid in ('public.people'::regclass, 'auth.users'::regclass)) and (att.attnotnull or att.attname = 'person_id') as person
  from pg_attribute att join pg_type ty on ty.oid = att.atttypid
  where att.attrelid = format('public.%I', t)::regclass and att.attnum > 0 and not att.attisdropped
  order by att.attnum
 loop
  if a.name = 'company_id' then v := coalesce(fixed->>'company_id', quote_literal(company));
  elsif fixed ? a.name then v := fixed->>a.name;
  elsif a.person and a.type = 'uuid' then v := quote_literal(person);
  elsif a.needed then v := case
   when a.type like '%[]' then quote_literal('{}')
   when a.typtype = 'e' then format('(enum_range(null::%s))[1]', a.type)
   when a.type = 'uuid' then 'gen_random_uuid()'
   when a.type in ('smallint', 'integer', 'bigint', 'numeric') then '1 + floor(random() * 30000)::int'
   when a.type = 'boolean' then 'false'
   when a.type in ('json', 'jsonb') then quote_literal('{}')
   when a.type like 'timestamp%' or a.type = 'date' then 'now()'
   else quote_literal('isolation') end;
  else continue;
  end if;
  cols := cols || quote_ident(a.name);
  vals := vals || format('(%s)::%s', v, a.type);
 end loop;
 return format('insert into public.%I (%s) values (%s)', t, array_to_string(cols, ','), array_to_string(vals, ','));
end $$;

-- PQ Learning gets one row in `t`, written past triggers and foreign keys so every table has one; then the Owner of Alder
-- tries to read, add, change and remove PQ Learning's rows. Everything is rolled back after.
create function pg_temp.attempts(t text, fixed jsonb) returns table(action text, outcome text) language plpgsql as $$
declare pq constant uuid := '10000000-0000-0000-0000-000000000001'; caller constant uuid := 'e3370000-0000-0000-0000-000000000001';
 n bigint; second text := pg_temp.made_row(t, fixed, pq, caller);
begin
 begin
  set local session_replication_role = replica;
  execute pg_temp.made_row(t, fixed, pq, caller);
  set local session_replication_role = origin;
  perform set_config('role', 'authenticated', true);
  perform set_config('request.jwt.claim.sub', caller::text, true);
  action := 'select';
  begin
   execute format('select count(*) from public.%I where company_id = %L', t, pq) into n;
   outcome := case when n = 0 then 'refused' else n || ' row(s) seen' end;
  exception when insufficient_privilege then outcome := 'refused';
  end;
  return next;
  action := 'insert';
  begin
   execute second;
   outcome := 'inserted';
  exception when insufficient_privilege then outcome := 'refused';
   when others then outcome := sqlstate || ' ' || sqlerrm;
  end;
  return next;
  action := 'update';
  begin
   execute format('update public.%I set company_id = company_id where company_id = %L', t, pq);
   get diagnostics n = row_count;
   outcome := case when n = 0 then 'refused' else n || ' row(s) changed' end;
  exception when insufficient_privilege then outcome := 'refused';
   when others then outcome := sqlstate || ' ' || sqlerrm;
  end;
  return next;
  action := 'delete';
  begin
   execute format('delete from public.%I where company_id = %L', t, pq);
   get diagnostics n = row_count;
   outcome := case when n = 0 then 'refused' else n || ' row(s) removed' end;
  exception when insufficient_privilege then outcome := 'refused';
   when others then outcome := sqlstate || ' ' || sqlerrm;
  end;
  return next;
  raise exception using errcode = 'P0337';
 exception when sqlstate 'P0337' then null;
  when others then
   action := 'build';
   outcome := 'PQ Learning''s row could not be written: ' || sqlstate || ' ' || sqlerrm;
   return next;
 end;
end $$;

select is(a.outcome, 'refused', format('%s: the Owner of another company cannot %s PQ Learning''s rows', m.name, a.action))
from isolation_matrix m, lateral pg_temp.attempts(m.name, m.fixed) with ordinality a
order by m.name, a.ordinality;

select * from finish();
rollback;
