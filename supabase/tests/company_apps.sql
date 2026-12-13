begin;
create extension if not exists pgtap with schema extensions;
select plan(81);
-- Only the Owner connects and disconnects a Company's apps (#30); a Manager, a Contributor and a Viewer are refused.
-- Each connect and disconnect is one row of the Company's log with who did it and the app; a refusal writes none. A
-- sign-in is finished only by the person who started it while they are still the Company's Owner, and nobody writes
-- the sign-ins by hand. Per Agent: the Owner starts a sign-in and records a disconnect only for an Agent of the Company
-- whose profile is its own, the Agent is kept on the sign-in and the log row names it; an Agent that still shares the
-- main profile, another Company's Agent or none at all is refused, as is every other Role and another Company's Owner.
create function pg_temp.app_rows() returns bigint language sql security definer as $$
 select count(*) from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and action in ('app_connected','app_disconnected');
$$;
grant execute on function pg_temp.app_rows() to authenticated;
create temporary table before_apps as select pg_temp.app_rows() as rows;
grant select on before_apps to authenticated;
-- A sign-in the Manager started while an Owner, as the database keeps it.
insert into public.company_app_sign_ins(company_id,app,flow_id,started_by) values ('10000000-0000-0000-0000-000000000001','notion','flow-manager-0001','20000000-0000-0000-0000-000000000002');
-- #2193: an open sign-in a Turn's read observed, one whose App another start replaces before the answer arrives and one
-- the answer replaces with nothing newer.
insert into public.company_app_sign_ins(company_id,app,flow_id,started_by,started_at) values
 ('10000000-0000-0000-0000-000000000001','loom','flow-observed-01','20000000-0000-0000-0000-000000000001','2026-01-01T00:00:00Z'),
 ('10000000-0000-0000-0000-000000000001','figma','flow-observed-02','20000000-0000-0000-0000-000000000001','2026-01-02T00:00:00Z');
-- RS Learning (1): Lead, its main Agent, on the Company's own profile; Writer moved to its own; Analyst not moved yet.
-- R&S Consultations (2) has its own Lead. The second Contributor (5) owns Aleem (3). Written without the guards: the
-- functions read only which profile is whose.
insert into public.agent_profiles(agent_id,company_id) values ('3a000000-0000-0000-0000-000000000021','10000000-0000-0000-0000-000000000001');
insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values('3a000000-0000-0000-0000-000000000011','10000000-0000-0000-0000-000000000001','3a000000-0000-0000-0000-000000000001','Lead',true,'co-10000000000000000000000000000001'),
 ('3a000000-0000-0000-0000-000000000021','10000000-0000-0000-0000-000000000001','3a000000-0000-0000-0000-000000000002','Writer',false,'ag-3a000000000000000000000000000021'),
 ('3a000000-0000-0000-0000-000000000031','10000000-0000-0000-0000-000000000001','3a000000-0000-0000-0000-000000000004','Analyst',false,'co-10000000000000000000000000000001'),
 ('3a000000-0000-0000-0000-000000000012','10000000-0000-0000-0000-000000000002','3a000000-0000-0000-0000-000000000003','Lead two',true,'co-10000000000000000000000000000002');
insert into public.company_profiles(company_id,profile,tools_confirmed) values
 ('10000000-0000-0000-0000-000000000001','co-10000000000000000000000000000001',true),
 ('10000000-0000-0000-0000-000000000002','co-10000000000000000000000000000002',true);
insert into public.company_profile_keepers(company_id,agent_id) values ('10000000-0000-0000-0000-000000000001','3a000000-0000-0000-0000-000000000011');
update public.members set role='owner' where company_id='10000000-0000-0000-0000-000000000003' and person_id='20000000-0000-0000-0000-000000000005';
-- #2193: an open sign-in left in a Company the starter no longer owns. The person's own session cannot see it (the table
-- shows a Company's Owners only), so it must not block the Turn's answer in a Company they still own.
update public.members set role='manager' where company_id='10000000-0000-0000-0000-000000000003' and person_id='20000000-0000-0000-0000-000000000001';
insert into public.company_app_sign_ins(company_id,app,flow_id,started_by,started_at) values
 ('10000000-0000-0000-0000-000000000003','stripe','flow-hidden-0001','20000000-0000-0000-0000-000000000001','2026-01-03T00:00:00Z');
