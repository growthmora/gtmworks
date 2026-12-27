-- #5427 (ADR 0100): a Standing permission: an Administrator lets the Routines they pick of one Agent read, or read and write, one
-- whiteboard they may read themselves. It is written by that person's own press alone; the Engine is told only whether a call may
-- run, asked at every call. About people (ADR 0039 home 3): what a person allowed, and what was done under it. Of a Routine only its id
-- and a print of what it runs are kept, so a Routine that changed is not the one that was allowed.
create table public.standing_permissions (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 agent_id uuid not null,
 kind text not null constraint standing_permissions_kind_check check (kind in ('whiteboard')),
 board_id uuid not null,
 writes boolean not null,
 words text constraint standing_permissions_words_check check (char_length(btrim(words)) between 1 and 2000),
 given_by uuid not null references public.people(id) on delete cascade,
 given_at timestamptz not null default now(),
 last_used_at timestamptz,
 unique (agent_id, board_id),
 unique (id, company_id),
 foreign key (company_id, agent_id) references public.hermes_agents(company_id, id) on delete cascade,
 foreign key (board_id, company_id) references public.whiteboards(id, company_id) on delete cascade
);
comment on table public.standing_permissions is 'What an Administrator allowed one Agent''s picked Routines to do with nobody asked again: the kind and the thing (one whiteboard is the only kind), whether it may be changed, the Administrator''s own words on when to act, who gave it and when it was last used (#5427, ADR 0100).';
create index standing_permissions_board on public.standing_permissions(board_id, company_id);
create index standing_permissions_giver on public.standing_permissions(given_by);
create index standing_permissions_company on public.standing_permissions(company_id, agent_id);
create table public.standing_permission_routines (
 permission_id uuid not null,
 company_id uuid not null,
 routine_id text not null constraint standing_permission_routines_routine_check check (routine_id ~ '^[0-9a-f]{6,64}$'),
 print text not null constraint standing_permission_routines_print_check check (print ~ '^[0-9a-f]{64}$'),
 allowed_at timestamptz not null default now(),
 primary key (permission_id, routine_id),
 foreign key (permission_id, company_id) references public.standing_permissions(id, company_id) on delete cascade
);
comment on table public.standing_permission_routines is 'Which Routines a standing permission was given to: the Engine''s id of each and a print of what it ran when it was allowed, and nothing else of it (#5427).';
-- What a Run did under a permission, while it runs: written down as one line of the Activity log when it is over, for no line of that log is ever changed.
create table public.standing_permission_runs (
 permission_id uuid not null,
 company_id uuid not null,
 run text not null constraint standing_permission_runs_run_check check (char_length(run) between 1 and 200),
 routine_id text not null,
 routine_name text not null,
 began_at timestamptz not null default now(),
 last_at timestamptz not null default now(),
 added uuid[] not null default '{}',
 edited uuid[] not null default '{}',
 moved uuid[] not null default '{}',
 joined uuid[] not null default '{}',
 told_at timestamptz,
 logged_at timestamptz,
 primary key (permission_id, run),
 foreign key (permission_id, company_id) references public.standing_permissions(id, company_id) on delete cascade
);
comment on table public.standing_permission_runs is 'The Runs that used a standing permission lately: which nodes each added, edited, moved and joined, whether its giver was told, and whether its line is in the Activity log; gone two days after (#5427).';
alter table public.standing_permissions enable row level security;
alter table public.standing_permission_routines enable row level security;
alter table public.standing_permission_runs enable row level security;
revoke all on table public.standing_permissions, public.standing_permission_routines, public.standing_permission_runs from public, anon, authenticated, service_role;

-- An alert may be one Administrator's own (`person_id`): that a Routine used what they allowed, or changed since they allowed it.
alter table public.company_alerts drop constraint company_alerts_kind_check, drop constraint company_alerts_reason_check, drop constraint company_alerts_handled_check,
 add column person_id uuid references public.people(id) on delete cascade,
 add constraint company_alerts_kind_check check (kind in ('ai_account','app','routine','request','permission_used','permission_changed')),
 add constraint company_alerts_reason_check check (reason in ('quota','signed_out','key_refused','disconnected','failed','used','changed')),
 add constraint company_alerts_person_check check ((kind in ('permission_used','permission_changed')) = (person_id is not null)),
 add constraint company_alerts_handled_check check (handled_at is null and handled_by is null or kind in ('request','permission_used') and handled_at is not null and ended_at is not null);
