import { readFileSync } from 'node:fs';
import { testDb } from './pgtap.mjs';

// #1296 replays the part of the old board's cutover that still runs on the migrated database: its guard, and the delete
// of every Waiting item that names an old Card. The tables themselves are gone there; tests/old-board-off.test.mjs reads
// the drop, and supabase/tests/old_board_dropped.sql scans what is left. A Waiting item naming an old Card is deleted and
// one naming none is kept; the Activity log's rows naming an old Card are kept, and its Members read them as before.
const cutover = readFileSync('supabase/migrations/20270609000001_old_board_dropped_cutover.sql', 'utf8');
const guard = cutover.match(/^do \$\$ begin\n[\s\S]*?\nend \$\$;$/m)[0];
const deletes = cutover.match(/^delete from public\.waiting_items [^;]*;$/m)[0];
const company = '10000000-0000-0000-0000-000000000001', owner = '20000000-0000-0000-0000-000000000001';
const conversation = '12960000-0000-0000-0000-000000000001';
const sql = `begin;
create extension if not exists pgtap with schema extensions;
select plan(10);
create schema if not exists gtmworks_install;
create table if not exists gtmworks_install.schema_migrations(name text primary key);
-- As an install left it: a Waiting item that names old Card 1, one that names Card 2 and a Conversation, and one that
-- names a Conversation only; and an Activity log row naming old Card 3 beside the seed's rows about Cards 1 to 5.
insert into public.conversations(id,company_id,person_id,agent_name) values ('${conversation}','${company}','${owner}','Lead');
insert into public.waiting_items(company_id,person_id,kind,title,card_id,conversation_id) values
 ('${company}','${owner}','note','On Card 1',1,null),
 ('${company}','${owner}','note','On Card 2',2,'${conversation}'),
 ('${company}','${owner}','note','In a Conversation',null,'${conversation}');
insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,action,body,source,source_id,created_at)
 values ('${company}','${owner}','person','Omar','card',3,'note','A note on an old Card','work_comments',12960001,now());
select lives_ok($q$${guard}$q$,'the cutover applies when no migration of the first stage was recorded in its transaction');
insert into gtmworks_install.schema_migrations values ('12960000000000_another_cutover.sql');
select lives_ok($q$${guard}$q$,'nor does another cutover applied in the same transaction stop it');
delete from gtmworks_install.schema_migrations where name='12960000000000_another_cutover.sql';
insert into gtmworks_install.schema_migrations values ('12960000000000_first_stage.sql');
select throws_like($q$${guard}$q$,'%finished by the installer it downloaded%','an installer from before ADR 0023, applying every migration in one transaction, is stopped');
delete from gtmworks_install.schema_migrations where name='12960000000000_first_stage.sql';
select lives_ok($q$${deletes}$q$,'the delete of Waiting items naming an old Card applies');
select is((select count(*)::int from public.waiting_items where title in ('On Card 1','On Card 2')),0,'a Waiting item naming an old Card is deleted, with a Conversation or without');
select is((select count(*)::int from public.waiting_items where title='In a Conversation'),1,'a Waiting item naming no Card is kept');
select is((select count(*)::int from public.company_log where company_id='${company}' and card_id is not null),24,'the Activity log keeps every row naming an old Card');
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','${owner}',true);
select is((select string_agg(card_id::text,',' order by card_id) from (select distinct card_id from public.company_log where company_id='${company}' and card_id is not null) c),'1,2,3,4,5',
 'the Owner reads the rows naming each old Card, as the Activity log asks for them');
select is((select body from public.company_log where company_id='${company}' and source='work_comments' and source_id=12960001),'A note on an old Card','with what each row says');
select is((select details->>'title' from public.company_log where company_id='${company}' and card_id=1 and action='checklist_changed'),'Caption Written','and with its details');
select * from finish();
rollback;
`;
testDb(import.meta.url, sql);
