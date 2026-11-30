-- #1091 (spec #1089, ADR 0023): a new Company and a new Member get nothing from features that left the product. Making a
-- Company no longer writes a general Channel, an Owner approval step or the old board's stages and labels, a new Member
-- no longer gets a Channel read, an invitation no longer writes a Channel note, and removing an Agent no longer deletes
-- its Handovers. The rows already written stay where they are: nothing is deleted and nothing is dropped.
--
-- This first step keeps the previous release serving on its own signatures (ADR 0023): it drops the triggers and gives
-- the functions the previous release calls the same arguments with a body that writes none of it. Its cutover
-- (20270513000001_new_company_member_nothing_cutover.sql) removes the trigger functions once that release no longer serves.

drop trigger if exists companies_general_channel on public.companies;
drop trigger if exists company_approval_defaults on public.companies;
drop trigger if exists company_work_defaults on public.companies;
drop trigger if exists members_general_read on public.members;
drop trigger if exists member_invitations_note_insert on public.member_invitations;
drop trigger if exists member_invitations_note_reopen on public.member_invitations;

-- The Grants are switched off (#931): a Member is made without the three columns, which keep their default, and the
-- previous release's call keeps its meaning.
create or replace function public.add_company_member(c uuid, person uuid, member_role text, agents uuid[]) returns void
    language plpgsql security definer
    set search_path to ''
    as $$
declare joined boolean; chosen uuid; agent public.hermes_agents;
begin
 if c is null or not public.is_company_owner(c) then raise exception 'memberAddNotAllowed' using errcode='42501'; end if;
 if member_role is null or member_role not in ('manager','contributor','viewer') then raise exception 'memberRoleNotAllowed' using errcode='22023'; end if;
 if person is null then raise exception 'invalidPerson' using errcode='22023'; end if;
 if exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null) then
  raise exception 'alreadyMember' using errcode='23505';
 end if;
 if not exists(select 1 from public.members m where m.person_id=person and m.removed_at is null and m.company_id<>c
  and public.is_company_owner(m.company_id)) then
  raise exception 'memberNotFromAdminCompany' using errcode='42501';
 end if;
 foreach chosen in array coalesce(agents,'{}'::uuid[]) loop
  select * into agent from public.hermes_agents a where a.id=chosen and a.company_id=c;
  if not found then raise exception 'agentNotFound' using errcode='P0002'; end if;
  if agent.is_default then raise exception 'mainAgentShownToAll' using errcode='42501'; end if;
 end loop;
 insert into public.members(company_id,person_id,role) values(c,person,member_role::public.member_role)
  on conflict (company_id,person_id) do update set role=excluded.role,removed_at=null
  where public.members.removed_at is not null
  returning true into joined;
 if joined is not true then raise exception 'alreadyMember' using errcode='23505'; end if;
 delete from public.member_agent_access where company_id=c and person_id=person;
 insert into public.member_agent_access(company_id,person_id,agent_id)
  select c,person,x from unnest(coalesce(agents,'{}'::uuid[])) x on conflict do nothing;
end $$;

create or replace function public.complete_setup(person uuid, person_name text, company_name text, language text) returns text
    language plpgsql security definer
    set search_path to ''
    as $$
declare company uuid:=gen_random_uuid(); slug text; engine uuid;
begin
 perform pg_advisory_xact_lock(238, 1);
 if not public.setup_is_open() then raise exception 'Setup closed'; end if;
 if length(trim(person_name)) not between 1 and 120 or length(trim(company_name)) not between 1 and 120 or language not in ('en','ar') or person_name is null or company_name is null or language is null then raise exception 'Invalid setup'; end if;
 select e.id into engine from public.company_engines e
  where not exists(select 1 from public.companies c where c.engine_id=e.id)
  order by e.created_at,e.id limit 1 for update;
 if engine is null then raise exception 'companyEngineMissing' using errcode='55000'; end if;
 slug:=coalesce(nullif(trim(both '-' from regexp_replace(lower(company_name),'[^a-z0-9]+','-','g')),''),'company') || '-' || left(company::text,8);
 insert into public.people(id,name,language) values(person,person_name,language);
 insert into public.companies(id,slug,name,work_mode,engine_id) values(company,slug,company_name,null,engine);
 insert into public.members(company_id,person_id,role) values(company,person,'owner');
 insert into public.install_owner(person_id) values(person) on conflict (singleton) do update set person_id=excluded.person_id;
 update public.setup_claim set closed=true where singleton;
 return slug;
