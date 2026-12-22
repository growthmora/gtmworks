-- #4104 (spec #4103, ADR 0077): Screen notes are what a Member says about one spot of gtmworks itself: the words, what
-- they pointed at, the page without its Company slug, the viewport, the running version, the page's last ten errors and a
-- picture in the private `screen-notes` bucket. About people (ADR 0039 home 3): who said it, who approved it, and what
-- became of it. One table keeps every note and the times its states changed, so the median from sent to ready and the count
-- sent back are read from it. Pictures are dropped thirty days after a note is live or closed, its words kept; every
-- deleted row puts its picture on the drop list for the worker, as account and Company deletion take their notes.
create table public.screen_notes (
 id uuid primary key default gen_random_uuid(),
 company_id uuid not null references public.companies(id) on delete cascade,
 person_id uuid not null references public.people(id) on delete cascade,
 session_id uuid not null,
 words text not null default '' check (char_length(words) <= 5000),
 picked_kind text not null check (picked_kind in ('element','area','page')),
 picked_name text not null check (char_length(picked_name) between 1 and 500),
 picked_role text check (picked_role is null or char_length(picked_role) <= 100),
 picked_markup text check (picked_markup is null or char_length(picked_markup) <= 2000),
 picked_box jsonb,
 page_path text not null check (char_length(page_path) between 1 and 500),
 viewport jsonb not null,
 version text not null check (char_length(version) between 1 and 100),
 errors jsonb not null default '[]'::jsonb check (jsonb_typeof(errors) = 'array' and jsonb_array_length(errors) <= 10),
 picture text check (picture is null or (
  split_part(picture,'/',1) = company_id::text and split_part(picture,'/',2) = person_id::text
  and picture ~ ('^' || company_id::text || '/' || person_id::text || '/[0-9a-f]{32}\.(png|jpg|jpeg|webp)$'))),
 picture_failed boolean not null default false,
 picture_deleted_at timestamptz,
 voice_error text check (voice_error is null or voice_error in ('no_words','failed')),
 state text not null default 'saved' check (state in ('saved','waiting','sent','building','ready','live','needs_answer','idea','closed')),
 state_link text check (state_link is null or char_length(state_link) between 1 and 2000),
 question text check (question is null or char_length(question) between 1 and 2000),
 answer text check (answer is null or char_length(answer) between 1 and 5000),
 reason text check (reason is null or char_length(reason) between 1 and 2000),
 approved_by uuid references public.people(id),
 made_at timestamptz not null default now(),
 sent_at timestamptz,
 approved_at timestamptz,
 ready_at timestamptz,
 live_at timestamptz,
 sent_back_at timestamptz,
 sent_back_count integer not null default 0 check (sent_back_count >= 0),
 closed_at timestamptz,
 updated_at timestamptz not null default now(),
 check (state = 'saved' or char_length(btrim(words)) between 1 and 5000 or voice_error is not null),
 check (state <> 'needs_answer' or (question is not null and char_length(btrim(question)) > 0)),
 check (state <> 'closed' or (reason is not null and char_length(btrim(reason)) > 0))
);
create index screen_notes_company on public.screen_notes(company_id, made_at desc, id desc);
create index screen_notes_person on public.screen_notes(person_id, made_at desc, id desc);
create index screen_notes_session on public.screen_notes(person_id, session_id, made_at);
create index screen_notes_pictures on public.screen_notes(closed_at, live_at) where picture is not null;
comment on table public.screen_notes is 'Screen notes a Member left about gtmworks itself: words, what they pointed at, page, viewport, version, errors, picture, who said it, who approved it and what became of it (#4104).';

-- Pictures a deleted, erased or expired note let go of: the worker removes each from the private bucket.
create table public.screen_note_picture_drops (
 path text primary key,
 dropped_at timestamptz not null default now()
);
comment on table public.screen_note_picture_drops is 'Screen note pictures a deleted, erased or expired note let go of, waiting for the worker to remove them from the private `screen-notes` bucket (#4104).';

