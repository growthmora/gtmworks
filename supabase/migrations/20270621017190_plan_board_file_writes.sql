-- #1719: a Plan card's files are kept in one place, the install's storage under the Company (#1375), the images of its
-- description among them; they were bytes in the Add-on's schema (addons/plan-board/migrations/0008_description.sql).
--
-- A file a row names that is not in the storage yet waits here until gtmworks's worker writes it there
-- (lib/plan-board-files.mjs, writeWaitingFiles): a copy of another of the Company's files, made when a Plan card is
-- copied with its description's images (the bucket's own copy of `source`, so deleting the source never takes the
-- copy's), or a description image's bytes carried out of the Add-on's schema once (`bytes` with its `type`,
-- addons/plan-board/migrations/0026_description_files.sql). The Add-on writes the row in the transaction that
-- makes the row naming the file, and reads one to answer a file still waiting (a copy from its source, bytes as they
-- are); the worker deletes it once the file is written. Only the server's own key and the Add-on's role, in the Company
-- it acts for, reach it, as the list of files to delete (20270617013750_plan_board_files.sql).
create table public.plan_board_file_writes (
 company_id uuid not null references public.companies(id) on delete cascade,
 file uuid not null,
 source uuid,
 type text check (char_length(type) between 1 and 191),
 bytes bytea check (octet_length(bytes) between 1 and 10485760),
 asked_at timestamptz not null default now(),
 primary key (company_id,file),
 check ((source is null)<>(bytes is null)),
 check ((bytes is null)=(type is null)),
 check (source is distinct from file)
);
create index plan_board_file_writes_asked on public.plan_board_file_writes(asked_at);
create index plan_board_file_writes_source on public.plan_board_file_writes(company_id,source) where source is not null;
alter table public.plan_board_file_writes enable row level security;
revoke all on public.plan_board_file_writes from public,anon,authenticated,service_role,plan_board;
grant select,delete on public.plan_board_file_writes to service_role;
grant select,insert on public.plan_board_file_writes to plan_board;
-- Only so a copy can hold the row of the file it is made from while it commits (addons/plan-board/store/copies.mjs).
grant update(asked_at) on public.plan_board_file_writes to plan_board;
create policy plan_board_file_writes_plan_board on public.plan_board_file_writes for all to plan_board
 using (company_id=nullif(current_setting('plan_board.company',true),'')::uuid)
 with check (company_id=nullif(current_setting('plan_board.company',true),'')::uuid);

-- The worker's next files to delete, as before, but none a write still waits on: neither a file not written yet (its row
-- deleted meanwhile, the worker then writes nothing and deletes it on a later pass) nor the source a copy is made from.
create or replace function public.plan_board_files_to_drop() returns table(company_id uuid, file uuid)
language sql volatile security definer set search_path='' as $$
 update public.plan_board_file_drops d set taken_at=coalesce(d.taken_at,now())
 from (select w.company_id,w.file from public.plan_board_file_drops w where (not w.upload or w.asked_at<now()-interval '10 minutes')
  and not exists(select 1 from public.plan_board_file_writes x where x.company_id=w.company_id and (x.file=w.file or x.source=w.file))
  order by w.asked_at limit 500 for update skip locked) next
 where d.company_id=next.company_id and d.file=next.file
 returning d.company_id,d.file;
$$;
revoke all on function public.plan_board_files_to_drop() from public;
grant execute on function public.plan_board_files_to_drop() to service_role;
