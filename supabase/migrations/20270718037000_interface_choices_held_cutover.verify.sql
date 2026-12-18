-- #3700: the language and theme switches are gone (ADR 0070); the columns that held the choices are kept, unread.
-- This file runs against the final schema.
select json_build_object(
 'no_language_switch',to_regprocedure('public.set_language(text)') is null,
 'no_theme_switch',to_regprocedure('public.set_theme(text)') is null,
 'choices_kept',(select count(*)=2 from information_schema.columns where table_schema='public' and table_name='people' and column_name in ('language','theme'))
);
