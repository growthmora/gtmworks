-- #5052 (ADR 0092): the images people put on whiteboards, each in its board's own folder of a private bucket. No role but
-- the server's own key reaches the bucket: lib/whiteboards/images.mjs asks the board first, as the person, and then
-- stores or reads. A board deleted for good, by a person or with its Company, leaves its folder here, and the worker
-- empties it (lib/whiteboards/image-drops.mjs).
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
 values ('whiteboards', 'whiteboards', false, 20971520, array['image/png','image/jpeg','image/gif','image/webp']);

create table public.whiteboard_image_drops (
 board_id uuid primary key,
 dropped_at timestamptz not null default now()
);
comment on table public.whiteboard_image_drops is 'Whiteboards deleted for good, waiting for the worker to empty each one''s folder of images in the private `whiteboards` bucket (#5052).';
alter table public.whiteboard_image_drops enable row level security;
revoke all on public.whiteboard_image_drops from public, anon, authenticated, service_role;
grant select, delete on public.whiteboard_image_drops to service_role;

create function public.whiteboard_image_drop() returns trigger language plpgsql security definer set search_path = '' as $$
begin
 insert into public.whiteboard_image_drops(board_id) values (old.id) on conflict (board_id) do nothing;
 return old;
end $$;
revoke all on function public.whiteboard_image_drop() from public, anon, authenticated, service_role;
create trigger whiteboard_image_drop after delete on public.whiteboards for each row execute function public.whiteboard_image_drop();
