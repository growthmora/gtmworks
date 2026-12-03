begin;
create extension if not exists pgtap with schema extensions;
select plan(8);
-- The old board's part of this test left with its tables (#1296).

select ok(not has_function_privilege('anon','public.is_member(uuid)','EXECUTE'),'anonymous member lookup blocked');
select ok(not has_function_privilege('anon','public.remove_member(uuid,uuid)','EXECUTE'),'anonymous member removal blocked');
select ok(not has_function_privilege('anon','public.claim_invitations()','EXECUTE'),'anonymous invitation claiming blocked');
select ok(not has_function_privilege('anon','public.set_language(text)','EXECUTE'),'anonymous language update blocked');

select ok(has_function_privilege('authenticated','public.is_member(uuid)','EXECUTE'),'authenticated member lookup preserved');
select ok(has_function_privilege('authenticated','public.remove_member(uuid,uuid)','EXECUTE'),'authenticated member removal preserved');
select ok(has_function_privilege('authenticated','public.claim_invitations()','EXECUTE'),'authenticated invitation claiming preserved');
select ok(has_function_privilege('authenticated','public.set_language(text)','EXECUTE'),'authenticated language update preserved');
select * from finish();
rollback;
