begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- #1159 (spec #1050): an Administrator edits a Business line's name and description. The new text passes the same check as
-- a line made (business_lines.sql); each edit is one row of the Company's log under their name, naming the slug its Cards
-- keep and its name before and after. A Manager and a Viewer are refused, and a refusal writes no row.
create function pg_temp.edit_rows() returns jsonb language sql security definer as $$
 select coalesce(jsonb_agg(jsonb_build_array(details,actor_id,actor_name) order by id),'[]'::jsonb) from public.company_log
  where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and action='business_line_edited';
$$;
grant execute on function pg_temp.edit_rows() to authenticated;
set local role authenticated;

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.log_business_line_edit('10000000-0000-0000-0000-000000000001','rs-learning','RS Learning','RS Platform')$$,'the Owner logs a rename');
select is(pg_temp.edit_rows(),jsonb_build_array(jsonb_build_array(jsonb_build_object('slug','rs-learning','old_name','RS Learning','name','RS Platform'),'20000000-0000-0000-0000-000000000001',
 (select name from public.people where id='20000000-0000-0000-0000-000000000001'))),'one log row names the slug, the old name, the new one and who edited it');
select lives_ok($$select public.log_business_line_edit('10000000-0000-0000-0000-000000000001','rs-learning','RS Platform','RS Platform')$$,'a description changed alone keeps the name on both sides');
select throws_ok($$select public.log_business_line_edit('10000000-0000-0000-0000-000000000001','none','Whole','Whole')$$,'22023','businessLineInvalid','none is no slug');
select throws_ok($$select public.log_business_line_edit('10000000-0000-0000-0000-000000000001','rs-learning','RS Platform',repeat('n',41))$$,'22023','businessLineInvalid','a name is 40 characters at most');
select throws_ok($$select public.log_business_line_edit('10000000-0000-0000-0000-000000000001','rs-learning',null,'RS Platform')$$,'22023','businessLineInvalid','the old name is given');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.log_business_line_edit('10000000-0000-0000-0000-000000000001','rs-learning','RS Platform','Taken')$$,'42501','businessLineNotAllowed','a Manager edits no line');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.log_business_line_edit('10000000-0000-0000-0000-000000000001','rs-learning','RS Platform','Taken')$$,'42501','businessLineNotAllowed','nor does a Viewer');
select is(jsonb_array_length(pg_temp.edit_rows()),2,'a refusal writes no row');

select * from finish();
rollback;
