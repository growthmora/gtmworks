begin;
create extension if not exists pgtap with schema extensions;
select plan(35);
-- #2140, ADR 0051: an Administrator lists the Outside assistants of their Company's active Members and ends one, on
-- Supabase Auth's own grant row and the sessions it opened. The list holds only an Administrator's own Company's
-- Members, and Revoke ends one Member's grant for one client, leaving another Member's grant for the same client and the
-- Member's browser session standing. A grant whose client Auth soft-deleted is still listed, as the probe found its
-- access still stands; a code approved but not exchanged is deleted with the grant, and a stale page (a grant approved
-- again since it read) ends nothing.
insert into auth.oauth_clients(id,client_secret_hash,registration_type,redirect_uris,grant_types,client_name,token_endpoint_auth_method) values
 ('c2140000-0000-4000-8000-000000000001','x','dynamic','["http://127.0.0.1/oauth/callback"]','["authorization_code","refresh_token"]','Claude','none'),
 ('c2140000-0000-4000-8000-000000000002','x','dynamic','["http://127.0.0.1/oauth/callback"]','["authorization_code","refresh_token"]','Hermes','none'),
 ('c2140000-0000-4000-8000-000000000003','x','dynamic','["http://127.0.0.1/oauth/callback"]','["authorization_code","refresh_token"]','Gone','none');
-- The Contributor مراجع holds three grants; the Contributor عضو holds one; a person who is no Member of RS Learning holds
-- one too, and one grant was revoked already. One client was soft-deleted, whose grant still stands.
insert into auth.users(id,email) values ('c2140000-0000-4000-8000-000000000010','outsider-2140@example.test');
insert into public.people(id,name) values ('c2140000-0000-4000-8000-000000000010','Outsider');
insert into auth.oauth_consents(id,user_id,client_id,scopes,granted_at) values
 ('e2140000-0000-4000-8000-000000000001','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001','email','2026-01-01 10:00:00+00'),
 ('e2140000-0000-4000-8000-000000000002','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000002','email','2026-01-01 09:00:00+00'),
 ('e2140000-0000-4000-8000-000000000003','20000000-0000-0000-0000-000000000005','c2140000-0000-4000-8000-000000000001','email','2026-01-01 08:00:00+00'),
 ('e2140000-0000-4000-8000-000000000004','c2140000-0000-4000-8000-000000000010','c2140000-0000-4000-8000-000000000001','email','2026-01-01 07:00:00+00'),
 ('e2140000-0000-4000-8000-000000000005','20000000-0000-0000-0000-000000000004','c2140000-0000-4000-8000-000000000002','email','2026-01-01 06:00:00+00'),
 ('e2140000-0000-4000-8000-000000000006','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000003','email','2026-01-01 05:00:00+00');
update auth.oauth_consents set revoked_at=now()-interval '1 hour' where user_id='20000000-0000-0000-0000-000000000004' and client_id='c2140000-0000-4000-8000-000000000002';
update auth.oauth_clients set deleted_at=now() where id='c2140000-0000-4000-8000-000000000003';
-- Each grant's OAuth session, beside the Contributor's browser session, which has no client. An approved but unexchanged
-- code and a pending authorization wait for the revoke.
insert into auth.sessions(id,user_id,oauth_client_id,created_at,updated_at) values
 ('d2140000-0000-4000-8000-000000000001','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001',now(),now()),
 ('d2140000-0000-4000-8000-000000000002','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000002',now(),now()),
 ('d2140000-0000-4000-8000-000000000003','20000000-0000-0000-0000-000000000003',null,now(),now()),
 ('d2140000-0000-4000-8000-000000000004','20000000-0000-0000-0000-000000000005','c2140000-0000-4000-8000-000000000001',now(),now()),
 ('d2140000-0000-4000-8000-000000000005','c2140000-0000-4000-8000-000000000010','c2140000-0000-4000-8000-000000000001',now(),now());
insert into auth.oauth_authorizations(id,authorization_id,client_id,user_id,redirect_uri,scope,response_type,status,authorization_code,expires_at) values
 ('f2140000-0000-4000-8000-000000000001','auth-approved-2140','c2140000-0000-4000-8000-000000000001','20000000-0000-0000-0000-000000000003','http://127.0.0.1/oauth/callback','email','code','approved','code-approved-2140',now()+interval '10 minutes'),
 ('f2140000-0000-4000-8000-000000000002','auth-pending-2140','c2140000-0000-4000-8000-000000000001','20000000-0000-0000-0000-000000000003','http://127.0.0.1/oauth/callback','email','code','pending',null,now()+interval '10 minutes');
