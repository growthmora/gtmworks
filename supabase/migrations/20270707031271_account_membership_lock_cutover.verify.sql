-- #3127: the invitation claim takes the person's lock on their auth.users row and still refuses a closed account.
select json_build_object(
 'invitation_claim_locks_person',pg_get_functiondef('public.claim_invitations()'::regprocedure) ~ 'from auth\.users u where u\.id=auth\.uid\(\) for share',
 'invitation_claim_refuses_closed_account',position('banned_until' in pg_get_functiondef('public.claim_invitations()'::regprocedure))>0);
