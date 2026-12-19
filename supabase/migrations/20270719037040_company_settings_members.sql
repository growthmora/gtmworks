-- #3704 (spec #3698, Hermes's answer on the issue): Settings › Members shows when each Member was last active and how many
-- Plan boards they are on, a Member may leave the Company, Settings › Company keeps a short name, website, description,
-- logo and the Company-wide AI switch, and Settings › Your account keeps Reduce motion and Show suggested actions per
-- person. Everything here is about people and the Company (ADR 0033); what the Agents do stays in the Engine, and which
-- boards a person is on stays the Plan board Add-on's (plan_board.members), read here and never copied. Nothing changes who
-- may do what: each write asks the Role the existing Company settings already ask (the Administrator).
--
-- Additive: one table, five columns, ten functions and one bucket. The previous app version reads every row it read before
-- and never writes any of them.

-- When a Member was last active in the Company: one row per person and Company, written at most once in five minutes by
-- the person's own use of a Company page (touch_member_activity). It is a table of its own, not a column of members, so its
-- writes never run guard_member nor reach the Company's log as a change of a Member.
create table public.member_activity (
 company_id uuid not null references public.companies(id) on delete cascade,
 person_id uuid not null references public.people(id) on delete cascade,
 last_active_at timestamptz not null default now(),
 primary key (company_id, person_id)
);
alter table public.member_activity enable row level security;
revoke all on public.member_activity from public, anon, authenticated, service_role;
comment on table public.member_activity is 'When a Member was last active in a Company, written at most once in five minutes (#3704).';

-- The signed-in Member's own use of the Company, noted. Only an active Member of the Company is noted, and a row noted in
-- the last five minutes is left as it is, so a busy person writes one row once in five minutes, never one per page.
create function public.touch_member_activity(c uuid) returns void
language sql security definer set search_path='' as $$
 insert into public.member_activity(company_id,person_id,last_active_at)
  select m.company_id,m.person_id,now() from public.members m
   where m.company_id=c and m.person_id=auth.uid() and m.removed_at is null
 on conflict (company_id,person_id) do update set last_active_at=now()
  where public.member_activity.last_active_at<now()-interval '5 minutes';
$$;
revoke all on function public.touch_member_activity(uuid) from public, anon, service_role;
grant execute on function public.touch_member_activity(uuid) to authenticated;

-- Each active Member's last active time, for a Member of the Company (every Role reads the Members list); a Member never
-- noted has no row.
create function public.company_last_active(c uuid) returns table(person_id uuid, last_active_at timestamptz)
language sql stable security definer set search_path='' as $$
 select a.person_id,a.last_active_at from public.member_activity a
  join public.members m on m.company_id=a.company_id and m.person_id=a.person_id and m.removed_at is null
 where a.company_id=c
  and exists(select 1 from public.members me where me.company_id=c and me.person_id=auth.uid() and me.removed_at is null);
$$;
revoke all on function public.company_last_active(uuid) from public, anon, service_role;
grant execute on function public.company_last_active(uuid) to authenticated;

-- How many Plan boards each Member is on, for a Member of the Company, while the Plan board is on for it. The boards are the
-- Add-on's (plan_board.members, made by its own migrations), so the table is read where it is, in the Company's own
-- transaction setting as the Add-on reads it, and nothing is copied. A Member on no board has no row; an install with no
-- Plan board, or a Company it is off for, answers nothing at all (the Members list then draws no count).
create function public.company_board_counts(c uuid) returns table(person_id uuid, boards integer)
language plpgsql stable security definer set search_path='' as $$
begin
 if not exists(select 1 from public.members me where me.company_id=c and me.person_id=auth.uid() and me.removed_at is null) then return; end if;
 if to_regclass('plan_board.members') is null then return; end if;
 if not exists(select 1 from public.company_addons a join public.install_addons i on i.addon=a.addon and i.version is not null
   where a.company_id=c and a.addon='plan-board' and a.turned_on) then return; end if;
 perform set_config('plan_board.company',c::text,true);
 -- Named with its schema and planned only here, after the check above found the table (PL/pgSQL plans a query when it
 -- first runs it), so an install with no Plan board never reaches it.
 return query select m.person_id,count(*)::integer from plan_board.members m where m.company_id=c group by m.person_id;
end $$;
revoke all on function public.company_board_counts(uuid) from public, anon, service_role;
grant execute on function public.company_board_counts(uuid) to authenticated;

