-- #5240: an Agent's change is made on the board as it was read, or refused so it is worked out again, and nothing a person wrote
-- meanwhile is written over; #5246: a board says the words of its central topic beside its name.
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
   'edits',board.archived_since is null and public.whiteboard_edits(board.company_id),
   'restores',board.archived_since is not null and public.whiteboard_edits(board.company_id)),
  'items', coalesce((select jsonb_agg(case when i.removed then jsonb_build_object('id',i.id,'seq',i.seq,'removed',true)
    else jsonb_build_object('id',i.id,'seq',i.seq,'kind',i.kind,'parent',i.parent_id,'rank',i.rank,'x',i.x,'y',i.y,'data',i.data)
     || case when i.agent_id is null then '{}'::jsonb else jsonb_build_object('agent',i.agent_id) end end order by i.seq, i.id)
   from public.whiteboard_items i where i.board_id = b and i.seq > coalesce(since,0) and (coalesce(since,0) > 0 or not i.removed)), '[]'::jsonb));
end $$;

create or replace function public.whiteboard_for_agent(who jsonb, call text, args jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
   -- The words of a node are worked out from what the Agent was told: on a board that changed since it was read they are worked out again.
   if (args ->> 'read')::bigint <> board.seq then raise exception 'whiteboardMoved' using errcode = '55000'; end if;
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
