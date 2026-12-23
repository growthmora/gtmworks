-- #2140: an Administrator who ends a Member's Outside assistant is in the Activity log, as every other act on a Member's way
-- in is (a password link, an invite link, a removal). It is read by those who may end one, and by the Member it was ended
-- for, who otherwise finds it refused with nothing saying why. A press that ended nothing writes nothing.
create or replace function public.revoke_company_outside_assistant(c uuid, person uuid, client uuid, granted timestamp with time zone) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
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
 insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,person_id,action,details,source,source_id,created_at)
  values(c,auth.uid(),public.log_actor_kind(c,auth.uid()),(select name from public.people where id=auth.uid()),'member',person,'assistant_ended',
   jsonb_build_object('person_name',(select name from public.people where id=person),'assistant',(select left(client_name,120) from auth.oauth_clients where id=client),'private','owners','teller',person),
   'company_links',nextval('public.company_link_log_seq'),now());
end $$;
