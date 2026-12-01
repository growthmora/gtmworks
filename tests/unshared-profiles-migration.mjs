import { readFileSync } from 'node:fs';
import { testDb } from './pgtap.mjs';

// #1074: the profiles the previous release made and had not yet pointed at the Company's shared Skills folder are listed
// once, by the update's cutover, from that release's own record, and never by product code. This replays the update on
// the migrated database: the first step's work function is put back (the list not taken yet), the previous release's
// records are written as it left them, and the cutover runs.
const first=readFileSync('supabase/migrations/20270525000000_unshared_profiles.sql','utf8');
const pending=first.match(/create function public\.unshared_profile_work\(\)[\s\S]*?end \$\$;/)[0].replace('create function','create or replace function');
const cutover=readFileSync('supabase/migrations/20270525000001_unshared_profiles_cutover.sql','utf8');
const verify=readFileSync('supabase/migrations/20270525000001_unshared_profiles_cutover.verify.sql','utf8').replace(/--.*$/gm,'').trim().replace(/;$/,'');
const one='10000000-0000-0000-0000-000000000001', two='10000000-0000-0000-0000-000000000002';
const profileOf=id=>`${id.startsWith('1000')?'co':'ag'}-${id.replaceAll('-','')}`;
// RS Learning's Agents: one made and not shared, one made and shared, one the previous release had not made yet, and one
// made and not shared that was removed since.
const [unshared,shared,unmade,removed]=['a1074000-0000-0000-0000-000000000001','a1074000-0000-0000-0000-000000000002','a1074000-0000-0000-0000-000000000003','a1074000-0000-0000-0000-000000000004'];
const sql=`begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
delete from public.unshared_profiles;
${pending}
set local session_replication_role=replica;
insert into public.company_profiles(company_id,profile,skills_shared) values ('${one}','${profileOf(one)}',false),('${two}','${profileOf(two)}',true)
 on conflict (company_id) do update set skills_shared=excluded.skills_shared;
insert into public.company_shared_spaces(company_id,folder) values ('${one}','/opt/data/profiles/cs-${one.replaceAll('-','')}/skills')
 on conflict (company_id) do nothing;
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('${unshared}','${one}',gen_random_uuid(),'Mona','Writer',false,'${profileOf(unshared)}'),
 ('${shared}','${one}',gen_random_uuid(),'Sara','Writer',false,'${profileOf(shared)}'),
 ('${unmade}','${one}',gen_random_uuid(),'Hany','Writer',false,'${profileOf(unmade)}');
insert into public.agent_profiles(agent_id,company_id,tools_confirmed,tools_pending,skills_shared) values
 ('${unshared}','${one}',true,false,false),('${shared}','${one}',true,false,true),('${unmade}','${one}',false,false,false),('${removed}','${one}',false,true,false);
set local session_replication_role=origin;

set local role service_role;
select throws_ok($$select * from public.unshared_profile_work()$$,'55000','unsharedProfilesNotListed','before the cutover the list is not taken, and the worker is told so');
reset role;
-- An install that already ran a release with #1057 (its cutover recorded by an earlier update) lists nothing: the flag
-- has not been written since, so it no longer tells an unshared profile apart.
create schema gtmworks_install;
create table gtmworks_install.schema_migrations(name text primary key);
${cutover}
set local role service_role;
select is((select count(*)::int from public.unshared_profile_work()),0,'an install that already ran #1057 lists no profile');
reset role;
-- The update that brings #1057 applies its cutover in this same transaction: the list is taken.
insert into gtmworks_install.schema_migrations values ('20270508000001_profiles_made_with_their_skills_cutover.sql');
${cutover}
set local role service_role;
select is((select jsonb_agg(jsonb_build_array(company_id,profile,folder is not null)) from public.unshared_profile_work()),
 jsonb_build_array(jsonb_build_array('${one}','${profileOf(unshared)}',true),jsonb_build_array('${one}','${profileOf(one)}',true)),
 'the cutover lists the Company''s own profile and the made Agent''s profile the previous release had not shared, with the shared folder; not one it shared, not one it had not made, not a removed Agent''s');
select ok(public.record_profile_shared('${profileOf(unshared)}'),'a shared profile is recorded once');
select ok(not public.record_profile_shared('${profileOf(unshared)}'),'and not twice');
select ok(not public.record_profile_shared('${profileOf(shared)}'),'a profile never listed records nothing');
select is((select array_agg(profile) from public.unshared_profile_work()),array['${profileOf(one)}'],'a recorded profile is not listed again');
reset role;
-- A flag the previous release's record had left false and a new profile made after the update are never listed again:
-- the cutover took the list once.
update public.agent_profiles set skills_shared=false where agent_id='${shared}';
set local role service_role;
select is((select count(*)::int from public.unshared_profile_work()),1,'product code reads no flag after the cutover');
reset role;
select is((select string_agg(key||'='||value,',' order by key) from (${verify}) v, json_each_text(v.json_build_object) where value<>'true'),null,'every verify check passes after the cutover');
select * from finish();
rollback;
`;
testDb(import.meta.url,sql);