alter table public.screen_notes enable row level security;
revoke all on public.screen_notes from public, anon, authenticated, service_role;
grant select on public.screen_notes to authenticated;
create policy screen_notes_read on public.screen_notes for select to authenticated using (
 public.is_member(company_id) and (person_id = auth.uid() or public.is_company_owner(company_id))
);

alter table public.screen_note_picture_drops enable row level security;
revoke all on public.screen_note_picture_drops from public, anon, authenticated;
grant select, delete on public.screen_note_picture_drops to service_role;

-- Every deleted note puts its picture on the drop list, whichever way it left (a Member, an account, a Company).
create function public.screen_note_picture_drop() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 if old.picture is not null then
  insert into public.screen_note_picture_drops(path) values (old.picture) on conflict (path) do nothing;
 end if;
 return old;
end $$;
revoke all on function public.screen_note_picture_drop() from public, anon, authenticated, service_role;
create trigger screen_note_picture_drop after delete on public.screen_notes for each row execute function public.screen_note_picture_drop();

-- The picture follows the note's own rule from a private bucket of at most 2 MB images: its owner or the Company's
-- Administrator reads and removes it, and its owner writes it in their own folder of their Company.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
 values ('screen-notes', 'screen-notes', false, 2097152, array['image/png','image/jpeg','image/webp']);
create policy screen_note_picture_read on storage.objects for select to authenticated using (
 bucket_id = 'screen-notes'
 and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' and (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$'
 and public.is_member(((storage.foldername(name))[1])::uuid)
 and (((storage.foldername(name))[2])::uuid = auth.uid() or public.is_company_owner(((storage.foldername(name))[1])::uuid))
);
create policy screen_note_picture_write on storage.objects for insert to authenticated with check (
 bucket_id = 'screen-notes'
 and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' and (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$'
 and ((storage.foldername(name))[2])::uuid = auth.uid()
 and public.is_member(((storage.foldername(name))[1])::uuid)
);
create policy screen_note_picture_remove on storage.objects for delete to authenticated using (
 bucket_id = 'screen-notes'
 and (storage.foldername(name))[1] ~ '^[0-9a-f-]{36}$' and (storage.foldername(name))[2] ~ '^[0-9a-f-]{36}$'
 and public.is_member(((storage.foldername(name))[1])::uuid)
 and (((storage.foldername(name))[2])::uuid = auth.uid() or public.is_company_owner(((storage.foldername(name))[1])::uuid))
);

-- Save a note, always as `saved`: a Member's own, in a Company they are an active Member of, never a Guest's.
create function public.save_screen_note(c uuid, s uuid, w text, kind text, name text, role text, markup text, box jsonb,
 path text, viewport jsonb, running_version text, page_errors jsonb, picture_path text, picture_failed_flag boolean,
 voice_error_text text) returns uuid
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); made uuid; cleaned text := btrim(coalesce(w,''));
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 if c is null or not public.is_member(c) then raise exception 'screenNoteNotAllowed' using errcode = '42501'; end if;
 if s is null then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 if kind not in ('element','area','page') then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 if name is null or char_length(btrim(name)) not between 1 and 500 then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 if path is null or char_length(path) not between 1 and 500 then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 if viewport is null or jsonb_typeof(viewport) <> 'object' then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 if running_version is null or char_length(running_version) not between 1 and 100 then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 if page_errors is null or jsonb_typeof(page_errors) <> 'array' or jsonb_array_length(page_errors) > 10 then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 if char_length(cleaned) > 5000 then raise exception 'screenNoteTooLong' using errcode = '22023'; end if;
 if cleaned = '' and voice_error_text is null then raise exception 'screenNoteWordsRequired' using errcode = '22023'; end if;
 if voice_error_text is not null and voice_error_text not in ('no_words','failed') then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 if picture_path is not null then
  if picture_path !~ ('^' || c::text || '/' || me::text || '/[0-9a-f]{32}\.(png|jpg|jpeg|webp)$') then
   raise exception 'screenNoteInvalid' using errcode = '22023';
  end if;
 end if;
 insert into public.screen_notes(company_id,person_id,session_id,words,picked_kind,picked_name,picked_role,picked_markup,picked_box,
  page_path,viewport,version,errors,picture,picture_failed,voice_error)
 values (c,me,s,cleaned,kind,btrim(name),nullif(btrim(coalesce(role,'')),''),nullif(coalesce(markup,''),''),box,
  path,viewport,running_version,page_errors,picture_path,coalesce(picture_failed_flag,false),voice_error_text)
 returning id into made;
 return made;
