import test from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, engineRecord, withDriver } from './engine-records.mjs';
import { aiAccountFaults } from '../lib/company-account-faults.mjs';
import { keepCompanyAlerts } from '../lib/company-alerts.mjs';

// #4438: the Administrators are told when an AI account stops and no other can take its work. The Engine is the wire fake
// (its pool as each profile reads it, its config, its key table); the database is a stand-in that keeps open alerts as
// supabase/tests/company_alerts.sql proves the real functions do.
const company='10000000-0000-0000-0000-0000000004b1';
const other='10000000-0000-0000-0000-0000000004b2';
const space=id=>`cs-${id.replaceAll('-','')}`;
const agent=(id,name=id)=>({id,name,profile:`ag-${id}`});
const work=(more={})=>({company_id:company,ai_on:true,agents:[agent('lead')],accounts:[],alerts:[],...more});
const signIn=(id,more={})=>({id,label:'someone@example.com',auth_type:'oauth',source:'manual:device_code',priority:0,access_token:`secret-token-${id}`,...more});
const used={last_status:'exhausted'}; const refused={last_status:'exhausted',errorCode:401};
const key=(id,more={})=>({id,label:'OPENROUTER_API_KEY',auth_type:'api_key',source:'env:OPENROUTER_API_KEY',priority:0,access_token:'sk-or-secret',...more});

/** An Engine whose Agents run on the named models, each `{model:'provider/model',fallback?}` by Agent id. */
async function engine(t,agents,id=company) {
 const fake=await engineServing(id);
 t.after(()=>{ engineRecord(id,null); return fake.close(); });
 const home=(provider,model,fallback)=>({provider,model,env:{},config:{model:{provider,default:model},...(fallback?{fallback_providers:[fallback]}:{})},credentials:{}});
 for(const [name,{model,fallback}] of Object.entries(agents)) {
  const [provider,named]=model.split('/');
  const [backed,backup]=fallback?.split('/')??[];
  fake.settings.profiles.set(`ag-${name}`,home(provider,named,fallback&&{provider:backed,model:backup}));
 }
 fake.settings.profiles.set(space(id),home('',''));
 return fake.settings;
}

test('an account that is out with no other to take over is a fault, named as Settings names it', async t => {
 const settings=await engine(t,{lead:{model:'openai-codex/gpt-5'}});
 settings.defaultPool['openai-codex']=[signIn('one',used)];
 assert.deepEqual(await aiAccountFaults(work()),{faults:[{subject:'openai-codex',reason:'quota',names:['ChatGPT']}],held:[]});
 settings.defaultPool['openai-codex']=[signIn('one',refused),signIn('two',{last_status:'dead'})];
 const accounts=[{provider:'openai-codex',account:'two',enabled:true,name:'Second seat'}];
 assert.deepEqual((await aiAccountFaults(work({accounts}))).faults,[{subject:'openai-codex',reason:'signed_out',names:['ChatGPT','Second seat']}]);
 // The first ChatGPT account refused for good is no longer in the pool at all.
 settings.defaultPool['openai-codex']=[]; settings.lostSignIns.add('openai-codex');
 assert.deepEqual((await aiAccountFaults(work())).faults,[{subject:'openai-codex',reason:'signed_out',names:['ChatGPT']}]);
 // It is named as the Administrator named it, and one they switched off is no account that stopped.
 const named={provider:'openai-codex',account:'one',enabled:true,name:'First seat'};
 assert.deepEqual((await aiAccountFaults(work({accounts:[named]}))).faults[0].names,['First seat']);
 assert.deepEqual((await aiAccountFaults(work({accounts:[{...named,enabled:false}]}))).faults,[]);
});

test('an account that fails while another takes over is no fault: a second account, or the Fallback model', async t => {
 const settings=await engine(t,{lead:{model:'openai-codex/gpt-5'},writer:{model:'openai-codex/gpt-5',fallback:'anthropic/claude'}});
 settings.defaultPool['openai-codex']=[signIn('one',used),signIn('two')];
 settings.defaultPool.anthropic=[signIn('c')];
 const both=[agent('lead'),agent('writer')];
 assert.deepEqual(await aiAccountFaults(work({agents:both})),{faults:[],held:[]});
 // The other account switched off by an Administrator takes nothing over.
 const off=[{provider:'openai-codex',account:'two',enabled:false,name:null}];
 assert.deepEqual((await aiAccountFaults(work({agents:both,accounts:off}))).faults,[{subject:'openai-codex',reason:'quota',names:['ChatGPT']}],'the Agent with no Fallback is stopped');
 assert.deepEqual((await aiAccountFaults(work({agents:[agent('writer')],accounts:off}))).faults,[],'the one with a Fallback goes on');
 settings.defaultPool.anthropic=[signIn('c',used)];
 assert.deepEqual((await aiAccountFaults(work({agents:[agent('writer')],accounts:off}))).faults.map(fault=>fault.subject),['openai-codex'],'until its Fallback is out too');
});

