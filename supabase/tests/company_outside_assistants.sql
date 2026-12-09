begin;
create extension if not exists pgtap with schema extensions;
select plan(25);
-- #2140, ADR 0051: an Administrator lists the Outside assistants of their Company's active Members and ends one, on
-- Supabase Auth's own grant row and the sessions it opened. The list holds only an Administrator's own Company's
-- Members, and Revoke ends one Member's grant for one client, leaving another Member's grant for the same client and the
-- Member's browser session standing.
insert into auth.oauth_clients(id,client_secret_hash,registration_type,redirect_uris,grant_types,client_name,token_endpoint_auth_method) values
 ('c2140000-0000-4000-8000-000000000001','x','dynamic','["http://127.0.0.1/oauth/callback"]','["authorization_code","refresh_token"]','Claude','none'),
 ('c2140000-0000-4000-8000-000000000002','x','dynamic','["http://127.0.0.1/oauth/callback"]','["authorization_code","refresh_token"]','Hermes','none'),
 ('c2140000-0000-4000-8000-000000000003','x','dynamic','["http://127.0.0.1/oauth/callback"]','["authorization_code","refresh_token"]','Gone','none');
-- The Contributor مراجع holds two grants; the Contributor عضو holds a third; a person who is no Member of RS Learning holds
-- one too, and one grant was revoked already. The deleted client's grant is left out, as Auth's own list leaves it.
insert into auth.users(id,email) values ('c2140000-0000-4000-8000-000000000010','outsider-2140@example.test');
insert into public.people(id,name) values ('c2140000-0000-4000-8000-000000000010','Outsider');
insert into auth.oauth_consents(id,user_id,client_id,scopes,granted_at) values
 ('e2140000-0000-4000-8000-000000000001','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001','email',now()-interval '1 day'),
 ('e2140000-0000-4000-8000-000000000002','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000002','email',now()-interval '2 days'),
 ('e2140000-0000-4000-8000-000000000003','20000000-0000-0000-0000-000000000005','c2140000-0000-4000-8000-000000000001','email',now()-interval '3 days'),
 ('e2140000-0000-4000-8000-000000000004','c2140000-0000-4000-8000-000000000010','c2140000-0000-4000-8000-000000000001','email',now()-interval '4 days'),
 ('e2140000-0000-4000-8000-000000000005','20000000-0000-0000-0000-000000000004','c2140000-0000-4000-8000-000000000002','email',now()-interval '5 days');
update auth.oauth_consents set revoked_at=now()-interval '1 hour' where user_id='20000000-0000-0000-0000-000000000004' and client_id='c2140000-0000-4000-8000-000000000002';
update auth.oauth_clients set deleted_at=now() where id='c2140000-0000-4000-8000-000000000003';
insert into auth.oauth_consents(id,user_id,client_id,scopes,granted_at) values ('e2140000-0000-4000-8000-000000000006','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000003','email',now());
-- Each grant's OAuth session, beside the Contributor's browser session, which has no client.
insert into auth.sessions(id,user_id,oauth_client_id,created_at,updated_at) values
 ('d2140000-0000-4000-8000-000000000001','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001',now(),now()),
 ('d2140000-0000-4000-8000-000000000002','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000002',now(),now()),
 ('d2140000-0000-4000-8000-000000000003','20000000-0000-0000-0000-000000000003',null,now(),now()),
 ('d2140000-0000-4000-8000-000000000004','20000000-0000-0000-0000-000000000005','c2140000-0000-4000-8000-000000000001',now(),now()),
 ('d2140000-0000-4000-8000-000000000005','c2140000-0000-4000-8000-000000000010','c2140000-0000-4000-8000-000000000001',now(),now());
insert into public.outside_assistant_uses(person_id,client_id,last_used_at) values
 ('20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001','2026-01-02 03:04:05+00');
-- عضو is an Administrator of Aleem alone, so they reach no other Company's Members.
update public.members set role='owner' where company_id='10000000-0000-0000-0000-000000000003' and person_id='20000000-0000-0000-0000-000000000005';

select ok(has_function_privilege('authenticated','public.company_outside_assistants(uuid)','execute')
 and not has_function_privilege('anon','public.company_outside_assistants(uuid)','execute')
 and not has_function_privilege('service_role','public.company_outside_assistants(uuid)','execute')
 and has_function_privilege('authenticated','public.revoke_company_outside_assistant(uuid,uuid,uuid)','execute')
 and not has_function_privilege('anon','public.revoke_company_outside_assistant(uuid,uuid,uuid)','execute')
 and not has_function_privilege('service_role','public.revoke_company_outside_assistant(uuid,uuid,uuid)','execute'),
 'only a signed-in person reaches the list and the revoke, checked again in the database');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