create index company_alerts_person on public.company_alerts(person_id) where person_id is not null;
comment on column public.company_alerts.person_id is 'The one Administrator it is for; none for one every Administrator is told (#5427).';
create or replace function public.administrator_alerts(c uuid) RETURNS TABLE(id uuid, kind text, subject text, reason text, names text[], raised_at timestamp with time zone, read boolean)
    LANGUAGE plpgsql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if not public.is_company_owner(c) then raise exception 'alertsNotAllowed' using errcode='42501'; end if;
 return query select a.id,a.kind,a.subject,a.reason,a.names,a.raised_at,
   exists(select 1 from public.company_alert_reads r where r.alert_id=a.id and r.person_id=auth.uid())
  from public.company_alerts a where a.company_id=c and a.ended_at is null and (a.person_id is null or a.person_id=auth.uid()) order by a.raised_at desc,a.id;
end $$;
create or replace function public.mark_administrator_alerts(c uuid, alert uuid, is_read boolean) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if not public.is_company_owner(c) then raise exception 'alertsNotAllowed' using errcode='42501'; end if;
 if is_read then
  insert into public.company_alert_reads(company_id,alert_id,person_id) select a.company_id,a.id,auth.uid() from public.company_alerts a
   where a.company_id=c and a.ended_at is null and (a.person_id is null or a.person_id=auth.uid()) and (alert is null or a.id=alert) on conflict do nothing;
 else
  delete from public.company_alert_reads r using public.company_alerts a
   where r.alert_id=a.id and r.person_id=auth.uid() and a.company_id=c and a.ended_at is null and (a.person_id is null or a.person_id=auth.uid()) and (alert is null or a.id=alert);
 end if;
end $$;
create or replace function public.handle_administrator_alert(c uuid, alert uuid) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
begin
 if not public.is_company_owner(c) then raise exception 'alertsNotAllowed' using errcode='42501'; end if;
 update public.company_alerts a set ended_at=now(),handled_at=now(),handled_by=auth.uid()
  where a.company_id=c and a.id=alert and a.kind in ('request','permission_used') and a.ended_at is null and (a.person_id is null or a.person_id=auth.uid());
