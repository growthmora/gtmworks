import test from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, withNoEngine } from './engine-records.mjs';
import { applyCompanySetting } from '../lib/company-apply.mjs';
import { readMoa, writeMoa } from '../lib/engine/moa.mjs';
import { readCompanyMoa } from '../lib/moa-preset.mjs';
import { moaText, moaPreset } from '../lib/moa-line.mjs';
import { fakeHermes } from './fake-hermes.mjs';
import { companyProfile } from '../lib/agent-toolsets.mjs';

// #3707, the Models slice (docs/engine-probes/models.md M4): Mixture of Agents asks several models (its advisers) and one
// more combines their answers. The Engine keeps it per profile (GET/PUT /api/model/moa); gtmworks writes the default
// preset's advisers and combiner, keeping every other field the Engine holds, and an Administrator applies one to every
// Agent at once, only with models the Company's Providers offer.
const company='10000000-0000-0000-0000-000000003708';
const co=companyProfile(company);
const writer='ag-000000000000000000000000000a3708';
const agents=[{agent:'a0',name:'Lead',profile:co,main:true},{agent:'a1',name:'Writer',profile:writer}];
const connection=(fake,profile='default')=>({address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile});
const profile=(config={})=>({soul:'',provider:'openai-codex',model:'gpt-5.5',key:'test-only-key',config,credentials:{},env:{}});
const offered=async()=>({entries:[{id:'sub-codex',provider:'openai-codex',models:['gpt-5.5','gpt-5.5-mini']},{id:'key-anthropic',provider:'anthropic',models:null}]});
function session({owner=true}={}) {
 const asked=[];
 return {asked,rpc:async(name,args)=>{
  asked.push({name,args});
  if(name==='is_company_owner') return {data:owner,error:null};
  if(name==='company_app_agents') return {data:agents,error:null};
  if(name==='company_engine_target') return {data:[{profile:co,profiles:agents.map(row=>row.profile)}],error:null};
  if(name==='log_engine_setting') return {data:null,error:null};
  return {data:null,error:{code:'P0001',message:`unexpected ${name}`}};
 }};
}
const presetAt=(fake,name)=>fake.settings.profiles.get(name)?.config?.moa?.presets?.default;
const two='openai-codex/gpt-5.5 + anthropic/claude-sonnet-4-6 → anthropic/claude-opus-4-1';

test('a preset reads as its advisers and combiner in one line, and a line that is not one is no preset',()=>{
 assert.deepEqual(moaPreset(two),{advisers:[{provider:'openai-codex',model:'gpt-5.5'},{provider:'anthropic',model:'claude-sonnet-4-6'}],aggregator:{provider:'anthropic',model:'claude-opus-4-1'}});
 assert.equal(moaText(moaPreset(two)),two);
 for(const bad of ['','openai-codex/gpt-5.5','→ anthropic/claude-opus-4-1','a/b + a/b → c/d','x → y',
  `${Array.from({length:7},(_,at)=>`p/m${at}`).join(' + ')} → c/d`,7,null]) assert.equal(moaPreset(bad),null,String(bad));
});