-- A Manager of the Company, a Contributor of it, and an Administrator of another Company each read no list and end
-- nobody's grant.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select count(*) from public.company_outside_assistants('10000000-0000-0000-0000-000000000001')$$,'42501','outsideAssistantNotAllowed','a Manager reads no list');
select throws_ok($$select public.revoke_company_outside_assistant('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001')$$,'42501','outsideAssistantNotAllowed','nor ends a grant');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select throws_ok($$select count(*) from public.company_outside_assistants('10000000-0000-0000-0000-000000000001')$$,'42501','outsideAssistantNotAllowed','a Contributor reads no list');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000005',true);
select throws_ok($$select count(*) from public.company_outside_assistants('10000000-0000-0000-0000-000000000001')$$,'42501','outsideAssistantNotAllowed','another Company''s Administrator reads no list of this one');

-- The Administrator of RS Learning reads only its active Members' active grants with a client Auth has not deleted.
-- The person with no membership, the revoked grant and the deleted client's grant are absent; the last use is the
-- gtmworks row's.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.company_outside_assistants('10000000-0000-0000-0000-000000000001')),3,'the Administrator reads three grants: two Members'' active grants and the second client''s');
select ok(exists(select 1 from public.company_outside_assistants('10000000-0000-0000-0000-000000000001') where person_id='20000000-0000-0000-0000-000000000003' and client_id='c2140000-0000-4000-8000-000000000002' and assistant_name='Hermes'),'each row carries the assistant''s name and the Member');
select is((select last_used_at from public.company_outside_assistants('10000000-0000-0000-0000-000000000001') where client_id='c2140000-0000-4000-8000-000000000001' and person_id='20000000-0000-0000-0000-000000000003'),'2026-01-02 03:04:05+00'::timestamptz,'with the time it last acted');
select ok(not exists(select 1 from public.company_outside_assistants('10000000-0000-0000-0000-000000000001') where person_id='c2140000-0000-4000-8000-000000000010'),'a person who is no Member of the Company is no row');
select ok(not exists(select 1 from public.company_outside_assistants('10000000-0000-0000-0000-000000000001') where client_id in ('c2140000-0000-4000-8000-000000000003')),'nor a revoked grant or a deleted client');

-- Ending the Contributor مراجع's grant for Claude: that consent is revoked, its sessions and last-use row go, and the
-- other Member's grant for the same client, the Contributor's other grant and their browser session stand.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.revoke_company_outside_assistant('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','c2140000-0000-4000-8000-000000000001')$$,'42501','outsideAssistantNotAllowed','a Manager ends nobody''s grant');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.revoke_company_outside_assistant('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001')$$,'the Administrator ends the Contributor''s Claude');
reset role;
select ok((select revoked_at is not null from auth.oauth_consents where user_id='20000000-0000-0000-0000-000000000003' and client_id='c2140000-0000-4000-8000-000000000001'),'the grant''s consent is marked revoked');
select is((select count(*)::int from auth.sessions where user_id='20000000-0000-0000-0000-000000000003' and oauth_client_id='c2140000-0000-4000-8000-000000000001'),0,'and its session is deleted');
select is((select count(*)::int from auth.sessions where user_id='20000000-0000-0000-0000-000000000003' and oauth_client_id='c2140000-0000-4000-8000-000000000002'),1,'the Contributor''s other grant''s session stands');
select is((select count(*)::int from auth.sessions where user_id='20000000-0000-0000-0000-000000000003' and oauth_client_id is null),1,'and their browser session stands');
select is((select count(*)::int from public.outside_assistant_uses where person_id='20000000-0000-0000-0000-000000000003' and client_id='c2140000-0000-4000-8000-000000000001'),0,'its last-use row goes, so a new grant starts fresh');
select is((select count(*)::int from auth.sessions where user_id='20000000-0000-0000-0000-000000000005' and oauth_client_id='c2140000-0000-4000-8000-000000000001'),1,'the other Member''s session for the same client stands');
select ok((select revoked_at is null from auth.oauth_consents where user_id='20000000-0000-0000-0000-000000000005' and client_id='c2140000-0000-4000-8000-000000000001'),'and their grant is not revoked');

-- A person who is no Member of the Company is no row to end, and a second press ends nothing twice.
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.revoke_company_outside_assistant('10000000-0000-0000-0000-000000000001','c2140000-0000-4000-8000-000000000010','c2140000-0000-4000-8000-000000000001')$$,'ending a non-Member''s grant does nothing');
reset role;
select ok((select revoked_at is null from auth.oauth_consents where user_id='c2140000-0000-4000-8000-000000000010' and client_id='c2140000-0000-4000-8000-000000000001'),'their grant still stands');
select is((select count(*)::int from auth.sessions where user_id='c2140000-0000-4000-8000-000000000010' and oauth_client_id='c2140000-0000-4000-8000-000000000001'),1,'and so does their session');
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.revoke_company_outside_assistant('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001')$$,'a second press is no error');
select is((select count(*)::int from public.company_outside_assistants('10000000-0000-0000-0000-000000000001')),2,'the ended grant leaves the list');
reset role;

select throws_ok($$select public.revoke_company_outside_assistant(null,'20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000002')$$,'42501','outsideAssistantNotAllowed','no Company names no grant');
select * from finish();
rollback;
