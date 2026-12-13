-- #3028 (was #2925): the send's check says whether it wrote the row.
select json_build_object(
 'made_said',(select prosrc like '%''made'',made%' from pg_proc where oid='public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure),
 -- a send that finds the row moves it past created_at whatever its transaction's clock.
 'later_send_moves',(select prosrc like '%created_at+interval ''1 microsecond''%' from pg_proc where oid='public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure)
);
