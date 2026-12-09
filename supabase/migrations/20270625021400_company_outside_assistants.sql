-- #2140, ADR 0051: an Administrator sees the Outside assistants of their Company's Members, and ends one. Supabase Auth
-- keeps the grant and the client; gtmworks reads and ends them through the two functions below, whose check is the
-- Administrator's Role read again on every call. The answer of the probe (docs/engine-probes/oauth-grants.md) is the
-- grant's row in auth.oauth_consents and the sessions it opened in auth.sessions: the admin API's client delete only
-- hides the client, and does not end one Member's grant. Additive.

-- Every active Member's Outside assistants: the assistant's name, when it was granted, and when it last acted (gtmworks's
-- own row, outside_assistant_uses). Only an Administrator of the Company reads them; anyone else is refused. A grant whose
-- client Auth deleted is still listed: the probe found that its consent, sessions and token still stand, so an
-- Administrator keeps the Revoke that ends it.
create function public.company_outside_assistants(c uuid)
returns table(person_id uuid, person_name text, client_id uuid, assistant_name text, granted_at timestamptz, last_used_at timestamptz)
language plpgsql stable security definer set search_path='' as $function$
begin
 if c is null or not public.is_company_owner(c) then raise exception 'outsideAssistantNotAllowed' using errcode='42501'; end if;
 return query
  select m.person_id, p.name, k.id, coalesce(k.client_name,''), g.granted_at, u.last_used_at
  from public.members m
  join public.people p on p.id=m.person_id
  join auth.oauth_consents g on g.user_id=m.person_id and g.revoked_at is null
  join auth.oauth_clients k on k.id=g.client_id
  left join public.outside_assistant_uses u on u.person_id=m.person_id and u.client_id=k.id
  where m.company_id=c and m.removed_at is null
  order by p.name, coalesce(k.client_name,''), g.granted_at;
end $function$;
revoke all on function public.company_outside_assistants(uuid) from public,anon,service_role;
grant execute on function public.company_outside_assistants(uuid) to authenticated;

-- Ends one Member's grant for one client: the consent the Administrator's page listed is revoked and the sessions that
-- client opened are deleted, so the assistant's very next /mcp call is refused, as the person's own Revoke does. A code
-- approved but not yet exchanged is deleted too, as the probe found the pinned Auth would still exchange it into a new
-- session; pending authorizations stay, and the Member's browser sessions stay. `granted` is the version the page read:
-- a grant approved again since is no row to end from that stale page. Only an Administrator of the Company ends one; a
-- person who is no longer a Member of it is no row to end. The last-use row goes with it, so a new grant starts fresh.
-- The client itself stays: another Member may hold a grant for it.
create function public.revoke_company_outside_assistant(c uuid, person uuid, client uuid, granted timestamptz)
returns void
language plpgsql security definer set search_path='' as $function$
declare ended uuid;
begin
 if c is null or not public.is_company_owner(c) then raise exception 'outsideAssistantNotAllowed' using errcode='42501'; end if;
 if not exists(select 1 from public.members m where m.company_id=c and m.person_id=person and m.removed_at is null) then return; end if;
 update auth.oauth_consents set revoked_at=now()
  where user_id=person and client_id=client and granted_at=granted and revoked_at is null
  returning id into ended;
 if ended is null then return; end if;
 delete from auth.sessions where user_id=person and oauth_client_id=client;
 delete from auth.oauth_authorizations
  where user_id=person and client_id=client and status='approved' and authorization_code is not null;
 delete from public.outside_assistant_uses where person_id=person and client_id=client;
end $function$;
revoke all on function public.revoke_company_outside_assistant(uuid,uuid,uuid,timestamptz) from public,anon,service_role;
grant execute on function public.revoke_company_outside_assistant(uuid,uuid,uuid,timestamptz) to authenticated;
