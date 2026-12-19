-- Each Company names the one Engine record it is made on (#382); the seed makes the three Companies below and keeps spare
-- waiting records for a Company a test makes. scripts/local-db.sh then points every record at the lane's fake Hermes and
-- encrypts its key, so the record is the only place the app and worker read them.
insert into public.company_engines (id,address,key_encrypted) values
('e3800000-0000-4000-8000-000000000001','http://127.0.0.1:8642','seed'),
('e3800000-0000-4000-8000-000000000002','http://127.0.0.1:8642','seed'),
('e3800000-0000-4000-8000-000000000003','http://127.0.0.1:8642','seed');
insert into public.company_engines (address,key_encrypted)
select 'http://127.0.0.1:8642','seed' from generate_series(1,20);
insert into public.companies (id,slug,name,engine_id) values
('10000000-0000-0000-0000-000000000001','rs-learning','RS Learning','e3800000-0000-4000-8000-000000000001'),
('10000000-0000-0000-0000-000000000002','rs-consultations','R&S Consultations','e3800000-0000-4000-8000-000000000002'),
('10000000-0000-0000-0000-000000000003','aleem','Aleem','e3800000-0000-4000-8000-000000000003');
-- The three seeded Companies are an install that already ran (#1091): the general Channel stays the row it wrote. A
-- Company made now gets none.
insert into public.channels (company_id,kind) select id,'general' from public.companies;
update public.channels set id='69000000-0000-0000-0000-000000000001' where company_id='10000000-0000-0000-0000-000000000001' and kind='general';
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) values
('00000000-0000-0000-0000-000000000000','20000000-0000-0000-0000-000000000001','authenticated','authenticated','omar@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','',''),
('00000000-0000-0000-0000-000000000000','20000000-0000-0000-0000-000000000002','authenticated','authenticated','manager@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','',''),
('00000000-0000-0000-0000-000000000000','20000000-0000-0000-0000-000000000003','authenticated','authenticated','reviewer@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','',''),
('00000000-0000-0000-0000-000000000000','20000000-0000-0000-0000-000000000004','authenticated','authenticated','viewer@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','',''),
('00000000-0000-0000-0000-000000000000','20000000-0000-0000-0000-000000000005','authenticated','authenticated','multi@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','');
insert into auth.identities (id,user_id,identity_data,provider,provider_id,last_sign_in_at,created_at,updated_at) select id,id,jsonb_build_object('sub',id::text,'email',email),'email',email,now(),now(),now() from auth.users where id::text like '20000000-%';
insert into public.people (id,name) values ('20000000-0000-0000-0000-000000000001','عمر'),('20000000-0000-0000-0000-000000000002','مدير'),('20000000-0000-0000-0000-000000000003','مراجع'),('20000000-0000-0000-0000-000000000004','مشاهد'),('20000000-0000-0000-0000-000000000005','عضو');
insert into public.members (company_id,person_id,role,grant_publishing,grant_money_figures,grant_customer_data) select id,'20000000-0000-0000-0000-000000000001','owner',true,true,true from public.companies;
-- Omar made the install at first-run, so he is its install owner (#915); multi@example.com is never one.
insert into public.install_owner (person_id) values ('20000000-0000-0000-0000-000000000001');
-- The Plan board Add-on (#1367): installed on the local install, as scripts/web.sh runs it beside the app, and on for RS
-- Learning only, so its pages open there and another Company shows how an Administrator installs it.
insert into public.install_addons (addon,version,state) values ('plan-board','0.10.0','idle');
insert into public.company_addons (company_id,addon,turned_on,changed_by) values ('10000000-0000-0000-0000-000000000001','plan-board',true,'20000000-0000-0000-0000-000000000001');
insert into public.members (company_id,person_id,role) values
('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','manager'),
('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000003','contributor'),
('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000004','viewer'),
('10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000005','contributor'),
('10000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000005','contributor');
insert into public.role_permissions (company_id,role,permission,allowed) select c.id,r.role,p.permission,case when p.permission in ('approve','reject') then r.role in ('owner','manager') else r.role <> 'viewer' end from public.companies c cross join unnest(enum_range(null::public.member_role)) as r(role) cross join (values ('approve'),('reject'),('edit')) as p(permission);
-- Record an example membership change through the same trigger used by the app.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',false);
update public.members set grant_publishing=true where company_id='10000000-0000-0000-0000-000000000001' and person_id='20000000-0000-0000-0000-000000000003';
select set_config('request.jwt.claim.sub','',false);
insert into auth.users (instance_id,id,aud,role,email,email_confirmed_at,created_at,updated_at,raw_app_meta_data,raw_user_meta_data,confirmation_token,email_change,email_change_token_new,recovery_token) select '00000000-0000-0000-0000-000000000000',('30000000-0000-0000-0000-00000000000'||n)::uuid,'authenticated','authenticated','agent'||n||'@example.com',now(),now(),now(),'{"provider":"email","providers":["email"]}','{}','','','','' from generate_series(1,5) n;
-- Every local demo account signs in with one known password (tests/sign-in.ts). The install never
-- applies this seed.
update auth.users set encrypted_password=extensions.crypt('local-seed-password',extensions.gen_salt('bf')) where id::text like '20000000-%' or id::text like '30000000-%';
insert into public.people(id,name) select ('30000000-0000-0000-0000-00000000000'||n)::uuid, name from unnest(array['وكيل المحتوى','المصمم','الناقد','وكيل الإعلانات','ليلى']) with ordinality x(name,n);
-- Five more Contributors. Their names were the four legacy role agents' and one more (spec #695 made them people).
insert into public.members(company_id,person_id,role) select '10000000-0000-0000-0000-000000000001',p.id,'contributor' from generate_series(1,5) x(n) join public.people p on p.id=('30000000-0000-0000-0000-00000000000'||x.n)::uuid;
-- The old board's Cards are gone (#1296), but the Activity log keeps what that install's Contributors did on them, as an
-- install that ran the old board does: five Cards made, each handed over, assigned, given a checklist item and a label.
insert into public.company_log(company_id,actor_id,actor_kind,actor_name,subject,card_id,action,details,source,source_id,created_at)
 select '10000000-0000-0000-0000-000000000001',('30000000-0000-0000-0000-00000000000'||x.actor)::uuid,'person',p.name,'card',x.card,x.action,x.details::jsonb,'work_activity',x.source,now()
 from (values
  (1,1,'card_created','{"id":1,"title":"أفكار لمحتوى الشهر","channel":"Instagram","format":"بوست"}',1),
  (1,2,'card_created','{"id":2,"title":"دليلك لاختيار المسار المناسب","channel":"Facebook","format":"كاروسيل"}',2),
  (1,3,'card_created','{"id":3,"title":"نصائح للمتعلّمين الجدد","channel":"Instagram","format":"ريل"}',3),
  (1,4,'card_created','{"id":4,"title":"رحلة التعلّم تبدأ هنا","channel":"Instagram","format":"بوست"}',4),
  (1,5,'card_created','{"id":5,"title":"إعلان البرنامج القادم","channel":"Facebook","format":"كاروسيل"}',5),
  (1,1,'assignee_changed','{"id":1,"card_id":1,"person_id":"30000000-0000-0000-0000-000000000001"}',6),
  (1,1,'checklist_changed','{"id":1,"card_id":1,"title":"Caption Written","done":true}',7),
  (1,1,'label_changed','{"id":1,"card_id":1,"label_id":1}',8),
  (2,2,'card_changed','{"field":"next_actor","old":"30000000-0000-0000-0000-000000000001","new":"30000000-0000-0000-0000-000000000002"}',9),
  (2,2,'assignee_changed','{"id":2,"card_id":2,"person_id":"30000000-0000-0000-0000-000000000002"}',10),
  (2,2,'checklist_changed','{"id":2,"card_id":2,"title":"Caption Written","done":true}',11),
  (2,2,'label_changed','{"id":2,"card_id":2,"label_id":3}',12),
  (3,3,'card_changed','{"field":"next_actor","old":"30000000-0000-0000-0000-000000000001","new":"30000000-0000-0000-0000-000000000003"}',13),
  (3,3,'assignee_changed','{"id":3,"card_id":3,"person_id":"30000000-0000-0000-0000-000000000003"}',14),
  (3,3,'checklist_changed','{"id":3,"card_id":3,"title":"Caption Written","done":false}',15),
  (3,3,'label_changed','{"id":3,"card_id":3,"label_id":2}',16),
  (4,4,'card_changed','{"field":"next_actor","old":"30000000-0000-0000-0000-000000000001","new":"30000000-0000-0000-0000-000000000004"}',17),
  (4,4,'assignee_changed','{"id":4,"card_id":4,"person_id":"30000000-0000-0000-0000-000000000004"}',18),
  (4,4,'checklist_changed','{"id":4,"card_id":4,"title":"Caption Written","done":false}',19),
  (4,4,'label_changed','{"id":4,"card_id":4,"label_id":1}',20),
  (5,5,'assignee_changed','{"id":5,"card_id":5,"person_id":"30000000-0000-0000-0000-000000000005"}',21),
  (5,5,'checklist_changed','{"id":5,"card_id":5,"title":"Caption Written","done":false}',22),
  (5,5,'label_changed','{"id":5,"card_id":5,"label_id":3}',23)
 ) x(actor,card,action,details,source)
 join public.people p on p.id=('30000000-0000-0000-0000-00000000000'||x.actor)::uuid
 order by x.source;

-- Each seeded Member's read position in the general Channel is a row that install already wrote (#1091); a new Member
-- gets none.
insert into public.channel_reads (channel_id,company_id,person_id)
 select k.id,k.company_id,m.person_id from public.channels k join public.members m on m.company_id=k.company_id and m.removed_at is null where k.kind='general';
