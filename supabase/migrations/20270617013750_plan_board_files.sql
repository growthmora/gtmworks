-- #1375 (spec #1365 stories 45 to 47, ADR 0045): the Plan board's files, attachments, uploaded covers and uploaded
-- stickers, kept in the install's storage under their Company, never in the Engine.
--
-- They are in a private bucket of their own, in the Company's folder (`<company>/<file>`). No browser and no role of the
-- app's reaches it: there is no policy on it, so only the server's own key writes, reads and deletes there. gtmworks's
-- gate holds that key (lib/plan-board-gate.mjs, lib/plan-board-files.mjs); the Add-on keeps who may read each file, and
-- asks the gate to store or send one by its answer. A file is at most 10 MiB.
insert into storage.buckets(id,name,public,file_size_limit) values ('plan-board','plan-board',false,10485760)
 on conflict (id) do nothing;

-- Every file is deleted by its row (#1375): a file goes from storage when the Add-on deletes the row that names it, in
-- the same transaction (an attachment or a sticker upload deleted, or the Company's Plan board data erased, #1367), and
-- a file stored for a request is listed before it is stored and taken off the list by the row the Add-on makes for it,
-- in that row's transaction. So a file no row names is always listed, and a listed file is never named by a row: no
-- clock and no listing of the bucket decides what goes. The worker deletes what is listed: a deleted row's file at once,
-- a stored file no row took (its request refused, or its answer lost) after ten minutes, once it is taken, so the
-- Add-on's transaction can no longer take it. The gate lists a file once it has read it whole, and confirms after its
-- write to storage that the worker has not taken it meanwhile (plan_board_file_stored); one taken is listed again for
-- the worker, so no write lands untracked after the worker's delete. Only the server's own key and the Add-on's role, in the Company it acts for, reach
-- the list: a person who could name a file here could have another person's file deleted.
create table public.plan_board_file_drops (
 company_id uuid not null references public.companies(id) on delete cascade,
 file uuid not null,
 -- A file stored for a request, waiting for the row the Add-on makes for it; false once its row is deleted.
 upload boolean not null default false,
 asked_at timestamptz not null default now(),
 -- When the worker began to delete it: a file taken is no longer the Add-on's to take.
 taken_at timestamptz,
 primary key (company_id,file)
);
create index plan_board_file_drops_asked on public.plan_board_file_drops(asked_at);
alter table public.plan_board_file_drops enable row level security;
revoke all on public.plan_board_file_drops from public,anon,authenticated,service_role,plan_board;
grant select,insert,delete on public.plan_board_file_drops to service_role;
grant select,insert,delete on public.plan_board_file_drops to plan_board;
create policy plan_board_file_drops_plan_board on public.plan_board_file_drops for all to plan_board
 using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);

-- The worker's next files to delete, taken: a deleted row's file, and a stored file no row took within ten minutes. One
-- taken before whose delete did not finish is taken again.
create function public.plan_board_files_to_drop() returns table(company_id uuid, file uuid)
language sql volatile security definer set search_path='' as $$
 update public.plan_board_file_drops d set taken_at=coalesce(d.taken_at,now())
 from (select w.company_id,w.file from public.plan_board_file_drops w where not w.upload or w.asked_at<now()-interval '10 minutes'
  order by w.asked_at limit 500 for update skip locked) next
 where d.company_id=next.company_id and d.file=next.file
 returning d.company_id,d.file;
$$;
revoke all on function public.plan_board_files_to_drop() from public;
grant execute on function public.plan_board_files_to_drop() to service_role;

-- After the gate's write to storage: whether the upload is still listed and not taken, so the Add-on may take it. One the
-- worker took meanwhile (the gate held up past ten minutes) may have been deleted before the write landed: it is listed
-- again as a file no row names, untaken, so the worker's next pass deletes what the write left. The worker takes a row
-- off the list only while it is still taken (lib/plan-board-files.mjs), so a row listed again here outlives that pass.
create function public.plan_board_file_stored(company uuid, stored uuid) returns boolean
language plpgsql volatile security definer set search_path='' as $$
begin
 perform 1 from public.plan_board_file_drops where company_id=company and file=stored and upload and taken_at is null for update;
 if found then return true; end if;
 insert into public.plan_board_file_drops(company_id,file) values (company,stored)
  on conflict (company_id,file) do update set upload=false, taken_at=null, asked_at=now();
 return false;
end $$;
revoke all on function public.plan_board_file_stored(uuid,uuid) from public;
grant execute on function public.plan_board_file_stored(uuid,uuid) to service_role;
