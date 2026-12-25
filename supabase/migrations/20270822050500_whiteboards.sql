-- #5050 (ADR 0090): Whiteboards, the mind maps people build together in Work. About people (ADR 0039 home 3): who made a
-- board and who may see it. A board is its maker's alone until they share it with the Company; a shared one is read by
-- every Member and changed by everyone who may make a Task (public.work_can_edit). Every thing on a board is one row of
-- one table with a `kind`, so a new kind of thing changes no board that exists. Each change takes the board's next
-- number, and a reader asks for what came after the number it holds: nobody reads a whole board twice. All writes go
-- through the functions here, which ask the right to them; the tables take none.
create table public.whiteboards (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 made_by uuid not null references public.people(id),
 title text check (title is null or char_length(btrim(title)) between 1 and 200),
 shared boolean not null default false,
 grows text check (grows is null or grows in ('right','left','both')),
 root_id uuid not null default gen_random_uuid(),
 seq bigint not null default 1 check (seq > 0),
 made_at timestamptz not null default now(),
 changed_at timestamptz not null default now(),
 last_opened_at timestamptz,
 archived_since timestamptz,
 unique (id, company_id)
);
create index whiteboards_company on public.whiteboards(company_id, changed_at desc);
comment on table public.whiteboards is 'The whiteboards people build in Work: who made each, whether it is shared with the Company, which way its map grows, its newest change and when it was last opened (#5050).';
comment on column public.whiteboards.title is 'The name a person gave it; none while it goes by its central topic.';
comment on column public.whiteboards.last_opened_at is 'When a person last opened it: a board opened on a later day than it was made is one in use (#5050).';

create table public.whiteboard_items (
 board_id uuid not null,
 id uuid not null,
 company_id uuid not null,
 kind text not null check (kind ~ '^[a-z][a-z-]{0,30}$'),
 parent_id uuid check (parent_id <> id),
 rank double precision not null default 0,
 x double precision check (x between -1000000 and 1000000),
 y double precision check (y between -1000000 and 1000000),
 data jsonb not null default '{}'::jsonb check (jsonb_typeof(data) = 'object' and octet_length(data::text) <= 32768),
 seq bigint not null,
 removed boolean not null default false,
 changed_by uuid references public.people(id),
 primary key (board_id, id),
 foreign key (board_id, company_id) references public.whiteboards(id, company_id) on delete cascade,
 check ((x is null) = (y is null)),
 check (data ->> 'link' is null or data ->> 'link' ~* '^https?://')
);
create index whiteboard_items_changes on public.whiteboard_items(board_id, seq);
comment on table public.whiteboard_items is 'Each thing on a whiteboard by its kind: where it hangs, its place when a person put it there by hand, its words, note, link and colour, and the change that wrote it last. A deleted one keeps its row with no words, so an open board learns it went (#5050).';

alter table public.whiteboards enable row level security;
alter table public.whiteboard_items enable row level security;
revoke all on public.whiteboards from public, anon, authenticated, service_role;
revoke all on public.whiteboard_items from public, anon, authenticated, service_role;
grant select on public.whiteboards to authenticated;
grant select on public.whiteboard_items to authenticated;
create policy whiteboards_read on public.whiteboards for select to authenticated using (
 public.is_member(company_id) and (shared or made_by = auth.uid())
);
create policy whiteboard_items_read on public.whiteboard_items for select to authenticated using (
 exists(select 1 from public.whiteboards w where w.id = board_id)
);

-- The one question every function below asks first: the board, when the person may read it. A board they may not read
-- answers as one that does not exist.
create function public.whiteboard_of(b uuid) returns public.whiteboards
language plpgsql stable security definer set search_path = '' as $$
declare board public.whiteboards;
begin
 select * into board from public.whiteboards where id = b;
 if not found or auth.uid() is null or not public.is_member(board.company_id) or not (board.shared or board.made_by = auth.uid()) then
  raise exception 'whiteboardNotFound' using errcode = 'P0002';
 end if;
 return board;
end $$;
revoke all on function public.whiteboard_of(uuid) from public, anon, authenticated, service_role;

-- The same for a change: the board held until the change is written, by a person who may make a Task.
create function public.whiteboard_to_change(b uuid) returns public.whiteboards
language plpgsql security definer set search_path = '' as $$
declare board public.whiteboards;
begin
 perform 1 from public.whiteboards where id = b for update;
 board := public.whiteboard_of(b);
 if not public.work_can_edit(board.company_id) then raise exception 'whiteboardReadOnly' using errcode = '42501'; end if;
 return board;
