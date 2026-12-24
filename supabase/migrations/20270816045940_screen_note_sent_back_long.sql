-- #4594: "Still not fixed" adds what the person writes to the note's own words (send_back_screen_note), and each writing may
-- hold 5,000 characters; the table allowed 5,000 for all of them together, so a long note could no longer be sent back.
-- Each time it was sent back leaves room for as many again, and the line between.
alter table public.screen_notes drop constraint screen_notes_check1, drop constraint screen_notes_words_check;
alter table public.screen_notes
 add constraint screen_notes_check1 check (state = 'saved' or char_length(btrim(words)) >= 1 or voice_error is not null),
 add constraint screen_notes_words_check check (char_length(words) <= 5000 + 5001 * sent_back_count);

-- Editing and deleting a note ask for a Member, as sending back and answering do: one removed since writes nothing more.
create or replace function public.edit_screen_note(n uuid, w text, voice_error_text text DEFAULT NULL::text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare me uuid := auth.uid(); note public.screen_notes; cleaned text := btrim(coalesce(w,''));
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 select * into note from public.screen_notes where id = n for update;
 if not found or note.person_id <> me or not public.is_member(note.company_id) then raise exception 'screenNoteNotFound' using errcode = 'P0002'; end if;
 if note.state <> 'saved' then raise exception 'screenNoteNotEditable' using errcode = '42501'; end if;
 if char_length(cleaned) > 5000 then raise exception 'screenNoteTooLong' using errcode = '22023'; end if;
 if cleaned = '' and voice_error_text is null then raise exception 'screenNoteWordsRequired' using errcode = '22023'; end if;
 if voice_error_text is not null and voice_error_text not in ('no_words','failed') then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 update public.screen_notes set words = cleaned,
  voice_error = case when cleaned = '' then voice_error_text else null end, updated_at = now() where id = n;
end $$;

create or replace function public.delete_screen_note(n uuid) RETURNS text
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare me uuid := auth.uid(); note public.screen_notes;
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 select * into note from public.screen_notes where id = n for update;
 if not found or note.person_id <> me or not public.is_member(note.company_id) then raise exception 'screenNoteNotFound' using errcode = 'P0002'; end if;
 if note.state <> 'saved' then raise exception 'screenNoteNotEditable' using errcode = '42501'; end if;
 delete from public.screen_notes where id = n;
 return note.picture;
end $$;
