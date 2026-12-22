-- #99202 (lab): posts and their history are reached through functions alone; a person's functions check the person, and
-- the ones that take an actor are nobody's to call.
select json_build_object(
 'tables_private',(select bool_and(relrowsecurity) from pg_class where oid in ('public.posts'::regclass,'public.post_events'::regclass))
  and not has_table_privilege('authenticated','public.posts','select') and not has_table_privilege('anon','public.posts','select')
  and not has_table_privilege('authenticated','public.post_events','select') and not has_table_privilege('anon','public.post_events','select'),
 'functions_definer',(select bool_and(prosecdef and proconfig @> array['search_path=""']) from pg_proc
  where pronamespace='public'::regnamespace and proname in ('post_json','post_note','post_put','post_do','can_publish_posts','posts_read','post_save','post_act','post_count','post_history')),
 'actors_closed',not has_function_privilege('authenticated','public.post_put(uuid,uuid,uuid,boolean,uuid,jsonb,timestamptz,integer)','execute')
  and not has_function_privilege('authenticated','public.post_do(uuid,uuid,uuid,uuid,text,text,text,integer)','execute'),
 'members_reach',has_function_privilege('authenticated','public.posts_read(uuid,text)','execute')
  and has_function_privilege('authenticated','public.post_save(uuid,uuid,jsonb,timestamptz,integer)','execute')
  and has_function_privilege('authenticated','public.post_act(uuid,uuid,text,text,text,integer)','execute'),
 'strangers_do_not',not has_function_privilege('anon','public.posts_read(uuid,text)','execute')
  and not has_function_privilege('anon','public.post_save(uuid,uuid,jsonb,timestamptz,integer)','execute'),
 'bucket_private',(select not public from storage.buckets where id='studio')
);
