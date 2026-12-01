import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { engineRecord, engineServing } from './engine-records.mjs';
import { readToolKeys as readDriver, setToolKey, removeToolKey } from '../lib/engine/tool-keys.mjs';
import { hermesEngine } from '../lib/engine/contract.mjs';
import { changeToolKey, readToolKeys } from '../lib/tool-keys.mjs';
import { readCompanyKeys } from '../lib/provider-keys.mjs';
import { describeEntry } from '../lib/activity-log.mjs';
import { routePermissions } from '../lib/route-permissions.mjs';
import { visibleSections } from '../lib/settings-overlay.mjs';
import { i18n } from '../lib/i18n.mjs';
import { fakeHermes } from './fake-hermes.mjs';

// #1132 (spec #1126): the keys a Company's tools use, listed by the Engine and passed by gtmworks straight to the
// Company's shared space and every Agent's profile, as a Provider's key is.
const hex=n=>`10000000000000000000000000000${String(n).padStart(3,'0')}`;
const companyOf=n=>({space:`cs-${hex(n)}`,main:`co-${hex(n)}`,agents:[`ag-a${hex(n).slice(1)}`,`ag-b${hex(n).slice(1)}`]});
const [one,two]=[companyOf(1),companyOf(2)];
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const made=(fake,...names)=>{ for(const name of names) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:'test-only-key',config:{},credentials:{}}); };
const madeCompany=(fake,company)=>made(fake,company.space,company.main,...company.agents);
const envOf=(fake,name)=>fake.settings.profiles.get(name).env||{};
const value='fal-test-key-0123456789abcdef';
const fal={name:'FAL_KEY',description:'FAL API key for image and video generation',url:'https://fal.ai/',tools:['image_generate','video_generate']};

test('a tool\'s key is the Engine\'s own secret row of category tool: no Provider\'s, no messaging platform\'s, no advanced one and no Voice key, and only whether it is set leaves the driver', async () => {
 const fake=await fakeHermes();
 try {
  madeCompany(fake,one);
  fake.settings.profiles.get(one.space).env={FAL_KEY:value,OPENROUTER_API_KEY:'sk-or-v1-0123456789',TELEGRAM_BOT_TOKEN:'123:telegram-0123456789'};
  const read=await readDriver(install(fake),{space:one.space,profiles:[]});
  assert.deepEqual(read,{state:'found',keys:[{name:'FIRECRAWL_API_KEY',description:'',url:null,tools:[],set:false},{...fal,set:true}],lacking:{},leftover:{},unread:[]});
  const answer=JSON.stringify(read);
  for(const secret of [value,value.slice(0,4),value.slice(-4),'redacted','OPENROUTER','TELEGRAM','ELEVENLABS','TOOL_GATEWAY']) assert.ok(!answer.includes(secret),secret);
  assert.ok(fake.settings.managementRequests.every(request=>!request.path.includes('/reveal')),'the reveal route is never asked');
  fake.settings.envRows.push({env:'BAD_LINK_KEY',provider:'',label:'',primary:false,password:true,category:'tool',url:'http://example.test/'});
  assert.equal((await readDriver(install(fake),{space:one.space,profiles:[]})).keys.find(key=>key.name==='BAD_LINK_KEY').url,null,'only an https link is passed on');
 } finally { await fake.close(); }
});

test('the driver writes a tool\'s key to the space, then each profile, refuses a name the Engine does not list as a tool\'s key, and says whether the space held it', async () => {
 const fake=await fakeHermes();
 try {
  madeCompany(fake,one); madeCompany(fake,two);
  const profiles=[one.main,...one.agents];
  for(const name of ['OPENROUTER_API_KEY','TELEGRAM_BOT_TOKEN','ELEVENLABS_API_KEY','TOOL_GATEWAY_USER_TOKEN','NOT_LISTED_KEY']) assert.deepEqual(await setToolKey(install(fake),{space:one.space,profiles,name,value}),{state:'unknownKey',was:null,profiles:null},name);
  assert.deepEqual(await setToolKey(install(fake),{space:one.space,profiles,name:'FAL_KEY',value:'short'}),{state:'invalid',was:null,profiles:null});
  assert.equal((await setToolKey(install(fake),{space:one.space,profiles:[two.main],name:'FAL_KEY',value})).state,'failed','another Company\'s profile is refused');
  assert.ok(fake.settings.managementRequests.every(request=>request.method==='GET'),'nothing was written');
  fake.settings.envFail.add(one.agents[1]);
  const set=await setToolKey(install(fake),{space:one.space,profiles,name:'FAL_KEY',value});
  assert.deepEqual(set,{state:'written',was:false,profiles:{[one.main]:'written',[one.agents[0]]:'written',[one.agents[1]]:'failed'}});
  assert.deepEqual(fake.settings.managementRequests.filter(request=>request.method==='PUT').map(request=>request.path).slice(0,2),[`/api/env?profile=${one.space}`,`/api/env?profile=${one.main}`]);
  assert.equal(envOf(fake,one.space).FAL_KEY,value);
  assert.deepEqual((await readDriver(install(fake),{space:one.space,profiles})).lacking,{[one.agents[1]]:['FAL_KEY']});
  fake.settings.envFail.clear();
  assert.equal((await setToolKey(install(fake),{space:one.space,profiles,name:'FAL_KEY',value})).was,true,'a second set replaces');
  for(const name of [two.space,two.main,...two.agents]) assert.deepEqual(envOf(fake,name),{},`${name} holds no key of another Company`);
  const removed=await removeToolKey(install(fake),{space:one.space,profiles:[...profiles],name:'FAL_KEY'});
  assert.deepEqual(removed,{state:'removed',profiles:Object.fromEntries(profiles.map(profile=>[profile,'removed']))});
  for(const name of [one.space,...profiles]) assert.equal(envOf(fake,name).FAL_KEY,undefined,name);
  assert.deepEqual(await removeToolKey(install(fake),{space:one.space,profiles,name:'FAL_KEY'}),{state:'nothing',profiles:Object.fromEntries(profiles.map(profile=>[profile,'nothing']))});
 } finally { await fake.close(); }
});

