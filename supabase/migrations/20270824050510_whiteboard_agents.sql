-- #5051, #5052, #5053 (ADR 0092): an Agent reads and changes a whiteboard by the right of the person whose message it
-- answers. gtmworks's plugin asks with its Company's key, and one function here, the service's alone, does what it asks
-- as that person through the same functions the page calls, so no rule is written twice. A Run no person's message
-- started reaches the boards shared with the Company alone. Each change an Agent makes is kept with what the things were
-- before it, until another turn changes the board, so one press takes a turn back. An arrow goes with either of its
-- ends, and a copy of a board leaves behind which Task or Plan card a node is joined to.

-- A board an Agent made in a Run nobody's message started has no person behind it, and is always the Company's.
alter table public.whiteboards alter column made_by drop not null;
alter table public.whiteboards add column agent_id uuid references public.hermes_agents(id) on delete set null;
alter table public.whiteboards add constraint whiteboards_made_by_someone check (made_by is not null or shared);
comment on column public.whiteboards.agent_id is 'The Agent that made it, for the person in made_by or in a Run no person''s message started (#5051).';
alter table public.whiteboard_items add column agent_id uuid references public.hermes_agents(id) on delete set null;
comment on column public.whiteboard_items.agent_id is 'The Agent that put it on the board, if one did (#5051).';

create table public.whiteboard_agent_changes (
 company_id uuid not null,
 key text not null check (char_length(key) between 8 and 200),
 board_id uuid not null,
 agent_id uuid references public.hermes_agents(id) on delete set null,
 turn text not null check (char_length(turn) between 1 and 200),
 at timestamptz not null default clock_timestamp(),
 deed jsonb,
 primary key (company_id, key),
 foreign key (board_id, company_id) references public.whiteboards(id, company_id) on delete cascade
);
create index whiteboard_agent_changes_board on public.whiteboard_agent_changes(board_id, at desc);
comment on table public.whiteboard_agent_changes is 'The changes Agents made to whiteboards: the key that makes each happen once, the turn it was made in, and, for the last turn on a board alone, what each thing was before and after it, which its undo reads (#5051).';
alter table public.whiteboard_agent_changes enable row level security;
revoke all on public.whiteboard_agent_changes from public, anon, authenticated, service_role;

-- Whether an Agent asks (public.whiteboard_for_agent), and in which Company.
create function public.whiteboard_agent() returns uuid language sql stable set search_path = '' as $$
 select nullif(current_setting('gtmworks.whiteboard_agent',true),'')::uuid $$;
create function public.whiteboard_agent_company() returns uuid language sql stable set search_path = '' as $$
 select nullif(current_setting('gtmworks.whiteboard_company',true),'')::uuid $$;
revoke all on function public.whiteboard_agent() from public, anon, authenticated, service_role;
revoke all on function public.whiteboard_agent_company() from public, anon, authenticated, service_role;

-- Who may read a board: a Member their own and the shared ones, an Agent nobody asked the shared ones of its Company.
create function public.whiteboard_reads(w public.whiteboards) returns boolean
language sql stable security definer set search_path = '' as $$
 select coalesce(case when public.whiteboard_agent_company() <> w.company_id then false
  when auth.uid() is null then w.shared and public.whiteboard_agent_company() = w.company_id
  else public.is_member(w.company_id) and (w.shared or w.made_by = auth.uid()) end, false) $$;
revoke all on function public.whiteboard_reads(public.whiteboards) from public, anon, authenticated, service_role;
-- Who may change the boards they read: who may make a Task, and an Agent nobody asked.
create function public.whiteboard_edits(c uuid) returns boolean
language sql stable security definer set search_path = '' as $$
 select coalesce(case when auth.uid() is null then public.whiteboard_agent_company() = c else public.work_can_edit(c) end, false) $$;
revoke all on function public.whiteboard_edits(uuid) from public, anon, authenticated, service_role;

create or replace function public.whiteboard_of(b uuid) returns public.whiteboards
language plpgsql stable security definer set search_path = '' as $$
declare board public.whiteboards;
begin
 select * into board from public.whiteboards where id = b;
 if not found or not public.whiteboard_reads(board) then
  raise exception 'whiteboardNotFound' using errcode = 'P0002';
 end if;
 return board;
end $$;

