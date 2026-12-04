-- The three replaced functions and the read policies this checked were dropped by
-- 20270609000001_old_board_dropped_cutover.sql (#1296), whose own check proves them gone.
select json_build_object(
 'waiting_list_reads_under_the_rules',(select not prosecdef from pg_proc where oid='public.waiting_list(uuid)'::regprocedure)
);
