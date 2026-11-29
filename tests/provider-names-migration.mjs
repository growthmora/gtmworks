import { readFileSync } from 'node:fs';
import { testDb } from './pgtap.mjs';
import { topLevelStatements } from './sql-statements.mjs';

// #940: an install updated to the Provider's one row holds every name it held, beside the Provider's place and switch,
// and the Activity log's "moved to the next account" row names both accounts as before. The migration's copy is replayed
// on names kept the old way; the database this runs on has the migration.
const statements=topLevelStatements(readFileSync('supabase/migrations/20270503000000_provider_name_beside_order.sql','utf8'));
const copies=statements.filter(statement=>/^insert\s+into\s+public\.provider_order\b/i.test(statement));
if(copies.length!==1) throw new Error(`expected one insert into provider_order, found ${copies.length}`);
const sql=`begin;
create extension if not exists pgtap with schema extensions;
select plan(4);
-- RS Learning (1) named two ChatGPT accounts and a key the old way; it had placed the second account first and switched
-- the key off. R&S Consultations (2) named one account and ordered nothing.
delete from public.provider_order; delete from public.provider_names;
insert into public.provider_order(company_id,provider,account,place,enabled) values
 ('10000000-0000-0000-0000-000000000001','openai-codex','c0dex2',0,true),
 ('10000000-0000-0000-0000-000000000001','anthropic','key',null,false);
insert into public.provider_names(company_id,provider,account,name,named_by,named_at) values
 ('10000000-0000-0000-0000-000000000001','openai-codex','c0dex1','ChatGPT · Said','20000000-0000-0000-0000-000000000001','2026-11-01T10:00:00Z'),
 ('10000000-0000-0000-0000-000000000001','openai-codex','c0dex2','ChatGPT · Omar','20000000-0000-0000-0000-000000000001','2026-11-02T10:00:00Z'),
 ('10000000-0000-0000-0000-000000000001','anthropic','key','Anthropic key',null,'2026-11-03T10:00:00Z'),
 ('10000000-0000-0000-0000-000000000002','openai-codex','c0dex1','Other Company',null,'2026-11-04T10:00:00Z');
${copies[0]};
select results_eq($$select company_id,provider,account,place,enabled,ordered,name,named_by,named_at from public.provider_order order by company_id,provider,account$$,
 $$values ('10000000-0000-0000-0000-000000000001'::uuid,'anthropic'::text,'key'::text,null::int,false,true,'Anthropic key'::text,null::uuid,'2026-11-03T10:00:00Z'::timestamptz),
  ('10000000-0000-0000-0000-000000000001','openai-codex','c0dex1',null,true,false,'ChatGPT · Said','20000000-0000-0000-0000-000000000001','2026-11-01T10:00:00Z'),
  ('10000000-0000-0000-0000-000000000001','openai-codex','c0dex2',0,true,true,'ChatGPT · Omar','20000000-0000-0000-0000-000000000001','2026-11-02T10:00:00Z'),
  ('10000000-0000-0000-0000-000000000002','openai-codex','c0dex1',null,true,false,'Other Company',null,'2026-11-04T10:00:00Z')$$,
 'every name is kept beside its Provider''s place and switch, by whom and when; one only named is not ordered');
select is((select count(*)::int from public.provider_names),4,'the old names stay, unread, for the removal spec');
${copies[0]};
select is((select count(*)::int from public.provider_order),4,'the copy run again makes no row twice');
set local role service_role;
select is((select accounts from public.provider_accounts_work() where company_id='10000000-0000-0000-0000-000000000002'),
 '[{"provider":"openai-codex","account":"c0dex1","ordered":false,"place":null,"enabled":true,"name":"Other Company"}]'::jsonb,
 'the worker reads the name it names a move by from the one row');
reset role;
select * from finish();
rollback;
`;
testDb(import.meta.url,sql);