end $$;
revoke all on function public.save_screen_note(uuid,uuid,text,text,text,text,text,jsonb,text,jsonb,text,jsonb,text,boolean,text) from public, anon, service_role;
grant execute on function public.save_screen_note(uuid,uuid,text,text,text,text,text,jsonb,text,jsonb,text,jsonb,text,boolean,text) to authenticated;

-- Edit a saved note's words, its owner's alone, until it is handed to an assistant.
create function public.edit_screen_note(n uuid, w text, voice_error_text text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); note public.screen_notes; cleaned text := btrim(coalesce(w,''));
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 select * into note from public.screen_notes where id = n for update;
 if not found or note.person_id <> me then raise exception 'screenNoteNotFound' using errcode = 'P0002'; end if;
 if note.state <> 'saved' then raise exception 'screenNoteNotEditable' using errcode = '42501'; end if;
 if char_length(cleaned) > 5000 then raise exception 'screenNoteTooLong' using errcode = '22023'; end if;
 if cleaned = '' and voice_error_text is null then raise exception 'screenNoteWordsRequired' using errcode = '22023'; end if;
 if voice_error_text is not null and voice_error_text not in ('no_words','failed') then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 update public.screen_notes set words = cleaned,
  voice_error = case when cleaned = '' then voice_error_text else null end, updated_at = now() where id = n;
end $$;
revoke all on function public.edit_screen_note(uuid,text,text) from public, anon, service_role;
grant execute on function public.edit_screen_note(uuid,text,text) to authenticated;

-- Delete a saved note, its owner's alone; its picture goes on the drop list by the delete trigger.
create function public.delete_screen_note(n uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); note public.screen_notes;
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 select * into note from public.screen_notes where id = n for update;
 if not found or note.person_id <> me then raise exception 'screenNoteNotFound' using errcode = 'P0002'; end if;
 if note.state <> 'saved' then raise exception 'screenNoteNotEditable' using errcode = '42501'; end if;
 delete from public.screen_notes where id = n;
 return note.picture;
end $$;
revoke all on function public.delete_screen_note(uuid) from public, anon, service_role;
grant execute on function public.delete_screen_note(uuid) to authenticated;

-- Send one session's saved notes: an Administrator's go on as `sent`; another Member's wait as `waiting`.
create function public.send_screen_notes(c uuid, s uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); admin boolean; sent integer;
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 if c is null or not public.is_member(c) then raise exception 'screenNoteNotAllowed' using errcode = '42501'; end if;
 if s is null then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 admin := public.is_company_owner(c);
 update public.screen_notes n set
  state = case when admin then 'sent' else 'waiting' end,
  sent_at = case when admin then now() else n.sent_at end,
  approved_at = case when admin then now() else n.approved_at end,
  approved_by = case when admin then me else n.approved_by end,
  updated_at = now()
 where n.company_id = c and n.person_id = me and n.session_id = s and n.state = 'saved';
 get diagnostics sent = row_count;
 return sent;
end $$;
revoke all on function public.send_screen_notes(uuid,uuid) from public, anon, service_role;
grant execute on function public.send_screen_notes(uuid,uuid) to authenticated;

