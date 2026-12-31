begin;
create extension if not exists pgtap with schema extensions;
select plan(17);
-- #1157 (spec #1050): a Business line is the Company's shared Skills in its Engine, so the database keeps no line. Only an
-- active Owner (Administrator) passes the check of a line's name and description, given back trimmed, and each line
-- made is one row of the Company's log under their name, naming its slug and its name. A Manager, a Contributor and a
-- Viewer are refused by both, and a refusal writes no row.
select hasnt_table('public','business_lines','no table keeps the lines');
create function pg_temp.line_rows() returns jsonb language sql security definer as $$
 select coalesce(jsonb_agg(jsonb_build_array(details,actor_id,actor_name) order by id),'[]'::jsonb) from public.company_log
  where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and action='business_line_made';
$$;
grant execute on function pg_temp.line_rows() to authenticated;
set local role authenticated;

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.check_business_line('10000000-0000-0000-0000-000000000001',E'  PQ Learning \n',' The online platform. '),
 jsonb_build_object('name','PQ Learning','description','The online platform.'),'the Owner''s line passes, trimmed');
select throws_ok($$select public.check_business_line('10000000-0000-0000-0000-000000000001','  ','Platform')$$,'22023','businessLineEmpty','a name is given');
select throws_ok($$select public.check_business_line('10000000-0000-0000-0000-000000000001','PQ Learning',null)$$,'22023','businessLineEmpty','a description is given');
select throws_ok($$select public.check_business_line('10000000-0000-0000-0000-000000000001',repeat('n',41),'Platform')$$,'22023','businessLineTooLong','a name is 40 characters at most');
select throws_ok($$select public.check_business_line('10000000-0000-0000-0000-000000000001','PQ Learning',repeat('d',161))$$,'22023','businessLineTooLong','a description is 160 characters at most');
select lives_ok($$select public.check_business_line('10000000-0000-0000-0000-000000000001',repeat('ő',40),repeat('ő',160))$$,'a letter outside ASCII counts as one character');
select throws_ok($$select public.check_business_line('10000000-0000-0000-0000-000000000001','PQ Learning',E'Platform\nand more')$$,'22023','businessLineInvalid','each is one line');
select throws_ok($$select public.check_business_line('10000000-0000-0000-0000-000000000001','PQ Learning','key sk-proj-abcdefghijklmnopqrstuvwxyz0123456789')$$,'22023','businessLineSecret','a secret is kept out');
select lives_ok($$select public.log_business_line('10000000-0000-0000-0000-000000000001','pq-learning','PQ Learning')$$,'the Owner logs the line made');
select is(pg_temp.line_rows(),jsonb_build_array(jsonb_build_array(jsonb_build_object('slug','pq-learning','name','PQ Learning'),'20000000-0000-0000-0000-000000000001',
 (select name from public.people where id='20000000-0000-0000-0000-000000000001'))),'one log row names the slug, the name and who made it');
select throws_ok($$select public.log_business_line('10000000-0000-0000-0000-000000000001','none','Whole')$$,'22023','businessLineInvalid','none is no slug');
select throws_ok($$select public.log_business_line('10000000-0000-0000-0000-000000000001','PQ Learning','PQ Learning')$$,'22023','businessLineInvalid','a slug is lowercase parts joined by hyphens');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.check_business_line('10000000-0000-0000-0000-000000000001','Courses','Offline')$$,'42501','businessLineNotAllowed','a Manager makes no line');
select throws_ok($$select public.log_business_line('10000000-0000-0000-0000-000000000001','courses','Courses')$$,'42501','businessLineNotAllowed','nor logs one');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.check_business_line('10000000-0000-0000-0000-000000000001','Courses','Offline')$$,'42501','businessLineNotAllowed','a Viewer makes no line');
select is(jsonb_array_length(pg_temp.line_rows()),1,'a refusal writes no row');

select * from finish();
rollback;
