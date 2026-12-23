-- #952: only an Administrator adds a Person to a Company, at the table as at the page. Every way in the app offers asks
-- it already (make_invite_link, add_company_member); the table's own policy still let any Member who manages the Company
-- write one.
alter policy member_insert on public.members with check (public.is_company_owner(company_id));

-- A Screen note is its person's while they are a Member of its Company, as the table's own policy reads it: one removed
-- sends no note back and answers none.
create or replace function public.send_back_screen_note(n uuid, new_words text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare me uuid := auth.uid(); note public.screen_notes; said text := btrim(coalesce(new_words,''));
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 select * into note from public.screen_notes where id = n for update;
 if not found or note.person_id <> me or not public.is_member(note.company_id) then raise exception 'screenNoteNotFound' using errcode = 'P0002'; end if;
 if note.state not in ('ready','live') then raise exception 'screenNoteNotLive' using errcode = '42501'; end if;
 if said = '' then raise exception 'screenNoteWordsRequired' using errcode = '22023'; end if;
 if char_length(said) > 5000 then raise exception 'screenNoteTooLong' using errcode = '22023'; end if;
 update public.screen_notes set
  words = case when char_length(btrim(note.words)) = 0 then said else btrim(note.words) || E'\n' || said end,
  state = 'sent', sent_at = now(), sent_back_at = now(), sent_back_count = sent_back_count + 1,
  ready_at = null, live_at = null, state_link = null, question = null, answer = null, reason = null, closed_at = null,
  updated_at = now()
 where id = n;
end $$;

create or replace function public.answer_screen_note(n uuid, given_answer text) RETURNS void
    LANGUAGE plpgsql SECURITY DEFINER
    SET search_path TO ''
    AS $$
declare me uuid := auth.uid(); note public.screen_notes; said text := btrim(coalesce(given_answer,''));
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 select * into note from public.screen_notes where id = n for update;
 if not found or note.person_id <> me or not public.is_member(note.company_id) then raise exception 'screenNoteNotFound' using errcode = 'P0002'; end if;
 if note.state <> 'needs_answer' then raise exception 'screenNoteNotWaiting' using errcode = '42501'; end if;
 if said = '' then raise exception 'screenNoteWordsRequired' using errcode = '22023'; end if;
 if char_length(said) > 5000 then raise exception 'screenNoteTooLong' using errcode = '22023'; end if;
 update public.screen_notes set answer = said, state = 'sent', sent_at = now(), updated_at = now() where id = n;
end $$;