create or replace function public.whiteboard_to_change(b uuid) returns public.whiteboards
language plpgsql security definer set search_path = '' as $$
declare board public.whiteboards;
begin
 perform 1 from public.whiteboards where id = b for update;
 board := public.whiteboard_of(b);
 if not public.whiteboard_edits(board.company_id) then raise exception 'whiteboardReadOnly' using errcode = '42501'; end if;
 return board;
end $$;

-- Now with the Agent that put a thing there, and the turn an Agent last changed the board in.
create or replace function public.whiteboard_changes(b uuid, since bigint default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_of(b);
begin
 return jsonb_build_object(
  'board', jsonb_build_object('id',board.id,'company',board.company_id,'title',board.title,'shared',board.shared,'grows',board.grows,'root',board.root_id,
   'seq',board.seq,'archived',board.archived_since is not null,'mine',coalesce(board.made_by = auth.uid(),false),
   'maker',coalesce((select p.name from public.people p where p.id = board.made_by),(select a.name from public.hermes_agents a where a.id = board.agent_id and public.can_see_agent(a.company_id,a.id))),
   -- The Agents that put something on it, by name, but for those the reader does not see.
   'agents',(select jsonb_object_agg(a.id,a.name) from public.hermes_agents a where a.company_id = board.company_id and public.can_see_agent(a.company_id,a.id)
    and (a.id in (select i.agent_id from public.whiteboard_items i where i.board_id = b and not i.removed) or a.id in (select d.agent_id from public.whiteboard_agent_changes d where d.board_id = b and d.deed is not null))),
   -- The last turn an Agent changed it in, while it can be taken back.
   'drew',(select jsonb_build_object('agent',d.agent_id,'turn',d.turn,'at',d.at,'archived',coalesce((d.deed ->> 'archived')::boolean,false)) from public.whiteboard_agent_changes d where d.board_id = b and d.deed is not null order by d.at desc limit 1),
   'edits',board.archived_since is null and public.whiteboard_edits(board.company_id),
   'restores',board.archived_since is not null and public.whiteboard_edits(board.company_id)),
  'items', coalesce((select jsonb_agg(case when i.removed then jsonb_build_object('id',i.id,'seq',i.seq,'removed',true)
    else jsonb_build_object('id',i.id,'seq',i.seq,'kind',i.kind,'parent',i.parent_id,'rank',i.rank,'x',i.x,'y',i.y,'data',i.data)
     || case when i.agent_id is null then '{}'::jsonb else jsonb_build_object('agent',i.agent_id) end end order by i.seq, i.id)
   from public.whiteboard_items i where i.board_id = b and i.seq > coalesce(since,0) and (coalesce(since,0) > 0 or not i.removed)), '[]'::jsonb));
end $$;

-- The same acts as before (20270822050500_whiteboards.sql says them), with two things new: a thing keeps which Agent put it
-- there, and an arrow goes when either of its ends does.
create or replace function public.whiteboard_apply(b uuid, acts jsonb, since bigint default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
 board public.whiteboards := public.whiteboard_to_change(b);
 me uuid := auth.uid(); at bigint := board.seq + 1;
 act jsonb; put jsonb; item uuid; hangs uuid; was public.whiteboard_items; loops boolean; moved boolean;
begin
 if board.archived_since is not null then raise exception 'whiteboardArchived' using errcode = '55000'; end if;
 if acts is null or jsonb_typeof(acts) <> 'array' or jsonb_array_length(acts) not between 1 and 500 then
  raise exception 'whiteboardInvalid' using errcode = '22023'; end if;
 for act in select value from jsonb_array_elements(acts) loop
  if act ->> 'op' = 'board' then
   put := act -> 'set';
   if put is null or jsonb_typeof(put) <> 'object' then raise exception 'whiteboardInvalid' using errcode = '22023'; end if;
   update public.whiteboards set
    title = case when put ? 'title' then nullif(btrim(put ->> 'title'),'') else title end,
    grows = case when put ? 'grows' then put ->> 'grows' else grows end where id = b;
  elsif act ->> 'op' = 'remove' then
   update public.whiteboard_items set removed = true, data = '{}'::jsonb, x = null, y = null, seq = at, changed_by = me
    where board_id = b and not removed and id <> board.root_id
     and id in (select value::uuid from jsonb_array_elements_text(act -> 'ids'));
  elsif act ->> 'op' in ('put','patch') then
   item := (act ->> 'id')::uuid;
   put := case act ->> 'op' when 'put' then act else act -> 'set' end;
   if item is null or put is null or jsonb_typeof(put) <> 'object' or jsonb_typeof(coalesce(put -> 'data','{}'::jsonb)) <> 'object' then
    raise exception 'whiteboardInvalid' using errcode = '22023'; end if;
   select * into was from public.whiteboard_items where board_id = b and id = item;
   -- A change to a thing another person deleted meanwhile has nothing to change.
   continue when act ->> 'op' = 'patch' and (not found or was.removed);
   hangs := case when item = board.root_id then null when put ? 'parent' then (put ->> 'parent')::uuid else was.parent_id end;
   moved := hangs is distinct from was.parent_id;
   if moved and hangs is not null then
    with recursive up as (
     select i.id, i.parent_id from public.whiteboard_items i where i.board_id = b and i.id = hangs
     union select i.id, i.parent_id from public.whiteboard_items i join up on i.board_id = b and i.id = up.parent_id
    ) select hangs = item or exists(select 1 from up where up.id = item) into loops;
    if loops then hangs := case when was.id is null or was.removed then board.root_id else was.parent_id end; end if;
   end if;
   if act ->> 'op' = 'put' then
    insert into public.whiteboard_items(board_id,id,company_id,kind,parent_id,rank,x,y,data,seq,changed_by,agent_id)
     values (b,item,board.company_id,act ->> 'kind',hangs,coalesce((act ->> 'rank')::float8,0),(act ->> 'x')::float8,(act ->> 'y')::float8,
      jsonb_strip_nulls(coalesce(act -> 'data','{}'::jsonb)),at,me,public.whiteboard_agent())
     on conflict (board_id,id) do update set kind = excluded.kind, parent_id = excluded.parent_id, rank = excluded.rank, x = excluded.x,
      y = excluded.y, data = excluded.data, seq = at, removed = false, changed_by = me;
   else
    update public.whiteboard_items set parent_id = hangs,
     rank = case when put ? 'rank' then (put ->> 'rank')::float8 else rank end,
     x = case when put ? 'x' then (put ->> 'x')::float8 else x end,
     y = case when put ? 'y' then (put ->> 'y')::float8 else y end,
     data = jsonb_strip_nulls(data || coalesce(put -> 'data','{}'::jsonb)), seq = at, changed_by = me
     where board_id = b and id = item;
   end if;
  else raise exception 'whiteboardInvalid' using errcode = '22023';
  end if;
 end loop;
 -- An arrow goes when either of the things it joins has gone.
 update public.whiteboard_items set removed = true, data = '{}'::jsonb, seq = at, changed_by = me
  where board_id = b and kind = 'arrow' and not removed
   and (coalesce(data ->> 'from','') not in (select p.id::text from public.whiteboard_items p where p.board_id = b and not p.removed)
    or coalesce(data ->> 'to','') not in (select p.id::text from public.whiteboard_items p where p.board_id = b and not p.removed));
 -- What hangs under a thing that is gone goes up to the nearest that is still there.
 for item, hangs in select i.id, i.parent_id from public.whiteboard_items i where i.board_id = b and not i.removed and i.parent_id is not null
   and not exists(select 1 from public.whiteboard_items p where p.board_id = b and p.id = i.parent_id and not p.removed) loop
  update public.whiteboard_items set seq = at, parent_id = coalesce((
   with recursive up as (
    select i.id, i.parent_id, i.removed, 1 as step from public.whiteboard_items i where i.board_id = b and i.id = hangs
    union all select i.id, i.parent_id, i.removed, up.step + 1 from public.whiteboard_items i join up on i.board_id = b and i.id = up.parent_id
     where up.removed and up.step < 2000
   ) select up.id from up where not up.removed and up.id <> item limit 1), board.root_id)
   where board_id = b and id = item;
 end loop;
 if (select count(*) from public.whiteboard_items where board_id = b and not removed) > 2000 then
  raise exception 'whiteboardFull' using errcode = '54000'; end if;
 update public.whiteboards set seq = at, changed_at = now() where id = b;
 return public.whiteboard_changes(b, coalesce(since,0));
end $$;

-- A new board: its maker's alone; the Company's when an Agent makes it with nobody behind it.
create or replace function public.whiteboard_make(c uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare made public.whiteboards;
begin
 if not public.whiteboard_edits(c) then raise exception 'whiteboardReadOnly' using errcode = '42501'; end if;
 insert into public.whiteboards(company_id,made_by,agent_id,shared) values (c,auth.uid(),public.whiteboard_agent(),auth.uid() is null) returning * into made;
 insert into public.whiteboard_items(board_id,id,company_id,kind,seq,changed_by,agent_id) values (made.id,made.root_id,c,'topic',made.seq,auth.uid(),public.whiteboard_agent());
 return made.id;
end $$;

-- A copy leaves behind which Task or Plan card a node is joined to, so two nodes never claim one piece of work.
create or replace function public.whiteboard_copy(b uuid, name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_of(b); made uuid;
begin
 if not public.work_can_edit(board.company_id) then raise exception 'whiteboardReadOnly' using errcode = '42501'; end if;
 insert into public.whiteboards(company_id,made_by,title,grows,root_id)
  values (board.company_id,auth.uid(),nullif(left(btrim(coalesce(name,'')),200),''),board.grows,board.root_id) returning id into made;
 insert into public.whiteboard_items(board_id,id,company_id,kind,parent_id,rank,x,y,data,seq,changed_by)
  select made,i.id,i.company_id,i.kind,i.parent_id,i.rank,i.x,i.y,i.data - 'join',1,auth.uid() from public.whiteboard_items i where i.board_id = b and not i.removed;
 return made;
end $$;

create or replace function public.whiteboard_share(b uuid, on_company boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_to_change(b);
begin
 if board.made_by is distinct from auth.uid() then raise exception 'whiteboardNotYours' using errcode = '42501'; end if;
 update public.whiteboards set shared = coalesce(on_company,false), seq = board.seq + 1 where id = b;
end $$;

create or replace function public.whiteboard_delete(b uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_to_change(b);
begin
 if board.made_by is distinct from auth.uid() and not public.is_company_owner(board.company_id) then raise exception 'whiteboardNotYours' using errcode = '42501'; end if;
 if board.archived_since is null then raise exception 'whiteboardNotArchived' using errcode = '55000'; end if;
 delete from public.whiteboards where id = b;
end $$;

create or replace function public.whiteboard_list(c uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'title',w.title,'topic',r.data ->> 'title','shared',w.shared,'archived',w.archived_since is not null,
   'mine',coalesce(w.made_by = auth.uid(),false),'maker',coalesce(p.name,case when public.can_see_agent(c,a.id) then a.name end),'changed',w.changed_at,
   -- The nodes of its mind map: the central topic and what hangs under something.
   'nodes',(select count(*) from public.whiteboard_items i where i.board_id = w.id and not i.removed and (i.id = w.root_id or i.parent_id is not null)),
   'deletes',coalesce(public.work_can_edit(c) and (w.made_by = auth.uid() or public.is_company_owner(c)),false)) order by w.changed_at desc, w.id),'[]'::jsonb)
 from public.whiteboards w left join public.people p on p.id = w.made_by
  left join public.hermes_agents a on a.id = w.agent_id
  left join public.whiteboard_items r on r.board_id = w.id and r.id = w.root_id
 where w.company_id = c and public.whiteboard_reads(w);
$$;


-- What an Agent's tools ask of whiteboards (lib/whiteboards/agent.mjs), as the person it acts for: `person`, the writer
-- of the message it answers, or the one whose Conversation one of `sessions` is; nobody for a Run no person's message
-- started. It says who asks for the length of this call and hands on to the functions the page calls, and to no other: a
-- board is never shared, made private or deleted here. A change and a new board carry a key, and happen once for it.
create function public.whiteboard_for_agent(who jsonb, call text, args jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
 c uuid := (who ->> 'company')::uuid; agent uuid; person uuid := (who ->> 'person')::uuid; answer jsonb; b uuid := (args ->> 'b')::uuid; chat public.conversations;
 was jsonb; head jsonb; board public.whiteboards; things jsonb;
 reader text := current_setting('request.jwt.claim.sub',true);
begin
 select a.id into agent from public.hermes_agents a where a.company_id = c and a.profile = who ->> 'profile';
 if agent is null then raise exception 'whiteboardNotAnAgent' using errcode = '42501'; end if;
 if person is null and jsonb_typeof(who -> 'sessions') = 'array' then
  select o.* into chat from jsonb_array_elements_text(who -> 'sessions') with ordinality as asked(session,place)
   join public.conversations o on o.company_id = c and o.hermes_session_id = asked.session order by asked.place limit 1;
  if (who ->> 'asked')::boolean is false then
   -- Words nobody wrote in one person's own chat, or two people's together: a board made of them would be the whole Company's to read.
   if (chat.id is not null or (who ->> 'mixed')::boolean) and call = 'whiteboard_make' then raise exception 'whiteboardNotAsked' using errcode = '42501'; end if;
  else
   -- The message's own writer, who may be another than the Conversation's person (#3903); one with no record is that person's,
   -- unless somebody else's message there is still waiting to be known by its row.
   select w.person_id into person from public.conversation_writers w where w.conversation_id = chat.id
     and (w.message_uid = who ->> 'uid' or w.message_row = (who ->> 'row')::bigint and (w.message_uid is null or who ->> 'uid' is null)) order by w.created_at desc limit 1;
   if person is null and not exists(select 1 from public.conversation_writers w where w.conversation_id = chat.id and w.person_id <> chat.person_id
     and w.message_row is null and w.message_uid is null and w.created_at > now() - interval '1 day') then person := chat.person_id; end if;
   -- A chat whose person cannot be told is nobody's to act for, and not the Company's either.
   if person is null then raise exception 'whiteboardNobody' using errcode = '42501'; end if;
  end if;
 end if;
 perform set_config('request.jwt.claim.sub',coalesce(person::text,''),true),
  set_config('gtmworks.whiteboard_agent',agent::text,true), set_config('gtmworks.whiteboard_company',c::text,true);
 case call
 when 'whiteboard_list' then answer := public.whiteboard_list(c);
 -- Who the person is, and what the database answers for them where the work a node is joined to is read (lib/whiteboards/works.mjs).
 when 'whiteboard_who' then select jsonb_build_object('agent',agent,'person',person,'slug',k.slug) into answer from public.companies k where k.id = c;
 -- The board a change was made on, when its key is already spent.
 when 'whiteboard_spent' then select to_jsonb(d.board_id) into answer from public.whiteboard_agent_changes d where d.company_id = c and d.key in (args ->> 'key',(args ->> 'key') || '.archived') limit 1;
 when 'company_app_agents' then select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into answer from public.company_app_agents(c) r;
 when 'company_engine_target' then select coalesce(jsonb_agg(to_jsonb(r)),'[]'::jsonb) into answer from public.company_engine_target(c) r;
 when 'plan_board_turned_on' then answer := to_jsonb(public.plan_board_turned_on(c));
 when 'whiteboard_changes' then answer := public.whiteboard_changes(b,coalesce((args ->> 'since')::bigint,0));
 when 'whiteboard_kinds' then answer := public.whiteboard_kinds(b,array(select value::uuid from jsonb_array_elements_text(args -> 'ids')));
 when 'whiteboard_archive' then
  board := public.whiteboard_to_change(b);
  if not exists(select 1 from public.whiteboard_agent_changes d where d.company_id = c and d.key = args ->> 'key') then
   perform public.whiteboard_archive(b,true);
   -- Part of what the turn did, so taking the turn back restores the board.
   update public.whiteboard_agent_changes d set deed = null where d.board_id = b and d.turn <> args ->> 'turn' and d.deed is not null;
   insert into public.whiteboard_agent_changes(company_id,key,board_id,agent_id,turn,deed) values (c,args ->> 'key',b,agent,args ->> 'turn','{"things":[],"board":null,"archived":true}');
  end if;
 when 'whiteboard_make' then
  perform pg_advisory_xact_lock(hashtextextended(c::text || (args ->> 'key'),5051));
  select d.board_id into b from public.whiteboard_agent_changes d where d.company_id = c and d.key = args ->> 'key';
  if b is null then
   b := public.whiteboard_make(c);
   insert into public.whiteboard_agent_changes(company_id,key,board_id,agent_id,turn) values (c,args ->> 'key',b,agent,args ->> 'turn');
  end if;
  answer := to_jsonb(b);
 when 'whiteboard_apply' then
  board := public.whiteboard_to_change(b);
  if exists(select 1 from public.whiteboard_agent_changes d where d.company_id = c and d.key = args ->> 'key') then
   answer := public.whiteboard_changes(b,coalesce((args ->> 'since')::bigint,0)) || '{"repeated":true}';
  else
   select coalesce(jsonb_object_agg(i.id,to_jsonb(i)),'{}'::jsonb) into was from public.whiteboard_items i where i.board_id = b and not i.removed;
   answer := public.whiteboard_apply(b,args -> 'acts',coalesce((args ->> 'since')::bigint,0));
   select jsonb_agg(jsonb_build_object('id',i.id,'from',public.whiteboard_thing(was -> i.id::text),'to',case when not i.removed then public.whiteboard_thing(to_jsonb(i)) end))
    into things from public.whiteboard_items i join public.whiteboards w on w.id = i.board_id where i.board_id = b and i.seq = w.seq and (not i.removed or was ? i.id::text);
   select case when w.title is distinct from board.title or w.grows is distinct from board.grows then
     jsonb_build_object('from',jsonb_build_object('title',board.title,'grows',board.grows),'to',jsonb_build_object('title',w.title,'grows',w.grows)) end into head
    from public.whiteboards w where w.id = b;
   -- Only the last turn on a board is taken back, so only its changes keep what was there; a key is good for two days.
   update public.whiteboard_agent_changes d set deed = null where d.board_id = b and d.turn <> args ->> 'turn' and d.deed is not null;
   delete from public.whiteboard_agent_changes d where d.board_id = b and d.deed is null and d.at < now() - interval '2 days';
   insert into public.whiteboard_agent_changes(company_id,key,board_id,agent_id,turn,deed)
    values (c,args ->> 'key',b,agent,args ->> 'turn',jsonb_build_object('things',coalesce(things,'[]'::jsonb),'board',head));
   answer := public.whiteboard_changes(b,coalesce((args ->> 'since')::bigint,0));
  end if;
 else raise exception 'whiteboardInvalid' using errcode = '22023';
 end case;
 perform set_config('request.jwt.claim.sub',coalesce(reader,''),true), set_config('gtmworks.whiteboard_agent','',true), set_config('gtmworks.whiteboard_company','',true);
 return answer;
end $$;
revoke all on function public.whiteboard_for_agent(jsonb,text,jsonb) from public, anon, authenticated;
grant execute on function public.whiteboard_for_agent(jsonb,text,jsonb) to service_role;

-- A thing's row as the page holds it (lib/whiteboards/doc.mjs, Thing); null for none.
create function public.whiteboard_thing(i jsonb) returns jsonb language sql immutable set search_path = '' as $$
 select case when i is not null then jsonb_build_object('id',i -> 'id','seq',i -> 'seq','kind',i -> 'kind','parent',i -> 'parent_id','rank',i -> 'rank','x',i -> 'x','y',i -> 'y','data',i -> 'data') end $$;
revoke all on function public.whiteboard_thing(jsonb) from public, anon, authenticated, service_role;

-- What an Agent did to a board in one turn, change by change, for who may change the board: the page works out what takes
-- it back (lib/whiteboards/undo.mjs) as it does for a person's own, and says when it is done.
create function public.whiteboard_turn(b uuid, of_turn text) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_of(b);
begin
 if not public.whiteboard_edits(board.company_id) then raise exception 'whiteboardReadOnly' using errcode = '42501'; end if;
 return coalesce((select jsonb_agg(d.deed order by d.at) from public.whiteboard_agent_changes d where d.board_id = b and d.turn = of_turn and d.deed is not null),'[]'::jsonb);
end $$;
revoke all on function public.whiteboard_turn(uuid,text) from public, anon, service_role;
grant execute on function public.whiteboard_turn(uuid,text) to authenticated;
create function public.whiteboard_turn_undone(b uuid, of_turn text) returns void
language plpgsql security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_to_change(b);
begin
 update public.whiteboard_agent_changes set deed = null where board_id = board.id and turn = of_turn;
end $$;
revoke all on function public.whiteboard_turn_undone(uuid,text) from public, anon, service_role;
grant execute on function public.whiteboard_turn_undone(uuid,text) to authenticated;
