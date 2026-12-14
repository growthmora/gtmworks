-- #3180: all three writers of an App's Activity line for one Company, Agent and App take the same lock and stamp their
-- row when they write it (clock_timestamp()), so a line never sorts after one Hermes saw later.
select json_build_object(
 'plain_locked',position('pg_advisory_xact_lock(hashtextextended(''app_connected_missing:' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid)'::regprocedure))>0,
 'unkeyed_locked',position('pg_advisory_xact_lock(hashtextextended(''app_connected_missing:' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid,text[])'::regprocedure))>0,
 'keyed_locked',position('pg_advisory_xact_lock(hashtextextended(''app_connected_missing:' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid,text[],text)'::regprocedure))>0,
 'plain_stamped_when_written',position('clock_timestamp()' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid)'::regprocedure))>0,
 'unkeyed_stamped_when_written',position('clock_timestamp()' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid,text[])'::regprocedure))>0,
 'keyed_stamped_when_written',position('clock_timestamp()' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid,text[],text)'::regprocedure))>0,
 'repair_locked',position('pg_advisory_xact_lock(hashtextextended(''app_connected_missing:' in pg_get_functiondef('public.record_app_connected_missing(uuid,text,uuid,text[],timestamp with time zone)'::regprocedure))>0,
 'turn_off_locked',position('pg_advisory_xact_lock(hashtextextended(''app_connected_missing:' in pg_get_functiondef('public.record_app_disconnected(uuid,text,uuid,text[],text,text)'::regprocedure))>0
);
