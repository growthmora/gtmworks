begin;
create extension if not exists pgtap with schema extensions;
select plan(35);
-- #3994: a link made for a former Member names that Person and lets only the server ask whether their account can
-- recover through it; active memberships elsewhere, another Member's email, a closed account or another Person's name
-- never recover; a removed person asks which Company removed them; and an Agent hidden after it was shown is named as
-- hidden to its reader, while one never shown, deleted or another reader's is not.
insert into auth.users(id,email) values
 ('c3994000-0000-0000-0000-000000000001','former-3994@example.test'),
 ('c3994000-0000-0000-0000-000000000002','other-former-3994@example.test'),
 ('c3994000-0000-0000-0000-000000000003','active-elsewhere-3994@example.test'),
 ('c3994000-0000-0000-0000-000000000004','never-3994@example.test');
insert into public.people(id,name) values
 ('c3994000-0000-0000-0000-000000000001','Hana Former'),
 ('c3994000-0000-0000-0000-000000000002','Salem Other'),
 ('c3994000-0000-0000-0000-000000000003','Active Elsewhere'),
 ('c3994000-0000-0000-0000-000000000004','Never Member');
insert into public.members(company_id,person_id,role,removed_at) values
 ('10000000-0000-0000-0000-000000000001','c3994000-0000-0000-0000-000000000001','contributor',now()-interval '1 day'),
 ('10000000-0000-0000-0000-000000000001','c3994000-0000-0000-0000-000000000002','viewer',now()-interval '1 day'),
 ('10000000-0000-0000-0000-000000000001','c3994000-0000-0000-0000-000000000003','viewer',now()-interval '1 day');
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000003','c3994000-0000-0000-0000-000000000003','contributor');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.make_invite_link('10000000-0000-0000-0000-000000000001','Hana Former','viewer','{}',repeat('a1',32))$$,'an Administrator makes an invite link named for a former Member');
select lives_ok($$select public.make_invite_link('10000000-0000-0000-0000-000000000001','Salem Other','viewer','{}',repeat('a2',32))$$,'and another for another former Member');
select lives_ok($$select public.make_invite_link('10000000-0000-0000-0000-000000000001','Active Elsewhere','viewer','{}',repeat('a3',32))$$,'and one for one active in another Company');
select lives_ok($$select public.make_invite_link('10000000-0000-0000-0000-000000000001','Someone New','viewer','{}',repeat('a4',32))$$,'and one for a new Person');
reset role;

select is((select person_id from public.company_links where secret_hash=repeat('a1',32)),'c3994000-0000-0000-0000-000000000001'::uuid,'the link named for a former Member names that Person');
select is((select person_id from public.company_links where secret_hash=repeat('a2',32)),'c3994000-0000-0000-0000-000000000002'::uuid,'as does the second');
select is((select person_id from public.company_links where secret_hash=repeat('a3',32)),null::uuid,'a Person active in another Company is not named for recovery');
select is((select person_id from public.company_links where secret_hash=repeat('a4',32)),null::uuid,'nor is a new Person');
select is((select label from public.company_links where secret_hash=repeat('a1',32)),'Hana Former','its label is still the name the Administrator typed');

insert into public.company_links(company_id,kind,secret_hash,made_by,label,role,ends_at,person_id) values
 ('10000000-0000-0000-0000-000000000001','invite',repeat('a5',32),'20000000-0000-0000-0000-000000000001','Active Elsewhere','viewer',now()+interval '7 days','c3994000-0000-0000-0000-000000000003');

select ok(has_function_privilege('service_role','public.invite_link_recoverable_account(text,text)','execute')
 and not has_function_privilege('authenticated','public.invite_link_recoverable_account(text,text)','execute')
 and not has_function_privilege('anon','public.invite_link_recoverable_account(text,text)','execute'),'only the server asks whether an account may recover through a link');