create function pg_temp.audit_agents() returns jsonb language sql security definer as $$
 select jsonb_agg(jsonb_build_array(action,app,agent_id) order by created_at,action) from public.company_audit where company_id='10000000-0000-0000-0000-000000000001' and app='canva';
$$;
grant execute on function pg_temp.audit_agents() to authenticated;
set local role authenticated;

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','klaviyo','flow-owner-0001')$$,'the Owner starts a sign-in');
select is((select count(*) from public.company_app_sign_ins where flow_id='flow-owner-0001'),1::bigint,'the Owner reads the sign-in');
select throws_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','Klaviyo; drop','flow-owner-0002')$$,'22023','appsInvalid','an app is named by its catalogue key');
select throws_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','klaviyo','a b')$$,'22023','appsInvalid','a flow is the Engine''s id');
select throws_ok($$insert into public.company_app_sign_ins(company_id,app,flow_id,started_by) values ('10000000-0000-0000-0000-000000000001','canva','flow-hand-0001','20000000-0000-0000-0000-000000000001')$$,'42501',null,'nobody writes a sign-in by hand');
select throws_ok($$insert into public.company_audit(company_id,actor_id,action,app) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','app_connected','canva')$$,'42501',null,'nobody writes a connect by hand');

select is((select jsonb_agg(jsonb_build_array(name,main,own,profile)) from public.company_app_agents('10000000-0000-0000-0000-000000000001')),
 jsonb_build_array(jsonb_build_array('Lead',true,true,'co-10000000000000000000000000000001'),jsonb_build_array('Analyst',false,false,'co-10000000000000000000000000000001'),
  jsonb_build_array('Writer',false,true,'ag-3a000000000000000000000000000021')),
 'the Owner reads every Agent with its profile, the main one first; one not moved yet shares the main profile and is not its own');
select lives_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','canva','flow-writer-0001','3a000000-0000-0000-0000-000000000021')$$,'the Owner starts a sign-in for one Agent');
select is((select agent_id from public.company_app_sign_ins where flow_id='flow-writer-0001'),'3a000000-0000-0000-0000-000000000021'::uuid,'the sign-in keeps its Agent');
select throws_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','canva','flow-analyst-0001','3a000000-0000-0000-0000-000000000031')$$,'42501','appsAgentNotOwn','an Agent still on the main profile cannot have an app of its own');
select throws_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','canva','flow-other-0001','3a000000-0000-0000-0000-000000000012')$$,'42501','appsAgentNotOwn','another Company''s Agent is refused');
select throws_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','canva','flow-none-0001',null)$$,'42501','appsAgentNotOwn','a sign-in for no Agent is refused');
select throws_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','canva','3a000000-0000-0000-0000-000000000031')$$,'42501','appsAgentNotOwn','a disconnect for an Agent on the main profile is refused');
select throws_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','canva','3a000000-0000-0000-0000-000000000012')$$,'42501','appsAgentNotOwn','a disconnect for another Company''s Agent is refused');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','klaviyo','flow-manager-0002')$$,'42501','appsNotAllowed','a Manager cannot connect');
select throws_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','klaviyo')$$,'42501','appsNotAllowed','a Manager cannot disconnect');
select throws_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','canva','flow-manager-0009','3a000000-0000-0000-0000-000000000021')$$,'42501','appsNotAllowed','a Manager cannot connect for an Agent');
select throws_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','canva','3a000000-0000-0000-0000-000000000021')$$,'42501','appsNotAllowed','a Manager cannot disconnect for an Agent');
select is((select count(*) from public.company_app_sign_ins),0::bigint,'a Manager reads no sign-in');
select is((select count(*) from public.finish_app_sign_in('klaviyo','flow-owner-0001')),0::bigint,'another person cannot finish the Owner''s sign-in');
select throws_ok($$select * from public.finish_app_sign_in('notion','flow-manager-0001')$$,'42501','appsNotAllowed','a sign-in whose starter is no longer the Owner finishes nothing');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select throws_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','klaviyo','flow-contrib-0001')$$,'42501','appsNotAllowed','a Contributor cannot connect');
select throws_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','klaviyo')$$,'42501','appsNotAllowed','a Contributor cannot disconnect');
select throws_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','canva','flow-contrib-0009','3a000000-0000-0000-0000-000000000021')$$,'42501','appsNotAllowed','a Contributor cannot connect for an Agent');
select throws_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','canva','3a000000-0000-0000-0000-000000000021')$$,'42501','appsNotAllowed','a Contributor cannot disconnect for an Agent');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','klaviyo','flow-viewer-0001')$$,'42501','appsNotAllowed','a Viewer cannot connect');
select throws_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','klaviyo')$$,'42501','appsNotAllowed','a Viewer cannot disconnect');
select throws_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','canva','flow-viewer-0009','3a000000-0000-0000-0000-000000000021')$$,'42501','appsNotAllowed','a Viewer cannot connect for an Agent');
select throws_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','canva','3a000000-0000-0000-0000-000000000021')$$,'42501','appsNotAllowed','a Viewer cannot disconnect for an Agent');
select is((select jsonb_agg(name) from public.company_app_agents('10000000-0000-0000-0000-000000000001')),jsonb_build_array('Lead'),'a Viewer reads only the Agents they see');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000005',true);
select throws_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','canva','flow-elsewhere-0009','3a000000-0000-0000-0000-000000000021')$$,'42501','appsNotAllowed','another Company''s Owner cannot connect for an Agent');
select throws_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','canva','3a000000-0000-0000-0000-000000000021')$$,'42501','appsNotAllowed','another Company''s Owner cannot disconnect for an Agent');
select is(pg_temp.app_rows(),(select rows from before_apps),'refusals write no log row');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is((select jsonb_build_array(company_id,slug) from public.finish_app_sign_in('klaviyo','flow-owner-0001')),jsonb_build_array('10000000-0000-0000-0000-000000000001','rs-learning'),'the Owner finishes their sign-in in their Company');
select is((select count(*) from public.finish_app_sign_in('klaviyo','flow-owner-0001')),0::bigint,'a finished sign-in finishes nothing again');
select lives_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','klaviyo')$$,'the Owner disconnects');
select is((select jsonb_agg(jsonb_build_array(actor_id,actor_kind,action,details) order by id) from public.company_log
  where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and action in ('app_connected','app_disconnected') and created_at>=now()),
 jsonb_build_array(jsonb_build_array('20000000-0000-0000-0000-000000000001','person','app_connected',jsonb_build_object('app','klaviyo')),
  jsonb_build_array('20000000-0000-0000-0000-000000000001','person','app_disconnected',jsonb_build_object('app','klaviyo'))),
 'one log row per connect and disconnect, naming who did it and the app');
