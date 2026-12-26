-- #5283: a Task's rows keep its board's slug, a slug the Engine would not read is refused, both functions are the server's
-- alone and the ones that took no board are gone. This file runs against the final schema.
select json_build_object(
 'board_kept',(select bool_and(position('''board'',' in pg_get_functiondef(oid))>0) from pg_proc
  where oid in ('public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure,'public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)'::regprocedure)),
 'slug_checked',(select bool_and(position('^[a-z0-9][a-z0-9_-]{0,63}$' in pg_get_functiondef(oid))>0) from pg_proc
  where oid in ('public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure,'public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)'::regprocedure)),
 'server_only',(select bool_and(has_function_privilege('service_role',oid,'execute') and not has_function_privilege('authenticated',oid,'execute')
   and not has_function_privilege('anon',oid,'execute') and prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where oid in ('public.log_board_task(uuid,text,uuid,text,text,uuid,uuid,text)'::regprocedure,'public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text,text)'::regprocedure)),
 'boardless_gone',to_regprocedure('public.log_board_task(uuid,text,uuid,text,text,uuid,uuid)') is null
  and to_regprocedure('public.log_kanban_card_made(uuid,uuid,text,text,text,uuid,text)') is null
);