-- A Member leaves the Company: their own row ends, as an Administrator's removal of them would. The last Administrator
-- cannot leave: guard_member refuses it ('last owner cannot be removed or demoted'), so the Company is never left with none.
create function public.leave_company(c uuid) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null then raise exception 'authentication required'; end if;
 update public.members set removed_at=now() where company_id=c and person_id=auth.uid() and removed_at is null;
 if not found then raise exception 'notAMember' using errcode='P0002'; end if;
end $$;
revoke all on function public.leave_company(uuid) from public, anon, service_role;
grant execute on function public.leave_company(uuid) to authenticated;

-- The Company's own profile beside its name (Settings › Company): a short name, a website, a description and a logo, and
-- whether AI is on for it. The logo is a file of the private `company-logos` bucket under the Company's own folder.
alter table public.companies
 add column short_name text constraint companies_short_name_check check (short_name ~ '^[a-z0-9-]{2,20}$'),
 add column website text constraint companies_website_check check (char_length(website)<=200 and website ~ '^https?://[^\s/$.?#][^\s]*$'),
 add column description text constraint companies_description_check check (char_length(description) between 1 and 280),
 add column logo text constraint companies_logo_check check (logo ~ '^[0-9a-f-]{36}/[0-9a-f]{32}\.(png|jpg|webp)$' and split_part(logo,'/',1)=id::text),
 add column ai_enabled boolean not null default true;

