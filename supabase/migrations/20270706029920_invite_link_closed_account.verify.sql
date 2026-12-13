-- #2992: an Invite or Guest link's claim looks at a closed (deleted) account, and only the server still spends a link.
select json_build_object(
 'link_claim_refuses_closed_account',position('banned_until' in pg_get_functiondef('public.claim_invite_link(text,uuid,text,text)'::regprocedure))>0,
 'link_claim_server_only',has_function_privilege('service_role','public.claim_invite_link(text,uuid,text,text)','execute')
  and not has_function_privilege('authenticated','public.claim_invite_link(text,uuid,text,text)','execute')
  and not has_function_privilege('anon','public.claim_invite_link(text,uuid,text,text)','execute'));
