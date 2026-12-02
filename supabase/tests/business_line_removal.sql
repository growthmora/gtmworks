begin;
create extension if not exists pgtap with schema extensions;
select plan(10);
-- #1160 (spec #1050): an Administrator removes a Business line no open Card carries. Only they may count its Cards or
-- remove it; each removal is one row of the Company's log under their name, naming the slug its archived Cards keep and
-- the name it had. A Manager and a Viewer are refused, and a refusal writes no row.
create function pg_temp.removal_rows() returns jsonb language sql security definer as $$
 select coalesce(jsonb_agg(jsonb_build_array(details,actor_id,actor_name) order by id),'[]'::jsonb) from public.company_log
  where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and action='business_line_removed';
$$;
grant execute on function pg_temp.removal_rows() to authenticated;
set local role authenticated;

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.check_business_line_removal('10000000-0000-0000-0000-000000000001')$$,'an Administrator may remove a line');
select lives_ok($$select public.log_business_line_removal('10000000-0000-0000-0000-000000000001','rs-learning','RS Learning')$$,'an Administrator logs a removal');
select is(pg_temp.removal_rows(),jsonb_build_array(jsonb_build_array(jsonb_build_object('slug','rs-learning','name','RS Learning'),'20000000-0000-0000-0000-000000000001',
 (select name from public.people where id='20000000-0000-0000-0000-000000000001'))),'one log row names the slug, the name it had and who removed it');
select throws_ok($$select public.log_business_line_removal('10000000-0000-0000-0000-000000000001','none','Whole')$$,'22023','businessLineInvalid','none is no slug');
select throws_ok($$select public.log_business_line_removal('10000000-0000-0000-0000-000000000001','rs-learning',null)$$,'22023','businessLineInvalid','the name is given');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.check_business_line_removal('10000000-0000-0000-0000-000000000001')$$,'42501','businessLineNotAllowed','a Manager removes no line');
select throws_ok($$select public.log_business_line_removal('10000000-0000-0000-0000-000000000001','courses','Courses')$$,'42501','businessLineNotAllowed','nor logs one');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.check_business_line_removal('10000000-0000-0000-0000-000000000001')$$,'42501','businessLineNotAllowed','nor does a Viewer');
select throws_ok($$select public.log_business_line_removal('10000000-0000-0000-0000-000000000001','courses','Courses')$$,'42501','businessLineNotAllowed','nor logs one');
select is(jsonb_array_length(pg_temp.removal_rows()),1,'a refusal writes no row');

select * from finish();
rollback;
