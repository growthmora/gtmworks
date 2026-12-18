-- The function that saved a person's theme was dropped by 20270718037000_interface_choices_held_cutover.sql (#3700, ADR 0070),
-- whose own check proves it gone; the column it wrote stays, unread.
select json_build_object(
 'theme_nullable_default', (select is_nullable='YES' and column_default is null from information_schema.columns where table_schema='public' and table_name='people' and column_name='theme'),
 'people_rls', (select relrowsecurity from pg_class where oid='public.people'::regclass),
 'theme_switch_dropped', to_regprocedure('public.set_theme(text)') is null);
