-- #2992: an access token issued to an account before it was deleted (#2583) stays valid for its short life, so the join
-- route (app/join/submit/route.ts, mode=signin) could still name a deleted (banned) account and claim an Invite or Guest
-- link with it, taking a seat again. The claim refuses a closed account, as claim_invitations does since #2685
-- (20270704026851_claim_invitations_closed_account_cutover.sql), and the link stays unused; otherwise it is
-- 20270618013710_plan_board_guests.sql's. It only adds a refusal, so the release an update replaces runs against it
-- unchanged and it is no cutover (ADR 0023).
create or replace function public.claim_invite_link(link_hash text, person uuid, person_name text, language text) returns text
language plpgsql security definer set search_path='' as $_$
declare link public.company_links; joined boolean; slug text; began timestamptz;
begin
 if link_hash is null or link_hash !~ '^[a-f0-9]{64}$' then raise exception 'inviteLinkInvalid' using errcode='55000'; end if;
 select l.* into link from public.company_links l where l.secret_hash=link_hash and l.kind in ('invite','guest') for update;
 if not found or link.used_at is not null then raise exception 'inviteLinkUsed' using errcode='55000'; end if;
 if link.cancelled_at is not null then raise exception 'inviteLinkCancelled' using errcode='55000'; end if;
 if link.ends_at<=now() then raise exception 'inviteLinkEnded' using errcode='55000'; end if;
 if person is null then raise exception 'invalidPerson' using errcode='22023'; end if;
 if exists(select 1 from auth.users u where u.id=person and u.banned_until>now()) then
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
