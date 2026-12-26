-- #5241 (ADR 0095): who agreed to a Goal, a Strategy or a Decision on a whiteboard, to which words, and when it is looked at
-- again. Each press of Agree, Keep it or Stop it is one row with the words as they stood, written by the server alone: its
-- person is who is signed in and its time is the database's. What a node is now (agreed, proposed, its day passed, stopped)
-- is stored nowhere: it is worked out from its last row and its words (lib/whiteboards/agreement.mjs). About people (ADR 0039
-- home 3): who agreed, who owns it, and when. An Agent does none of it, whoever it answers.
create table public.whiteboard_marks (
 id bigint generated always as identity primary key,
 company_id uuid not null,
 board_id uuid not null,
 item_id uuid not null,
 how text not null check (how in ('agreed','kept','stopped')),
 person_id uuid not null references public.people(id),
 at timestamptz not null default clock_timestamp(),
 title text not null,
 note text not null,
 level text not null check (level in ('goal','strategy','decision')),
 why text check (char_length(why) between 1 and 500),
 owner_id uuid references public.people(id),
 look_on date,
 foreign key (board_id, item_id) references public.whiteboard_items(board_id, id) on delete cascade,
 foreign key (board_id, company_id) references public.whiteboards(id, company_id) on delete cascade,
 check ((how = 'stopped') = (look_on is null)),
 check (how = 'stopped' or why is null)
);
create index whiteboard_marks_item on public.whiteboard_marks(board_id, item_id, id desc);
comment on table public.whiteboard_marks is 'Each time a person agreed to, kept or stopped a Goal, a Strategy or a Decision on a whiteboard: who, when, the words as they were, why it was stopped, and who owns it from then on and the day it is looked at again (#5241).';
comment on column public.whiteboard_marks.owner_id is 'Who the node is asked about, a person of the Company; it gives them no right. The last row''s is the node''s.';
comment on column public.whiteboard_marks.look_on is 'The day it is looked at again, as the reader''s own calendar says it. None once it is stopped.';
alter table public.whiteboard_marks enable row level security;
revoke all on public.whiteboard_marks from public, anon, authenticated, service_role;

-- Now with who agreed to each thing, when and to which words, in the one answer an open board reads.
create or replace function public.whiteboard_changes(b uuid, since bigint DEFAULT 0) RETURNS jsonb
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare board public.whiteboards := public.whiteboard_of(b);
begin
 return jsonb_build_object(
  'board', jsonb_build_object('id',board.id,'company',board.company_id,'title',board.title,
   -- What it goes by while nobody has named it.
   'topic',(select r.data ->> 'title' from public.whiteboard_items r where r.board_id = b and r.id = board.root_id),'shared',board.shared,'grows',board.grows,'root',board.root_id,
   'seq',board.seq,'archived',board.archived_since is not null,'mine',coalesce(board.made_by = auth.uid(),false),
   'maker',coalesce((select p.name from public.people p where p.id = board.made_by),(select a.name from public.hermes_agents a where a.id = board.agent_id and public.can_see_agent(a.company_id,a.id))),
   -- The Agents that put something on it, by name, but for those the reader does not see.
   'agents',(select jsonb_object_agg(a.id,a.name) from public.hermes_agents a where a.company_id = board.company_id and public.can_see_agent(a.company_id,a.id)
    and (a.id in (select i.agent_id from public.whiteboard_items i where i.board_id = b and not i.removed) or a.id in (select d.agent_id from public.whiteboard_agent_changes d where d.board_id = b and d.deed is not null))),
   -- The last turn an Agent changed it in, while it can be taken back.
   'drew',(select jsonb_build_object('agent',d.agent_id,'turn',d.turn,'at',d.at,'archived',coalesce((d.deed ->> 'archived')::boolean,false)) from public.whiteboard_agent_changes d where d.board_id = b and d.deed is not null order by d.at desc limit 1),
   -- Who agreed, kept, stopped or owns something on it, by name, and whether they are still in the Company.
   'people',(select jsonb_object_agg(p.id,jsonb_build_object('name',p.name,'here',exists(select 1 from public.members k where k.company_id = board.company_id and k.person_id = p.id and k.removed_at is null)))
    from public.people p where p.id in (select unnest(array[m.person_id,m.owner_id]) from public.whiteboard_marks m where m.board_id = b)),
   'edits',board.archived_since is null and public.whiteboard_edits(board.company_id),
   'restores',board.archived_since is not null and public.whiteboard_edits(board.company_id)),
  'items', coalesce((select jsonb_agg(case when i.removed then jsonb_build_object('id',i.id,'seq',i.seq,'removed',true)
    else jsonb_build_object('id',i.id,'seq',i.seq,'kind',i.kind,'parent',i.parent_id,'rank',i.rank,'x',i.x,'y',i.y,'data',i.data)
     || case when i.agent_id is null then '{}'::jsonb else jsonb_build_object('agent',i.agent_id) end
     || case when said.marks is null then '{}'::jsonb else jsonb_build_object('marks',said.marks) end end order by i.seq, i.id)
   from public.whiteboard_items i left join lateral (
    -- The newest first; words the same as those of the one after it, or as the node's now, are left out (lib/whiteboards/agreement.mjs puts them back).
    select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',m.id,'how',m.how,'by',m.person_id,'at',m.at,'why',m.why,'owner',m.owner_id,'look',m.look_on,
      'title',case when m.title <> m.next_title then m.title end,'note',case when m.note <> m.next_note then m.note end,'level',case when m.level <> m.next_level then m.level end)) order by m.id desc) as marks
     from (select k.*, lag(k.title,1,coalesce(i.data ->> 'title','')) over last as next_title, lag(k.note,1,coalesce(i.data ->> 'note','')) over last as next_note,
       lag(k.level,1,coalesce(i.data ->> 'level','')) over last as next_level
      from public.whiteboard_marks k where k.board_id = b and k.item_id = i.id window last as (order by k.id desc)) m
    ) said on not i.removed
   where i.board_id = b and i.seq > coalesce(since,0) and (coalesce(since,0) > 0 or not i.removed)), '[]'::jsonb));
