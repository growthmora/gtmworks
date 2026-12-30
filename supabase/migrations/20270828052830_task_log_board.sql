-- #5283: the Activity log's row of an act on a Kanban Task, and of a Task made, keeps the slug of the board the Task is on,
-- so its line can open the Task. A slug the Engine would not read (lib/board-slug.mjs) is refused, as log_task_deleted does.
--
-- The first step of a staged change (ADR 0023): it only adds. The release an update replaces keeps its own two functions,
-- which take no board, until the cutover (20270828052831_task_log_board_cutover.sql). The new ones require `board`, so a
-- call by name never meets both. Rows already in the log are left as they are: they name no board.
create function public.log_board_task(c uuid, act text, agent uuid, task text, title text, change uuid, person uuid, board text) returns void
 language plpgsql security definer set search_path='' as $$
declare named text;
begin
 if person is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null and m.role in ('owner','manager','contributor'))
  then raise exception 'boardTaskNotAllowed' using errcode='42501'; end if;
 if change is null or act is null or act not in ('task_reclaimed','task_reassigned','run_terminated','task_archived','task_restored')
  or task is null or task !~ '^[A-Za-z0-9_-]{1,64}$'
  or board is null or board !~ '^[a-z0-9][a-z0-9_-]{0,63}$' then raise exception 'boardTaskLineUnknown' using errcode='22023'; end if;
 if agent is not null then
  select a.name into named from public.hermes_agents a where a.id=agent and a.company_id=c;
  if named is null then raise exception 'boardTaskLineUnknown' using errcode='22023'; end if;
 end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  values(c,person,public.log_actor_kind(c,person),(select name from public.people where id=person),'company',agent,
   act,jsonb_strip_nulls(jsonb_build_object('task',task,'board',board,'title',left(btrim(coalesce(title,'')),200),'agent_name',named,'change',change)),
   'board_task',nextval('public.board_task_log_ids'),now())
  on conflict do nothing;
end $$;
comment on function public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text) is
 'One Activity row of an act on a Kanban Task: a reclaim, a reassign, an ended Run, an archive or a restore, under the person''s name the server names, with the Task''s id, its board, its title and its Agent (#2159, #3339, #5283); the server''s alone (#3357).';
revoke all on function public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text) to service_role;

create function public.log_kanban_card_made(c uuid, maker uuid, task text, title text, placed text, agent uuid, board text, assistant text default null) returns void
 language plpgsql security definer set search_path='' as $$
declare named text:=btrim(coalesce(log_kanban_card_made.title,''));
begin
 if maker is null or not exists(select 1 from public.members m where m.company_id=c and m.person_id=maker and m.removed_at is null
   and m.role in ('owner','manager','contributor')) then raise exception 'cardNotAllowed' using errcode='42501'; end if;
 if task is null or task !~ '^[A-Za-z0-9_-]{1,64}$' or named='' or char_length(named)>500
  or placed is null or placed !~ '^[A-Za-z][A-Za-z0-9_-]{0,63}$'
  or log_kanban_card_made.board is null or log_kanban_card_made.board !~ '^[a-z0-9][a-z0-9_-]{0,63}$' then raise exception 'cardInvalid' using errcode='22023'; end if;
 if assistant is not null and (assistant<>btrim(assistant) or char_length(assistant) not between 1 and 100 or assistant ~ '[[:cntrl:]]')
  then raise exception 'cardInvalid' using errcode='22023'; end if;
 if agent is not null and not exists(select 1 from public.hermes_agents h where h.id=agent and h.company_id=c) then
  raise exception 'cardInvalid' using errcode='22023';
 end if;
 if not exists(select 1 from public.kanban_cards k where k.company_id=c and k.board=log_kanban_card_made.board and k.task_id=task and k.made_by=maker) then
  raise exception 'cardNotAllowed' using errcode='42501';
 end if;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at,via)
  values (c,maker,'person',(select name from public.people where id=maker),'company',agent,'kanban_card_made',
   jsonb_build_object('task_id',task,'board',log_kanban_card_made.board,'title',named,'column',placed),'kanban_cards',nextval('public.kanban_card_log_seq'),now(),assistant)
  on conflict do nothing;
end $$;
revoke all on function public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text) from public,anon,authenticated;
grant execute on function public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text) to service_role;
