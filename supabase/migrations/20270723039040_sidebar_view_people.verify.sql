-- #3904: the sidebar view keeps an Administrator's People filter and Group by Person, and a non-Administrator's read
-- drops both. What the grouping falls back to is the default's: by day, and by status since #4434.
select json_build_object(
 'people_fields',position('"everyone","people"' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'person_group',position('"person"' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'people_list',position('"conversations":{"agents":null,"people":null}' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'everyone_boolean',position('value ? ''everyone''' in pg_get_functiondef('public.sidebar_view_fits(jsonb)'::regprocedure))>0,
 'read_drops_people',position('- ''everyone'' - ''people''' in pg_get_functiondef('public.sidebar_view_kept(uuid)'::regprocedure))>0,
 'read_drops_person_group',pg_get_functiondef('public.sidebar_view_kept(uuid)'::regprocedure) ~ '''group''=''person'' then ''\{"group":"(day|status)"\}''::jsonb'
);