end $$;

-- What the three functions below ask first: a person, never an Agent; a board they may change, held until the change is written,
-- that is not archived; and a thing that is still on it.
create function public.whiteboard_to_mark(b uuid, item uuid) returns public.whiteboard_items
language plpgsql security definer set search_path = '' as $$
declare board public.whiteboards; thing public.whiteboard_items;
begin
 if public.whiteboard_agent() is not null or auth.uid() is null then raise exception 'whiteboardByPerson' using errcode = '42501'; end if;
 board := public.whiteboard_to_change(b);
 if board.archived_since is not null then raise exception 'whiteboardArchived' using errcode = '55000'; end if;
 select * into thing from public.whiteboard_items i where i.board_id = b and i.id = item and not i.removed;
 if not found then raise exception 'whiteboardNodeChanged' using errcode = '55000'; end if;
 return thing;
end $$;
revoke all on function public.whiteboard_to_mark(uuid,uuid) from public, anon, authenticated, service_role;
create function public.whiteboard_last_mark(b uuid, item uuid) returns public.whiteboard_marks
language sql stable security definer set search_path = '' as $$
 select m from public.whiteboard_marks m where m.board_id = b and m.item_id = item order by m.id desc limit 1 $$;
revoke all on function public.whiteboard_last_mark(uuid,uuid) from public, anon, authenticated, service_role;
-- Every page that has the board open hears of a mark as of any change: the thing takes the board's next number.
create function public.whiteboard_marked(b uuid, item uuid, since bigint) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare at bigint;
begin
 update public.whiteboards set seq = seq + 1, changed_at = now() where id = b returning seq into at;
 update public.whiteboard_items set seq = at where board_id = b and id = item;
 return public.whiteboard_changes(b,coalesce(since,0));
end $$;
revoke all on function public.whiteboard_marked(uuid,uuid,bigint) from public, anon, authenticated, service_role;