insert into public.outside_assistant_uses(person_id,client_id,last_used_at) values
 ('20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001','2026-01-02 03:04:05+00');
-- عضو is an Administrator of Aleem alone, so they reach no other Company's Members.
update public.members set role='owner' where company_id='10000000-0000-0000-0000-000000000003' and person_id='20000000-0000-0000-0000-000000000005';

select ok(has_function_privilege('authenticated','public.company_outside_assistants(uuid)','execute')
 and not has_function_privilege('anon','public.company_outside_assistants(uuid)','execute')
 and not has_function_privilege('service_role','public.company_outside_assistants(uuid)','execute')
 and has_function_privilege('authenticated','public.revoke_company_outside_assistant(uuid,uuid,uuid,timestamptz)','execute')
 and not has_function_privilege('anon','public.revoke_company_outside_assistant(uuid,uuid,uuid,timestamptz)','execute')
 and not has_function_privilege('service_role','public.revoke_company_outside_assistant(uuid,uuid,uuid,timestamptz)','execute'),
 'only a signed-in person reaches the list and the revoke, checked again in the database');

set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
-- A Manager of the Company, a Contributor of it, and an Administrator of another Company each read no list and end
-- nobody's grant.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select count(*) from public.company_outside_assistants('10000000-0000-0000-0000-000000000001')$$,'42501','outsideAssistantNotAllowed','a Manager reads no list');
select throws_ok($$select public.revoke_company_outside_assistant('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001','2026-01-01 10:00:00+00')$$,'42501','outsideAssistantNotAllowed','nor ends a grant');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select throws_ok($$select count(*) from public.company_outside_assistants('10000000-0000-0000-0000-000000000001')$$,'42501','outsideAssistantNotAllowed','a Contributor reads no list');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000005',true);
select throws_ok($$select count(*) from public.company_outside_assistants('10000000-0000-0000-0000-000000000001')$$,'42501','outsideAssistantNotAllowed','another Company''s Administrator reads no list of this one');

-- The Administrator of RS Learning reads only its active Members' active grants: the person with no membership and the
-- revoked grant are absent, while the soft-deleted client's grant stays, and the last use is gtmworks's row.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select count(*)::int from public.company_outside_assistants('10000000-0000-0000-0000-000000000001')),4,'the Administrator reads four grants: two Members'' active grants, the second client''s and the soft-deleted client''s');
select ok(exists(select 1 from public.company_outside_assistants('10000000-0000-0000-0000-000000000001') where person_id='20000000-0000-0000-0000-000000000003' and client_id='c2140000-0000-4000-8000-000000000002' and assistant_name='Hermes'),'each row carries the assistant''s name and the Member');
select is((select last_used_at from public.company_outside_assistants('10000000-0000-0000-0000-000000000001') where client_id='c2140000-0000-4000-8000-000000000001' and person_id='20000000-0000-0000-0000-000000000003'),'2026-01-02 03:04:05+00'::timestamptz,'with the time it last acted');
select ok(not exists(select 1 from public.company_outside_assistants('10000000-0000-0000-0000-000000000001') where person_id='c2140000-0000-4000-8000-000000000010'),'a person who is no Member of the Company is no row');
select ok(exists(select 1 from public.company_outside_assistants('10000000-0000-0000-0000-000000000001') where person_id='20000000-0000-0000-0000-000000000003' and client_id='c2140000-0000-4000-8000-000000000003' and assistant_name='Gone'),'a soft-deleted client''s grant stays, so its Revoke is offered');
select ok(not exists(select 1 from public.company_outside_assistants('10000000-0000-0000-0000-000000000001') where person_id='20000000-0000-0000-0000-000000000004' and client_id='c2140000-0000-4000-8000-000000000002'),'a revoked grant is no row');
reset role;

-- The grant version the page read guards the revoke. A wrong time ends nothing: the consent, its sessions and its
-- approved code stand, which a stale Settings page after a re-approval cannot use to end a replacement.
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.revoke_company_outside_assistant('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001','2025-01-01 00:00:00+00')$$,'a stale page ends nothing');
reset role;
select ok((select revoked_at is null and granted_at='2026-01-01 10:00:00+00' from auth.oauth_consents where id='e2140000-0000-4000-8000-000000000001'),'the grant stands');
select is((select count(*)::int from auth.sessions where user_id='20000000-0000-0000-0000-000000000003' and oauth_client_id='c2140000-0000-4000-8000-000000000001'),1,'and its session stands');
select is((select count(*)::int from auth.oauth_authorizations where user_id='20000000-0000-0000-0000-000000000003' and client_id='c2140000-0000-4000-8000-000000000001' and status='approved'),1,'nor is its approved code deleted');