select lives_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','notion','flow-owner-0003')$$,'the Owner starts a sign-in in one Company');
select lives_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000002','notion','flow-owner-0004')$$,'and the same app in another');
select is((select jsonb_agg(flow_id) from public.company_app_sign_ins where started_by='20000000-0000-0000-0000-000000000001' and app='notion' and finished_at is null),
 jsonb_build_array('flow-owner-0004'),'an Owner of two Companies keeps one open sign-in per app: the newest');
select is((select count(*) from public.finish_app_sign_in('notion','flow-owner-0003')),0::bigint,'the replaced sign-in finishes nothing');
-- #2193: a Turn's read passes the open sign-in it observed; a start that replaced it before the answer arrives is never
-- itself replaced by the older answer, and with nothing newer the answer still replaces the observed one as before.
select lives_ok($$select public.start_app_sign_in('10000000-0000-0000-0000-000000000001','loom','flow-newer-0002','3a000000-0000-0000-0000-000000000011')$$,'a newer sign-in of the App starts after the Turn read an older one');
select is(public.start_app_sign_in('10000000-0000-0000-0000-000000000001','loom','flow-answer-0001','3a000000-0000-0000-0000-000000000011','flow-observed-01','2026-01-01T00:00:00Z'),false,'the older answer opens no row over the newer sign-in');
select is((select jsonb_agg(flow_id order by flow_id) from public.company_app_sign_ins where started_by='20000000-0000-0000-0000-000000000001' and app='loom' and finished_at is null),
 jsonb_build_array('flow-newer-0002'),'the newer sign-in stays open and the answer is not inserted');
select is(public.start_app_sign_in('10000000-0000-0000-0000-000000000001','figma','flow-answer-0002','3a000000-0000-0000-0000-000000000011','flow-observed-02','2026-01-02T00:00:00Z'),true,'with nothing newer the answer replaces the sign-in its read observed');
select is((select jsonb_agg(flow_id order by flow_id) from public.company_app_sign_ins where started_by='20000000-0000-0000-0000-000000000001' and app='figma' and finished_at is null),
 jsonb_build_array('flow-answer-0002'),'the older open sign-in gives way to the Turn''s flow');
