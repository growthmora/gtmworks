-- The function that saved a person's language was dropped by 20270718037000_interface_choices_held_cutover.sql (#3700, ADR 0070),
-- whose own check proves it gone; the column it wrote stays, unread.
select json_build_object(
 'language_default', (select column_default = '''en''::text' and is_nullable='NO' from information_schema.columns where table_schema='public' and table_name='people' and column_name='language'),
 'people_rls', (select relrowsecurity from pg_class where oid='public.people'::regclass),
 'language_switch_dropped', to_regprocedure('public.set_language(text)') is null);