-- Agreed to, kept or stopped, by who asks. `saw`: the title, details and level their page showed them and the last mark it knew
-- (`mark`, null for none): when the node is not that any more nothing is kept. `today`: the day it is where they are, which the
-- day to look again is counted from. What is kept is the node's own words, not the page's.
create function public.whiteboard_mark(b uuid, item uuid, how text, saw jsonb, why text default null, today date default null, since bigint default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
 thing public.whiteboard_items := public.whiteboard_to_mark(b,item); was public.whiteboard_marks := public.whiteboard_last_mark(b,item);
 words text := thing.data ->> 'level'; utc date := (now() at time zone 'utc')::date; owns uuid := auth.uid();
begin
 if coalesce(thing.data ->> 'title','') <> coalesce(saw ->> 'title','')
  or coalesce(thing.data ->> 'note','') <> coalesce(saw ->> 'note','') or coalesce(words,'') <> coalesce(saw ->> 'level','')
  or was.id is distinct from (saw ->> 'mark')::bigint then raise exception 'whiteboardNodeChanged' using errcode = '55000'; end if;
 if words is null or words not in ('goal','strategy','decision') or how is null or how not in ('agreed','kept','stopped')
  or how = 'kept' and (was.id is null or was.how = 'stopped') or how = 'stopped' and was.how = 'stopped' then
  raise exception 'whiteboardInvalid' using errcode = '22023'; end if;
 -- Keeping it, and stopping it, leave it with who owns it while they are in the Company.
 if how <> 'agreed' then select coalesce((select k.person_id from public.members k where k.company_id = thing.company_id and k.person_id = was.owner_id and k.removed_at is null),
  case when how = 'kept' then owns end) into owns; end if;
 insert into public.whiteboard_marks(company_id,board_id,item_id,how,person_id,title,note,level,why,owner_id,look_on)
  values (thing.company_id,b,item,how,auth.uid(),coalesce(thing.data ->> 'title',''),coalesce(thing.data ->> 'note',''),words,
   case when how = 'stopped' then nullif(left(btrim(regexp_replace(coalesce(why,''),'\s+',' ','g')),500),'') end,owns,
   case when how <> 'stopped' then least(greatest(coalesce(today,utc),utc - 1),utc + 1) + case words when 'decision' then 30 else 90 end end);
 return public.whiteboard_marked(b,item,since);
end $$;
revoke all on function public.whiteboard_mark(uuid,uuid,text,jsonb,text,date,bigint) from public, anon, service_role;
grant execute on function public.whiteboard_mark(uuid,uuid,text,jsonb,text,date,bigint) to authenticated;

-- One mark taken back: the person's own, while it is the last on its node.
create function public.whiteboard_unmark(b uuid, item uuid, mark bigint, since bigint default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare thing public.whiteboard_items := public.whiteboard_to_mark(b,item); was public.whiteboard_marks := public.whiteboard_last_mark(b,item);
begin
 if was.id is distinct from mark then raise exception 'whiteboardNodeChanged' using errcode = '55000'; end if;
 if was.person_id is distinct from auth.uid() then raise exception 'whiteboardNotYours' using errcode = '42501'; end if;
 delete from public.whiteboard_marks where id = was.id;
 return public.whiteboard_marked(b,thing.id,since);
end $$;
revoke all on function public.whiteboard_unmark(uuid,uuid,bigint,bigint) from public, anon, service_role;
grant execute on function public.whiteboard_unmark(uuid,uuid,bigint,bigint) to authenticated;

-- Who owns an agreed node, or the day it is looked at again: null leaves either as it is.
create function public.whiteboard_own(b uuid, item uuid, mark bigint, owner uuid default null, look date default null, since bigint default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare thing public.whiteboard_items := public.whiteboard_to_mark(b,item); was public.whiteboard_marks := public.whiteboard_last_mark(b,item); utc date := (now() at time zone 'utc')::date;
begin
 if was.id is null or was.id is distinct from mark then raise exception 'whiteboardNodeChanged' using errcode = '55000'; end if;
 if was.how = 'stopped' or owner is null and look is null or look not between utc - 1 and utc + 3660
  or owner is not null and not exists(select 1 from public.members k where k.company_id = thing.company_id and k.person_id = owner and k.removed_at is null) then
  raise exception 'whiteboardInvalid' using errcode = '22023'; end if;
 update public.whiteboard_marks set owner_id = coalesce(owner,owner_id), look_on = coalesce(look,look_on) where id = was.id;
 return public.whiteboard_marked(b,item,since);
end $$;
revoke all on function public.whiteboard_own(uuid,uuid,bigint,uuid,date,bigint) from public, anon, service_role;
grant execute on function public.whiteboard_own(uuid,uuid,bigint,uuid,date,bigint) to authenticated;
