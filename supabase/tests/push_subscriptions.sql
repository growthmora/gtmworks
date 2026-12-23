begin;
create extension if not exists pgtap with schema extensions;
select plan(39);
-- #4439: the browsers a person allowed to show their notifications, and an alert sent once to those of a Company's
-- Administrators. Company 1: …01 is its Administrator, …02 a Manager, …04 a Viewer; …01 is Company 2's Administrator too.
create function pg_temp.person(p uuid) returns void language plpgsql as $$
begin perform set_config('role','authenticated',true); perform set_config('request.jwt.claims',jsonb_build_object('sub',p,'role','authenticated')::text,true); end $$;
create function pg_temp.worker() returns void language plpgsql as $$
begin perform set_config('role','service_role',true); perform set_config('request.jwt.claims','{"role":"service_role"}',true); end $$;
create function pg_temp.owner() returns void language plpgsql as $$ begin perform set_config('role','postgres',true); end $$;
create function pg_temp.keep(c int,p int,address text,renewing boolean default false,previous text default null,k text default 'A') returns boolean language sql as $$
 select public.keep_push_subscription(('10000000-0000-0000-0000-00000000000'||c)::uuid,('20000000-0000-0000-0000-00000000000'||p)::uuid,'https://push.example.com/'||address,repeat(k,87),repeat(k,22),renewing,'https://push.example.com/'||previous) $$;
create function pg_temp.kept() returns text language sql security definer as $$
 select coalesce(string_agg(right(company_id::text,1)||right(person_id::text,1)||' '||split_part(endpoint,'/',4)||' '||left(p256dh,1),', ' order by company_id,endpoint),'') from public.push_subscriptions $$;
grant execute on all functions in schema pg_temp to public;
insert into auth.users(id,email) values ('4439aaaa-0000-4000-8000-000000000006','second-4439@example.com'),('4439aaaa-0000-4000-8000-000000000007','outsider-4439@example.com');
insert into public.people(id,name) select id,'Person' from auth.users where email like '%-4439@example.com' on conflict (id) do nothing;
insert into public.members(company_id,person_id,role) values ('10000000-0000-0000-0000-000000000001','4439aaaa-0000-4000-8000-000000000006','owner');
delete from public.push_subscriptions;

-- A browser is one person's in a Company.
select pg_temp.worker();
select is(pg_temp.keep(1,1,'phone'),true,'a Member turns a browser on');
select is(pg_temp.keep(1,4,'viewer'),true,'and so does a Viewer');
select is(pg_temp.keep(1,1,'phone',true,null,'B'),true,'a page load renews one that is theirs');
select is(pg_temp.kept(),'11 phone B, 14 viewer A','with its keys of now');
select is(pg_temp.keep(1,2,'phone',true),false,'and never takes one from another person');
select is(pg_temp.keep(1,1,'new',true,'phone'),true,'made again by the browser at a new address, it is still theirs');
select is(pg_temp.kept(),'11 new A, 14 viewer A','there and not at the old one');
select is(pg_temp.keep(1,2,'other',true,'new'),false,'an address before that was another person''s moves nothing');
select is(pg_temp.keep(1,1,'viewer',true,'new'),false,'nor does one move over another person''s');
select is(pg_temp.keep(1,2,'new'),true,'turned on by the next person signed in to it');
select is(pg_temp.kept(),'12 new A, 14 viewer A','it is theirs from then on');
select is(public.keep_push_subscription('10000000-0000-0000-0000-000000000001','4439aaaa-0000-4000-8000-000000000007','https://push.example.com/out',repeat('A',87),repeat('A',22),false,null),false,'someone outside the Company keeps none');
select pg_temp.owner();
insert into public.company_guests(company_id,person_id) values ('10000000-0000-0000-0000-000000000001','4439aaaa-0000-4000-8000-000000000007');
select pg_temp.worker();
select is(public.keep_push_subscription('10000000-0000-0000-0000-000000000001','4439aaaa-0000-4000-8000-000000000007','https://push.example.com/guest',repeat('A',87),repeat('A',22),false,null),true,'a Guest of it does');

-- Forgotten: one's own, or the very registration a push names.
select is(public.drop_push_subscription('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','https://push.example.com/viewer'),false,'nobody forgets another person''s by its address');
select is(public.drop_push_subscription('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','https://push.example.com/viewer',1),false,'nor one given again since');
select is(public.drop_push_subscription('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','https://push.example.com/viewer',null,'another key'),false,'nor one with other keys now');
select is(public.drop_push_subscription('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','https://push.example.com/viewer'),true,'their own goes');