end $$;

create or replace function public.create_company_with_owner(engine uuid, company_name text, person uuid, person_name text, language text, slug text default null::text) returns text
    language plpgsql security definer
    set search_path to ''
    as $_$
declare company uuid:=gen_random_uuid(); made text;
begin
 if person is null or engine is null then raise exception 'invalidOwner' using errcode='22023'; end if;
 if company_name is null or length(trim(company_name)) not between 1 and 120 then raise exception 'invalidCompany' using errcode='22023'; end if;
 perform 1 from public.company_engines e where e.id=engine and not exists(select 1 from public.companies c where c.engine_id=e.id) for update;
 if not found then raise exception 'companyEngineUnknown' using errcode='55000'; end if;
 if not exists(select 1 from public.people p where p.id=person) then
  if person_name is null or length(trim(person_name)) not between 1 and 120 or language is null or language not in ('en','ar') then
   raise exception 'invalidOwner' using errcode='22023';
  end if;
  insert into public.people(id,name,language) values(person,trim(person_name),language);
 end if;
 if slug is null or slug='' then
  made:=coalesce(nullif(trim(both '-' from regexp_replace(lower(company_name),'[^a-z0-9]+','-','g')),''),'company') || '-' || left(company::text,8);
 else
  if slug !~ '^[a-z0-9-]{1,80}$' then raise exception 'invalidCompanySlug' using errcode='22023'; end if;
  made:=slug;
 end if;
 insert into public.companies(id,slug,name,work_mode,engine_id) values(company,made,trim(company_name),null,engine);
 insert into public.members(company_id,person_id,role) values(company,person,'owner');
 return made;
end $_$;

create or replace function public.claim_invite_link(link_hash text, person uuid, person_name text, language text) returns text
    language plpgsql security definer
    set search_path to ''
    as $_$
declare link public.company_links; joined boolean; slug text;
begin
 if link_hash is null or link_hash !~ '^[a-f0-9]{64}$' then raise exception 'inviteLinkInvalid' using errcode='55000'; end if;
 select l.* into link from public.company_links l where l.secret_hash=link_hash and l.kind='invite' for update;
 if not found or link.used_at is not null then raise exception 'inviteLinkUsed' using errcode='55000'; end if;
 if link.cancelled_at is not null then raise exception 'inviteLinkCancelled' using errcode='55000'; end if;
 if link.ends_at<=now() then raise exception 'inviteLinkEnded' using errcode='55000'; end if;
 if person is null then raise exception 'invalidPerson' using errcode='22023'; end if;
 if not exists(select 1 from public.people p where p.id=person) then
  if person_name is null then
   select split_part(u.email,'@',1) into person_name from auth.users u where u.id=person;
   language:=coalesce(language,'en');
  end if;
  if person_name is null or length(btrim(person_name)) not between 1 and 120 or language is null or language not in ('en','ar') then
   raise exception 'invalidPerson' using errcode='22023';
  end if;
  insert into public.people(id,name,language) values(person,btrim(person_name),language);
 end if;
 insert into public.members(company_id,person_id,role) values(link.company_id,person,link.role::public.member_role)
  on conflict (company_id,person_id) do update set role=excluded.role,removed_at=null
  where public.members.removed_at is not null
  returning true into joined;
 if joined is not true then raise exception 'alreadyMember' using errcode='23505'; end if;
 delete from public.member_agent_access where company_id=link.company_id and person_id=person;
 insert into public.member_agent_access(company_id,person_id,agent_id)
  select link.company_id,person,a.agent_id from public.company_link_agents a where a.link_id=link.id on conflict do nothing;
 update public.company_links set used_at=now(),used_by=person where id=link.id;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,person_id,action,details,source,source_id,created_at)
  values(link.company_id,person,'person',(select name from public.people where id=person),'member',person,'invite_link_used',
   jsonb_build_object('label',link.label,'role',link.role,'person_name',(select name from public.people where id=person)),'company_links',nextval('public.company_link_log_seq'),now());
 select c.slug into slug from public.companies c where c.id=link.company_id;
 return slug;
end $_$;

-- A removed Agent keeps its name beside its face for history, and its Handovers stay with the records that hold them
-- (#1031): nothing here deletes a row of a switched-off table.
create or replace function public.keep_removed_agent() returns trigger
    language plpgsql security definer
    set search_path to ''
    as $$
begin
 update public.agent_looks set kept_name=old.name where agent_id=old.id and company_id=old.company_id;
 return old;
end $$;
