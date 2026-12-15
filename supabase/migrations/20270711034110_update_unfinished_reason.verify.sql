-- #3411: a failed update row can say the update waits to be finished (unfinished), beside the reasons it had, and nothing
-- else.
select json_build_object(
 'unfinished_reason',(select pg_get_constraintdef(oid) from pg_constraint where conname='install_updates_reason_check')
  like '%unfinished%',
 'only_known_reasons',(select pg_get_constraintdef(oid) from pg_constraint where conname='install_updates_reason_check')
  like '%space%interrupted%unfinished%'
);
