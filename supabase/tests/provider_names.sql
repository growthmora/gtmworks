begin;
create extension if not exists pgtap with schema extensions;
select plan(30);
-- #618 (spec #611), #940 (spec #935). The Administrator names each of the Company's Providers: two ChatGPT subscriptions apart by
-- the Engine's entry id, and a key by `key`. The name is kept in the Provider's one row, beside its place and its switch
-- (provider_order). Every Member reads the names, only the Administrator writes one, and no other Company reads or changes them.
-- RS Learning (1): Omar is its Administrator (…01), …02 a Manager, …03 a Contributor, …04 a Viewer; …02 is no Member of R&S
-- Consultations (2), whose Administrator is …01 too.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.name_provider('10000000-0000-0000-0000-000000000001','openai-codex','86c091','ChatGPT · Said')$$,'the Administrator names the first ChatGPT');
select lives_ok($$select public.name_provider('10000000-0000-0000-0000-000000000001','openai-codex','61b59d','  ChatGPT · Omar ')$$,'and the second, trimmed');
select lives_ok($$select public.name_provider('10000000-0000-0000-0000-000000000001','anthropic','key','Anthropic key')$$,'and a key');
select lives_ok($$select public.name_provider('10000000-0000-0000-0000-000000000001','openai-codex','86c091','ChatGPT · Said (work)')$$,'a rename replaces the name');
select is((select jsonb_agg(jsonb_build_array(provider,account,name) order by provider,account) from public.provider_order where company_id='10000000-0000-0000-0000-000000000001'),
 '[["anthropic","key","Anthropic key"],["openai-codex","61b59d","ChatGPT · Omar"],["openai-codex","86c091","ChatGPT · Said (work)"]]'::jsonb,
 'each Provider keeps its own name; two of one kind stay apart');
select is((select count(*)::int from public.provider_names),0,'the old names table is not written');
select throws_ok($$select public.name_provider('10000000-0000-0000-0000-000000000001','openai-codex','86c091',repeat('a',61))$$,'22023','providerNameInvalid','a name is at most 60 characters');
select throws_ok($$select public.name_provider('10000000-0000-0000-0000-000000000001','openai-codex','86 c091','x')$$,'22023','providerNameInvalid','an account is the Engine''s id');
select throws_ok($$select public.name_provider('10000000-0000-0000-0000-000000000001','openai-codex','86c091',E'a\nb')$$,'22023','providerNameInvalid','a name has no control characters');
select throws_ok($$insert into public.provider_order(company_id,provider,account,name) values ('10000000-0000-0000-0000-000000000001','anthropic','x1','By hand')$$,'42501',null,'nobody writes a name by hand');
select throws_ok($$update public.provider_order set name='By hand' where company_id='10000000-0000-0000-0000-000000000001'$$,'42501',null,'nor changes one by hand');

-- A name and an order are one row: naming leaves the place and the switch, ordering and switching leave the name.
select public.order_providers('10000000-0000-0000-0000-000000000001','[{"provider":"openai-codex","account":"61b59d"},{"provider":"openai-codex","account":"86c091"}]');
select public.switch_provider('10000000-0000-0000-0000-000000000001','anthropic','key',false);
select lives_ok($$select public.name_provider('10000000-0000-0000-0000-000000000001','openai-codex','61b59d','ChatGPT · Omar (home)')$$,'a placed Provider is renamed');
select is((select jsonb_agg(jsonb_build_array(provider,account,place,enabled,name) order by provider,account) from public.provider_order where company_id='10000000-0000-0000-0000-000000000001'),
 '[["anthropic","key",null,false,"Anthropic key"],["openai-codex","61b59d",0,true,"ChatGPT · Omar (home)"],["openai-codex","86c091",1,true,"ChatGPT · Said (work)"]]'::jsonb,
 'each row holds its place, its switch and its name');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is((select count(*)::int from public.provider_order where company_id='10000000-0000-0000-0000-000000000001' and name is not null),3,'a Manager reads the names');