-- No Role reads or writes them but through these.
select throws_ok('select * from public.push_subscriptions','42501',null,'not the server itself');
select pg_temp.person('20000000-0000-0000-0000-000000000002');
select throws_ok('select * from public.push_subscriptions','42501',null,'no person reads the table');
select throws_ok($$select public.keep_push_subscription('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','https://push.example.com/x',repeat('A',87),repeat('A',22),false,null)$$,'42501',null,'nor keeps one past the gate');
select throws_ok($$select public.drop_push_subscription('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','https://push.example.com/new')$$,'42501',null,'nor drops one');
select throws_ok('select * from public.company_alerts_to_send()','42501',null,'nor reads what is to send');
select throws_ok($$select public.company_alert_sent(gen_random_uuid())$$,'42501',null,'nor marks an alert sent');
select is(public.has_push_subscription('10000000-0000-0000-0000-000000000001'),true,'they are told whether they have one on');
select is(public.has_push_subscription('10000000-0000-0000-0000-000000000002'),false,'in that Company alone');
select pg_temp.person('20000000-0000-0000-0000-000000000001');
select is(public.has_push_subscription('10000000-0000-0000-0000-000000000001'),false,'and of nobody else''s');

-- An alert goes to its Company's Administrators of now, with the Plan board off.
select pg_temp.owner();
update public.company_addons set turned_on=false where addon='plan-board';
select pg_temp.worker();
select pg_temp.keep(1,1,'admin'), pg_temp.keep(2,1,'elsewhere');
select public.keep_push_subscription('10000000-0000-0000-0000-000000000001','4439aaaa-0000-4000-8000-000000000006','https://push.example.com/second',repeat('A',87),repeat('A',22),false,null);
select public.keep_company_alerts('10000000-0000-0000-0000-000000000001','ai_account','[{"subject":"openai-codex","reason":"quota","names":["ChatGPT"]}]','{}');
create temp view going as select a.id,a.slug,a.reason,a.names,(select string_agg(split_part(b->>'endpoint','/',4),' ' order by b->>'endpoint') from jsonb_array_elements(a.browsers) b) browsers from public.company_alerts_to_send() a;
select is((select browsers from going),'admin second','the browsers of its Administrators, not a Manager''s, a Guest''s or another Company''s');
select is((select kind||' '||subject from public.company_alerts_to_send()),'ai_account openai-codex','with what stopped, which names the page it opens');
select is((select array_agg(distinct key order by key) from public.company_alerts_to_send() a,jsonb_array_elements(a.browsers) b,jsonb_object_keys(b) key),'{auth,endpoint,made,p256dh,person}','each as a push needs it');
select pg_temp.owner(); update public.members set role='manager' where person_id='4439aaaa-0000-4000-8000-000000000006'; select pg_temp.worker();
select is((select browsers from going),'admin','one who is no longer an Administrator is sent nothing');
select pg_temp.owner(); update public.members set role='owner',removed_at=now() where person_id='4439aaaa-0000-4000-8000-000000000006'; select pg_temp.worker();
select is((select browsers from going),'admin','nor one who was removed');
select public.company_alert_sent((select id from going));
select is((select count(*)::int from going),0,'sent, it is not sent again');
select public.keep_company_alerts('10000000-0000-0000-0000-000000000001','ai_account','[{"subject":"openai-codex","reason":"signed_out","names":["ChatGPT"]}]','{}');
select is((select count(*)::int from going),0,'while the fault lasts, in other words too');
select public.keep_company_alerts('10000000-0000-0000-0000-000000000001','ai_account','[]','{openai-codex}');
select public.keep_company_alerts('10000000-0000-0000-0000-000000000001','ai_account','[{"subject":"openai-codex","reason":"quota","names":["ChatGPT"]}]','{}');
select is((select count(*)::int from going),1,'the fault back later is a new one to send');
select public.keep_company_alerts('10000000-0000-0000-0000-000000000001','ai_account','[]','{openai-codex}');
select is((select count(*)::int from going),0,'and one over before it was sent is not');

-- The Plan board Add-on reads its own Company's browsers, and forgets one of them.
select pg_temp.owner();
select is(has_table_privilege('plan_board','public.push_subscriptions','select,delete')and not has_table_privilege('plan_board','public.push_subscriptions','insert')and not has_table_privilege('plan_board','public.push_subscriptions','update'),true,'it writes none');
select is((select count(*)::int from pg_policies where tablename='push_subscriptions' and roles='{plan_board}' and qual like '%plan_board.company%'),1,'and its reads are held to one Company');
select throws_ok($$insert into public.push_subscriptions(company_id,person_id,endpoint,p256dh,auth) values ('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','http://push.example.com/x',repeat('A',87),repeat('A',22))$$,'23514',null,'an address is https');
select is((select count(*)::int from information_schema.columns where table_schema='public' and table_name='push_subscriptions'),6,'and a row holds the browser and whose it is, nothing else');
select * from finish(); rollback;
