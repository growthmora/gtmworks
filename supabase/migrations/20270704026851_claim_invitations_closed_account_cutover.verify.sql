-- #2685: the invitation claim looks at a closed (deleted) account, and only a signed-in person may still call it.
select json_build_object(
 'claim_refuses_closed_account',position('banned_until' in pg_get_functiondef('public.claim_invitations()'::regprocedure))>0,
 'claim_kept',has_function_privilege('authenticated','public.claim_invitations()','execute')
  and not has_function_privilege('anon','public.claim_invitations()','execute'));