end $$;
revoke all on function public.whiteboard_to_change(uuid) from public, anon, authenticated, service_role;

-- A board with what changed on it after `since`: everything on it for 0. The page, its live socket and a change's own
-- answer all read it here.
create function public.whiteboard_changes(b uuid, since bigint default 0) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_of(b);
begin
 return jsonb_build_object(
  'board', jsonb_build_object('id',board.id,'company',board.company_id,'title',board.title,'shared',board.shared,'grows',board.grows,'root',board.root_id,
   'seq',board.seq,'archived',board.archived_since is not null,'mine',board.made_by = auth.uid(),
   'maker',(select p.name from public.people p where p.id = board.made_by),
   'edits',board.archived_since is null and public.work_can_edit(board.company_id),
   'restores',board.archived_since is not null and public.work_can_edit(board.company_id)),
  'items', coalesce((select jsonb_agg(case when i.removed then jsonb_build_object('id',i.id,'seq',i.seq,'removed',true)
    else jsonb_build_object('id',i.id,'seq',i.seq,'kind',i.kind,'parent',i.parent_id,'rank',i.rank,'x',i.x,'y',i.y,'data',i.data) end order by i.seq, i.id)
   from public.whiteboard_items i where i.board_id = b and i.seq > coalesce(since,0) and (coalesce(since,0) > 0 or not i.removed)), '[]'::jsonb));
end $$;
revoke all on function public.whiteboard_changes(uuid,bigint) from public, anon, service_role;
grant execute on function public.whiteboard_changes(uuid,bigint) to authenticated;

-- The one place a board changes, for the page and for the tools of the Agents that come next: a list of acts, all of
-- them written under the board's next number or none.
--   {op:'put', id, kind, parent, rank, x, y, data}   a thing added, or one brought back
--   {op:'patch', id, set:{parent, rank, x, y, data}} only what it names; a null in `data` takes that word away
--   {op:'remove', ids}                               exactly the things named, never the central topic
--   {op:'board', set:{title, grows}}
-- Two people who change different things both keep their change; on one thing the last one saved stays. A thing left
-- under one that is gone (one person deleted a branch while another added to it) moves up to what is still there, so
-- nobody's words go with another's delete, and a move that would hang a branch under itself is left out.
create function public.whiteboard_apply(b uuid, acts jsonb, since bigint default 0) returns jsonb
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
    insert into public.whiteboard_items(board_id,id,company_id,kind,parent_id,rank,x,y,data,seq,changed_by)
     values (b,item,board.company_id,act ->> 'kind',hangs,coalesce((act ->> 'rank')::float8,0),(act ->> 'x')::float8,(act ->> 'y')::float8,
      jsonb_strip_nulls(coalesce(act -> 'data','{}'::jsonb)),at,me)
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
revoke all on function public.whiteboard_apply(uuid,jsonb,bigint) from public, anon, service_role;
grant execute on function public.whiteboard_apply(uuid,jsonb,bigint) to authenticated;

-- What kind each of the things named is, for who reads the board: a change of a thing's words is cleaned by its kind.
create function public.whiteboard_kinds(b uuid, ids uuid[]) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_of(b);
begin
 return coalesce((select jsonb_object_agg(i.id, i.kind) from public.whiteboard_items i where i.board_id = board.id and i.id = any(ids) and not i.removed), '{}'::jsonb);
end $$;
revoke all on function public.whiteboard_kinds(uuid,uuid[]) from public, anon, service_role;
grant execute on function public.whiteboard_kinds(uuid,uuid[]) to authenticated;

-- A new board: its maker's alone, with its central topic waiting for words.
create function public.whiteboard_make(c uuid) returns uuid
language plpgsql security definer set search_path = '' as $$
declare made public.whiteboards;
begin
 if auth.uid() is null or not public.work_can_edit(c) then raise exception 'whiteboardReadOnly' using errcode = '42501'; end if;
 insert into public.whiteboards(company_id,made_by) values (c,auth.uid()) returning * into made;
 insert into public.whiteboard_items(board_id,id,company_id,kind,seq,changed_by) values (made.id,made.root_id,c,'topic',made.seq,auth.uid());
 return made.id;