select throws_ok($$select public.name_provider('10000000-0000-0000-0000-000000000001','openai-codex','86c091','Manager''s')$$,'42501','providerNotAllowed','a Manager cannot rename');
select throws_ok($$select public.name_provider('10000000-0000-0000-0000-000000000002','openai-codex','86c091','Elsewhere')$$,'42501','providerNotAllowed','nor rename in a Company they are not in');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select throws_ok($$select public.name_provider('10000000-0000-0000-0000-000000000001','anthropic','key','Viewer''s')$$,'42501','providerNotAllowed','a Viewer cannot rename');

-- The second Company: its own names, and none of the first Company's. An empty name gives back the kind's name: a row
-- kept for the name alone goes, and one that is ordered keeps its place and its switch.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.name_provider('10000000-0000-0000-0000-000000000002','openai-codex','86c091','Other Company')$$,'a second Company names an entry of the same id apart');
select lives_ok($$select public.name_provider('10000000-0000-0000-0000-000000000001','anthropic','key','')$$,'an empty name gives back the kind''s name');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select is((select jsonb_agg(jsonb_build_array(company_id,provider,account,place,enabled,name) order by provider,account) from public.provider_order),
 '[["10000000-0000-0000-0000-000000000001","anthropic","key",null,false,null],["10000000-0000-0000-0000-000000000001","openai-codex","61b59d",0,true,"ChatGPT · Omar (home)"],["10000000-0000-0000-0000-000000000001","openai-codex","86c091",1,true,"ChatGPT · Said (work)"]]'::jsonb,
 'a Member of the first Company reads its names only, the key switched off with its name given back, and nothing of the second');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.name_provider('10000000-0000-0000-0000-000000000002','openai-codex','86c091','')$$,'and in the second Company');
select is((select count(*)::int from public.provider_order where company_id='10000000-0000-0000-0000-000000000002'),0,'the second Company''s row kept for a name alone goes with it');

-- A removed Provider's name goes with its place and its switch.
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select public.forget_provider_order('10000000-0000-0000-0000-000000000001','openai-codex','86c091');
select is((select count(*)::int from public.provider_order where company_id='10000000-0000-0000-0000-000000000001' and account='86c091'),0,'a removed Provider takes its name with it');

-- The previous release names through rename_provider while an update runs (ADR 0023): it still reads the name in the old
-- table, and this release reads the same name beside the order.
select lives_ok($$select public.rename_provider('10000000-0000-0000-0000-000000000001','openai-codex','61b59d','Named by the previous release')$$,'the previous release still names a Provider');
select lives_ok($$select public.rename_provider('10000000-0000-0000-0000-000000000002','openai-codex','86c091','Other Company')$$,'and a second Company''s Provider');
select is((select array[(select name from public.provider_names where company_id='10000000-0000-0000-0000-000000000001' and account='61b59d'),
  (select name from public.provider_order where company_id='10000000-0000-0000-0000-000000000001' and account='61b59d')]),
 array['Named by the previous release','Named by the previous release'],'and both releases read the name it gave');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$insert into public.provider_names(company_id,provider,account,name) values ('10000000-0000-0000-0000-000000000001','anthropic','x1','By hand')$$,'42501',null,'nobody writes the old table by hand');
select throws_ok($$update public.provider_names set name='By hand' where company_id='10000000-0000-0000-0000-000000000001'$$,'42501',null,'nor changes it by hand');
select is((select count(*)::int from public.provider_names where company_id<>'10000000-0000-0000-0000-000000000001'),0,'a Manager reads the old table''s names of their own Company only');
select throws_ok($$select public.rename_provider('10000000-0000-0000-0000-000000000001','openai-codex','61b59d','Manager''s')$$,'42501','providerNotAllowed','a Manager cannot rename through it either');
reset role;
select * from finish();
rollback;
