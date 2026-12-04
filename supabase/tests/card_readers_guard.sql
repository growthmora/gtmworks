begin;
create extension if not exists pgtap with schema extensions;
select plan(1);
-- #228: a function that runs as its owner names every table it reads with its schema, so no caller steers what it reads.
-- The old board's part of this test left with its tables (#1296).
select ok(not exists(select 1 from pg_proc p where p.pronamespace='public'::regnamespace and p.prosecdef
  and (not coalesce(p.proconfig,'{}') && array['search_path=""'] or regexp_replace(regexp_replace(p.prosrc,'/\*.*?\*/',' ','g'),'--[^\n]*',' ','g') ~* '\yexecute\y')),
 'every function that runs as its owner has an empty search path and no dynamic SQL, so every table it reads is named with its schema in its body');
select * from finish();
rollback;
