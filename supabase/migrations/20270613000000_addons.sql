-- #1367 (spec #1365, ADR 0045 item 3): Add-ons. An Administrator installs, removes and updates an Add-on of gtmworks's
-- official catalogue (lib/addons.mjs) from the Add-ons page of their Company's settings. The web app never controls
-- Docker (ADR 0020): a press only records a request, and the updater on the host (`gtmworks updater`, scripts/get.sh)
-- pulls or builds the Add-on's image, starts its container and writes the outcome back here, as postgres, as it does for
-- Update now. Which Companies have an Add-on on is about people (who turned it on, who sees it), so it is gtmworks's own.
--
-- An Add-on's data is a schema of its own in this database, reached by its own role (ADR 0045 item 2): the role and the
-- schema are made here, the Add-on's tables by its own migrations when its container starts (addons/plan-board). So a
-- backup holds them and a restore puts them back with everything else.

-- The Plan board Add-on's own role and schema (ADR 0045 item 2). The role logs in only once the installer gives it the
-- password the install generated for it (PLAN_BOARD_DATABASE_PASSWORD, scripts/install.sh); it makes and owns its tables
-- in its schema and reaches nothing of gtmworks's but the Companies its rows belong to and the erasures asked of it.
do $$ begin
 if not exists(select 1 from pg_roles where rolname='plan_board') then create role plan_board nologin; end if;
end $$;
create schema if not exists plan_board;
revoke all on schema plan_board from public;
grant usage, create on schema plan_board to plan_board;
grant usage on schema public to plan_board;
grant references (id) on public.companies to plan_board;

-- The install's copy of each Add-on: its version running on the server (null before the first install), and the last
-- request an Administrator made and how the updater ended it. Only the updater writes the outcome; the app's roles reach
-- this row through the functions below alone.
create table public.install_addons (
 addon text primary key check (addon in ('plan-board')),
 version text check (version ~ '^[0-9]+\.[0-9]+\.[0-9]+$'),
 -- requested: waiting for the updater; working: the updater is on it; done: installed or updated (version is the one
 -- running); current: an update found nothing newer on the Add-on's channel; failed: the updater could not finish.
 state text not null default 'idle' check (state in ('idle','requested','working','done','current','failed')),
 requested_by uuid references public.people(id) on delete set null,
 changed_at timestamptz not null default now()
);
alter table public.install_addons enable row level security;
revoke all on public.install_addons from public, anon, authenticated, service_role;
comment on table public.install_addons is 'Each Add-on of the official catalogue on this install: its version running and the updater''s last outcome (#1367, ADR 0045).';

-- Whether an Add-on is on for a Company, and who last turned it on or off. A row turned off keeps the Company's data.
create table public.company_addons (
 company_id uuid not null references public.companies(id) on delete cascade,
 addon text not null check (addon in ('plan-board')),
 turned_on boolean not null,
 changed_by uuid references public.people(id) on delete set null,
 changed_at timestamptz not null default now(),
 primary key (company_id, addon)
);
alter table public.company_addons enable row level security;
revoke all on public.company_addons from public, anon, authenticated, service_role;
comment on table public.company_addons is 'Whether an Add-on is on for a Company, and who turned it on or off (#1367, ADR 0045).';

-- A Company's data of an Add-on an Administrator asked to delete (#1367). gtmworks never runs an Add-on's code (ADR 0045):
-- it records the request here, and the Add-on, as its own role, deletes the Company's rows made before it and marks it
-- erased with how many boards went. Its role reads and marks its own Add-on's requests alone.
create table public.addon_erasures (
 id bigint generated always as identity primary key,
 company_id uuid not null references public.companies(id) on delete cascade,
 addon text not null check (addon in ('plan-board')),
 requested_by uuid references public.people(id) on delete set null,
 requested_at timestamptz not null default now(),
 erased_at timestamptz,
 boards integer check (boards >= 0)
);
-- One waiting request per Company and Add-on: a confirmation while one waits widens it (public.delete_addon_data).
create unique index addon_erasures_waiting on public.addon_erasures(addon, company_id) where erased_at is null;
alter table public.addon_erasures enable row level security;
revoke all on public.addon_erasures from public, anon, authenticated, service_role;
grant select, update (erased_at, boards) on public.addon_erasures to plan_board;
create policy addon_erasures_plan_board on public.addon_erasures for all to plan_board using (addon='plan-board') with check (addon='plan-board');
comment on table public.addon_erasures is 'A Company''s data of an Add-on an Administrator asked to delete, which the Add-on erases as its own role (#1367, ADR 0045).';

