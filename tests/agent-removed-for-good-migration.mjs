import { readFileSync } from 'node:fs';
import { testDb } from './pgtap.mjs';

// #1099 replays the cutover on an install that kept the profiles of Agents removed before it: the update deletes none of
// them, names them once in its own output (the migration is applied once per install, and its notice lists each kept
// profile with its Company and its Agent's name), and names no profile whose Agent exists. The record of kept profiles
// stays with its rows, and its trigger goes, so a removal after the update keeps nothing.
const cutover = readFileSync('supabase/migrations/20270519000001_agent_removed_for_good_cutover.sql', 'utf8');
const named = cutover.match(/ select string_agg\([\s\S]*?where not exists\(select 1 from public\.hermes_agents a where a\.profile=l\.profile\);/)[0]
 .replace(/\n\s*into kept\n/, '\n').replace(/;$/, '');
const sql = `begin;
create extension if not exists pgtap with schema extensions;
select plan(8);
-- As the previous release left it: the trigger that kept a removed Agent's profile, and two kept profiles in RS Learning,
-- one of an Agent removed earlier and one whose Agent exists (a row the record never forgot).
create trigger agent_profile_leftover before delete on public.hermes_agents for each row execute function public.keep_agent_profile_leftover();
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('10990000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-0000000000d1','Lead','General',true,'co-10000000000000000000000000000001'),
 ('10990000-0000-0000-0000-000000000012','10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-0000000000d2','Writer','Blog',false,'ag-10990000000000000000000000000012');
insert into public.agent_profile_leftovers(profile,company_id,agent_id,agent_name) values
 ('ag-10990000000000000000000000000013','10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-000000000013','Old ads'),
 ('ag-10990000000000000000000000000012','10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-000000000012','Writer');
select is((${named}),(select name from public.companies where id='10000000-0000-0000-0000-000000000001')||': Old ads (ag-10990000000000000000000000000013)',
 'the update names the kept profile of the Agent removed earlier, with its Company, and not one whose Agent exists');
select ok(position('raise notice' in $q$${cutover}$q$)>0,'it names them in the update''s own output, from the cutover applied once');
select lives_ok($q$${cutover}$q$,'the cutover applies on that install');
select is((select count(*)::int from public.agent_profile_leftovers where company_id='10000000-0000-0000-0000-000000000001'),2,'it deletes no kept profile and changes no row');
select is((select count(*)::int from pg_trigger where tgrelid='public.hermes_agents'::regclass and tgname='agent_profile_leftover'),0,'its trigger is gone');
set local role authenticated;
select set_config('request.jwt.claims','{"role":"authenticated","aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.company_key_profiles('10000000-0000-0000-0000-000000000001') where profile='ag-10990000000000000000000000000013' or kind='removed'),0,
 'a Provider key reaches no removed Agent''s profile');
select lives_ok($$select public.remove_agent_for_good('10000000-0000-0000-0000-000000000001','10990000-0000-0000-0000-000000000012')$$,'an Agent is removed after the update');
reset role;
select is((select agent_name from public.agent_profile_leftovers where profile='ag-10990000000000000000000000000012'),'Writer','and the record gains nothing: the row there is the one it had');
select * from finish();
rollback;
`;
testDb(import.meta.url, sql);
