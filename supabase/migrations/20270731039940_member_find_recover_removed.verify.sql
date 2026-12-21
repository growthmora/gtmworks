-- #3994: the new functions are security definer with an empty search path, the recovery ask is the server's alone,
-- a bound link never claims another Person, and a removed Company or hidden Agent answers only the signed-in person.
select json_build_object(
 'recovery_server_only',has_function_privilege('service_role','public.invite_link_recoverable_account(text,text)','execute')
  and not has_function_privilege('authenticated','public.invite_link_recoverable_account(text,text)','execute')
  and not has_function_privilege('anon','public.invite_link_recoverable_account(text,text)','execute')
  and position('l.person_id=u.id' in pg_get_functiondef('public.invite_link_recoverable_account(text,text)'::regprocedure))>0
  and position('m.removed_at is null' in pg_get_functiondef('public.invite_link_recoverable_account(text,text)'::regprocedure))>0
  and position('install_owner' in pg_get_functiondef('public.invite_link_recoverable_account(text,text)'::regprocedure))>0,
 'claim_binds_person',position('link.person_id<>person' in pg_get_functiondef('public.claim_invite_link(text,uuid,text,text)'::regprocedure))>0,
 'removed_company_signed_in',has_function_privilege('authenticated','public.removed_company(text)','execute')
  and not has_function_privilege('anon','public.removed_company(text)','execute')
  and position('m.person_id=auth.uid()' in pg_get_functiondef('public.removed_company(text)'::regprocedure))>0
  and position('m.removed_at is not null' in pg_get_functiondef('public.removed_company(text)'::regprocedure))>0
  and position('target_slug is null' in pg_get_functiondef('public.removed_company(text)'::regprocedure))>0,
 'hidden_agent_needs_audit',has_function_privilege('authenticated','public.agent_hidden_from(uuid,uuid)','execute')
  and not has_function_privilege('anon','public.agent_hidden_from(uuid,uuid)','execute')
  and position('HIDE_AGENT' in pg_get_functiondef('public.agent_hidden_from(uuid,uuid)'::regprocedure))>0
  and position('public.is_member(c)' in pg_get_functiondef('public.agent_hidden_from(uuid,uuid)'::regprocedure))>0,
 'invite_names_former_member',position('having count(*)=1' in pg_get_functiondef('public.make_invite_link(uuid,text,text,uuid[],text)'::regprocedure))>0
  and position('removed_at is not null' in pg_get_functiondef('public.make_invite_link(uuid,text,text,uuid[],text)'::regprocedure))>0
);