-- A sign-in in a Company the person no longer owns is not one their own read could observe; the old start replaced it,
-- and so does the Turn's, rather than refusing forever behind a row the person cannot see or finish.
select is(public.start_app_sign_in('10000000-0000-0000-0000-000000000001','stripe','flow-answer-0003','3a000000-0000-0000-0000-000000000011',null,null),true,'a sign-in the person can no longer see does not block the answer');
select is((select jsonb_agg(flow_id order by flow_id) from public.company_app_sign_ins where started_by='20000000-0000-0000-0000-000000000001' and app='stripe' and finished_at is null),
 jsonb_build_array('flow-answer-0003'),'and the hidden row is replaced as the old start replaced it');
select is((select jsonb_build_array(company_id,slug) from public.finish_app_sign_in('canva','flow-writer-0001')),jsonb_build_array('10000000-0000-0000-0000-000000000001','rs-learning'),'the Owner finishes the sign-in for one Agent');
select lives_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','canva','3a000000-0000-0000-0000-000000000021')$$,'the Owner disconnects it for that Agent');
select is(pg_temp.audit_agents(),jsonb_build_array(jsonb_build_array('app_connected','canva','3a000000-0000-0000-0000-000000000021'),jsonb_build_array('app_disconnected','canva','3a000000-0000-0000-0000-000000000021')),
 'each change keeps its Agent');
select is((select jsonb_agg(jsonb_build_array(actor_id,action,details) order by id) from public.company_log
  where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and details->>'app'='canva'),
 jsonb_build_array(jsonb_build_array('20000000-0000-0000-0000-000000000001','app_connected',jsonb_build_object('app','canva','agent_name','Writer')),
  jsonb_build_array('20000000-0000-0000-0000-000000000001','app_disconnected',jsonb_build_object('app','canva','agent_name','Writer'))),
 'the log names who did it, the app and the Agent');
-- #1023: a key replaced for one Agent and the keys a turn-off for one Agent removed are logged by name, never by value.
select lives_ok($$select public.record_app_keys_replaced('10000000-0000-0000-0000-000000000001','odoo','3a000000-0000-0000-0000-000000000021',array['ODOO_API_KEY'])$$,'the Owner replaces a key for an Agent');
select lives_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','odoo','3a000000-0000-0000-0000-000000000021',array['ODOO_API_KEY','ODOO_URL'])$$,'the Owner turns it off for that Agent, naming the keys removed');
select is((select jsonb_agg(jsonb_build_array(action,details) order by id) from public.company_log
  where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and details->>'app'='odoo'),
 jsonb_build_array(jsonb_build_array('app_keys_replaced',jsonb_build_object('app','odoo','agent_name','Writer','keys',jsonb_build_array('ODOO_API_KEY'))),
  jsonb_build_array('app_disconnected',jsonb_build_object('app','odoo','agent_name','Writer','keys',jsonb_build_array('ODOO_API_KEY','ODOO_URL')))),
 'the log names the app, the Agent and the keys');
select throws_ok($$select public.record_app_keys_replaced('10000000-0000-0000-0000-000000000001','odoo','3a000000-0000-0000-0000-000000000021',array['not a name'])$$,'22023','appsInvalid','a key replaced must be named as a key');
select throws_ok($$select public.record_app_keys_replaced('10000000-0000-0000-0000-000000000001','odoo','3a000000-0000-0000-0000-000000000021',array[]::text[])$$,'22023','appsInvalid','a key replaced names at least one key');
select throws_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','odoo','3a000000-0000-0000-0000-000000000021',null)$$,'22023','appsInvalid','a keyed turn-off names its keys');
select throws_ok($$select public.record_app_keys_replaced('10000000-0000-0000-0000-000000000001','odoo','3a000000-0000-0000-0000-000000000031',array['ODOO_API_KEY'])$$,'42501','appsAgentNotOwn','a key is replaced only for an Agent on its own profile');
-- #2609: a line written since says what the Agent's profile held before (`was`) and after a turn-off or removal (`now`),
-- as gtmworks read it from the profile; a row that names neither reads as before. The wider forms sit beside the older
-- ones, which the previous release still calls (above).
select lives_ok($$select public.record_app_connected('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021',env_names=>'{}',was=>'absent')$$,'a first turn-on says the profile held nothing');
select lives_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021',env_names=>'{}',was=>'on',now=>'off')$$,'a switch-off says it was on and is off');
select lives_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021',env_names=>'{}',was=>'off',now=>'absent')$$,'a removal says it was off and is gone');
select is((select jsonb_agg(jsonb_build_array(action,details) order by id) from public.company_log
  where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and details->>'app'='docs'),
 jsonb_build_array(jsonb_build_array('app_connected',jsonb_build_object('app','docs','agent_name','Writer','was','absent')),
  jsonb_build_array('app_disconnected',jsonb_build_object('app','docs','agent_name','Writer','was','on','now','off')),
  jsonb_build_array('app_disconnected',jsonb_build_object('app','docs','agent_name','Writer','was','off','now','absent'))),
 'each line carries what the profile held before and after');
