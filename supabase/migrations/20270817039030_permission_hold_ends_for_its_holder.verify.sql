-- #3903: the hold of an Always allow ends for whoever holds it, in another person's Conversation too.
select json_build_object(
 'hold_ends_for_its_holder',(select prosrc like '%h.held_by=auth.uid()%' and prosrc not like '%v.person_id%' from pg_proc where oid='public.end_permission_delivery(uuid,uuid,timestamptz)'::regprocedure)
);