-- Installs, removals and data deletions in the Activity log. They leave no row of their own to number them.
create sequence public.addon_log_ids;
revoke all on sequence public.addon_log_ids from public, anon, authenticated, service_role;
alter table public.company_log drop constraint company_log_source_check;
alter table public.company_log add constraint company_log_source_check check (source in ('work_activity','work_comments','member_audit','hermes_agent_audit','company_audit','note_runs','reply_cards','member_invitations','reply_card_answers','channel_permissions','agent_handovers','channel_handover_replies','channel_cards','channel_replies','conversation_archives','channel_archives','engine_dashboard','company_links','conversation_deletes','company_addons'));

create function public.log_addon(c uuid, addon text, act text, extra jsonb) returns void
language sql security definer set search_path='' as $$
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select p.name from public.people p where p.id=auth.uid()),'company',act,
   jsonb_build_object('addon',addon)||coalesce(extra,'{}'::jsonb),'company_addons',nextval('public.addon_log_ids'),now());
$$;
revoke all on function public.log_addon(uuid,text,text,jsonb) from public, anon, authenticated, service_role;

-- The Add-ons on for a Company, for any active Member: what the navigation shows and what the gate lets through. An Add-on
-- is on once its Company turned it on and the updater has it running on the install.
create function public.addons_on(c uuid) returns text[] language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(a.addon order by a.addon),'{}') from public.company_addons a join public.install_addons i on i.addon=a.addon
  where a.company_id=c and a.turned_on and i.version is not null and public.is_member(c);
$$;

-- The Add-ons page's read, for an Administrator of the Company: each Add-on of the catalogue, on or off for the Company
-- (removed: it was on once, so the Company may have data of it; erasing: the Add-on has yet to delete the data asked),
-- the version on the install and the updater's last outcome. null for anyone else.
create function public.company_addons(c uuid) returns json language sql stable security definer set search_path='' as $$
 select case when public.is_company_owner(c) then
  (select json_agg(json_build_object('addon',k.addon,'on',coalesce(a.turned_on,false),'removed',a.turned_on is false,
    'erasing',exists(select 1 from public.addon_erasures e where e.company_id=c and e.addon=k.addon and e.erased_at is null),'version',i.version,
    'state',coalesce(i.state,'idle'),'changedAt',i.changed_at) order by k.addon)
   from (values ('plan-board')) k(addon)
   left join public.company_addons a on a.company_id=c and a.addon=k.addon
   left join public.install_addons i on i.addon=k.addon)
 end;
$$;

-- Install for a Company: it is turned on for it at once. On an install that already runs the Add-on that is all; on one
-- that does not, the request waits for the updater, which pulls and starts it. Returns 'on' when it is ready now, or the
-- install's state ('requested', 'working').
create function public.install_addon(c uuid, a text) returns text language plpgsql security definer set search_path='' as $$
declare installed public.install_addons; turned boolean;
begin
 if auth.uid() is null or not public.is_company_owner(c) then raise exception 'addonNotAllowed' using errcode='42501'; end if;
 if a is null or a not in ('plan-board') then raise exception 'addonUnknown' using errcode='22023'; end if;
 insert into public.install_addons(addon) values(a) on conflict do nothing;
 select * into installed from public.install_addons where addon=a for update;
 insert into public.company_addons(company_id,addon,turned_on,changed_by) values(c,a,true,auth.uid())
  on conflict (company_id,addon) do update set turned_on=true,changed_by=auth.uid(),changed_at=now() where not public.company_addons.turned_on
  returning true into turned;
 if installed.version is null and installed.state not in ('requested','working') then
  update public.install_addons set state='requested',requested_by=auth.uid(),changed_at=now() where addon=a returning * into installed;
 end if;
 if turned then perform public.log_addon(c,a,'addon_installed',jsonb_build_object('pulled',installed.version is null)); end if;
 return case when installed.version is not null then 'on' else installed.state end;
