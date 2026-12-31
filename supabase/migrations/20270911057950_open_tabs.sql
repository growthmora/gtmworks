-- #5795: the tabs of chats and boards a person has open in a Company, kept for them on the install so they are there on the
-- next device (ADR 0115). About people (ADR 0033): which tabs a person has open, for them alone. A row holds addresses and
-- their order, and the check below holds each to the shape of one (lib/chat-tabs.mjs isTab), so no title, name or message can be in it.
--
-- `revision` is new with each change, and made by the device that made it: a device writes over the revision it last read,
-- and knows its own write again when the answer to it was lost: `past` holds the last revisions before this one, so it does
-- though another device has written since.
--
-- Only adds (ADR 0023): the previous release reads nothing of this table and keeps the tabs in the browser alone.

create table public.open_tabs (
 company_id uuid not null,
 person_id uuid not null,
 tabs text[] not null default '{}' check (
  cardinality(tabs) <= 50 and array_position(tabs, null) is null and octet_length(array_to_string(tabs, E'\n')) <= 8192
  and array_to_string(tabs, E'\n') ~* '^(((conversations|team|plan/b|work/whiteboards)/[0-9a-f-]{36}|chat(/[0-9a-f-]{36})?([?](new=agent|project=[a-z0-9_-]{1,64}))?|work/kanban[?]board=[a-z0-9_-]{1,64})(\n|$))*$'),
 revision uuid not null default gen_random_uuid(),
 past uuid[] not null default '{}' check (cardinality(past) <= 20),
 changed_at timestamptz not null default now(),
 primary key (person_id, company_id),
 foreign key (company_id, person_id) references public.members(company_id, person_id) on delete cascade
);
create index open_tabs_company on public.open_tabs (company_id);
comment on table public.open_tabs is 'The tabs a person has open in a Company (#5795): the addresses of chats and boards in their order, never a title, for that person alone.';

-- Read and written by the two functions below only, each as the signed-in Member for their own row.
alter table public.open_tabs enable row level security;
revoke all on table public.open_tabs from anon, authenticated, service_role;

-- The signed-in Member's tabs in the Company with their revision, null while none were ever kept; null for one who is no Member.
create function public.open_tabs_kept(c uuid) returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce((select jsonb_build_object('revision',t.revision,'tabs',to_jsonb(t.tabs),'past',to_jsonb(t.past)) from public.open_tabs t where t.company_id=c and t.person_id=auth.uid()),
  '{"revision":null,"tabs":[],"past":[]}'::jsonb) where auth.uid() is not null and public.is_member(c);
$$;
revoke all on function public.open_tabs_kept(uuid) from public, anon, authenticated, service_role;
grant execute on function public.open_tabs_kept(uuid) to authenticated;

-- The signed-in Member's tabs, written only over the revision `was` (null: none kept yet), and what is kept after it: `made`
-- when the write was taken, else what another device wrote, for this one to join with its own.
create function public.keep_open_tabs(c uuid, was uuid, made uuid, tabs text[]) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 -- Their place is held while the write lasts, so a removal at the same moment comes after it and takes the row.
 perform 1 from public.members m where m.company_id=c and m.person_id=auth.uid() and m.removed_at is null for share;
 if not found then return null; end if;
 if was is null then
  insert into public.open_tabs(company_id, person_id, tabs, revision) values (c, auth.uid(), keep_open_tabs.tabs, made)
   on conflict (person_id, company_id) do nothing;
 else
  update public.open_tabs t set tabs=keep_open_tabs.tabs, past=(t.past||t.revision)[greatest(1,cardinality(t.past)-18):], revision=made, changed_at=now()
   where t.company_id=c and t.person_id=auth.uid() and t.revision=was;
 end if;
 return public.open_tabs_kept(c);
end $$;
revoke all on function public.keep_open_tabs(uuid,uuid,uuid,text[]) from public, anon, authenticated, service_role;
grant execute on function public.keep_open_tabs(uuid,uuid,uuid,text[]) to authenticated;

-- A Member removed keeps their row in members, marked: their tabs go with their place.
create function public.member_ends_tabs() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 delete from public.open_tabs t where t.company_id=new.company_id and t.person_id=new.person_id;
 return null;
end $$;
revoke all on function public.member_ends_tabs() from public, anon, authenticated, service_role;
create trigger member_ends_tabs after update of removed_at on public.members for each row when (new.removed_at is not null) execute function public.member_ends_tabs();