test('a key is judged from the Agent\'s own copy, by its name, and a model every account is cooled for is out', async t => {
 const settings=await engine(t,{lead:{model:'openrouter/one'},writer:{model:'openrouter/two'}});
 const held=settings.profiles.get(space(company)); held.env.OPENROUTER_API_KEY='sk-or-secret';
 settings.profilePools.set('ag-lead',{openrouter:[key('k',refused)]});
 settings.profilePools.set('ag-writer',{openrouter:[key('k',{cooled:['one']})]});
 const both=[agent('lead'),agent('writer')];
 const [fault]=(await aiAccountFaults(work({agents:both}))).faults;
 assert.equal(fault.reason,'key_refused'); assert.match(fault.names.join(),/OpenRouter/i);
 settings.profilePools.set('ag-lead',{openrouter:[key('k',{cooled:['one']})]});
 assert.deepEqual((await aiAccountFaults(work({agents:both,accounts:[{provider:'openrouter',account:'key',enabled:true,name:'Our key'}]}))).faults,
  [{subject:'openrouter',reason:'quota',names:['Our key']}],'the model it runs on is cooled; the other Agent\'s is not');
 settings.profilePools.set('ag-lead',{openrouter:[key('k')]});
 assert.deepEqual((await aiAccountFaults(work({agents:both}))).faults,[]);
 // A key's switch takes its models out of the lists and reaches no Agent: one on it is told of when it runs out.
 settings.profilePools.set('ag-lead',{openrouter:[key('k',used)]});
 assert.deepEqual((await aiAccountFaults(work({agents:both,accounts:[{provider:'openrouter',account:'key',enabled:false,name:'Our key'}]}))).faults,
  [{subject:'openrouter',reason:'quota',names:['Our key']}],'switched off, and still what its Agents answer on');
});

test('what cannot be told raises nothing and ends nothing', async t => {
 const settings=await engine(t,{lead:{model:'openai-codex/gpt-5'}});
 const alerts=[{kind:'ai_account',subject:'openai-codex'}];
 // The Engine dropped the dead account a day later, and the Agents still have nothing.
 assert.deepEqual(await aiAccountFaults(work({alerts})),{faults:[],held:['openai-codex']});
 settings.defaultPool['openai-codex']=[signIn('one',used)];
 assert.deepEqual(await aiAccountFaults(work({alerts,accounts:[{provider:'openai-codex',account:'one',enabled:false,name:null}]})),{faults:[],held:['openai-codex']},'switched off by a person');
 settings.pluginRouteGone=true;
 assert.deepEqual(await aiAccountFaults(work({alerts})),{faults:[],held:['openai-codex'],unread:['openai-codex']},'an Engine whose plugin has no such route');
 settings.pluginRouteGone=false;
 assert.deepEqual(await aiAccountFaults(work({ai_on:false})),{faults:[],held:[]},'with AI off an account that fails stops nobody');
 assert.equal((await aiAccountFaults(work({alerts,ai_on:false}))).faults.length,1,'and one that failed before is still out');
 settings.envReadFail.add(space(company));
 assert.equal(await aiAccountFaults(work({alerts})),null,'the Company\'s keys unread: one of them may take the work');
 settings.envReadFail.clear();
 const shared=settings.profiles.get(space(company)); settings.profiles.delete(space(company));
 assert.equal((await aiAccountFaults(work({alerts}))).faults.length,1,'a Company with no shared space holds no key');
 settings.profiles.set(space(company),shared);
 // A provider's pool the Engine could not load, though the Company holds a key of it.
 settings.profiles.get(space(company)).env.OPENROUTER_API_KEY='sk-or-secret'; settings.profiles.get('ag-lead').provider='openrouter';
 await withDriver({states:'providers.accountStates'},{states:async()=>({state:'found',accounts:[{provider:'openrouter',account:null,kind:'subscription',state:'unknown',cooled:[]}]})},async()=>
  assert.deepEqual(await aiAccountFaults(work({alerts})),{faults:[],held:['openrouter'],unread:['openrouter']}));
 settings.profiles.get('ag-lead').provider='openai-codex';
 engineRecord(company,null);
 assert.equal(await aiAccountFaults(work({alerts})),null,'an Engine that is not there');
});

