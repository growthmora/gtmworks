-- #5426: what a Routine starts after, set or removed on the screen, is an Administrator's alone.
-- This file runs against the final schema.
with it as (select pg_get_functiondef('public.check_routine_change(uuid,uuid,text,text,text,boolean)'::regprocedure) as body)
select json_build_object(
 'knows_the_acts',body ~ 'routine_after_set' and body ~ 'routine_after_removed',
 'administrator_only',body ~ 'is_company_owner'
) from it;
