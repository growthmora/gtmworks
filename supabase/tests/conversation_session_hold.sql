begin;
create extension if not exists pgtap with schema extensions;
select plan(7);
-- #1473: a Conversation's first Turn on the Engine's socket makes its session, and the server writes the id the Engine
-- named on the row in place of the one the database chose (hold_conversation_session). Only the server writes it, for
-- the row's own person while they may write; two first sends at once both answer held; a row holding another id is left.
-- RS Learning's Owner (…01) and Viewer (…04).
insert into public.hermes_agents(id,company_id,connection_id,name,speciality,is_default,profile) values
 ('a1473000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','f1473000-0000-0000-0000-000000000001','Ads','Ads',false,'co-10000000000000000000000000000001');
insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
 ('c1473000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','a1473000-0000-0000-0000-000000000001','Ads','gtmworks-chosen-1'),
 ('c1473000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','a1473000-0000-0000-0000-000000000001','Ads','gtmworks-chosen-4');

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select throws_ok($$select public.hold_conversation_session('c1473000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','gtmworks-chosen-1','20261205_000000_abcdef')$$,'42501',null,'no browser writes a Conversation''s session id');
reset role;
select is(public.hold_conversation_session('c1473000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','gtmworks-chosen-1','20261205_000000_abcdef'),true,'the server writes the id the Engine named');
select is((select hermes_session_id from public.conversations where id='c1473000-0000-0000-0000-000000000001'),'20261205_000000_abcdef','the row reads that session from here on');
select is(public.hold_conversation_session('c1473000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','gtmworks-chosen-1','20261205_000000_abcdef'),true,'a second first send at once, holding the chosen id, is answered held');
select is(public.hold_conversation_session('c1473000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','gtmworks-chosen-1','20261205_000000_ffffff'),false,'a row holding another id is left as it is');
select is(public.hold_conversation_session('c1473000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','20261205_000000_abcdef','20261205_000000_ffffff'),false,'nor is it written for another person');
select is(public.hold_conversation_session('c1473000-0000-0000-0000-000000000004','20000000-0000-0000-0000-000000000004','gtmworks-chosen-4','20261205_000000_abcdef'),false,'nor for a Viewer, who may not write');
select * from finish();
rollback;
