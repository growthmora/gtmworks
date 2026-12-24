-- #4594: a note sent back holds each writing whole, and a person removed since neither edits nor deletes one.
select json_build_object(
 'each_writing_has_room',(select pg_get_constraintdef(oid) like '%sent_back_count%' from pg_constraint where conname='screen_notes_words_check' and conrelid='public.screen_notes'::regclass),
 'edit_asks_for_a_member',(select prosrc like '%is_member%' from pg_proc where oid='public.edit_screen_note(uuid,text,text)'::regprocedure),
 'delete_asks_for_a_member',(select prosrc like '%is_member%' from pg_proc where oid='public.delete_screen_note(uuid)'::regprocedure)
);