test('the Engine\'s default preset is read and written, every other field it holds kept, and the read-back is the answer',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(writer,profile());
  // A fresh profile holds the Engine's own default preset.
  assert.deepEqual(await readMoa(connection(fake,writer)),{state:'found',value:'openai-codex/gpt-5.5 + openrouter/deepseek/deepseek-v4-pro → openrouter/anthropic/claude-opus-4.8'});
  assert.deepEqual(await writeMoa(connection(fake,writer),moaPreset(two)),{state:'saved'});
  const kept=presetAt(fake,writer);
  assert.deepEqual(kept.reference_models,[{provider:'openai-codex',model:'gpt-5.5',enabled:true},{provider:'anthropic',model:'claude-sonnet-4-6',enabled:true}]);
  assert.deepEqual(kept.aggregator,{provider:'anthropic',model:'claude-opus-4-1'});
  assert.equal(kept.fanout,'user_turn','the fields gtmworks does not draw are sent back as the Engine held them');
  assert.equal((await readMoa(connection(fake,writer))).value,two);
  // An adviser switched off in the Engine is not one.
  fake.settings.profiles.get(writer).config.moa.presets.default.reference_models[1].enabled=false;
  assert.equal((await readMoa(connection(fake,writer))).value,'openai-codex/gpt-5.5 → anthropic/claude-opus-4-1');
  // An adviser kept keeps its own fields, and one the Engine holds switched off stays, off.
  const held=fake.settings.profiles.get(writer).config.moa.presets.default;
  held.reference_models[0].timeout=30;
  held.reference_models.push({provider:'openai-codex',model:'gpt-5.5-mini',enabled:false});
  assert.deepEqual(await writeMoa(connection(fake,writer),moaPreset('openai-codex/gpt-5.5 + anthropic/claude-opus-4-1 → anthropic/claude-opus-4-1')),{state:'saved'});
  assert.deepEqual(presetAt(fake,writer).reference_models,[{provider:'openai-codex',model:'gpt-5.5',enabled:true,timeout:30},
   {provider:'anthropic',model:'claude-opus-4-1',enabled:true},{provider:'anthropic',model:'claude-sonnet-4-6',enabled:false},{provider:'openai-codex',model:'gpt-5.5-mini',enabled:false}]);
  assert.equal((await readMoa(connection(fake,'nobody'))).state,'failed');
  fake.settings.staleConfig=true;
  assert.equal((await writeMoa(connection(fake,writer),moaPreset(two))).state,'mismatch');
 } finally { await fake.close(); }
});

test('an Administrator applies one preset to every Agent, only with models the Company\'s Providers offer',async()=>{
 const fake=await engineServing(company);
 try {
  for(const name of [co,writer]) fake.settings.profiles.set(name,profile());
  const db=session();
  assert.deepEqual(await applyCompanySetting(db,{company,setting:'moa',value:two,access:offered}),{state:'applied',value:two,agents:[
   {agent:'a0',name:'Lead',outcome:'written'},{agent:'a1',name:'Writer',outcome:'written'}]});
  assert.deepEqual(db.asked.filter(call=>call.name==='log_engine_setting').map(call=>[call.args.agent,call.args.setting,call.args.new_value]),[['a0','moa_preset',two],['a1','moa_preset',two]]);
  assert.deepEqual(await readCompanyMoa(session(),{company}),{state:'found',agents:[{id:'a0',name:'Lead',value:two},{id:'a1',name:'Writer',value:two}]});
  const again=await applyCompanySetting(session(),{company,setting:'moa',value:two,access:offered});
  assert.deepEqual(again.agents.map(row=>row.outcome),['unchanged','unchanged']);
  // A model no Provider of the Company offers, a Manager, a malformed line and no Engine write nothing.
  assert.deepEqual(await applyCompanySetting(session(),{company,setting:'moa',value:'openrouter/x + anthropic/y → anthropic/z',access:offered}),{state:'notEnabled'});
  assert.deepEqual(await applyCompanySetting(session(),{company,setting:'moa',value:'openai-codex/gpt-6 → anthropic/z',access:offered}),{state:'notEnabled'});
  assert.deepEqual(await applyCompanySetting(session({owner:false}),{company,setting:'moa',value:two,access:offered}),{state:'notAllowed'});
  assert.deepEqual(await readCompanyMoa(session({owner:false}),{company}),{state:'notAllowed'});
  for(const value of ['',null,'a/b',7]) assert.deepEqual(await applyCompanySetting(session(),{company,setting:'moa',value,access:offered}),{state:'invalid'},String(value));
  assert.deepEqual(await withNoEngine(company,()=>applyCompanySetting(session(),{company,setting:'moa',value:two,access:offered})),{state:'noEngine'});
 } finally { await fake.close(); }
});