/** A database that keeps open alerts as keep_company_alerts does, for the Companies named, and what it was asked. */
function database(rows) {
 const open=new Map(rows.map(row=>[row.company_id,[]])); const kept=[]; let made=0;
 return {open,kept,rpc:async(name,args)=>{
  if(name==='company_alerts_work') return {data:rows.map(row=>({...row,alerts:open.get(row.company_id).map(alert=>({kind:alert.kind,subject:alert.subject,reason:alert.reason,names:alert.names}))})),error:null};
  assert.equal(name,'keep_company_alerts'); kept.push(args);
  const mine=open.get(args.c).filter(alert=>!args.over.includes(alert.subject)); const raised=[];
  for(const fault of args.faults) {
   const held=mine.find(alert=>alert.subject===fault.subject);
   if(held) Object.assign(held,fault); else { mine.push({id:`alert-${++made}`,kind:args.k,...fault}); raised.push(`alert-${made}`); }
  }
  open.set(args.c,mine); return {data:raised,error:null};
 }};
}

test('one alert per fault, raised with nobody on a page, ended by the fault\'s end, and new when it comes back', async t => {
 const settings=await engine(t,{lead:{model:'openai-codex/gpt-5'}});
 const db=database([work()]); const memory=new Map(); const pass=()=>keepCompanyAlerts(db,{memory});
 const ids=()=>db.open.get(company).map(alert=>alert.id);
 settings.defaultPool['openai-codex']=[signIn('one')];
 await pass();
 settings.defaultPool['openai-codex']=[signIn('one',used)];
 assert.equal(await pass(),0,'seen once: Hermes may be trying the account again');
 assert.equal(await pass(),1); assert.deepEqual(ids(),['alert-1']);
 for(let run=0;run<4;run++) assert.equal(await pass(),0);
 assert.equal(db.kept.length,1,'while it lasts nothing more is made or written, however many Runs fail');
 // Hermes clears the mark while it tries the account again, and it fails again: the same alert.
 settings.defaultPool['openai-codex']=[signIn('one')]; await pass();
 settings.defaultPool['openai-codex']=[signIn('one',used)]; await pass(); assert.deepEqual(ids(),['alert-1']);
 // The words follow the fault, on the same alert.
 settings.defaultPool['openai-codex']=[signIn('one',refused)]; assert.equal(await pass(),0);
 assert.deepEqual(db.open.get(company),[{id:'alert-1',kind:'ai_account',subject:'openai-codex',reason:'signed_out',names:['ChatGPT']}]);
 // Dropped by the Engine a day later: still there. An Engine that does not answer: still there.
 settings.defaultPool['openai-codex']=[]; await pass(); await pass(); assert.deepEqual(ids(),['alert-1']);
 settings.poolFail=true; await pass(); await pass(); assert.deepEqual(ids(),['alert-1']); settings.poolFail=false;
 // Signed in again.
 settings.defaultPool['openai-codex']=[signIn('new')]; await pass(); await pass(); assert.deepEqual(ids(),[]);
 settings.defaultPool['openai-codex']=[signIn('new',used)]; await pass(); await pass(); assert.deepEqual(ids(),['alert-2'],'the same fault later is a new alert');
 assert.doesNotMatch(JSON.stringify(db.kept),/secret|someone@example\.com|exhausted/,'no key, token, email or word of the Engine');
});

test('one Company\'s fault is written to that Company, and an Engine that fails holds up no other', async t => {
 const mine=await engine(t,{lead:{model:'openai-codex/gpt-5'}}); const theirs=await engine(t,{lead:{model:'openai-codex/gpt-5'}},other);
 mine.defaultPool['openai-codex']=[signIn('one',used)]; theirs.defaultPool['openai-codex']=[signIn('two')];
 const db=database([work(),work({company_id:other})]); const memory=new Map();
 await keepCompanyAlerts(db,{memory}); await keepCompanyAlerts(db,{memory});
 assert.deepEqual([db.open.get(company).length,db.open.get(other).length],[1,0]);
 engineRecord(company,null); theirs.defaultPool['openai-codex']=[signIn('two',used)];
 await keepCompanyAlerts(db,{memory}); await keepCompanyAlerts(db,{memory});
 assert.deepEqual([db.open.get(company).length,db.open.get(other).length],[1,1]);
});
