begin;
create extension if not exists pgtap with schema extensions;
select plan(16);
-- #1132: a key the Company's tools use. Only an active Owner (Administrator) records that one was entered, replaced or
-- removed; each is one row of the Company's log that names the key and holds no value; a Manager is refused, and a name
-- that is not a key's, or a change of no such kind, is refused. The key's change is held in the Provider keys' own
-- records under its hold name `tool.<name>`, so an Agent made meanwhile waits for it, and no table is added.
create function pg_temp.tool_rows() returns jsonb language sql security definer as $$
 select coalesce(jsonb_agg(jsonb_build_array(action,details,actor_id) order by id),'[]'::jsonb) from public.company_log
  where company_id='10000000-0000-0000-0000-000000000001' and subject='company' and action like 'tool_key_%';
$$;
grant execute on function pg_temp.tool_rows() to authenticated;
set local role authenticated;

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select lives_ok($$select public.record_tool_key_change('10000000-0000-0000-0000-000000000001','FAL_KEY','entered')$$,'the Owner records a key entered');
select lives_ok($$select public.record_tool_key_change('10000000-0000-0000-0000-000000000001','FAL_KEY','replaced')$$,'the Owner records a key replaced');
select lives_ok($$select public.record_tool_key_change('10000000-0000-0000-0000-000000000001','FAL_KEY','removed')$$,'the Owner records a key removed');
select is(pg_temp.tool_rows(),jsonb_build_array(
 jsonb_build_array('tool_key_entered',jsonb_build_object('keys',jsonb_build_array('FAL_KEY')),'20000000-0000-0000-0000-000000000001'),
 jsonb_build_array('tool_key_replaced',jsonb_build_object('keys',jsonb_build_array('FAL_KEY')),'20000000-0000-0000-0000-000000000001'),
 jsonb_build_array('tool_key_removed',jsonb_build_object('keys',jsonb_build_array('FAL_KEY')),'20000000-0000-0000-0000-000000000001')),
 'each is one log row naming who and which key, and no value');
select throws_ok($$select public.record_tool_key_change('10000000-0000-0000-0000-000000000001','fal_key','entered')$$,'22023','toolKeyInvalid','a key is named as the Engine names it');
select throws_ok($$select public.record_tool_key_change('10000000-0000-0000-0000-000000000001','fal-test-key-0123456789','entered')$$,'22023','toolKeyInvalid','a value is no key name');
select throws_ok($$select public.record_tool_key_change('10000000-0000-0000-0000-000000000001','FAL_KEY','shown')$$,'22023','toolKeyInvalid','only entered, replaced or removed');
select throws_ok($$select public.record_tool_key_change('10000000-0000-0000-0000-000000000001','FAL_KEY',null)$$,'22023','toolKeyInvalid','a change is named');

select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.record_tool_key_change('10000000-0000-0000-0000-000000000001','FAL_KEY','entered')$$,'42501','toolKeyNotAllowed','a Manager records nothing');
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000001',true);
select is(jsonb_array_length(pg_temp.tool_rows()),3,'a refusal writes no row');

-- The hold under its own name: a change under way counts as a key the Company holds, and the finish settles it.
reset role;
set local role service_role;
select lives_ok($$select public.begin_provider_key_change('10000000-0000-0000-0000-000000000002','tool.fal_key')$$,'the server begins a change of a tool''s key');
reset role;
select is(public.company_holds_provider_key('10000000-0000-0000-0000-000000000002'),true,'while it runs, an Agent made waits for it');
set local role service_role;
select lives_ok($$select public.finish_provider_key_change('10000000-0000-0000-0000-000000000002','tool.fal_key',true,'{}')$$,'the server finishes it held');
reset role;
select is(public.company_holds_provider_key('10000000-0000-0000-0000-000000000002'),true,'the Company holds the tool''s key, so a later Agent is given it');
set local role service_role;
select lives_ok($$select public.settle_provider_key_holds('10000000-0000-0000-0000-000000000002','{}')$$,'the space holds no key any more');
reset role;
select is(public.company_holds_provider_key('10000000-0000-0000-0000-000000000002'),false,'and the hold is let go');

select * from finish();
rollback;
