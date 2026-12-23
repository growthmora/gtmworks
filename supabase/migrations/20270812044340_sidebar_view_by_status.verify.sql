-- #4434: no view stands on the old default (by day, one line) but one too full to move, and the read of a Group by Person someone may no longer make
-- falls back to by status.
select json_build_object(
 'none_on_the_old_default',not exists(select 1 from public.sidebar_views where view->'conversations'->>'group'='day' and view->'conversations'->>'rows'='one' and coalesce(view->'conversations'->>'then','none')='none' and octet_length(view::text)<=65500),
 'person_falls_back_to_status',position('{"group":"status"}' in pg_get_functiondef('public.sidebar_view_kept(uuid)'::regprocedure))>0
);
