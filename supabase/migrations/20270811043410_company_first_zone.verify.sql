-- #4341: a new Company's time zone has a place to wait for its main profile, and is a zone's name or nothing.
select json_build_object(
 'held_until_given',exists(select 1 from information_schema.columns where table_schema='public' and table_name='companies' and column_name='first_zone' and is_nullable='YES'),
 'a_name_only',exists(select 1 from pg_constraint where conrelid='public.companies'::regclass and conname='companies_first_zone_check'),
 'held_and_cleared_by_the_server',has_column_privilege('service_role','public.companies','first_zone','select') and has_column_privilege('service_role','public.companies','first_zone','update')
);
