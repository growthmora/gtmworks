begin;
create extension if not exists pgtap with schema extensions;
select plan(9);
-- #644 (spec #611). The Company's Engine moved a request to the Fallback model: the worker logs it once per Run, as
-- gtmworks's own entry naming the model the Run was to run on and the one that answered. Since #937 the Fallback model is
-- the one the Run's profile holds in the Engine, which the app reads before it logs; the database keeps no choice and
-- reads none. …02 is a Manager of RS Learning only.
set local role service_role;
select is(public.record_fallback_move('10000000-0000-0000-0000-000000000001','run_1','openai-codex','gpt-5.5','anthropic','claude-sonnet-4-6'),
 true,'the worker logs a move to the Fallback model');
select is(public.record_fallback_move('10000000-0000-0000-0000-000000000001','run_1','openai-codex','gpt-5.5','anthropic','claude-sonnet-4-6'),
 false,'a Run read again is not logged again');
select is((select count(*)::int from public.company_fallback_models),0,'no stored choice is needed for a move to be logged');
select throws_ok($$select public.record_fallback_move('10000000-0000-0000-0000-0000000000ff','run_2','openai-codex','gpt-5.5','anthropic','claude-sonnet-4-6')$$,
 '22023','fallbackMoveInvalid','a Company that does not exist has no move');
select throws_ok($$select public.record_fallback_move(null,'run_3','openai-codex','gpt-5.5','openrouter','some-model')$$,
 '22023','fallbackMoveInvalid','a move names its Company');
select throws_ok($$select public.record_fallback_move('10000000-0000-0000-0000-000000000001','run_4','anthropic','claude-sonnet-4-6','anthropic','claude-sonnet-4-6')$$,
 '22023','fallbackMoveInvalid','a Run answered by the model it was to run on is no move');
reset role;
select is((select jsonb_agg(jsonb_build_array(actor_kind,actor_id,subject,details))
  from public.company_log where action='fallback_model_used'),
 '[["system",null,"company",{"from_provider":"openai-codex","from_model":"gpt-5.5","to_provider":"anthropic","to_model":"claude-sonnet-4-6"}]]'::jsonb,
 'one entry, gtmworks''s own, in RS Learning''s log, naming the two models and no secret');

set local role authenticated;
select set_config('request.jwt.claim.sub','20000000-0000-0000-0000-000000000002',true);
select throws_ok($$select public.record_fallback_move('10000000-0000-0000-0000-000000000001','run_5','openai-codex','gpt-5.5','anthropic','claude-sonnet-4-6')$$,
 '42501',null,'no signed-in person logs a move');
select is((select count(*)::int from public.company_log where action='fallback_model_used'),1,'a Member of the Company reads the entry');
reset role;
select * from finish();
rollback;