-- The Administrator keeps the short name (2 to 20 lowercase letters, digits or dashes), website and description (280
-- characters): each trimmed, an empty one removed. A website is a web
-- address of http or https. Answers the three as kept.
create function public.update_company_profile(c uuid, new_short_name text, new_website text, new_description text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare short text:=nullif(btrim(coalesce(new_short_name,'')),''); site text:=nullif(btrim(coalesce(new_website,'')),''); about text:=nullif(btrim(coalesce(new_description,'')),'');
begin
 if c is null or not public.is_company_owner(c) then raise exception 'companyProfileNotAllowed' using errcode='42501'; end if;
 if short is not null and short !~ '^[a-z0-9-]{2,20}$' then raise exception 'companyShortNameInvalid' using errcode='22023'; end if;
 if site is not null and (char_length(site)>200 or site !~ '^https?://[^\s/$.?#][^\s]*$') then raise exception 'companyWebsiteInvalid' using errcode='22023'; end if;
 if char_length(about)>280 then raise exception 'companyDescriptionInvalid' using errcode='22023'; end if;
 update public.companies set short_name=short,website=site,description=about where id=c;
 return jsonb_build_object('shortName',short,'website',site,'description',about);
end $$;
revoke all on function public.update_company_profile(uuid,text,text,text) from public, anon, service_role;
grant execute on function public.update_company_profile(uuid,text,text,text) to authenticated;

-- The Company's logo: the file the server stored in its folder, or null to remove it; answers the logo it replaced, so the
-- server removes that file from the bucket.
create function public.set_company_logo(c uuid, chosen_logo text) returns text
language plpgsql security definer set search_path='' as $$
declare before text;
begin
 if c is null or not public.is_company_owner(c) then raise exception 'companyProfileNotAllowed' using errcode='42501'; end if;
 if chosen_logo is not null and split_part(chosen_logo,'/',1)<>c::text then raise exception 'logoNotThisCompanys' using errcode='42501'; end if;
 select logo into before from public.companies where id=c for update;
 update public.companies set logo=chosen_logo where id=c;
 return before;
end $$;
revoke all on function public.set_company_logo(uuid,text) from public, anon, service_role;
grant execute on function public.set_company_logo(uuid,text) to authenticated;

-- AI on or off for the whole Company (the Plan board's AI acts and suggestions read it through the gate). The Administrator
-- alone changes it, as they change the Company's name. Answers the switch as kept.
create function public.set_company_ai(c uuid, enabled boolean) returns boolean
language plpgsql security definer set search_path='' as $$
begin
 if c is null or enabled is null or not public.is_company_owner(c) then raise exception 'companyProfileNotAllowed' using errcode='42501'; end if;
 update public.companies set ai_enabled=enabled where id=c;
 return enabled;
end $$;
revoke all on function public.set_company_ai(uuid,boolean) from public, anon, service_role;
grant execute on function public.set_company_ai(uuid,boolean) to authenticated;

-- The logos: private, 2 MB at most, images alone. The Administrator of a Company writes and removes files in its own folder;
-- every active Member of it reads them.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values ('company-logos','company-logos',false,2097152,array['image/png','image/jpeg','image/webp']);
create policy company_logo_read on storage.objects for select to authenticated
 using (bucket_id='company-logos' and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$'
  and exists(select 1 from public.members m where m.company_id::text=(storage.foldername(name))[1] and m.person_id=(select auth.uid()) and m.removed_at is null));
-- The Administrator is asked of public.is_company_owner, never of members.role in the policy itself, so a later change to
-- that column's type is not held by a policy on storage.objects; the folder is read as a Company's id only once it is one.
create policy company_logo_write on storage.objects for insert to authenticated
 with check (bucket_id='company-logos' and case when (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then public.is_company_owner(((storage.foldername(name))[1])::uuid) else false end);
create policy company_logo_remove on storage.objects for delete to authenticated
 using (bucket_id='company-logos' and case when (storage.foldername(name))[1] ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
  then public.is_company_owner(((storage.foldername(name))[1])::uuid) else false end);

-- Two choices of a person, kept for them alone and followed on every device: Reduce motion (gtmworks's own interface and
-- the Plan board drop their animations) and Show suggested actions (the Plan board's suggestions).
alter table public.people add column reduce_motion boolean not null default false, add column show_suggestions boolean not null default true;
create function public.set_my_choices(new_reduce_motion boolean, new_show_suggestions boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare kept record;
begin
 if auth.uid() is null then raise exception 'authentication required'; end if;
 update public.people set reduce_motion=coalesce(new_reduce_motion,reduce_motion),show_suggestions=coalesce(new_show_suggestions,show_suggestions)
  where id=auth.uid() returning reduce_motion,show_suggestions into kept;
 if not found then raise exception 'person not found'; end if;
 return jsonb_build_object('reduceMotion',kept.reduce_motion,'showSuggestions',kept.show_suggestions);
end $$;
revoke all on function public.set_my_choices(boolean,boolean) from public, anon, service_role;
grant execute on function public.set_my_choices(boolean,boolean) to authenticated;

-- Whether AI is on for a Company, for whoever reads it: a Member, or a Guest of the Company (who reads none of its rows), or
-- the server's own Agent routes (service_role), which carry a Run's grant and not a person. true unless the Administrator
-- turned it off. Only the switch is answered, nothing else of the Company.
create function public.company_ai_on(c uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select co.ai_enabled from public.companies co where co.id=c
  and (auth.role()='service_role' or exists(select 1 from public.members m where m.company_id=c and m.person_id=auth.uid() and m.removed_at is null)
   or exists(select 1 from public.company_guests g where g.company_id=c and g.person_id=auth.uid() and g.removed_at is null))),true);
$$;
revoke all on function public.company_ai_on(uuid) from public, anon;
grant execute on function public.company_ai_on(uuid) to authenticated, service_role;

-- An AI act already asked (#1385) is not started, or is closed unanswered, once the Company turned AI off (#3704): the act's
-- `allowed` now also needs the Company's AI on, so the pass that starts the acts (lib/plan-board-acts.mjs) closes it as it
-- closes one of a person who left. Otherwise the function is as it was.
create or replace function public.plan_board_act_work(after uuid default null) returns table(id uuid, company_id uuid, act text, agent_id uuid, person_id uuid, board_id uuid, card_id uuid, list_id uuid, prompt text, session text, run text, input text, started_at timestamptz, asked_at timestamptz, profile text, allowed boolean)
language sql stable security definer set search_path='' as $$
 select n.id, n.company_id, n.act, coalesce(n.agent_id, a.id), n.person_id, n.board_id, n.card_id, n.list_id, n.prompt, n.session, n.run, n.input, n.started_at,
  n.asked_at, coalesce(n.profile, a.profile),
  n.withdrawn_at is null and a.id is not null
   and exists(select 1 from public.companies co where co.id=n.company_id and co.ai_enabled)
   and exists(select 1 from public.members m where m.company_id=n.company_id and m.person_id=n.person_id and m.removed_at is null)
   and exists(select 1 from public.company_addons o join public.install_addons i on i.addon=o.addon and i.version is not null
    where o.company_id=n.company_id and o.addon='plan-board' and o.turned_on and (o.changed_at is null or n.asked_at>=o.changed_at))
 from public.plan_board_acts n left join public.hermes_agents a on a.company_id=n.company_id and a.is_default
 where n.ended_at is null and (after is null or n.id>after) order by n.id limit 200;
$$;
