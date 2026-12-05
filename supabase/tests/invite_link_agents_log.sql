begin;
create extension if not exists pgtap with schema extensions;
select plan(8);
-- #1432: an Invite link's two lines in the Activity log name the Agents it gives the Person who joins with it, besides
-- the main Agent: `invite_link_made` when the Administrator makes it, `invite_link_used` when the Person joins. A line
-- names each Agent by its id only; the log names it for a reader who sees that Agent (lib/activity-log.mjs), so a
-- Manager or a Member does not learn the name of an Agent hidden from them.
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a1432000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f1432000-0000-0000-0000-000000000001','Lead','General',true,'co-10000000000000000000000000000001'),
 ('a1432000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','f1432000-0000-0000-0000-000000000002','SEO','SEO',false,'default'),
 ('a1432000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','f1432000-0000-0000-0000-000000000003','Ads','Ads',false,'default');
insert into auth.users(id,email) values ('a1432000-0000-0000-0000-000000000011','nour-1432@example.test'),('a1432000-0000-0000-0000-000000000012','sara-1432@example.test');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select public.make_invite_link('10000000-0000-0000-0000-000000000001','Nour','contributor',
 array['a1432000-0000-0000-0000-000000000002','a1432000-0000-0000-0000-000000000003']::uuid[],encode(extensions.digest(repeat('c',64),'sha256'),'hex'));
select public.make_invite_link('10000000-0000-0000-0000-000000000001','Sara','viewer','{}',encode(extensions.digest(repeat('d',64),'sha256'),'hex'));
select is((select details->'agents' from public.company_log where action='invite_link_made' and details->>'label'='Nour'),
 '["a1432000-0000-0000-0000-000000000003","a1432000-0000-0000-0000-000000000002"]'::jsonb,
 'making a link writes the Agents it gives in its line, by id, in the order of their names');
select is((select details->'agents' from public.company_log where action='invite_link_made' and details->>'label'='Sara'),'[]'::jsonb,
 'a link that gives no Agent besides the main one says so');
select ok((select not (details::text like '%Ads%' or details::text like '%SEO%') from public.company_log where action='invite_link_made' and details->>'label'='Nour'),
 'the line names no Agent by its name, so a reader who does not see it learns nothing of it');
reset role;

set local role service_role;
select public.claim_invite_link(encode(extensions.digest(repeat('c',64),'sha256'),'hex'),'a1432000-0000-0000-0000-000000000011','Nour','en');
select public.claim_invite_link(encode(extensions.digest(repeat('d',64),'sha256'),'hex'),'a1432000-0000-0000-0000-000000000012','Sara','en');
reset role;
select is((select details->'agents' from public.company_log where action='invite_link_used' and person_id='a1432000-0000-0000-0000-000000000011'),
 '["a1432000-0000-0000-0000-000000000003","a1432000-0000-0000-0000-000000000002"]'::jsonb,
 'joining with it writes the Agents the new Member now sees in its line');
select is((select details->'agents' from public.company_log where action='invite_link_used' and person_id='a1432000-0000-0000-0000-000000000012'),'[]'::jsonb,
 'and none for a link that gave none');

-- An Agent removed between the link and the join is not given, so the join's line does not name it.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select public.make_invite_link('10000000-0000-0000-0000-000000000001','Late','viewer',array['a1432000-0000-0000-0000-000000000003']::uuid[],encode(extensions.digest(repeat('e',64),'sha256'),'hex'));
reset role;
delete from public.hermes_agents where id='a1432000-0000-0000-0000-000000000003';
insert into auth.users(id,email) values ('a1432000-0000-0000-0000-000000000013','late-1432@example.test');
set local role service_role;
select public.claim_invite_link(encode(extensions.digest(repeat('e',64),'sha256'),'hex'),'a1432000-0000-0000-0000-000000000013','Late','en');
reset role;
select is((select details->'agents' from public.company_log where action='invite_link_used' and person_id='a1432000-0000-0000-0000-000000000013'),'[]'::jsonb,
 'an Agent gone before the join is not named in the join''s line');

-- The lines keep what they said before: the label and the Role.
select is((select details->>'label'||' '||(details->>'role')||' '||(details->>'private') from public.company_log where action='invite_link_made' and details->>'label'='Nour'),'Nour contributor managers','the made line keeps its label, Role and readers');
select is((select details->>'label'||' '||(details->>'role')||' '||(details->>'person_name') from public.company_log where action='invite_link_used' and person_id='a1432000-0000-0000-0000-000000000011'),'Nour contributor Nour','the used line keeps its label, Role and Person');
select * from finish();
rollback;
