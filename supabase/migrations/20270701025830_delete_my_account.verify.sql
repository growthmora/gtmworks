-- #2583: delete_my_account exists, runs as its owner, and only a signed-in role may call it.
select json_build_object(
 'function', to_regprocedure('public.delete_my_account()') is not null,
 'security_definer', (select prosecdef from pg_proc where oid = 'public.delete_my_account()'::regprocedure),
 'authenticated_may_call', has_function_privilege('authenticated','public.delete_my_account()','EXECUTE'),
 'anonymous_may_not', not has_function_privilege('anon','public.delete_my_account()','EXECUTE'));