select throws_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021',env_names=>'{}',was=>'absent',now=>'absent')$$,'22023','appsInvalid','nothing is removed from a profile that held nothing');
-- #3042: an Add whose line could not be written is finished by the next Add, which writes the line only when the log holds
-- none saying the App is on for that Agent; an ordinary repeated Add writes none. The line's `was` is what the log last
-- left the profile at.
select is((select public.record_app_connected_missing('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021','{}')),true,'after a removal, the missing line is written');
select is((select public.record_app_connected_missing('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021','{}')),false,'once written, a repeated Add writes none');
select lives_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021',env_names=>'{}',was=>'on',now=>'off')$$,'the App is switched off for Writer');
select is((select public.record_app_connected_missing('10000000-0000-0000-0000-000000000001','crm-lost','3a000000-0000-0000-0000-000000000021',array['CRM_KEY'])),true,'an App with no line at all for that Agent gets its line');
select is((select public.record_app_connected_missing('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021','{}')),true,'after a switch-off, the missing line is written again');
select is((select jsonb_agg(jsonb_build_array(details->>'app',action,details->>'was',details->'keys') order by id) from (select * from public.company_log
  where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and details->>'app' in ('docs','crm-lost') order by id desc limit 4) last),
 jsonb_build_array(jsonb_build_array('docs','app_connected','absent',null),jsonb_build_array('docs','app_disconnected','on',null),
  jsonb_build_array('crm-lost','app_connected','absent',jsonb_build_array('CRM_KEY')),jsonb_build_array('docs','app_connected','off',null)),
 'each missing line says what the log last left the profile at, and names its keys');
-- #3111: the step that writes a missing line passes when it began; a turn-off or removal logged since writes no line, so
-- the log never says On after an Off the step did not see. A line written later is marked so, and an ordinary one is not.
select lives_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021',env_names=>'{}',was=>'on',now=>'off')$$,'another tab switches it off for Writer');
select is((select public.record_app_connected_missing('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021','{}',now()-interval '1 second')),null::boolean,
 'a step that began before that Off writes no line, and answers null: not a line already there');
select is((select action from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and details->>'app'='docs' order by created_at desc, id desc limit 1),'app_disconnected',
 'the log still ends with the Off');
select is((select public.record_app_connected_missing('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021','{}',now()+interval '3 seconds')),null::boolean,
 'a step whose clock reads a little after the Off still writes none: the two clocks may differ');
select is((select public.record_app_connected_missing('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021','{}',now()+interval '1 minute')),true,
 'a step that began after the Off writes the line');
select is((select details->'recorded_later' from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and details->>'app'='docs' order by created_at desc, id desc limit 1),'true'::jsonb,
 'a line written later is marked so');
select is((select details ? 'recorded_later' from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and action='app_connected' and details->>'app'='docs' order by id limit 1),false,
 'the Add that wrote its own line carries no mark');
-- A turn-off after the repair is stamped when it is written, so it sorts after the repaired line, as it came.
select lives_ok($$select public.record_app_disconnected('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021',env_names=>'{}',was=>'on',now=>'off')$$,'it is switched off again');
select is((select action from public.company_log where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and details->>'app'='docs' order by created_at desc, id desc limit 1),'app_disconnected',
 'the Off after the repair is the latest line');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.record_app_keys_replaced('10000000-0000-0000-0000-000000000001','odoo','3a000000-0000-0000-0000-000000000021',array['ODOO_API_KEY'])$$,'42501','appsNotAllowed','a Manager cannot replace a key');
select throws_ok($$select public.record_app_connected_missing('10000000-0000-0000-0000-000000000001','docs','3a000000-0000-0000-0000-000000000021','{}')$$,'42501','appsNotAllowed','a Manager cannot write an Add''s missing line');
select * from finish();
rollback;