// Two Companies on one bundled Engine, as company_key_profiles names their profiles; every database call is recorded.
const companies={
 '10000000-0000-0000-0000-000000000001':{...one,names:{[one.main]:'Lead',[one.agents[0]]:'Writer',[one.agents[1]]:'Designer'}},
 '10000000-0000-0000-0000-000000000002':{...two,names:{[two.main]:'Lead two',[two.agents[0]]:'Writer two',[two.agents[1]]:'Designer two'}},
};
const [first,second]=Object.keys(companies);
const agentId=profile=>`${profile.slice(3,11)}-${profile.slice(11,15)}-${profile.slice(15,19)}-${profile.slice(19,23)}-${profile.slice(23)}`;
const keyRows=(company,extra=[])=>{ const found=companies[company];
 return [{profile:found.space,kind:'space',agent:null,name:null},...[found.main,...found.agents,...extra].map(profile=>({profile,kind:profile.startsWith('co-')?'company':'agent',agent:agentId(profile),name:found.names[profile]||null}))]; };
function sessions(fake,{owner,extra=[]}) {
 const asked=[]; const logged=[]; const unfinished=new Map();
 const db={rpc:async(name,args)=>{ asked.push({name,args});
  if(name==='is_company_owner') return {data:owner,error:null};
  if(name==='company_engine_target') return {data:[{profile:companies[args.c].main,profiles:[]}],error:null};
  if(name==='company_key_profiles') return {data:keyRows(args.c,extra),error:null};
  if(name==='record_unfinished_provider_key') { if(!owner) return {data:null,error:{code:'42501'}}; if(args.missed.length) unfinished.set(args.key_provider,args.missed); else unfinished.delete(args.key_provider); return {data:null,error:null}; }
  if(name==='company_key_unfinished_profiles') return {data:[...unfinished].map(([provider,profiles])=>({provider,profiles})),error:null};
  if(name==='record_tool_key_change') { logged.push(args); return {data:null,error:null}; }
  if(name==='record_provider_key_change'||name==='forget_provider_order') return {data:null,error:null};
  return {data:null,error:{message:'unexpected'}}; }};
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 const service={rpc:async(name,args)=>{ asked.push({name,args}); return {data:name==='finish_provider_key_change'?[]:null,error:null}; }};
 return {db,service,asked,logged};
}
const bothServing=async()=>{ const fake=await engineServing(first); engineRecord(second,fake); return fake; };
const change=(person,request)=>changeToolKey(person.db,person.service,{company:first,name:'FAL_KEY',...request});
const read=person=>readToolKeys(person.db,person.service,{company:first});
const named=profile=>({agent:agentId(profile),name:companies[first].names[profile]??null});

