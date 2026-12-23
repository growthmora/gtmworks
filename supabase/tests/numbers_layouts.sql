begin;
create extension if not exists pgtap with schema extensions;
select plan(13);
-- #4202: one layout of Numbers for the Company. An Administrator and a Manager read it and keep it over the revision they made
-- theirs on; a Contributor and a Viewer neither read nor write it, and nobody writes the table by hand.
-- RS Learning (1): …01 is its Administrator, …02 a Manager, …03 a Contributor, …04 a Viewer.
set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(public.set_numbers_layout('10000000-0000-0000-0000-000000000001',array['campaigns','spend'],array['spend'],0),1::bigint,'the Administrator keeps the first layout changed');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select results_eq($$select tiles,hidden,revision from public.numbers_layouts where company_id='10000000-0000-0000-0000-000000000001'$$,
 $$values (array['campaigns','spend'],array['spend'],1::bigint)$$,'a Manager reads the same one');
select is(public.set_numbers_layout('10000000-0000-0000-0000-000000000001',array['leads'],'{}',0),null,'one made on an older revision is not kept');
select is((select tiles from public.numbers_layouts where company_id='10000000-0000-0000-0000-000000000001'),array['campaigns','spend'],'and the other person''s stays');
select is(public.set_numbers_layout('10000000-0000-0000-0000-000000000001',array['leads'],'{}',1),2::bigint,'made again on it, it is kept');
select throws_ok($$select public.set_numbers_layout('10000000-0000-0000-0000-000000000001',array['profit'],'{}',2)$$,'23514',null,'a tile of no list is refused');
select throws_ok($$update public.numbers_layouts set tiles='{}'$$,'42501',null,'nobody writes the table by hand');
select throws_ok($$delete from public.numbers_layouts$$,'42501',null,'nor deletes from it');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000003',true);
select is((select count(*)::int from public.numbers_layouts),0,'a Contributor reads none');
select throws_ok($$select public.set_numbers_layout('10000000-0000-0000-0000-000000000001','{}','{}',2)$$,'42501','numbersNotAllowed','nor changes it');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000004',true);
select is((select count(*)::int from public.numbers_layouts),0,'a Viewer reads none');
select throws_ok($$select public.set_numbers_layout('10000000-0000-0000-0000-000000000001','{}','{}',2)$$,'42501','numbersNotAllowed','nor changes it');
reset role;
select is((select revision from public.numbers_layouts where company_id='10000000-0000-0000-0000-000000000001'),2::bigint,'what was refused changed nothing');
select * from finish();
rollback;
