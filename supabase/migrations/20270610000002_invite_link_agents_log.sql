-- #1432: an Invite link's two lines in the Activity log name the Agents it gives the Person who joins with it, besides
-- the main Agent: `invite_link_made` the Agents chosen for it, `invite_link_used` the Agents the new Member was given.
-- Which Agents a Member sees is about people (ADR 0033): Hermes keeps no Members, so the line is gtmworks's own.
--
-- A line names each Agent by its id only (details.agents, in the order of the Agents' names). The log names an Agent
-- for a reader who sees it (lib/activity-log.mjs, from the Agents the reader may read), so a Manager or a Member does not
-- learn the name of an Agent hidden from them (#15). A line written before this has no `agents` and reads as before.
--
-- Only adds (ADR 0023): a helper no role calls but these two functions, and their bodies replaced with their
-- signatures, grants and refusals kept.
-- The Agents a link gives, by id, in the order of their names: what both of its lines name.
create or replace function public.invite_link_agents(link uuid) returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(a.id order by a.name,a.id),'[]'::jsonb)
  from public.company_link_agents l join public.hermes_agents a on a.id=l.agent_id where l.link_id=link;
$$;
revoke all on function public.invite_link_agents(uuid) from public,anon,authenticated,service_role;

create or replace function public.make_invite_link(c uuid, label text, link_role text, agents uuid[], link_hash text) returns uuid
 language plpgsql security definer set search_path='' as $_$
declare made uuid; named text:=btrim(coalesce(label,''),E' \t\r\n'); chosen uuid; agent public.hermes_agents;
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
 insert into public.company_links(company_id,kind,secret_hash,made_by,label,role,ends_at)
  values(c,'invite',link_hash,auth.uid(),named,link_role,now()+interval '7 days') returning id into made;
 insert into public.company_link_agents(company_id,link_id,agent_id) select c,made,x from unnest(coalesce(agents,'{}'::uuid[])) x on conflict do nothing;
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select name from public.people where id=auth.uid()),'member','invite_link_made',
   jsonb_build_object('label',named,'role',link_role,'private','managers','agents',public.invite_link_agents(made)),
   'company_links',nextval('public.company_link_log_seq'),now());
 return made;
end $_$;

create or replace function public.claim_invite_link(link_hash text, person uuid, person_name text, language text) returns text
 language plpgsql security definer set search_path='' as $_$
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
   jsonb_build_object('label',link.label,'role',link.role,'person_name',(select name from public.people where id=person),'agents',public.invite_link_agents(link.id)),
   'company_links',nextval('public.company_link_log_seq'),now());
 select c.slug into slug from public.companies c where c.id=link.company_id;
 return slug;
end $_$;