select is(public.invite_link_recoverable_account(repeat('a1',32),'former-3994@example.test'),'c3994000-0000-0000-0000-000000000001'::uuid,'the former Member''s own email may recover through the link made for them');
select is(public.invite_link_recoverable_account(repeat('a1',32),' FORmer-3994@example.test '),'c3994000-0000-0000-0000-000000000001'::uuid,'whatever case and spaces the email is typed in');
select is(public.invite_link_recoverable_account(repeat('a1',32),'other-former-3994@example.test'),null::uuid,'an invite made for one Person never recovers another former Member');
select is(public.invite_link_recoverable_account(repeat('a2',32),'former-3994@example.test'),null::uuid,'nor the other way round');
select is(public.invite_link_recoverable_account(repeat('a1',32),'never-3994@example.test'),null::uuid,'nor an email with no Person');
select is(public.invite_link_recoverable_account(repeat('a3',32),'active-elsewhere-3994@example.test'),null::uuid,'a link that names no Person recovers none');
select is(public.invite_link_recoverable_account(repeat('a5',32),'active-elsewhere-3994@example.test'),null::uuid,'and an Administrator can never reset a Person active in another Company');
update auth.users set banned_until=now()+interval '1 day' where id='c3994000-0000-0000-0000-000000000002';
select is(public.invite_link_recoverable_account(repeat('a2',32),'other-former-3994@example.test'),null::uuid,'nor a closed account');
update auth.users set banned_until=null where id='c3994000-0000-0000-0000-000000000002';
update public.company_links set cancelled_at=now() where secret_hash=repeat('a2',32);
select is(public.invite_link_recoverable_account(repeat('a2',32),'other-former-3994@example.test'),null::uuid,'nor a cancelled link');
update public.company_links set cancelled_at=null where secret_hash=repeat('a2',32);
insert into public.company_guests(company_id,person_id,added_at) values ('10000000-0000-0000-0000-000000000003','c3994000-0000-0000-0000-000000000002',now());
select is(public.invite_link_recoverable_account(repeat('a2',32),'other-former-3994@example.test'),null::uuid,'nor one active as a Guest elsewhere');
delete from public.company_guests where person_id='c3994000-0000-0000-0000-000000000002';

-- A new Person who shares the former Member's name joins by the link made in it (ADR 0019: it works for whoever holds it),
-- and the former Member's own account and place stay as they were.
insert into public.company_links(company_id,kind,secret_hash,made_by,label,role,ends_at,person_id) values
 ('10000000-0000-0000-0000-000000000001','invite',repeat('a6',32),'20000000-0000-0000-0000-000000000001','Hana Former','viewer',now()+interval '7 days','c3994000-0000-0000-0000-000000000001');
insert into auth.users(id,email) values ('c3994000-0000-0000-0000-000000000005','hana-new-3994@example.test');
select is(public.invite_link_recoverable_account(repeat('a6',32),'hana-new-3994@example.test'),null::uuid,'a new Person of the same name recovers no account through it');
select lives_ok($$select public.claim_invite_link(repeat('a6',32),'c3994000-0000-0000-0000-000000000005','Hana Former','en')$$,'and joins with their own');
select ok((select removed_at is null from public.members where company_id='10000000-0000-0000-0000-000000000001' and person_id='c3994000-0000-0000-0000-000000000005'),'as a Member of their own');
select ok((select removed_at is not null from public.members where company_id='10000000-0000-0000-0000-000000000001' and person_id='c3994000-0000-0000-0000-000000000001'),'while the former Member is still a former one');
select is(public.invite_link_recoverable_account(repeat('a6',32),'former-3994@example.test'),null::uuid,'whom the used link recovers no more');
select lives_ok($$select public.claim_invite_link(repeat('a1',32),'c3994000-0000-0000-0000-000000000001',null,null)$$,'the named former Member claims their own link');
select ok((select removed_at is null from public.members where company_id='10000000-0000-0000-0000-000000000001' and person_id='c3994000-0000-0000-0000-000000000001'),'and comes back as the same Person');

set local role authenticated;
select set_config('request.jwt.claim.sub','c3994000-0000-0000-0000-000000000002',true);
select is(public.removed_company('rs-learning'),'RS Learning','a removed person is told which Company removed them');
select is(public.removed_company(null),'RS Learning','and their newest former Company when no address names one');
select is(public.removed_company('aleem'),null,'and no other Company');
select set_config('request.jwt.claim.sub','c3994000-0000-0000-0000-000000000004',true);
select is(public.removed_company('rs-learning'),null,'one who was never a Member is told nothing');
reset role;

insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values
 ('c3994000-0000-0000-0000-0000000000a1','10000000-0000-0000-0000-000000000001','c3994000-0000-0000-0000-0000000000b1','Hidden One',false,'ag-hidden-3994');
insert into public.member_agent_access(company_id,person_id,agent_id) values
 ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','c3994000-0000-0000-0000-0000000000a1');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.set_agent_visible('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','c3994000-0000-0000-0000-0000000000a1',false)$$,'an Administrator hides an Agent from the Viewer');
reset role;
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is(public.agent_hidden_from('10000000-0000-0000-0000-000000000001','c3994000-0000-0000-0000-0000000000a1'),true,'the Viewer is told the Agent they had was hidden');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is(public.agent_hidden_from('10000000-0000-0000-0000-000000000001','c3994000-0000-0000-0000-0000000000a1'),false,'another Member who had it not hidden from them is not told so');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is(public.agent_hidden_from('10000000-0000-0000-0000-000000000001','c3994000-0000-0000-0000-0000000000ff'),false,'an Agent never had is not named as hidden');
select * from finish();
rollback;
