-- #3993: an Invite link's page names who invited the Person, the Role and the Agents the link gives, and the name the
-- Administrator typed, and only while the link is open; a pending link row names its Agents; and the Administrator who
-- made a link is told when its Person joins. The link's secret is still only its sha256 in company_links.secret_hash,
-- never stored readable or logged (ADR 0019).
--
-- Changes the return shape of two existing functions and adds one, all security definer with an empty search path:
-- invite_link_open (server alone), pending_invite_links (Administrator alone) and invite_link_joins (Administrator alone,
-- their own links only). The previous app version still reads what it read before and ignores the extra columns.

-- The open link's page: its Company, Role, who made it, the Agents it gives beside the main one, and its label (the name
-- the Administrator typed for its Person). Only an unused, not cancelled, unexpired link answers; anything else answers
-- no row, so no closed link's details are named.
drop function public.invite_link_open(text);
create function public.invite_link_open(link_hash text)
returns table(company text, role text, inviter text, agents text[], label text)
language sql stable security definer set search_path='' as $$
 select c.name,
  case when l.kind='guest' then 'guest' else l.role end,
  p.name,
  coalesce((select array_agg(a.name order by a.name,a.id)
   from public.company_link_agents la join public.hermes_agents a on a.id=la.agent_id
   where la.link_id=l.id),'{}'::text[]),
  l.label
 from public.company_links l
 join public.companies c on c.id=l.company_id
 left join public.people p on p.id=l.made_by
 where l.secret_hash=link_hash and l.kind in ('invite','guest') and l.used_at is null and l.cancelled_at is null and l.ends_at>now();
$$;
revoke all on function public.invite_link_open(text) from public,anon,authenticated,service_role;
grant execute on function public.invite_link_open(text) to service_role;

-- The pending links of a Company, for its Administrator: each with the Agents it gives beside the main one, named in the
-- table's order.
drop function public.pending_invite_links(uuid);
create function public.pending_invite_links(c uuid)
returns table(id uuid, label text, role text, made_by_name text, ends_at timestamp with time zone, agents text[])
language plpgsql stable security definer set search_path='' as $function$
begin
 if c is null or not public.is_company_owner(c) then raise exception 'inviteLinkNotAllowed' using errcode='42501'; end if;
 return query select l.id,l.label,l.role,p.name,l.ends_at,
   coalesce((select array_agg(a.name order by a.name,a.id)
    from public.company_link_agents la join public.hermes_agents a on a.id=la.agent_id
    where la.link_id=l.id),'{}'::text[])
  from public.company_links l left join public.people p on p.id=l.made_by
  where l.company_id=c and l.kind='invite' and l.used_at is null and l.cancelled_at is null and l.ends_at>now()
  order by l.created_at;
end $function$;
revoke all on function public.pending_invite_links(uuid) from public,anon,service_role;
grant execute on function public.pending_invite_links(uuid) to authenticated;

-- The links an Administrator made that a Person has joined with: only their own links, for the Members table's live
-- update to tell them who arrived. A Member who joined and the link's label and Role are enough; nothing of the secret.
create function public.invite_link_joins(c uuid)
returns table(link uuid, label text, role text, person_name text, used_at timestamp with time zone)
language plpgsql stable security definer set search_path='' as $function$
begin
 if c is null or not public.is_company_owner(c) then raise exception 'inviteLinkNotAllowed' using errcode='42501'; end if;
 return query select l.id,l.label,l.role,coalesce(p.name,l.label),l.used_at
  from public.company_links l left join public.people p on p.id=l.used_by
  where l.company_id=c and l.kind='invite' and l.made_by=auth.uid() and l.used_at is not null
  order by l.used_at desc
  limit 50;
end $function$;
revoke all on function public.invite_link_joins(uuid) from public,anon,service_role;
grant execute on function public.invite_link_joins(uuid) to authenticated;
