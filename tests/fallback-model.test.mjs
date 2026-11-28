import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { chainFor, chainText, fallbackPair, heldFallbackModel, logFallbackMove } from '../lib/fallback-model.mjs';
import { readFallbackChain, writeFallbackChain } from '../lib/engine/models.mjs';
import { endOf } from '../lib/engine.mjs';
import { fakeHermes } from './fake-hermes.mjs';

// #622 (spec #611), #937 (spec #935): the Fallback model is the chain each Agent's profile holds in the Engine, applied
// to every Agent at once (tests/company-apply.test.mjs) and kept nowhere else; the Engine walks it only once the chosen
// model's accounts ran out. provider-fallback.spec.ts proves one request on the app.
const company='10000000-0000-0000-0000-000000000001';
const claude={provider:'anthropic',model:'claude-sonnet-4-6'};

test('a choice is one provider/model as the pickers take it; None is an empty chain', () => {
 assert.deepEqual(fallbackPair('anthropic/claude-sonnet-4-6'),claude);
 assert.deepEqual(fallbackPair('openrouter/anthropic/claude-opus-4.6'),{provider:'openrouter',model:'anthropic/claude-opus-4.6'});
 for(const bad of ['claude-sonnet-4-6','Anthropic/claude','anthropic/','anthropic/claude sonnet',7,null]) assert.equal(fallbackPair(bad),null,String(bad));
 assert.deepEqual(chainFor(claude),[claude]);
 assert.deepEqual(chainFor(null),[]);
 // As a person reads it: None, one choice, or a chain someone gave the profile in the Engine, which is no one choice.
 assert.equal(chainText([]),null);
 assert.equal(chainText([claude]),'anthropic/claude-sonnet-4-6');
 assert.equal(chainText([claude,{provider:'openrouter',model:'gpt-5.5'}]),'anthropic/claude-sonnet-4-6, openrouter/gpt-5.5');
});

