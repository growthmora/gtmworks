-- The approval backfill this checked was dropped by 20270609000001_old_board_dropped_cutover.sql (#1296), whose own
-- check proves it gone.
select json_build_object(
 'anonymous_member_lookup_blocked',not has_function_privilege('anon','public.is_member(uuid)','EXECUTE'),
 'anonymous_member_removal_blocked',not has_function_privilege('anon','public.remove_member(uuid,uuid)','EXECUTE'),
 'anonymous_claim_blocked',not has_function_privilege('anon','public.claim_invitations()','EXECUTE'),
 -- set_language was dropped by 20270718037000_interface_choices_held_cutover.sql (#3700), so nobody can call it.
 'language_update_gone',to_regprocedure('public.set_language(text)') is null
);