-- A session left alone counts as sent ten minutes after its newest note: worked out when the notes are read. An
-- Administrator's go on as `sent`, another Member's wait as `waiting`; a Member reading only sends their own, an
-- Administrator reading sends the Company's.
create function public.screen_notes_send_idle(c uuid) returns integer
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); admin boolean; changed integer;
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 if c is null or not public.is_member(c) then raise exception 'screenNoteNotAllowed' using errcode = '42501'; end if;
 admin := public.is_company_owner(c);
 with due as (
  select n.person_id, n.session_id from public.screen_notes n
  where n.company_id = c and n.state = 'saved'
   and (admin or n.person_id = me)
  group by n.person_id, n.session_id
  having max(n.made_at) <= now() - interval '10 minutes'
 ), admins as (
  select m.person_id from public.members m where m.company_id = c and m.role = 'owner' and m.removed_at is null
 ), going as (
  select d.person_id, d.session_id, exists(select 1 from admins a where a.person_id = d.person_id) as is_admin from due d
 )
 update public.screen_notes n set
  state = case when g.is_admin then 'sent' else 'waiting' end,
  sent_at = case when g.is_admin then coalesce(n.sent_at,now()) else n.sent_at end,
  approved_at = case when g.is_admin then coalesce(n.approved_at,now()) else n.approved_at end,
  approved_by = case when g.is_admin then coalesce(n.approved_by,n.person_id) else n.approved_by end,
  updated_at = now()
 from going g
 where n.company_id = c and n.person_id = g.person_id and n.session_id = g.session_id and n.state = 'saved';
 get diagnostics changed = row_count;
 return changed;
end $$;
revoke all on function public.screen_notes_send_idle(uuid) from public, anon, service_role;
grant execute on function public.screen_notes_send_idle(uuid) to authenticated;

-- An Administrator approves a waiting note (it goes on as `sent`) or drops it (`closed`, with why).
create function public.decide_screen_note(n uuid, approve boolean, why text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); note public.screen_notes; said text := nullif(btrim(coalesce(why,'')),'');
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 select * into note from public.screen_notes where id = n for update;
 if not found then raise exception 'screenNoteNotFound' using errcode = 'P0002'; end if;
 if not public.is_company_owner(note.company_id) then raise exception 'screenNoteNotAllowed' using errcode = '42501'; end if;
 if note.state <> 'waiting' then raise exception 'screenNoteNotWaiting' using errcode = '42501'; end if;
 if approve is null then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 if approve then
  update public.screen_notes set state = 'sent', approved_by = me, approved_at = now(), sent_at = now(), updated_at = now() where id = n;
 else
  if said is not null and char_length(said) > 2000 then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
  update public.screen_notes set state = 'closed', approved_by = me, approved_at = now(), closed_at = now(),
   reason = coalesce(said,'Dropped by an Administrator'), updated_at = now() where id = n;
 end if;
end $$;
revoke all on function public.decide_screen_note(uuid,boolean,text) from public, anon, service_role;
grant execute on function public.decide_screen_note(uuid,boolean,text) to authenticated;

-- The note's owner answers the assistant's question: it goes back to the assistant as `sent`.
create function public.answer_screen_note(n uuid, given_answer text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); note public.screen_notes; said text := btrim(coalesce(given_answer,''));
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 select * into note from public.screen_notes where id = n for update;
 if not found or note.person_id <> me then raise exception 'screenNoteNotFound' using errcode = 'P0002'; end if;
 if note.state <> 'needs_answer' then raise exception 'screenNoteNotWaiting' using errcode = '42501'; end if;
 if said = '' then raise exception 'screenNoteWordsRequired' using errcode = '22023'; end if;
 if char_length(said) > 5000 then raise exception 'screenNoteTooLong' using errcode = '22023'; end if;
 update public.screen_notes set answer = said, state = 'sent', sent_at = now(), updated_at = now() where id = n;
end $$;
revoke all on function public.answer_screen_note(uuid,text) from public, anon, service_role;
grant execute on function public.answer_screen_note(uuid,text) to authenticated;

