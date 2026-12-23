-- #4275: the worker's Screen notes picture pass (lib/screen-note-pictures.mjs) runs as service_role: it reads live and
-- closed notes, clears a picture past its thirty days, and queues the path on screen_note_picture_drops for removal from
-- the private bucket. The role had no access to the notes table and no insert on the drop list, so every pass stopped at
-- "permission denied for table screen_notes" and pictures past their time stayed in the bucket.
grant select on public.screen_notes to service_role;
grant update (picture, picture_deleted_at, updated_at) on public.screen_notes to service_role;
grant insert on public.screen_note_picture_drops to service_role;
