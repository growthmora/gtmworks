-- #3994: an Invite link joins whoever holds it, and still recovers an account for the Person it names alone.
select json_build_object(
 'joins_its_holder',position('inviteLinkOtherPerson' in pg_get_functiondef('public.claim_invite_link(text,uuid,text,text)'::regprocedure))=0,
 'recovers_its_own',position('l.person_id=u.id' in pg_get_functiondef('public.invite_link_recoverable_account(text,text)'::regprocedure))>0,
 'server_only',has_function_privilege('service_role','public.claim_invite_link(text,uuid,text,text)','execute')
  and not has_function_privilege('authenticated','public.claim_invite_link(text,uuid,text,text)','execute')
);