end $$;

-- Update: the updater takes the newest version of the Add-on's channel. Asked by an Administrator of a Company that has
-- it on; asking again while one waits or runs changes nothing.
create function public.update_addon(c uuid, a text) returns text language plpgsql security definer set search_path='' as $$
declare installed public.install_addons;
begin
 if auth.uid() is null or not public.is_company_owner(c) then raise exception 'addonNotAllowed' using errcode='42501'; end if;
 if a is null or a not in ('plan-board') then raise exception 'addonUnknown' using errcode='22023'; end if;
 if not exists(select 1 from public.company_addons where company_id=c and addon=a and turned_on) then raise exception 'addonNotOn' using errcode='55000'; end if;
 select * into installed from public.install_addons where addon=a for update;
 if installed.version is null then raise exception 'addonNotInstalled' using errcode='55000'; end if;
 if installed.state not in ('requested','working') then
  update public.install_addons set state='requested',requested_by=auth.uid(),changed_at=now() where addon=a returning * into installed;
 end if;
 return installed.state;
end $$;

-- Remove for a Company: turned off for it, its data kept. The container keeps running for the install.
create function public.remove_addon(c uuid, a text) returns boolean language plpgsql security definer set search_path='' as $$
declare turned boolean;
begin
 if auth.uid() is null or not public.is_company_owner(c) then raise exception 'addonNotAllowed' using errcode='42501'; end if;
 if a is null or a not in ('plan-board') then raise exception 'addonUnknown' using errcode='22023'; end if;
 update public.company_addons set turned_on=false,changed_by=auth.uid(),changed_at=now() where company_id=c and addon=a and turned_on returning true into turned;
 if turned then perform public.log_addon(c,a,'addon_removed',null); end if;
 return coalesce(turned,false);
end $$;

-- Deleting the Company's data of a removed Add-on: its own act, confirmed by the Company's name typed again, and written
-- in the Activity log. It is recorded for the Add-on, which deletes the Company's rows itself (public.addon_erasures):
-- gtmworks runs none of its code. Confirmed again while one waits, its cutoff moves to now, so boards made since go
-- too, and the new confirmation is logged as well.
create function public.delete_addon_data(c uuid, a text, typed text) returns boolean language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.is_company_owner(c) then raise exception 'addonNotAllowed' using errcode='42501'; end if;
 if a is null or a not in ('plan-board') then raise exception 'addonUnknown' using errcode='22023'; end if;
 if btrim(coalesce(typed,'')) is distinct from (select btrim(name) from public.companies where id=c) then raise exception 'addonDataNotConfirmed' using errcode='22023'; end if;
 if exists(select 1 from public.company_addons where company_id=c and addon=a and turned_on) then raise exception 'addonStillOn' using errcode='55000'; end if;
 -- One waiting request per Company and Add-on, in one statement: confirmed again while it waits, it covers what the
 -- Company has now, and its cutoff never moves back. Each confirmation is its own act in the Activity log.
 insert into public.addon_erasures(company_id,addon,requested_by) values(c,a,auth.uid())
  on conflict (addon, company_id) where erased_at is null
  do update set requested_at=greatest(public.addon_erasures.requested_at, excluded.requested_at), requested_by=excluded.requested_by;
 perform public.log_addon(c,a,'addon_data_deleted',jsonb_build_object('private','owners'));
 return true;
end $$;

revoke all on function public.addons_on(uuid), public.company_addons(uuid), public.install_addon(uuid,text), public.update_addon(uuid,text),
 public.remove_addon(uuid,text), public.delete_addon_data(uuid,text,text) from public, anon, service_role;
grant execute on function public.addons_on(uuid), public.company_addons(uuid), public.install_addon(uuid,text), public.update_addon(uuid,text),
 public.remove_addon(uuid,text), public.delete_addon_data(uuid,text,text) to authenticated;

