-- #3028 (was #2925): the send's check says whether it wrote the row.
select json_build_object(
 'made_said',(select prosrc like '%''made'',made%' from pg_proc where oid='public.start_engine_conversation(uuid,uuid,uuid,text)'::regprocedure)
);
