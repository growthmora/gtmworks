-- #4436: the sidebar view keeps that a person opened the Agents' names on a phone, and still refuses a fold it does not know.
select json_build_object(
 'names_on_phone',public.sidebar_view_fits('{"sections":{"folded":["agents","open:agents","projects","conversations"]}}'),
 'unknown_fold_refused',not public.sidebar_view_fits('{"sections":{"folded":["open:projects"]}}'),
 'saved_views_kept',public.sidebar_view_fits('{"saved":[{"id":"s","name":"Days","conversations":{"group":"label","then":"day"}}]}'),
 'unknown_part_refused',not public.sidebar_view_fits('{"other":{}}')
);
