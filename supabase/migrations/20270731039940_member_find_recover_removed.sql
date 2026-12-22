-- #3994: a former Member can come back with their own account, a removed person is told which Company removed them,
-- and an open chat hears that its Agent was hidden rather than deleted.
--
-- An Invite link made for a former Member (the only former Member of this Company with that name, active in no Company
-- and no Guest standing, not the install owner) names that Person on the link (person_id). The server alone may ask
-- whether an account may recover through that link; the answer is that Person only when the link was made for them,
-- they were removed from the link's Company, and they are active in no Company (and no Guest standing). The claim
-- itself refuses a link that names another Person. Only the server role asks the new recovery function; a signed-in
-- person may ask which former Company removed them, and whether the Agent they had open was hidden from them.
create or replace function public.make_invite_link(c uuid, label text, link_role text, agents uuid[], link_hash text) returns uuid
language plpgsql security definer set search_path='' as $function$
declare made uuid; named text:=btrim(coalesce(label,''),E' \t\r\n'); chosen uuid; agent public.hermes_agents; former uuid;
begin
 if c is null or not public.is_company_owner(c) then raise exception 'inviteLinkNotAllowed' using errcode='42501'; end if;
 if link_role is null or link_role not in ('manager','contributor','viewer') then raise exception 'inviteRoleNotAllowed' using errcode='22023'; end if;
 if length(named) not between 1 and 120 then raise exception 'inviteLinkLabel' using errcode='22023'; end if;
 if link_hash is null or link_hash !~ '^[a-f0-9]{64}$' then raise exception 'inviteLinkInvalid' using errcode='22023'; end if;
 foreach chosen in array coalesce(agents,'{}'::uuid[]) loop
  select * into agent from public.hermes_agents a where a.id=chosen and a.company_id=c;
  if not found then raise exception 'agentNotFound' using errcode='P0002'; end if;
  if agent.is_default then raise exception 'mainAgentShownToAll' using errcode='42501'; end if;
 end loop;
 -- A former Member of this Company with this name alone, active in no Company and no Guest standing, and not the
 -- install owner: the link may recover that account, never another.
 select (array_agg(p.id))[1] into former from public.people p
  join public.members m on m.company_id=c and m.person_id=p.id and m.removed_at is not null
  where lower(btrim(p.name))=lower(named)
   and not exists(select 1 from public.members active where active.person_id=p.id and active.removed_at is null)
   and not exists(select 1 from public.company_guests g where g.person_id=p.id and g.removed_at is null)
   and not exists(select 1 from public.install_owner o where o.person_id=p.id)
  having count(*)=1;
 insert into public.company_links(company_id,kind,secret_hash,made_by,label,role,ends_at,person_id)
  values(c,'invite',link_hash,auth.uid(),named,link_role,now()+interval '7 days',former) returning id into made;
 insert into public.company_link_agents(company_id,link_id,agent_id) select c,made,x from unnest(coalesce(agents,'{}'::uuid[])) x on conflict do nothing;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select name from public.people where id=auth.uid()),'member','invite_link_made',
   jsonb_build_object('label',named,'role',link_role,'private','managers','agents',public.invite_link_agents(made)),
   'company_links',nextval('public.company_link_log_seq'),now());
 return made;
end $function$;
revoke all on function public.make_invite_link(uuid,text,text,uuid[],text) from public,anon,service_role;
grant execute on function public.make_invite_link(uuid,text,text,uuid[],text) to authenticated;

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
 -- A link made for one former Member never joins another Person.
 if link.person_id is not null and link.person_id<>person then raise exception 'inviteLinkOtherPerson' using errcode='55000'; end if;
 -- The person's lock (#3127), read under it: a Delete account of theirs waits for this seat or Guest standing, or this
 -- reads its ban.
 select u.banned_until into banned from auth.users u where u.id=person for share;
 if banned>now() then raise exception 'accountClosed' using errcode='42501'; end if;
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
revoke all on function public.claim_invite_link(text,uuid,text,text) from public,anon,authenticated,service_role;
grant execute on function public.claim_invite_link(text,uuid,text,text) to service_role;

-- The server alone asks whether an existing account may recover through this open Invite link: only the Person the link
-- was made for (person_id), removed from this Company, active in no Company and no Guest standing, not the install owner,
-- and whose account is not closed. Any other account or link answers nothing.
create function public.invite_link_recoverable_account(link_hash text, account_email text) returns uuid
language sql stable security definer set search_path='' as $$
 select u.id from public.company_links l
 join auth.users u on lower(u.email)=lower(btrim(account_email))
 join public.members removed on removed.company_id=l.company_id and removed.person_id=u.id and removed.removed_at is not null
 where l.secret_hash=link_hash and l.kind='invite'
  and l.used_at is null and l.cancelled_at is null and l.ends_at>now()
  and l.person_id=u.id
  and u.deleted_at is null and (u.banned_until is null or u.banned_until<=now())
  and not exists(select 1 from public.members m where m.person_id=u.id and m.removed_at is null)
  and not exists(select 1 from public.company_guests g where g.person_id=u.id and g.removed_at is null)
  and not exists(select 1 from public.install_owner o where o.person_id=u.id)
 limit 1;
$$;
revoke all on function public.invite_link_recoverable_account(text,text) from public,anon,authenticated,service_role;
grant execute on function public.invite_link_recoverable_account(text,text) to service_role;

-- The former Company that removed the signed-in person, by its address, or their newest one when no address is named,
-- for the page that tells them so. A person who is active there or never was gets nothing.
create function public.removed_company(target_slug text) returns text
language sql stable security definer set search_path='' as $$
 select c.name from public.companies c
 join public.members m on m.company_id=c.id
 where (target_slug is null or c.slug=target_slug) and m.person_id=auth.uid() and m.removed_at is not null
 order by m.removed_at desc
 limit 1;
$$;
revoke all on function public.removed_company(text) from public,anon,authenticated,service_role;
grant execute on function public.removed_company(text) to authenticated;

-- Whether the signed-in person had this Agent open while it was visible and an Administrator has now hidden it: an
-- Agent of their active Company, not shown to them now, with a HIDE_AGENT line for them in the Members' change log.
-- An Agent never shown to them, or one deleted, answers false, so an address they guessed learns nothing.
create function public.agent_hidden_from(c uuid, agent uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and public.is_member(c)
  and exists(select 1 from public.hermes_agents h where h.id=agent and h.company_id=c)
  and not public.agent_visible_to(c,auth.uid(),agent)
  and exists(select 1 from public.member_audit a where a.company_id=c and a.person_id=auth.uid() and a.agent_id=agent and a.action='HIDE_AGENT');
$$;
revoke all on function public.agent_hidden_from(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.agent_hidden_from(uuid,uuid) to authenticated;
