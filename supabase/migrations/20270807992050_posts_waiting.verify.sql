-- #99205 (lab): Waiting on you names the post a row is of, and only a signed-in Member reads the posts that wait on them.
select json_build_object(
 'list_names_post',(select 'post_id'=any(proargnames) from pg_proc where oid='public.waiting_list(uuid)'::regprocedure),
 'reads_name_post',(select prosrc like '%created_at,post_id,n)%' from pg_proc where oid='public.company_page_reads(text)'::regprocedure),
 'members_only',has_function_privilege('authenticated','public.posts_waiting(uuid)','execute') and not has_function_privilege('anon','public.posts_waiting(uuid)','execute'),
 'fixed_path',(select bool_and(proconfig::text like '%search_path%') from pg_proc where proname in ('posts_waiting','waiting_list') and pronamespace='public'::regnamespace)
);
