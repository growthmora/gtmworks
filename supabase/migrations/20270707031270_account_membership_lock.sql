-- #3127: a person's Delete account and a write that gives that person a membership did not see each other. An operator's
-- `company add` (create_company_with_owner) whose Owner membership had not committed when delete_my_account removed the
-- person's memberships was never removed: the deletion banned the account and committed, the Company add committed too,
-- and a closed account kept an active Owner membership that every "active Administrator" check counted, the install-owner
-- handover (set_install_owner) included. Every such writer now takes one lock per person, on the person's own row in
-- auth.users, whose banned_until is what closes the account:
--  - delete_my_account locks it first (for no key update, so a sign-in's sessions and identities, which only reference
--    the row, are not held up), before it reads the memberships to remove;
--  - each function that gives an existing person a membership, or hands them the install, locks it (for share, so two
--    of them for the same person do not wait on each other) and reads banned_until under the lock, before it reads or
--    writes the person's memberships.
-- Whichever runs second waits for the first to commit and then reads what it wrote: a Company add, a Member added, an
-- invitation or an Invite link claimed, or the install handed on after the deletion is refused for a closed account,
-- and a deletion after any of them removes the membership it gave (or is refused, when that left the person a Company's
-- last Administrator). set_install_owner also refuses a closed account by its banned_until now, as claim_invitations and
-- claim_invite_link do, a defence of its own even with the lock. complete_setup is left as it is: it makes a new person,
-- who has no account to delete yet. Same signatures, grants and meanings otherwise, and each change only adds a lock or
-- a refusal, so the release an update replaces runs against them unchanged and this is no cutover (ADR 0023). The
-- invitation claim (claim_invitations) takes the lock in 20270707031271_account_membership_lock_cutover.sql, since a
-- cutover made it last (#1152).

create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 -- The person's lock (#3127): a membership given to them by a write that has not committed yet is committed, and seen
 -- by the removal below, before this goes on; one given after this commits is refused for the closed account.
 perform 1 from auth.users where id = me for no key update;
 update public.members set removed_at = now() where person_id = me and removed_at is null;
 -- Their Guest standing ends too (#2086): erased, they are nobody's to notify or email; the rows stay, naming the Companies.
 update public.company_guests set removed_at = now() where person_id = me and removed_at is null;
 -- After the removal, so a last Administrator is told so first; either refusal rolls the whole transaction back.
 if exists(select 1 from public.install_owner where person_id = me) then raise exception 'install owner cannot be removed' using errcode = 'P0001'; end if;
 update public.people set username = null, bio = null where id = me;
 -- The auth server reads banned_until into a time of its own, so the ban is a date far ahead, not 'infinity'.
 update auth.users set banned_until = '2999-12-31 00:00:00+00' where id = me;
 -- Each Add-on the install has had erases the person's own rows (#2086).
 insert into public.addon_person_erasures(person_id, addon, companies)
  select me, a.addon, array(select company_id from public.members where person_id = me
   union select company_id from public.company_guests where person_id = me order by 1)
  from public.install_addons a
  on conflict (addon, person_id) where erased_at is null do nothing;
end $$;

create or replace function public.create_company_with_owner(engine uuid, company_name text, person uuid, person_name text, language text, slug text default null::text) returns text
language plpgsql security definer set search_path to '' as $_$
declare company uuid:=gen_random_uuid(); made text; banned timestamptz;
begin
 if person is null or engine is null then raise exception 'invalidOwner' using errcode='22023'; end if;
 if company_name is null or length(trim(company_name)) not between 1 and 120 then raise exception 'invalidCompany' using errcode='22023'; end if;
 perform 1 from public.company_engines e where e.id=engine and not exists(select 1 from public.companies c where c.engine_id=e.id) for update;
 if not found then raise exception 'companyEngineUnknown' using errcode='55000'; end if;
 -- The person's lock (#3127), held to the commit: a Delete account of theirs waits for this Company, or this reads its ban.
 select u.banned_until into banned from auth.users u where u.id=person for share;
 if banned>now() then raise exception 'accountClosed' using errcode='42501'; end if;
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

create or replace function public.add_company_member(c uuid, person uuid, member_role text, agents uuid[]) returns void
language plpgsql security definer set search_path to '' as $$
declare joined boolean; chosen uuid; agent public.hermes_agents; banned timestamptz;
begin
 if c is null or not public.is_company_owner(c) then raise exception 'memberAddNotAllowed' using errcode='42501'; end if;
 if member_role is null or member_role not in ('manager','contributor','viewer') then raise exception 'memberRoleNotAllowed' using errcode='22023'; end if;
 if person is null then raise exception 'invalidPerson' using errcode='22023'; end if;
 -- The person's lock (#3127), before their memberships are read: a Delete account of theirs waits, or this reads its ban.
 select u.banned_until into banned from auth.users u where u.id=person for share;
 if banned>now() then raise exception 'accountClosed' using errcode='42501'; end if;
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

create or replace function public.claim_invite_link(link_hash text, person uuid, person_name text, language text) returns text
language plpgsql security definer set search_path='' as $_$
declare link public.company_links; joined boolean; slug text; began timestamptz; banned timestamptz;
begin
 if link_hash is null or link_hash !~ '^[a-f0-9]{64}$' then raise exception 'inviteLinkInvalid' using errcode='55000'; end if;
 select l.* into link from public.company_links l where l.secret_hash=link_hash and l.kind in ('invite','guest') for update;
 if not found or link.used_at is not null then raise exception 'inviteLinkUsed' using errcode='55000'; end if;
 if link.cancelled_at is not null then raise exception 'inviteLinkCancelled' using errcode='55000'; end if;
 if link.ends_at<=now() then raise exception 'inviteLinkEnded' using errcode='55000'; end if;
 if person is null then raise exception 'invalidPerson' using errcode='22023'; end if;
 -- The person's lock (#3127), read under it: a Delete account of theirs waits for this seat or Guest standing, or this
 -- reads its ban.
 select u.banned_until into banned from auth.users u where u.id=person for share;
 if banned>now() then
  raise exception 'accountClosed' using errcode='42501'; end if;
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
 if link.kind='guest' then
  -- Locked against the same person becoming a Member at once (member_ends_guest): each statement after the lock reads
  -- what the other committed.
  perform pg_advisory_xact_lock(hashtext(link.company_id::text),hashtext(person::text));
  if exists(select 1 from public.members m where m.company_id=link.company_id and m.person_id=person and m.removed_at is null) then
   raise exception 'alreadyMember' using errcode='23505'; end if;
  -- The standing begins now, once the lock is held, not when this transaction began: a board row written for them while
  -- it waited is from before their Guest standing, and the Add-on takes them off it (arrived). The link is used then too.
  began:=clock_timestamp();
  insert into public.company_guests(company_id,person_id,link_id,added_at) values(link.company_id,person,link.id,began)
   on conflict (company_id,person_id) do update set link_id=excluded.link_id,added_at=excluded.added_at,removed_at=null,removed_by=null
   where public.company_guests.removed_at is not null;
  update public.company_links set used_at=began,used_by=person where id=link.id;
  insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,person_id,action,details,source,source_id,created_at)
   values(link.company_id,person,'person',(select name from public.people where id=person),'member',person,'guest_link_used',
    jsonb_build_object('label',link.label,'person_name',(select name from public.people where id=person),'private','managers'),
    'company_links',nextval('public.company_link_log_seq'),now());
  select c.slug into slug from public.companies c where c.id=link.company_id;
  return slug;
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
   jsonb_build_object('label',link.label,'role',link.role,'person_name',(select name from public.people where id=person),'agents',public.invite_link_agents(link.id)),
   'company_links',nextval('public.company_link_log_seq'),now());
 select c.slug into slug from public.companies c where c.id=link.company_id;
 return slug;
end $_$;

create or replace function public.set_install_owner(person uuid) returns uuid
language plpgsql security definer set search_path='' as $function$
declare banned timestamptz;
begin
 -- The person's lock (#3127), read under it: a closed (deleted) account is no Administrator, even one a race left
 -- holding an active Owner membership, and a Delete account of theirs waits for the handover, then finds them the
 -- install owner and is refused.
 select u.banned_until into banned from auth.users u where u.id=person for share;
 -- An Administrator is an active Administrator of a Company on this install; a closed (deleted) account is no longer one,
 -- since deleting it removed every membership. Those memberships stay locked too (#2992).
 perform 1 from public.members m where m.person_id=person and m.role='owner' and m.removed_at is null for share;
 if person is null or not found or banned>now() then
  raise exception 'installOwnerNotAdministrator' using errcode='42501';
 end if;
 insert into public.install_owner(person_id) values(person) on conflict (singleton) do update set person_id=excluded.person_id;
 return person;
end $function$;