test('an Administrator enters a tool\'s key once and it is in every Agent\'s profile; replacing and removing reach them all, and each is logged by name, never by value', async () => {
 const fake=await bothServing();
 try {
  madeCompany(fake,one); madeCompany(fake,two);
  const owner=sessions(fake,{owner:true});
  const profiles=[one.main,...one.agents];
  const entered=await change(owner,{intent:'set',value});
  assert.deepEqual(entered,{status:200,body:{name:'FAL_KEY',agents:profiles.map(profile=>({...named(profile),done:true}))}});
  for(const name of [one.space,...profiles]) assert.equal(envOf(fake,name).FAL_KEY,value,name);
  for(const name of [two.space,two.main,...two.agents]) assert.deepEqual(envOf(fake,name),{},`${name} holds no key`);
  // The same records a Provider's key keeps, under the key's own hold name.
  assert.deepEqual(owner.asked.filter(call=>['begin_provider_key_change','finish_provider_key_change','record_unfinished_provider_key'].includes(call.name)).map(call=>[call.name,call.args.key_provider]),
   [['begin_provider_key_change','tool.fal_key'],['finish_provider_key_change','tool.fal_key'],['record_unfinished_provider_key','tool.fal_key']]);
  assert.deepEqual(owner.asked.find(call=>call.name==='finish_provider_key_change').args,{c:first,key_provider:'tool.fal_key',now_held:true,reached:profiles,answered:true});
  const listed=await read(owner);
  assert.deepEqual(listed.keys.find(key=>key.name==='FAL_KEY'),{...fal,set:true,waiting:[],leftover:[]});
  await change(owner,{intent:'set',value:`${value}-rotated`});
  for(const name of [one.space,...profiles]) assert.equal(envOf(fake,name).FAL_KEY,`${value}-rotated`,name);
  const removed=await change(owner,{intent:'remove'});
  assert.deepEqual(removed.body.agents.map(found=>found.done),[true,true,true]);
  for(const name of [one.space,...profiles]) assert.equal(envOf(fake,name).FAL_KEY,undefined,name);
  assert.deepEqual(owner.logged,[{c:first,key_name:'FAL_KEY',change:'entered'},{c:first,key_name:'FAL_KEY',change:'replaced'},{c:first,key_name:'FAL_KEY',change:'removed'}]);
  await change(owner,{intent:'remove'});
  assert.equal(owner.logged.length,3,'removing a key nobody held logs nothing');
  const said=JSON.stringify([owner.asked,entered,removed,listed]);
  assert.ok(!said.includes(value),'no answer and no database call carries the key');
 } finally { await fake.close(); }
});

test('an Agent a change missed is named until the next change reaches it, and one still holding a removed key is named until a removal takes it', async () => {
 const fake=await bothServing();
 try {
  madeCompany(fake,one);
  const owner=sessions(fake,{owner:true});
  fake.settings.envFail.add(one.agents[1]);
  const set=await change(owner,{intent:'set',value});
  assert.deepEqual(set.body.agents.filter(found=>!found.done),[{...named(one.agents[1]),done:false}]);
  assert.deepEqual((await read(owner)).keys.find(key=>key.name==='FAL_KEY').waiting,[named(one.agents[1])]);
  fake.settings.envFail.clear();
  await change(owner,{intent:'set',value});
  assert.deepEqual((await read(owner)).keys.find(key=>key.name==='FAL_KEY').waiting,[]);
  fake.settings.envFail.add(one.agents[0]);
  await change(owner,{intent:'remove'});
  const after=(await read(owner)).keys.find(key=>key.name==='FAL_KEY');
  assert.equal(after.set,false);
  assert.deepEqual(after.leftover,[named(one.agents[0])]);
  fake.settings.envFail.clear();
  await change(owner,{intent:'remove'});
  assert.deepEqual((await read(owner)).keys.find(key=>key.name==='FAL_KEY').leftover,[]);
  // A tool's unfinished row is its own: the Providers' read names no Agent for it.
  fake.settings.envFail.add(one.agents[1]);
  await change(owner,{intent:'set',value});
  fake.settings.envFail.clear();
  const providers=await readCompanyKeys(owner.db,owner.service,{company:first});
  assert.deepEqual([providers.waiting,providers.leftover],[[],[]]);
  // The Providers' read settles the holds with the tools' keys the space holds, so a tool's hold is never cleared by it.
  const settled=owner.asked.filter(call=>call.name==='settle_provider_key_holds').at(-1);
  assert.deepEqual(settled.args,{c:first,held:['tool.fal_key']});
 } finally { await fake.close(); }
});

test('an Agent made after a tool\'s key was entered is given it with the Company\'s Providers', async () => {
 const fake=await bothServing();
 try {
  madeCompany(fake,one);
  const owner=sessions(fake,{owner:true});
  await change(owner,{intent:'set',value});
  fake.settings.profiles.get(one.space).env.OPENROUTER_API_KEY='sk-or-v1-known-0123456789abcdef';
  const later=`ag-c${hex(1).slice(1)}`;
  const engine=hermesEngine({address:fake.address,managementAddress:fake.managementAddress,profile:one.main,key:'test-only-key'});
  await engine.provideAgent({name:later,instructions:'Makes images.'});
  assert.equal(envOf(fake,later).FAL_KEY,undefined);
  await engine.giveProviders({name:later,space:one.space,keeper:one.main});
  assert.equal(envOf(fake,later).FAL_KEY,value,'the later Agent holds the tool\'s key');
  assert.equal(envOf(fake,later).OPENROUTER_API_KEY,'sk-or-v1-known-0123456789abcdef');
 } finally { await fake.close(); }
});

