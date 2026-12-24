-- #4908: the Activity log takes a board archived and a board changed, and still keeps the lines of a board deleted before.
select json_build_object('board_acts',(select bool_and(position(quote_literal(act) in pg_get_constraintdef(oid))>0)
  from pg_constraint, unnest(array['board_archived','board_edited','board_deleted']) act where conrelid='public.company_audit'::regclass and conname='company_audit_action_check'));
