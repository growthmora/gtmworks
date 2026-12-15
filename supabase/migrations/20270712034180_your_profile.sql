-- #3418 (spec #3415): Your profile. A person changes their own name and photo, and nobody else's, an Administrator's
-- included (decision 0206 item 3). The photo is a file of the private `profile-photos` bucket under the person's own
-- folder (<person>/<name>.<ext>), at most 2 MB and an image; `public.people.photo` names it, and every place that drew the
-- name's initial draws it. A name is trimmed, never empty, and at most 80 characters.
--
-- Additive: one column, two functions, one bucket and its three policies, and the Plan board's view of people with the
-- photo after its other columns. The previous app version reads every row it read before and never writes the column.

alter table public.people add column photo text
 constraint people_photo_check check (photo ~ '^[0-9a-f-]{36}/[0-9a-f]{32}\.(png|jpg|webp)$' and split_part(photo,'/',1)=id::text);

-- A person's own name: trimmed, 1 to 80 characters, written on their own row alone. Every place that shows a person's name
-- reads it from this row, so it shows at once wherever they are named. Trimmed of the same white space as the server's
-- check (JavaScript's String.prototype.trim, lib/person-profile.mjs nameOf), so a name the page accepts is kept as it is.
create function public.set_name(chosen_name text) returns text
language plpgsql security definer set search_path='' as $$
declare said text:=regexp_replace(coalesce(chosen_name,''),
 '^[\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+|[\u0009-\u000d\u0020\u00a0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000\ufeff]+$','','g');
begin
 if auth.uid() is null then raise exception 'authentication required'; end if;
 if said='' then raise exception 'nameRequired' using errcode='22023'; end if;
 if char_length(said)>80 then raise exception 'nameTooLong' using errcode='22023'; end if;
 update public.people set name=said where id=auth.uid();
 if not found then raise exception 'person not found'; end if;
 return said;
end $$;
revoke all on function public.set_name(text) from public, anon, service_role;
grant execute on function public.set_name(text) to authenticated;

-- A person's own photo: the file the server stored in their own folder, or null to remove it. Answers the photo it
-- replaced, so the server removes that file from the bucket.
create function public.set_photo(chosen_photo text) returns text
language plpgsql security definer set search_path='' as $$
declare before text;
begin
 if auth.uid() is null then raise exception 'authentication required'; end if;
 if chosen_photo is not null and split_part(chosen_photo,'/',1)<>auth.uid()::text then raise exception 'photoNotYours' using errcode='42501'; end if;
 select photo into before from public.people where id=auth.uid() for update;
 if not found then raise exception 'person not found'; end if;
 update public.people set photo=chosen_photo where id=auth.uid();
 return before;
end $$;
revoke all on function public.set_photo(text) from public, anon, service_role;
grant execute on function public.set_photo(text) to authenticated;

-- The photos: private, 2 MB at most, images alone. A person writes, reads and removes files in their own folder alone; a
-- file is read by anyone else who may read the person whose photo it is now (public.people's own policies: themselves and
-- the people of a Company they share), never a file no person names. A person reads their own folder whole so the server
-- can remove a photo the row no longer names (a removal reaches only the files its reader can see).
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values ('profile-photos','profile-photos',false,2097152,array['image/png','image/jpeg','image/webp']);
create policy profile_photo_read on storage.objects for select to authenticated
 using (bucket_id='profile-photos' and ((storage.foldername(name))[1]=(select auth.uid())::text
  or exists(select 1 from public.people p where p.photo=storage.objects.name)));
create policy profile_photo_write on storage.objects for insert to authenticated
 with check (bucket_id='profile-photos' and (storage.foldername(name))[1]=(select auth.uid())::text);
create policy profile_photo_remove on storage.objects for delete to authenticated
 using (bucket_id='profile-photos' and (storage.foldername(name))[1]=(select auth.uid())::text);

-- The Plan board's read-only view of people (20270630025820_person_username_bio.sql), with the photo after the rest, so the
-- Add-on draws a person's photo on its members and comments. Still only the Company the Add-on's transaction names.
create or replace view plan_board.people with (security_barrier) as
 select m.company_id, p.id as person_id, p.name, m.role::text as role, lower(u.email) as email, null::timestamptz as guest_since, p.language, p.username, p.bio, p.photo
 from public.members m join public.people p on p.id=m.person_id left join auth.users u on u.id=p.id
 where m.removed_at is null and m.company_id=nullif(current_setting('plan_board.company',true),'')::uuid
 union all
 select g.company_id, p.id, p.name, 'guest', lower(u.email), g.added_at, p.language, p.username, p.bio, p.photo
 from public.company_guests g join public.people p on p.id=g.person_id left join auth.users u on u.id=p.id
 where g.removed_at is null and g.company_id=nullif(current_setting('plan_board.company',true),'')::uuid
  and not exists(select 1 from public.members m where m.company_id=g.company_id and m.person_id=g.person_id and m.removed_at is null);
