-- #3180: all three writers of an App's Activity line for one Company, Agent and App take the same lock and stamp their
-- row when they write it (clock_timestamp()), so a line never sorts after one Hermes saw later. The Write the line
-- step's corrected Off takes it too, is marked as written later, and is allowed on a turn-off rather than an Add alone.
select json_build_object(
 'plain_locked',position('pg_advisory_xact_lock(hashtextextended(''app_connected_missing:' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid)'::regprocedure))>0,
 'unkeyed_locked',position('pg_advisory_xact_lock(hashtextextended(''app_connected_missing:' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid,text[])'::regprocedure))>0,
 'keyed_locked',position('pg_advisory_xact_lock(hashtextextended(''app_connected_missing:' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid,text[],text)'::regprocedure))>0,
 'plain_stamped_when_written',position('clock_timestamp()' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid)'::regprocedure))>0,
 'unkeyed_stamped_when_written',position('clock_timestamp()' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid,text[])'::regprocedure))>0,
 'keyed_stamped_when_written',position('clock_timestamp()' in pg_get_functiondef('public.record_app_connected(uuid,text,uuid,text[],text)'::regprocedure))>0,
 'repair_locked',position('pg_advisory_xact_lock(hashtextextended(''app_connected_missing:' in pg_get_functiondef('public.record_app_connected_missing(uuid,text,uuid,text[],timestamp with time zone)'::regprocedure))>0,
 'turn_off_locked',position('pg_advisory_xact_lock(hashtextextended(''app_connected_missing:' in pg_get_functiondef('public.record_app_disconnected(uuid,text,uuid,text[],text,text)'::regprocedure))>0,
 'correction_locked',position('pg_advisory_xact_lock(hashtextextended(''app_connected_missing:' in pg_get_functiondef('public.record_app_disconnected_missing(uuid,text,uuid,text[],text,text)'::regprocedure))>0,
 'correction_names_the_repair',position('recorded_later' in pg_get_functiondef('public.record_app_disconnected_missing(uuid,text,uuid,text[],text,text)'::regprocedure))>0,
 'correction_only_after_the_repair',position('latest.later is distinct from ''true''' in pg_get_functiondef('public.record_app_disconnected_missing(uuid,text,uuid,text[],text,text)'::regprocedure))>0,
 'turn_off_skips_the_correction',position('latest.created_at>=after-interval ''5 seconds''' in pg_get_functiondef('public.record_app_disconnected(uuid,text,uuid,text[],text,text,timestamptz)'::regprocedure))>0
  and position('latest.now is not distinct from now' in pg_get_functiondef('public.record_app_disconnected(uuid,text,uuid,text[],text,text,timestamptz)'::regprocedure))>0,
 'turn_off_keeps_its_old_form',to_regprocedure('public.record_app_disconnected(uuid,text,uuid,text[],text,text)') is not null,
 'a_later_off_is_allowed',(select pg_get_constraintdef(oid)~'app_disconnected' from pg_constraint where conname='company_audit_app_recorded_later' and conrelid='public.company_audit'::regclass)
);
