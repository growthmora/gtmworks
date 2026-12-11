-- #2582: the username and bio columns, their shape checks and unique index, the one policy that lets a person edit their own
-- row and the column grant that limits it to those two, and the Plan board's view reading them.
select json_build_object(
 'columns_nullable', (select count(*) = 2 and bool_and(is_nullable='YES') from information_schema.columns where table_schema='public' and table_name='people' and column_name in ('username','bio')),
 'username_unique', exists(select 1 from pg_indexes where schemaname='public' and tablename='people' and indexname='people_username_key' and indexdef like 'CREATE UNIQUE INDEX%'),
 'shape_checks', (select count(*) = 2 from pg_constraint where conrelid='public.people'::regclass and conname in ('people_username_check','people_bio_check')),
 'people_rls', (select relrowsecurity from pg_class where oid='public.people'::regclass),
 'edit_policy_own_row', (select count(*) = 1 from pg_policies where schemaname='public' and tablename='people' and policyname='person_edit_own' and cmd='UPDATE' and roles = '{authenticated}'),
 'authenticated_updates_only_two', has_column_privilege('authenticated','public.people','username','UPDATE') and has_column_privilege('authenticated','public.people','bio','UPDATE')
   and not has_column_privilege('authenticated','public.people','name','UPDATE') and not has_column_privilege('authenticated','public.people','language','UPDATE') and not has_column_privilege('authenticated','public.people','theme','UPDATE'),
 'anonymous_updates_nothing', not has_table_privilege('anon','public.people','UPDATE') and not has_column_privilege('anon','public.people','username','UPDATE'),
 'plan_board_reads_both', (select count(*) = 2 from information_schema.columns where table_schema='plan_board' and table_name='people' and column_name in ('username','bio')));