test('a key removed or replaced while a later Agent is given it does not stay on that Agent with its old value', async () => {
 const fake=await bothServing();
 try {
  madeCompany(fake,one);
  const owner=sessions(fake,{owner:true});
  await change(owner,{intent:'set',value});
  const later=`ag-c${hex(1).slice(1)}`;
  const engine=hermesEngine({address:fake.address,managementAddress:fake.managementAddress,profile:one.main,key:'test-only-key'});
  await engine.provideAgent({name:later,instructions:'Makes images.'});
  // The removal lands between the worker's reveal of the space's key and its write into the new profile.
  const reveals=fake.settings.reveals;
  const racing=change=>{ fake.settings.reveals=Object.assign([],{push:(...entries)=>{ fake.settings.reveals=reveals; change(); return reveals.push(...entries); }}); };
  racing(()=>{ delete fake.settings.profiles.get(one.space).env.FAL_KEY; });
  await engine.giveProviders({name:later,space:one.space,keeper:one.main});
  assert.equal(envOf(fake,later).FAL_KEY,undefined,'the removed key is taken back from the later Agent');
  // A replacement in the same place leaves the later Agent on the new value.
  fake.settings.profiles.get(one.space).env.FAL_KEY=value;
  racing(()=>{ fake.settings.profiles.get(one.space).env.FAL_KEY=`${value}-rotated`; });
  await engine.giveProviders({name:later,space:one.space,keeper:one.main});
  assert.equal(envOf(fake,later).FAL_KEY,`${value}-rotated`,'the replaced key is copied again');
  // A removal whose clean-up on the later Agent fails is finished by the worker's next pass, which copies nothing.
  racing(()=>{ delete fake.settings.profiles.get(one.space).env.FAL_KEY; });
  fake.settings.envDeleteFail.add('FAL_KEY');
  assert.notEqual((await engine.giveProviders({name:later,space:one.space,keeper:one.main})).state,'provided','a pass that could not clean up keeps the Agent waiting');
  assert.equal(envOf(fake,later).FAL_KEY,`${value}-rotated`,'the failed removal left the key');
  fake.settings.envDeleteFail.clear();
  await engine.giveProviders({name:later,space:one.space,keeper:one.main});
  assert.equal(envOf(fake,later).FAL_KEY,undefined,'the next pass takes it');
 } finally { await fake.close(); }
});

test('only an Administrator reads or changes the tools\' keys, checked on the server, and nothing is written for anyone else', async () => {
 const fake=await bothServing();
 try {
  madeCompany(fake,one);
  const manager=sessions(fake,{owner:false});
  assert.deepEqual(await change(manager,{intent:'set',value}),{status:403,body:{error:'toolKeyNotAllowed'}});
  assert.deepEqual(await read(manager),{keys:null,unknown:null});
  assert.ok(!manager.asked.some(call=>call.name==='begin_provider_key_change'));
  for(const request of [{name:'fal_key',intent:'set',value},{name:'FAL_KEY',intent:'set'},{name:'FAL_KEY',intent:'drop'},{name:42,intent:'remove'}])
   assert.deepEqual(await changeToolKey(manager.db,manager.service,{company:first,...request}),{status:400,body:{error:'toolKeyInvalid'}});
  assert.ok(fake.settings.managementRequests.every(request=>request.method==='GET'),'nothing reached the Engine as a write');
  assert.deepEqual(routePermissions['app/api/tool-keys/route.ts'],{GET:'owner',POST:'owner'});
  for(const role of ['manager','contributor','viewer']) assert.ok(!visibleSections(role).some(([key])=>key==='tools'),role);
  assert.ok(visibleSections('owner').some(([key])=>key==='tools'));
 } finally { await fake.close(); }
});

test('a tool\'s key change reads in the Activity log by the key\'s name, in both languages, and never a value', () => {
 for(const [action,word] of [['tool_key_entered','logActToolKeyEntered'],['tool_key_replaced','logActToolKeyReplaced'],['tool_key_removed','logActToolKeyRemoved']]) {
  const entry=describeEntry({subject:'company',action,details:{keys:['FAL_KEY','not a name']}});
  assert.deepEqual(entry.act,[word]);
  assert.equal(entry.obj,'FAL_KEY');
  for(const language of ['en','ar']) assert.ok(i18n(language).t(word)!==word,`${word} in ${language}`);
 }
 const migration=readFileSync('supabase/migrations/20270521000000_tool_keys.sql','utf8');
 assert.match(migration,/'tool_key_'\|\|change,array\[key_name\]/,'the row names the key and holds no value');
 assert.doesNotMatch(migration,/create table/i,'no table is added');
});