-- "Still not fixed" on a ready or live note: it goes back with the same picture and the new words.
create function public.send_back_screen_note(n uuid, new_words text) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); note public.screen_notes; said text := btrim(coalesce(new_words,''));
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 select * into note from public.screen_notes where id = n for update;
 if not found or note.person_id <> me then raise exception 'screenNoteNotFound' using errcode = 'P0002'; end if;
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
revoke all on function public.send_back_screen_note(uuid,text) from public, anon, service_role;
grant execute on function public.send_back_screen_note(uuid,text) to authenticated;

-- An Administrator's Outside assistant writes back what became of a sent note: its next state with the link, the
-- question or the reason. Only the transitions the spec names are allowed.
create function public.set_screen_note_state(n uuid, new_state text, state_link_given text default null, question_given text default null, reason_given text default null) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid(); note public.screen_notes; link text := nullif(btrim(coalesce(state_link_given,'')),'');
 question_text text := nullif(btrim(coalesce(question_given,'')),''); why text := nullif(btrim(coalesce(reason_given,'')),'');
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 select * into note from public.screen_notes where id = n for update;
 if not found then raise exception 'screenNoteNotFound' using errcode = 'P0002'; end if;
 if not public.is_company_owner(note.company_id) then raise exception 'screenNoteNotAllowed' using errcode = '42501'; end if;
 if new_state not in ('building','ready','live','needs_answer','idea','closed') then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 if not (
  (note.state = 'sent' and new_state in ('building','needs_answer','idea','closed'))
  or (note.state = 'building' and new_state in ('ready','needs_answer'))
  or (note.state = 'ready' and new_state = 'live')
 ) then raise exception 'screenNoteBadState' using errcode = '42501'; end if;
 if new_state = 'needs_answer' and (question_text is null or char_length(question_text) > 2000) then raise exception 'screenNoteQuestionRequired' using errcode = '22023'; end if;
 if new_state = 'closed' and (why is null or char_length(why) > 2000) then raise exception 'screenNoteReasonRequired' using errcode = '22023'; end if;
 if link is not null and char_length(link) > 2000 then raise exception 'screenNoteInvalid' using errcode = '22023'; end if;
 update public.screen_notes set
  state = new_state,
  state_link = case when new_state = 'closed' then coalesce(link,note.state_link) else coalesce(link,note.state_link) end,
  question = case when new_state = 'needs_answer' then question_text else null end,
  answer = case when new_state = 'needs_answer' then null else answer end,
  reason = case when new_state = 'closed' then why else null end,
  ready_at = case when new_state = 'ready' then now() else ready_at end,
  live_at = case when new_state = 'live' then now() else live_at end,
  closed_at = case when new_state = 'closed' then now() else closed_at end,
  updated_at = now()
 where id = n;
end $$;
revoke all on function public.set_screen_note_state(uuid,text,text,text,text) from public, anon, service_role;
grant execute on function public.set_screen_note_state(uuid,text,text,text,text) to authenticated;

-- Deleting an account takes its screen notes with it, its pictures on the drop list (the trigger adds them).
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := auth.uid();
begin
 if me is null then raise exception 'not signed in' using errcode = '28000'; end if;
 perform 1 from auth.users where id = me for no key update;
 update public.members set removed_at = now() where person_id = me and removed_at is null;
 update public.company_guests set removed_at = now() where person_id = me and removed_at is null;
 if exists(select 1 from public.install_owner where person_id = me) then raise exception 'install owner cannot be removed' using errcode = 'P0001'; end if;
 delete from public.screen_notes where person_id = me;
 update public.people set username = null, bio = null where id = me;
 update auth.users set banned_until = '2999-12-31 00:00:00+00' where id = me;
 insert into public.addon_person_erasures(person_id, addon, companies)
  select me, a.addon, array(select company_id from public.members where person_id = me
   union select company_id from public.company_guests where person_id = me order by 1)
  from public.install_addons a
  on conflict (addon, person_id) where erased_at is null do nothing;
end $$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
