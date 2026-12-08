-- #1719: a Plan card's files are kept in one place, the install's storage under the Company (#1375). The images of a
-- card's description were bytes in this schema (0008_description.sql); they are now stored as an attachment is, through
-- gtmworks's gate, each at its row's id in the Company's folder, and the description keeps naming each by its address
-- (`files/<id>`). 0008_description.sql and 0018_table_reasons.sql said the card's attachments are this table's files
-- too: they are not, and the table's comment below says what it holds.
--
-- The images already here are carried to the storage, none lost: each is handed with its bytes to the list of files
-- waiting to be written there (public.plan_board_file_writes, supabase/migrations/20270621017190_plan_board_file_writes.sql),
-- which gtmworks's worker writes, and the Add-on answers one still waiting from there. As the tables' owner this reads
-- every Company's images with the forcing of the policies lifted in the migration's own transaction and put back before
-- it ends (as 0021_aging_style_backfill.sql does); the list's policy takes each Company's rows under that Company.
alter table plan_board.files no force row level security;
do $$
declare one uuid;
begin
 for one in select distinct company_id from plan_board.files loop
  perform set_config('plan_board.company',one::text,true);
  insert into public.plan_board_file_writes(company_id,file,type,bytes)
   select company_id,id,type,bytes from plan_board.files where company_id=one on conflict do nothing;
 end loop;
 perform set_config('plan_board.company','',true);
end $$;
alter table plan_board.files force row level security;
alter table plan_board.files drop column bytes;

-- A description image goes with its row, however the row goes (its card deleted from the archive, its board deleted, the
-- Company's boards erased): listed for gtmworks's worker to delete from storage, in the same transaction, as an AI act's
-- files are (0024_agent_acts.sql).
create function plan_board.description_file_goes() returns trigger language plpgsql as $$
begin
 insert into public.plan_board_file_drops(company_id,file) values (old.company_id,old.id) on conflict do nothing;
 return null;
end $$;
create trigger files_go after delete on plan_board.files for each row execute function plan_board.description_file_goes();

comment on table plan_board.files is 'The images people put on a Plan card from its description''s editor (#1373), pasted, dropped or chosen, which the description names by address: who put each and when. The image itself is in the install''s storage under the Company, at the row''s id (#1719).';
