-- #3127: Delete account and every write that gives an existing person a membership, or hands them the install, take the
-- same lock on the person's auth.users row, and the handover refuses a closed account by its banned_until.
select json_build_object(
 'deletion_locks_person',pg_get_functiondef('public.delete_my_account()'::regprocedure) ~ 'from auth\.users where id = me for no key update',
 'company_add_locks_person',pg_get_functiondef('public.create_company_with_owner(uuid,text,uuid,text,text,text)'::regprocedure) ~ 'from auth\.users u where u\.id=person for share',
 'member_add_locks_person',pg_get_functiondef('public.add_company_member(uuid,uuid,text,uuid[])'::regprocedure) ~ 'from auth\.users u where u\.id=person for share',
 'link_claim_locks_person',pg_get_functiondef('public.claim_invite_link(text,uuid,text,text)'::regprocedure) ~ 'from auth\.users u where u\.id=person for share',
 'handover_locks_person',pg_get_functiondef('public.set_install_owner(uuid)'::regprocedure) ~ 'from auth\.users u where u\.id=person for share',
 'handover_refuses_closed_account',pg_get_functiondef('public.set_install_owner(uuid)'::regprocedure) ~ 'banned>now\(\)');