test('the worker starts with no Fallback model loop, so nothing writes a profile\'s chain back (#937)', () => {
 const worker=readFileSync('worker/index.mjs','utf8');
 assert.doesNotMatch(worker,/fallback/i);
 assert.match(worker,/loop\('Provider accounts'/,'the Provider accounts loop stays');
});

test('the driver reads both of the Engine\'s chain keys and replaces the chain whole', async () => {
 const fake=await fakeHermes(); const connection={address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile:'ag-1'};
 try {
  fake.settings.profiles.set('ag-1',{soul:'',provider:'openai-codex',model:'gpt-5.5',key:fake.settings.key,config:{fallback_model:{provider:'openrouter',model:'gpt-5.5'}},credentials:{}});
  assert.deepEqual(await readFallbackChain(connection),{state:'found',chain:[{provider:'openrouter',model:'gpt-5.5'}],legacy:true});
  assert.deepEqual(await writeFallbackChain(connection,{chain:[claude],legacy:true}),{state:'saved'});
  assert.deepEqual(fake.settings.profiles.get('ag-1').config,{fallback_model:[],fallback_providers:[claude]});
  assert.deepEqual(await writeFallbackChain(connection,{chain:[]}),{state:'saved'});
  assert.deepEqual(await readFallbackChain(connection),{state:'found',chain:[],legacy:false});
  // A stale Engine that answers the write and keeps the old chain is a mismatch, never saved.
  fake.settings.staleConfig=true;
  assert.deepEqual(await writeFallbackChain(connection,{chain:[claude]}),{state:'mismatch'});
  assert.equal((await readFallbackChain({...connection,profile:'nobody'})).chain,null,'a profile the Engine does not have holds no chain');
  // What a page shows: the profile's chain as text, None as null, and nothing for a profile that cannot be read.
  fake.settings.staleConfig=false;
  const on={models:{fallbackChain:()=>readFallbackChain(connection)}};
  assert.deepEqual(await heldFallbackModel(on),{state:'found',value:null,legacy:false});
  await writeFallbackChain(connection,{chain:[claude]});
  assert.deepEqual(await heldFallbackModel(on),{state:'found',value:'anthropic/claude-sonnet-4-6',legacy:false});
  assert.deepEqual(await heldFallbackModel({models:{fallbackChain:()=>readFallbackChain({...connection,profile:'nobody'})}}),{state:'unreachable'});
 } finally { await fake.close(); }
});

test('a Run that ran out of every account ends as no_access, a failure a send again cannot fix yet', () => {
 assert.equal(endOf({state:'failed',reply:null,modelRefused:'access'}),'no_access');
 assert.equal(endOf({state:'failed',reply:null}),'failed');
});

// #644: a request the Engine moved to the Fallback model is logged once, as gtmworks's own entry naming the model the
// Run was to run on and the one that answered. The database is a stub (supabase/tests/fallback_model_moves.sql proves
// the entry), and so is the Engine: the Run's profile holds the Fallback model (#937), read only once another model
// answered, and its own model is read only when the Run named none.
function closer({error=null}={}) {
 const asked=[];
 return {asked,
  from:name=>{ throw new Error(`no table is read: ${name}`); },
  rpc:async(name,args)=>{ asked.push({name,args}); return error?{data:null,error}:{data:true,error:null}; }};
}
const gpt={provider:'openai-codex',model:'gpt-5.5'};
const profileOn=(current,chain=[claude])=>{ const reads=[]; return {reads,
 models:async()=>{ reads.push('models'); return {state:'found',current,models:[]}; },
 fallbackChain:async()=>{ reads.push('chain'); return chain?{state:'found',chain,legacy:false}:{state:'unreachable',chain:null,legacy:false}; }}; };
const done=(served,chosen)=>({state:'completed',reply:'Done',session:null,usage:null,toolCalls:[],...(served?{served}:{}),...(chosen?{chosen}:{})});

test('a Run the Fallback model answered instead of the chosen one is logged once, naming both models', async () => {
 const db=closer(); const engine=profileOn(gpt);
 assert.equal(await logFallbackMove(db,{company,run:'run_1',result:done(claude,gpt),engine}),true);
 assert.deepEqual(db.asked,[{name:'record_fallback_move',args:{c:company,run:'run_1',from_provider:'openai-codex',from_model:'gpt-5.5',to_provider:'anthropic',to_model:'claude-sonnet-4-6'}}]);
 assert.deepEqual(engine.reads,['chain'],'a Run that named its model needs no read of the profile\'s model');
 // A Run on the Agent's own model: the profile says what that was.
 const own=closer();
 assert.equal(await logFallbackMove(own,{company,run:'run_2',result:done(claude,null),engine:profileOn(gpt)}),true);
 assert.equal(own.asked[0].args.from_model,'gpt-5.5');
});

test('a Run answered by the model it was to run on, or by one that is not the Fallback model, logs nothing', async () => {
 const cases=[
  ['the chosen model answered',done(gpt,gpt),closer(),gpt],
  ['the Agent\'s own model answered',done(gpt,null),closer(),gpt],
  ['the Agent\'s own model is the Fallback model',done(claude,null),closer(),claude],
  ['the profile has None',done(claude,gpt),closer(),gpt,[]],
  ['the profile\'s chain cannot be read',done(claude,gpt),closer(),gpt,null],
  ['another model answered',done({provider:'openrouter',model:'x'},gpt),closer(),gpt],
  ['the profile cannot be read',done(claude,null),closer(),null],
  ['the Run failed',{...done(claude,gpt),state:'failed'},closer(),gpt],
  ['the Run names no model that answered',done(null,gpt),closer(),gpt],
  ['another model of the Fallback model\'s provider answered',done({provider:'anthropic',model:'claude-opus-4-6'},{provider:'anthropic',model:'claude-haiku'}),closer(),gpt]];
 for(const [why,result,db,current,chain] of cases) {
  assert.equal(await logFallbackMove(db,{company,run:'run_1',result,engine:profileOn(current,chain===undefined?[claude]:chain)}),false,why);
  assert.deepEqual(db.asked,[],why);
 }
 // A database that refuses leaves the Run's close as it is.
 assert.equal(await logFallbackMove(closer({error:{code:'XX000'}}),{company,run:'run_1',result:done(claude,gpt),engine:profileOn(gpt)}),false);
});