-- Ending the Contributor مراجع's grant for Claude: that consent is revoked, its sessions and approved unexchanged code
-- go, and the other Member's grant for the same client, the Contributor's other grant and their browser session stand.
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.revoke_company_outside_assistant('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001','2026-01-01 10:00:00+00')$$,'42501','outsideAssistantNotAllowed','a Manager ends nobody''s grant');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.revoke_company_outside_assistant('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001','2026-01-01 10:00:00+00')$$,'the Administrator ends the Contributor''s Claude');
reset role;
select ok((select revoked_at is not null from auth.oauth_consents where user_id='20000000-0000-0000-0000-000000000003' and client_id='c2140000-0000-4000-8000-000000000001'),'the grant''s consent is marked revoked');
select is((select count(*)::int from auth.sessions where user_id='20000000-0000-0000-0000-000000000003' and oauth_client_id='c2140000-0000-4000-8000-000000000001'),0,'and its session is deleted');
select is((select count(*)::int from auth.sessions where user_id='20000000-0000-0000-0000-000000000003' and oauth_client_id='c2140000-0000-4000-8000-000000000002'),1,'the Contributor''s other grant''s session stands');
select is((select count(*)::int from auth.sessions where user_id='20000000-0000-0000-0000-000000000003' and oauth_client_id is null),1,'and their browser session stands');
select is((select count(*)::int from public.outside_assistant_uses where person_id='20000000-0000-0000-0000-000000000003' and client_id='c2140000-0000-4000-8000-000000000001'),0,'its last-use row goes, so a new grant starts fresh');
select is((select count(*)::int from auth.sessions where user_id='20000000-0000-0000-0000-000000000005' and oauth_client_id='c2140000-0000-4000-8000-000000000001'),1,'the other Member''s session for the same client stands');
select ok((select revoked_at is null from auth.oauth_consents where user_id='20000000-0000-0000-0000-000000000005' and client_id='c2140000-0000-4000-8000-000000000001'),'and their grant is not revoked');
select is((select count(*)::int from auth.oauth_authorizations where user_id='20000000-0000-0000-0000-000000000003' and client_id='c2140000-0000-4000-8000-000000000001' and status='approved'),0,'the approved but unexchanged code is deleted');
select is((select count(*)::int from auth.oauth_authorizations where user_id='20000000-0000-0000-0000-000000000003' and client_id='c2140000-0000-4000-8000-000000000001' and status='pending'),1,'while a pending authorization stays');
select results_eq($$select actor_id,person_id,details->>'person_name',details->>'assistant' from public.company_log where action='assistant_ended'$$,
 $$select '20000000-0000-0000-0000-000000000001'::uuid,p.id,p.name,'Claude' from public.people p where p.id='20000000-0000-0000-0000-000000000003'$$,'the log says who ended whose assistant, once: a stale page and a Manager wrote nothing');
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is((select count(*)::int from public.company_log where action='assistant_ended'),1,'the Member it was ended for reads it');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is((select count(*)::int from public.company_log where action='assistant_ended'),0,'another Member does not');
reset role;

-- A person who is no Member of the Company is no row to end, and a second press ends nothing twice.
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.revoke_company_outside_assistant('10000000-0000-0000-0000-000000000001','c2140000-0000-4000-8000-000000000010','c2140000-0000-4000-8000-000000000001','2026-01-01 07:00:00+00')$$,'ending a non-Member''s grant does nothing');
reset role;
select ok((select revoked_at is null from auth.oauth_consents where user_id='c2140000-0000-4000-8000-000000000010' and client_id='c2140000-0000-4000-8000-000000000001'),'their grant still stands');
select is((select count(*)::int from auth.sessions where user_id='c2140000-0000-4000-8000-000000000010' and oauth_client_id='c2140000-0000-4000-8000-000000000001'),1,'and so does their session');
set local role authenticated;
select set_config('request.jwt.claims','{"aal":"aal1"}',true);
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.revoke_company_outside_assistant('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000001','2026-01-01 10:00:00+00')$$,'a second press is no error');
select is((select count(*)::int from public.company_outside_assistants('10000000-0000-0000-0000-000000000001')),3,'the ended grant leaves the list');
reset role;

select throws_ok($$select public.revoke_company_outside_assistant(null,'20000000-0000-0000-0000-000000000003','c2140000-0000-4000-8000-000000000002','2026-01-01 09:00:00+00')$$,'42501','outsideAssistantNotAllowed','no Company names no grant');
select * from finish();
rollback;