end $$;
revoke all on function public.whiteboard_make(uuid) from public, anon, service_role;
grant execute on function public.whiteboard_make(uuid) to authenticated;

-- A copy of a board the person may read, theirs alone, under the name given.
create function public.whiteboard_copy(b uuid, name text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_of(b); made uuid;
begin
 if not public.work_can_edit(board.company_id) then raise exception 'whiteboardReadOnly' using errcode = '42501'; end if;
 insert into public.whiteboards(company_id,made_by,title,grows,root_id)
  values (board.company_id,auth.uid(),nullif(left(btrim(coalesce(name,'')),200),''),board.grows,board.root_id) returning id into made;
 insert into public.whiteboard_items(board_id,id,company_id,kind,parent_id,rank,x,y,data,seq,changed_by)
  select made,i.id,i.company_id,i.kind,i.parent_id,i.rank,i.x,i.y,i.data,1,auth.uid() from public.whiteboard_items i where i.board_id = b and not i.removed;
 return made;
end $$;
revoke all on function public.whiteboard_copy(uuid,text) from public, anon, service_role;
grant execute on function public.whiteboard_copy(uuid,text) to authenticated;

-- Shared with the Company, or its maker's alone again: only the maker says.
create function public.whiteboard_share(b uuid, on_company boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_to_change(b);
begin
 if board.made_by <> auth.uid() then raise exception 'whiteboardNotYours' using errcode = '42501'; end if;
 update public.whiteboards set shared = coalesce(on_company,false), seq = board.seq + 1 where id = b;
end $$;
revoke all on function public.whiteboard_share(uuid,boolean) from public, anon, service_role;
grant execute on function public.whiteboard_share(uuid,boolean) to authenticated;

-- Put away and brought back, by whoever may change it.
create function public.whiteboard_archive(b uuid, away boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_to_change(b);
begin
 update public.whiteboards set archived_since = case when away then coalesce(archived_since,now()) end, seq = board.seq + 1 where id = b;
end $$;
revoke all on function public.whiteboard_archive(uuid,boolean) from public, anon, service_role;
grant execute on function public.whiteboard_archive(uuid,boolean) to authenticated;

-- Gone for good: an archived board alone, by its maker, or by an Administrator when it is shared.
create function public.whiteboard_delete(b uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_to_change(b);
begin
 if board.made_by <> auth.uid() and not public.is_company_owner(board.company_id) then raise exception 'whiteboardNotYours' using errcode = '42501'; end if;
 if board.archived_since is null then raise exception 'whiteboardNotArchived' using errcode = '55000'; end if;
 delete from public.whiteboards where id = b;
end $$;
revoke all on function public.whiteboard_delete(uuid) from public, anon, service_role;
grant execute on function public.whiteboard_delete(uuid) to authenticated;

-- A person opened it: what says whether boards are used again on a later day.
create function public.whiteboard_opened(b uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare board public.whiteboards := public.whiteboard_of(b);
begin
 update public.whiteboards set last_opened_at = now() where id = board.id;
end $$;
revoke all on function public.whiteboard_opened(uuid) from public, anon, service_role;
grant execute on function public.whiteboard_opened(uuid) to authenticated;

-- The person's own boards and the Company's shared ones, the last changed first, each with its name, how many things are
-- on it and what this person may do with it.
create function public.whiteboard_list(c uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'title',w.title,'topic',r.data ->> 'title','shared',w.shared,'archived',w.archived_since is not null,
   'mine',w.made_by = auth.uid(),'maker',p.name,'changed',w.changed_at,
   -- The nodes of its mind map: the central topic and what hangs under something.
   'nodes',(select count(*) from public.whiteboard_items i where i.board_id = w.id and not i.removed and (i.id = w.root_id or i.parent_id is not null)),
   'deletes',public.work_can_edit(c) and (w.made_by = auth.uid() or public.is_company_owner(c))) order by w.changed_at desc, w.id),'[]'::jsonb)
 from public.whiteboards w join public.people p on p.id = w.made_by
  left join public.whiteboard_items r on r.board_id = w.id and r.id = w.root_id
 where w.company_id = c and public.is_member(c) and (w.shared or w.made_by = auth.uid());
$$;
revoke all on function public.whiteboard_list(uuid) from public, anon, service_role;
grant execute on function public.whiteboard_list(uuid) to authenticated;