end $$;
create or replace function public.company_alerts_work() RETURNS TABLE(company_id uuid, ai_on boolean, agents jsonb, accounts jsonb, alerts jsonb, accounts_told jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select c.id,c.ai_enabled,
  coalesce((select jsonb_agg(jsonb_build_object('id',a.id,'name',a.name,'profile',a.profile) order by a.is_default desc,a.name,a.id)
   from public.hermes_agents a join public.company_profiles p on p.company_id=a.company_id
   where a.company_id=c.id and (a.profile=p.profile or a.profile=public.agent_engine_profile(a.id))),'[]'::jsonb),
  coalesce((select jsonb_agg(jsonb_build_object('provider',o.provider,'account',o.account,'enabled',o.enabled,'name',o.name) order by o.provider,o.account)
   from public.provider_order o where o.company_id=c.id),'[]'::jsonb),
  coalesce((select jsonb_agg(jsonb_build_object('kind',l.kind,'subject',l.subject,'reason',l.reason,'names',l.names) order by l.raised_at,l.id)
   from public.company_alerts l where l.company_id=c.id and l.ended_at is null and l.person_id is null),'[]'::jsonb),
  coalesce((select jsonb_object_agg(told.subject,told.ended_at) from (select l.subject,max(l.ended_at) as ended_at
   from public.company_alerts l where l.company_id=c.id and l.kind='ai_account' and l.ended_at is not null group by l.subject) told),'{}'::jsonb)
 from public.companies c where c.engine_id is not null order by c.id;
$$;
create or replace function public.company_alerts_to_send() RETURNS TABLE(id uuid, company_id uuid, slug text, company text, kind text, subject text, reason text, names text[], raised_at timestamp with time zone, browsers jsonb)
    LANGUAGE sql STABLE SECURITY DEFINER
    SET search_path TO ''
    AS $$
 select a.id,a.company_id,c.slug,c.name,a.kind,a.subject,a.reason,a.names,a.raised_at,
  coalesce((select jsonb_agg(jsonb_build_object('person',s.person_id,'endpoint',s.endpoint,'p256dh',s.p256dh,'auth',s.auth,
     'made',(extract(epoch from s.made_at)*1000000)::bigint::text) order by s.person_id,s.endpoint)
   from public.push_subscriptions s join public.members m on m.company_id=s.company_id and m.person_id=s.person_id
   where s.company_id=a.company_id and m.removed_at is null and m.role='owner' and (a.person_id is null or a.person_id=s.person_id)),'[]'::jsonb)
 from public.company_alerts a join public.companies c on c.id=a.company_id
 where a.ended_at is null and a.sent_at is null order by a.raised_at,a.id;
$$;

-- Whether a permission stands: its giver is an Administrator still, and may still read the board.
create function public.standing_permission_holds(p public.standing_permissions) returns boolean
language sql stable security definer set search_path = '' as $$
 select exists(select 1 from public.members m where m.company_id = p.company_id and m.person_id = p.given_by and m.removed_at is null and m.role = 'owner')
  and exists(select 1 from public.whiteboards w where w.id = p.board_id and w.company_id = p.company_id and (w.shared or w.made_by = p.given_by)) $$;
revoke all on function public.standing_permission_holds(public.standing_permissions) from public, anon, authenticated, service_role;
-- What a Routine is called in an alert and in the Activity log, as its Engine says it now.
create function public.routine_name(who jsonb) returns text
language sql immutable set search_path = '' as $$
 select coalesce(nullif(btrim(left(regexp_replace(coalesce(who ->> 'name',''),'[[:cntrl:]]',' ','g'),200)),''),who ->> 'routine') $$;
revoke all on function public.routine_name(jsonb) from public, anon, authenticated, service_role;
-- The alert of a permission; its subject names the Agent, then the board or the Routine it opens.
create function public.standing_permission_alert(p public.standing_permissions, what text, about text, routine_name text) returns void
language plpgsql security definer set search_path = '' as $$
declare of text := p.agent_id || '/' || about || '/' || p.id;
begin
 -- The Run after it takes the place of the one before; a change is told once, until it is allowed again.
 if what = 'permission_used' then update public.company_alerts a set ended_at = now() where a.company_id = p.company_id and a.kind = what and a.subject = of and a.ended_at is null; end if;
 insert into public.company_alerts(company_id,kind,subject,reason,names,person_id)
  values (p.company_id,what,of,split_part(what,'_',2),array[(select a.name from public.hermes_agents a where a.id = p.agent_id),routine_name],p.given_by)
  on conflict (company_id,kind,subject) where ended_at is null do nothing;
end $$;
revoke all on function public.standing_permission_alert(public.standing_permissions,text,text,text) from public, anon, authenticated, service_role;
-- Why this Routine may not use its permission now, null when it may: the Engine could not say what it runs, or it is not what was
-- allowed, in what this Run began with (`print`) or as it is in this moment (`now`). The giver is told once that it changed.
create function public.standing_permission_refuses(p public.standing_permissions, who jsonb) returns text
language plpgsql security definer set search_path = '' as $$
declare allowed text; of text := p.agent_id || '/' || (who ->> 'routine') || '/' || p.id;
begin
 if who ->> 'print' is null or who ->> 'now' is null then return 'whiteboardRoutineUnread'; end if;
 select r.print into allowed from public.standing_permission_routines r where r.permission_id = p.id and r.routine_id = who ->> 'routine';
 if allowed is distinct from who ->> 'print' or allowed is distinct from who ->> 'now' then
  perform public.standing_permission_alert(p,'permission_changed',who ->> 'routine',public.routine_name(who));
  return 'whiteboardRoutineChanged';
 end if;
 -- Put back as it was, it is the one that was allowed.
 update public.company_alerts a set ended_at = now() where a.company_id = p.company_id and a.kind = 'permission_changed' and a.subject = of and a.ended_at is null;
 return null;
end $$;
revoke all on function public.standing_permission_refuses(public.standing_permissions,jsonb) from public, anon, authenticated, service_role;
-- What one change did, added to its Run's; the giver is told of the Run's first.
create function public.standing_permission_did(p public.standing_permissions, of_run text, did jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare n public.standing_permission_runs;
begin
 select * into n from public.standing_permission_runs r where r.permission_id = p.id and r.run = of_run for update;
 if n.told_at is null then perform public.standing_permission_alert(p,'permission_used',p.board_id::text,n.routine_name); end if;
 update public.standing_permission_runs r set told_at = coalesce(r.told_at,now()),
  added = array(select unnest(r.added) union select value::uuid from jsonb_array_elements_text(coalesce(did -> 'added','[]'::jsonb))),
  edited = array(select unnest(r.edited) union select value::uuid from jsonb_array_elements_text(coalesce(did -> 'edited','[]'::jsonb))),
  moved = array(select unnest(r.moved) union select value::uuid from jsonb_array_elements_text(coalesce(did -> 'moved','[]'::jsonb))),
  joined = array(select unnest(r.joined) union select value::uuid from jsonb_array_elements_text(coalesce(did -> 'joined','[]'::jsonb)))
  where r.permission_id = p.id and r.run = of_run;
end $$;
revoke all on function public.standing_permission_did(public.standing_permissions,text,jsonb) from public, anon, authenticated, service_role;

-- One line of the Activity log about a permission, by the Agent or by who pressed; never a word of the board, nor its name.
create function public.log_standing_permission(p public.standing_permissions, act text, more jsonb) returns void
language sql security definer set search_path = '' as $$
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,agent_id,action,details,source,source_id,created_at)
  select p.company_id,coalesce(auth.uid(),p.agent_id),case when auth.uid() is null then 'agent' else 'person' end,
   case when auth.uid() is null then (select name from public.hermes_agents where id = p.agent_id) else (select name from public.people where id = auth.uid()) end,
   'agent',p.agent_id,act,jsonb_strip_nulls(jsonb_build_object('agent_name',(select name from public.hermes_agents where id = p.agent_id),
    'standing',jsonb_build_object('id',p.id,'kind',p.kind,'writes',p.writes,'given_by',(select name from public.people where id = p.given_by))) || more),
   'hermes_agent_audit',nextval('public.agent_log_ids'),now()
  from public.companies c where c.id = p.company_id $$;
revoke all on function public.log_standing_permission(public.standing_permissions,text,jsonb) from public, anon, authenticated, service_role;
-- The one line of a Run that is over.
create function public.standing_permission_line(n public.standing_permission_runs, p public.standing_permissions default null) returns void
language plpgsql security definer set search_path = '' as $$
declare reader text := current_setting('request.jwt.claim.sub',true); claims text := current_setting('request.jwt.claims',true);
begin
 update public.standing_permission_runs r set logged_at = now() where r.permission_id = n.permission_id and r.run = n.run and r.logged_at is null returning * into n;
 if not found then return; end if;
 if p.id is null then select * into p from public.standing_permissions s where s.id = n.permission_id; end if;
 -- The Agent did it, whoever's press ends the Run's permission.
 perform set_config('request.jwt.claim.sub','',true), set_config('request.jwt.claims','',true);
 perform public.log_standing_permission(p,'agent_permission_used',jsonb_build_object('routine',n.routine_name,'routine_id',n.routine_id,
  'did',jsonb_build_object('added',cardinality(n.added),'edited',cardinality(n.edited),'moved',cardinality(n.moved),'joined',cardinality(n.joined))));
 perform set_config('request.jwt.claim.sub',coalesce(reader,''),true), set_config('request.jwt.claims',coalesce(claims,''),true);
end $$;
revoke all on function public.standing_permission_line(public.standing_permission_runs,public.standing_permissions) from public, anon, authenticated, service_role;
-- The Runs whose end was never told, a day after their last call (gtmworks-plugin/askers.py lets a Turn go then too), asked by the worker.
create function public.standing_permission_lines() returns void
language plpgsql security definer set search_path = '' as $$
begin
 perform public.standing_permission_line(n) from public.standing_permission_runs n where n.logged_at is null and n.last_at < now() - interval '1 day';
 delete from public.standing_permission_runs n where n.logged_at < now() - interval '2 days';
end $$;
revoke all on function public.standing_permission_lines() from public, anon, authenticated;
grant execute on function public.standing_permission_lines() to service_role;

-- However a permission ends, what was done under it is written down and its alerts end with it.
create function public.standing_permission_ends() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 if exists(select 1 from public.companies c where c.id = old.company_id) then
  perform public.standing_permission_line(n,old) from public.standing_permission_runs n where n.permission_id = old.id and n.logged_at is null;
  update public.company_alerts a set ended_at = now() where a.company_id = old.company_id and a.person_id is not null and a.ended_at is null and split_part(a.subject,'/',3) = old.id::text;
 end if;
 return old;
end $$;
revoke all on function public.standing_permission_ends() from public, anon, authenticated, service_role;
create trigger standing_permission_ends before delete on public.standing_permissions for each row execute function public.standing_permission_ends();
create function public.member_ends_permissions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 -- Their name or anything else of theirs changed, and they are an Administrator still.
 if tg_op = 'UPDATE' and new.role = 'owner' and new.removed_at is null then return null; end if;
 delete from public.standing_permissions p where p.company_id = old.company_id and p.given_by = old.person_id;
 return null;
end $$;
revoke all on function public.member_ends_permissions() from public, anon, authenticated, service_role;
create trigger member_ends_permissions after update or delete on public.members for each row execute function public.member_ends_permissions();
-- A board its maker took from the giver's sight is not one they may lend: sharing it again brings nothing back.
create function public.board_ends_permissions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 delete from public.standing_permissions p where p.board_id = new.id and p.given_by is distinct from new.made_by;
 return null;
end $$;
revoke all on function public.board_ends_permissions() from public, anon, authenticated, service_role;
create trigger board_ends_permissions after update of shared on public.whiteboards for each row when (old.shared and not new.shared) execute function public.board_ends_permissions();
-- Before the Agent goes, so that what it did is written down with its name.
create function public.agent_ends_permissions() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
 delete from public.standing_permissions p where p.agent_id = old.id;
 return old;
end $$;
revoke all on function public.agent_ends_permissions() from public, anon, authenticated, service_role;
create trigger agent_ends_permissions before delete on public.hermes_agents for each row execute function public.agent_ends_permissions();

-- What the page's own functions ask first: a signed-in Administrator, in gtmworks itself. No Agent, no Company key, and no Outside
-- assistant, whose session carries the client it was given to.
create function public.check_permission_giver(c uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
 perform 1 from public.members m where m.company_id = c and m.person_id = auth.uid() and m.removed_at is null and m.role = 'owner' for share;
 if not found or public.whiteboard_agent() is not null or coalesce(nullif(current_setting('request.jwt.claims',true),'')::jsonb ->> 'client_id','') <> '' then
  raise exception 'permissionNotAllowed' using errcode = '42501'; end if;
end $$;
revoke all on function public.check_permission_giver(uuid) from public, anon, authenticated, service_role;
create function public.give_whiteboard_permission(c uuid, agent uuid, board uuid, writes boolean, words text, routines jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare made public.standing_permissions;
begin
 perform public.check_permission_giver(c);
 -- One with a profile of its own: on a shared one, its Routines would be another Agent's too.
 if not exists(select 1 from public.company_app_agents(c) a where a.agent = give_whiteboard_permission.agent and a.own) then raise exception 'permissionNoAgent' using errcode = 'P0002'; end if;
 perform 1 from public.whiteboards w where w.id = board and w.company_id = c and w.archived_since is null and public.whiteboard_reads(w) for key share;
 if not found then raise exception 'permissionNoBoard' using errcode = 'P0002'; end if;
 if writes is null or routines is null or jsonb_typeof(routines) <> 'array' or jsonb_array_length(routines) not between 1 and 50 then raise exception 'permissionInvalid' using errcode = '22023'; end if;
 insert into public.standing_permissions(company_id,agent_id,kind,board_id,writes,words,given_by) values (c,agent,'whiteboard',board,writes,nullif(btrim(words),''),auth.uid())
  on conflict (agent_id,board_id) do nothing returning * into made;
 if made.id is null then raise exception 'permissionThere' using errcode = '55000'; end if;
 insert into public.standing_permission_routines(permission_id,company_id,routine_id,print) select made.id,c,r ->> 'id',r ->> 'print' from jsonb_array_elements(routines) r;
 perform public.log_standing_permission(made,'agent_permission_given',jsonb_build_object('routines',jsonb_array_length(routines)));
 return made.id;
end $$;
revoke all on function public.give_whiteboard_permission(uuid,uuid,uuid,boolean,text,jsonb) from public, anon, service_role;
grant execute on function public.give_whiteboard_permission(uuid,uuid,uuid,boolean,text,jsonb) to authenticated;
-- A Routine that changed, allowed again as it is now, by who gave the permission: it is their right it acts by.
create function public.allow_routine_again(c uuid, permission uuid, routine text, print text) returns void
language plpgsql security definer set search_path = '' as $$
declare p public.standing_permissions;
begin
 perform public.check_permission_giver(c);
 select * into p from public.standing_permissions s where s.company_id = c and s.id = permission for update;
 if not found then raise exception 'permissionGone' using errcode = 'P0002'; end if;
 if p.given_by <> auth.uid() then raise exception 'permissionNotAllowed' using errcode = '42501'; end if;
 update public.standing_permission_routines r set print = allow_routine_again.print, allowed_at = now() where r.permission_id = p.id and r.routine_id = routine;
 if not found then raise exception 'permissionGone' using errcode = 'P0002'; end if;
 update public.company_alerts a set ended_at = now() where a.company_id = c and a.kind = 'permission_changed' and a.subject = p.agent_id || '/' || routine || '/' || p.id and a.ended_at is null;
 perform public.log_standing_permission(p,'agent_permission_again',jsonb_build_object('routine_id',routine));
end $$;
revoke all on function public.allow_routine_again(uuid,uuid,text,text) from public, anon, service_role;
grant execute on function public.allow_routine_again(uuid,uuid,text,text) to authenticated;
-- Taken back by any Administrator; answers whether there was one.
create function public.take_back_permission(c uuid, permission uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare p public.standing_permissions;
begin
 perform public.check_permission_giver(c);
 delete from public.standing_permissions s where s.company_id = c and s.id = permission returning * into p;
 if not found then return false; end if;
 perform public.log_standing_permission(p,'agent_permission_taken_back','{}');
 return true;
end $$;
revoke all on function public.take_back_permission(uuid,uuid) from public, anon, service_role;
grant execute on function public.take_back_permission(uuid,uuid) to authenticated;

-- An Agent's permissions, for who sees the Agent. The board's name is told to who may read the board, and the words to who gave them and to
-- the Administrators who may.
create function public.agent_whiteboard_permissions(c uuid, agent uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
 if not public.can_see_agent(c,agent) then raise exception 'permissionNotAllowed' using errcode = '42501'; end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'writes',p.writes,'given_by',(select name from public.people where id = p.given_by),'given_at',p.given_at,'last_used_at',p.last_used_at,
   'mine',p.given_by = auth.uid(),'shared',w.shared,'board',case when public.whiteboard_reads(w) then w.id end,
   'title',case when public.whiteboard_reads(w) then coalesce(w.title,(select i.data ->> 'title' from public.whiteboard_items i where i.board_id = w.id and i.id = w.root_id),'') end,
   'words',case when p.given_by = auth.uid() or public.is_company_owner(c) and public.whiteboard_reads(w) then p.words end,
   'routines',(select jsonb_agg(jsonb_build_object('id',r.routine_id,'print',r.print) order by r.routine_id) from public.standing_permission_routines r where r.permission_id = p.id)) order by p.given_at,p.id)
  from public.standing_permissions p join public.whiteboards w on w.id = p.board_id where p.company_id = c and p.agent_id = agent_whiteboard_permissions.agent),'[]'::jsonb);
end $$;
revoke all on function public.agent_whiteboard_permissions(uuid,uuid) from public, anon, service_role;
grant execute on function public.agent_whiteboard_permissions(uuid,uuid) to authenticated;
-- What an Administrator chooses from: the boards they may give, and the Members who read what this Agent's Routines did.
create function public.permission_choices(c uuid, agent uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
 if not public.is_company_owner(c) then raise exception 'permissionNotAllowed' using errcode = '42501'; end if;
 return jsonb_build_object(
  'boards',coalesce((select jsonb_agg(jsonb_build_object('id',l -> 'id','title',coalesce(l ->> 'title',l ->> 'topic',''),'shared',l -> 'shared') order by place)
   from jsonb_array_elements(public.whiteboard_list(c)) with ordinality as listed(l,place) where not (l ->> 'archived')::boolean
    and not exists(select 1 from public.standing_permissions p where p.agent_id = permission_choices.agent and p.board_id = (l ->> 'id')::uuid)),'[]'::jsonb),
  'readers',coalesce((select jsonb_agg(p.name order by m.person_id <> auth.uid(),p.name) from public.members m join public.people p on p.id = m.person_id
   where m.company_id = c and m.removed_at is null and public.agent_visible_to(c,m.person_id,permission_choices.agent)),'[]'::jsonb));
end $$;
revoke all on function public.permission_choices(uuid,uuid) from public, anon, service_role;
grant execute on function public.permission_choices(uuid,uuid) to authenticated;

-- An Agent's whiteboard tools, now also by what an Administrator allowed the Routine whose Run asks.
create or replace function public.whiteboard_for_agent(who jsonb, call text, args jsonb) RETURNS jsonb
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare
 c uuid := (who ->> 'company')::uuid; agent uuid; person uuid := (who ->> 'person')::uuid; answer jsonb; b uuid := (args ->> 'b')::uuid; chat public.conversations;
 was jsonb; head jsonb; board public.whiteboards; things jsonb;
 routine text := who ->> 'routine'; of_run text := who -> 'sessions' ->> 0; allowed public.standing_permissions; stands text; turn_of text := args ->> 'turn'; one jsonb; closed int := 0;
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
 -- A Routine's own Run (#5427, ADR 0100): what an Administrator allowed that Routine on the one board asked about, looked up in this
 -- very call. The board first and then the permission, as deleting a board takes them, so neither waits for the other.
 if routine is not null and person is null and call not in ('whiteboard_list','whiteboard_make','whiteboard_permissions','whiteboard_run_ended') then
  if call in ('whiteboard_apply','whiteboard_archive') then perform 1 from public.whiteboards w where w.id = b for update; end if;
  select p.* into allowed from public.standing_permissions p join public.standing_permission_routines r on r.permission_id = p.id and r.routine_id = routine
   where p.company_id = c and p.agent_id = agent and p.board_id = coalesce(b,(who ->> 'board')::uuid) and public.standing_permission_holds(p) for update of p;
  if allowed.id is not null then
   stands := public.standing_permission_refuses(allowed,who);
   -- Answered and not raised, for that the Administrator was told of it is written in this step too.
   if stands is not null then return jsonb_build_object('refused',stands); end if;
   if call = 'whiteboard_archive' then raise exception 'whiteboardPermissionActs' using errcode = '42501'; end if;
   if call = 'whiteboard_apply' then
    if not allowed.writes then raise exception 'whiteboardPermissionReads' using errcode = '42501'; end if;
    -- Its first branch settles which way a board grows; its name is a person's.
    if exists(select 1 from jsonb_array_elements(args -> 'acts') a where a ->> 'op' = 'remove' or a ->> 'op' = 'board' and a -> 'set' ? 'title') then
     raise exception 'whiteboardPermissionActs' using errcode = '42501'; end if;
   end if;
   -- By the giver's right on this board, and the Run and its sub-agents are one turn there, which one press takes back.
   person := allowed.given_by; turn_of := of_run;
   if call in ('whiteboard_changes','whiteboard_apply') then
    update public.standing_permissions set last_used_at = now() where id = allowed.id;
    insert into public.standing_permission_runs(permission_id,company_id,run,routine_id,routine_name) values (allowed.id,c,of_run,routine,public.routine_name(who))
     on conflict (permission_id,run) do update set last_at = now();
   end if;
  end if;
 end if;
 perform set_config('request.jwt.claim.sub',coalesce(person::text,''),true),
  set_config('gtmworks.whiteboard_agent',agent::text,true), set_config('gtmworks.whiteboard_company',c::text,true);
 case call
 when 'whiteboard_list', 'whiteboard_permissions' then
  answer := case call when 'whiteboard_list' then public.whiteboard_list(c) else '[]'::jsonb end;
  -- And the boards this Routine was allowed, as their givers see them; none of a giver's other boards.
  if routine is not null and person is null then
   for allowed in select p.* from public.standing_permissions p join public.standing_permission_routines r on r.permission_id = p.id and r.routine_id = routine
     where p.company_id = c and p.agent_id = agent and public.standing_permission_holds(p) order by p.given_at, p.id loop
    if public.standing_permission_refuses(allowed,who) is not null then closed := closed + 1; continue; end if;
    perform set_config('request.jwt.claim.sub',allowed.given_by::text,true);
    select l || jsonb_build_object('mine',false,'permission',jsonb_strip_nulls(jsonb_build_object('writes',allowed.writes,'words',allowed.words))) into one
     from jsonb_array_elements(public.whiteboard_list(c)) l where l ->> 'id' = allowed.board_id::text;
    select coalesce(jsonb_agg(l),'[]'::jsonb) || coalesce(one,'[]'::jsonb) into answer from jsonb_array_elements(answer) l where l ->> 'id' <> allowed.board_id::text;
   end loop;
  end if;
  if call = 'whiteboard_permissions' then answer := jsonb_build_object('boards',answer,'closed',closed); end if;
 when 'whiteboard_run_ended' then
  perform public.standing_permission_line(n) from public.standing_permission_runs n join public.standing_permissions p on p.id = n.permission_id
   where p.company_id = c and p.agent_id = agent and n.run = of_run and n.routine_id = routine and n.logged_at is null;
 -- Who the person is, and what the database answers for them where the work a node is joined to is read (lib/whiteboards/works.mjs).
 when 'whiteboard_who' then select jsonb_build_object('agent',agent,'person',person,'slug',k.slug)
   || case when allowed.id is null then '{}'::jsonb else jsonb_build_object('permission',jsonb_build_object('writes',allowed.writes)) end into answer from public.companies k where k.id = c;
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
   update public.whiteboard_agent_changes d set deed = null where d.board_id = b and d.turn <> turn_of and d.deed is not null;
   insert into public.whiteboard_agent_changes(company_id,key,board_id,agent_id,turn,deed) values (c,args ->> 'key',b,agent,turn_of,'{"things":[],"board":null,"archived":true}');
  end if;
 when 'whiteboard_make' then
  perform pg_advisory_xact_lock(hashtextextended(c::text || (args ->> 'key'),5051));
  select d.board_id into b from public.whiteboard_agent_changes d where d.company_id = c and d.key = args ->> 'key';
  if b is null then
   b := public.whiteboard_make(c);
   insert into public.whiteboard_agent_changes(company_id,key,board_id,agent_id,turn) values (c,args ->> 'key',b,agent,turn_of);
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
   update public.whiteboard_agent_changes d set deed = null where d.board_id = b and d.turn <> turn_of and d.deed is not null;
   delete from public.whiteboard_agent_changes d where d.board_id = b and d.deed is null and d.at < now() - interval '2 days';
   insert into public.whiteboard_agent_changes(company_id,key,board_id,agent_id,turn,deed)
    values (c,args ->> 'key',b,agent,turn_of,jsonb_build_object('things',coalesce(things,'[]'::jsonb),'board',head));
   if allowed.id is not null then perform public.standing_permission_did(allowed,of_run,args -> 'did'); end if;
   answer := public.whiteboard_changes(b,coalesce((args ->> 'since')::bigint,0));
  end if;
 else raise exception 'whiteboardInvalid' using errcode = '22023';
 end case;
 -- What the page would let the giver do is not what the Routine was allowed.
 if allowed.id is not null and call in ('whiteboard_changes','whiteboard_apply') then
  answer := jsonb_set(answer,'{board}',(answer -> 'board') || jsonb_build_object('mine',false,'restores',false) || case when allowed.writes then '{}'::jsonb else '{"edits":false}'::jsonb end); end if;
 perform set_config('request.jwt.claim.sub',coalesce(reader,''),true), set_config('gtmworks.whiteboard_agent','',true), set_config('gtmworks.whiteboard_company','',true);
 return answer;
end $$;
