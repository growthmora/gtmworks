import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, withDriver } from './engine-records.mjs';
import { setProviderKey } from '../lib/engine/providers.mjs';
import { hermesEngine } from '../lib/engine/contract.mjs';
import { startRun } from '../lib/engine/runs.mjs';
import { changeCompanyKey, readCompanyKeys } from '../lib/provider-keys.mjs';
import { inReadScope } from '../lib/engine/handle.mjs';
// The driver calls a test answers its own way, by their names before #782, as the Engine handle names them.
const DRIVER={'read':'providers.keys','held':'providers.heldKeys','set':'providers.setKey','remove':'providers.removeKey','keys':'providers.keys','signIns':'providers.signIns','options':'models.read'};

// #299: once a Company holds a provider key, a later Agent waits on its own profile for the key instead of running on
// Lead's. A removed Agent's profile goes with it (#1099), so no key change reaches or names one.
const tail='0000000000000000000000000000001';
const company='10000000-0000-0000-0000-000000000001';
const space=`cs-1${tail}`; const main=`co-1${tail}`; const writer=`ag-a${tail}`; const later=`ag-c${tail}`; const gone=`ag-d${tail}`;
const agentId=profile=>`${profile.slice(3,11)}-${profile.slice(11,15)}-${profile.slice(15,19)}-${profile.slice(19,23)}-${profile.slice(23)}`;
const known='sk-or-v1-known-0123456789abcdef0123456789abcdef';
const made=(fake,...names)=>{ for(const name of names) fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:'test-only-key',config:{},credentials:{}}); };
const envOf=(fake,name)=>fake.settings.profiles.get(name).env||{};
const profileOf=path=>new URL(path,'http://engine').searchParams.get('profile')??/^\/api\/profiles\/([^/]+)(?:\/model)?$/.exec(new URL(path,'http://engine').pathname)?.[1]??null;
const runsOn=fake=>fake.settings.requests.filter(request=>/^\/p\/[^/]+\/v1\/runs/.test(request.path)).map(request=>decodeURIComponent(request.path.split('/')[2]));

// The Company's profiles as company_key_profiles names them: the space, Lead's own, the Writer's, and `extra` rows.
const rowsOf=extra=>[{profile:space,kind:'space',agent:null,name:null},{profile:main,kind:'company',agent:agentId(main),name:'Lead'},
 {profile:writer,kind:'agent',agent:agentId(writer),name:'Writer'},...extra];
// The person's own session and the service role, as the route hands them over; every call of either is recorded.
// `waits` are the Agent profiles the database holds for the key: finish_provider_key_change ends those a set reached
// and answers the rest while the key is held. `failing` names the service-role calls that answer an error, and
// `failingOnce` those that answer one the first time only, and `failingSecond` the second time only. `joined` are rows listed from the second read of the
// profiles on, as an Agent made while a set wrote is.
function sessions(fake,{owner=true,extra=[],waits=[],failing=[],failingOnce=[],failingSecond=[],joined=[]}={}) {
 const asked=[]; const unfinished=new Map(); const waiting=new Set(waits); const failedOnce=new Set();
 const db={rpc:async(name,args)=>{ asked.push({name,args});
  if(name==='is_company_owner') return {data:owner,error:null};
  if(name==='company_engine_target') return {data:[{profile:main,profiles:[]}],error:null};
  if(name==='company_key_profiles') return {data:rowsOf(asked.filter(call=>call.name===name).length>1?[...extra,...joined]:extra),error:null};
  if(name==='record_provider_key_change') return {data:null,error:null};
  // A removed key's name, place and switch go with it, in one row (#618, #619, #940).
  if(name==='forget_provider_order') return {data:null,error:null};
  if(name==='record_unfinished_provider_key') { if(args.missed.length) unfinished.set(args.key_provider,args.missed); else unfinished.delete(args.key_provider); return {data:null,error:null}; }
  if(name==='company_key_unfinished_profiles') return {data:owner?[...unfinished].map(([provider,profiles])=>({provider,profiles})):[],error:null};
  return {data:null,error:{message:'unexpected'}}; }};
 // The install's Hermes is the fake (#342): the code reaches it as it reaches the bundled one.
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 const service={
  rpc:async(name,args)=>{ asked.push({name,args,engineAsked:fake.settings.managementRequests.length});
   const second=failingSecond.includes(name)&&asked.filter(call=>call.name===name).length===2;
   if(second||failing.includes(name)||failingOnce.includes(name)&&!failedOnce.has(name)&&failedOnce.add(name)) return {data:null,error:{code:'XX000',message:'the database is down'}};
   if(['begin_provider_key_change','settle_provider_key_holds'].includes(name)) return {data:null,error:null};
   if(name==='finish_provider_key_change') { if(args.now_held!==true) return {data:[],error:null}; for(const profile of args.reached) waiting.delete(profile); return {data:[...waiting],error:null}; }
   return {data:null,error:{message:'unexpected'}}; }};
 const calls=name=>asked.filter(call=>call.name===name).map(call=>call.args);
 return {db,service,asked,calls,waiting};
}
// A key change as the route makes it; a test may answer some driver calls its own way (`driver`).
const change=(person,fake,{driver=null,...request})=>withDriver(DRIVER,driver,()=>changeCompanyKey(person.db,person.service,{company,provider:'openrouter',...request}));
const read=(person,fake)=>readCompanyKeys(person.db,person.service,{company});
const engineOn=(fake,profile)=>hermesEngine({address:fake.address,managementAddress:fake.managementAddress,profile,key:'test-only-key'});

// An Agent's own profile made once as the make-Agent tool makes one, with nothing of the
// Company's Providers: since #887 no gtmworks tool makes an Agent in a Conversation, and the main Agent's plugin tool
// makes its profile inside the Engine (spec #865).
const agentMade=(fake,lead=main)=>engineOn(fake,lead).provideAgent({name:later,instructions:'You write for RS Learning.'});

test('the waiting Agent is listed for the Owner until the next set gives its own profile the key and model, then it runs there and never on Lead\'s', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,space,main,writer);
  await change(sessions(fake),fake,{intent:'set',value:known});
  // Made with no Company's Providers, as the previous app version made every Agent.
  await agentMade(fake,writer);
  const owner=sessions(fake,{waits:[later],extra:[{profile:later,kind:'agent',agent:agentId(later),name:'Writer later'}]});
  assert.deepEqual((await read(owner,fake)).waiting,[{agent:agentId(later),name:'Writer later'}],'the Owner sees it waiting');
  const set=await change(owner,fake,{intent:'set',value:known});
  assert.deepEqual(set.body.agents.at(-1),{agent:agentId(later),name:'Writer later',written:true});
  assert.equal(envOf(fake,later).OPENROUTER_API_KEY,known);
  assert.deepEqual([fake.settings.profiles.get(later).provider,fake.settings.profiles.get(later).model],['openrouter','anthropic/claude-opus-4.6'],'its own profile has the model');
  assert.deepEqual(owner.calls('finish_provider_key_change'),[{c:company,key_provider:'openrouter',now_held:true,reached:[main,writer,later],answered:true}],'the set ends the waits of the profiles it gave key and model');
  assert.deepEqual((await read(owner,fake)).waiting,[]);
  const engine=engineOn(fake,later);
  const run=await startRun({address:fake.address,profile:later,key:'test-only-key',input:'Write the June article',sessionKey:'conversation-2',idempotencyKey:'send-1'});
  assert.equal((await engine.read(run)).state,'completed');
  assert.deepEqual([...new Set(runsOn(fake))],[later],'its Runs reach its own profile only');
 } finally { await fake.close(); }
});

test('a change is begun in the database before the Engine is asked anything, and a person who is not the Owner begins none', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,space,main,writer);
  for(const request of [{intent:'set',value:known},{intent:'remove'}]) {
   fake.settings.managementRequests.length=0;
   const owner=sessions(fake);
   assert.equal((await change(owner,fake,request)).status,200,request.intent);
   const begun=owner.asked.filter(call=>call.name==='begin_provider_key_change');
   assert.deepEqual(begun.map(call=>[call.args,call.engineAsked]),[[{c:company,key_provider:'openrouter'},0]],`${request.intent}: begun once, before any Engine request`);
   assert.ok(owner.asked.indexOf(begun[0])<owner.asked.findIndex(call=>call.name==='company_key_profiles'),`${request.intent}: before the profiles to write are read`);
   assert.ok(fake.settings.managementRequests.length>0,`${request.intent}: the Engine is asked after`);
  }
  fake.settings.managementRequests.length=0;
  const member=sessions(fake,{owner:false});
  assert.equal((await change(member,fake,{intent:'set',value:known})).status,403);
  assert.deepEqual([member.calls('begin_provider_key_change'),member.calls('finish_provider_key_change'),fake.settings.managementRequests],[[],[],[]]);
 } finally { await fake.close(); }
});

test('a change ends in one finish as the Engine answered: a set holds the key, a removal lets it go, a refusal leaves it as it was, an unknown set waits marked unanswered, and an unknown removal or a set that threw before its write leaves the hold as it was', async () => {
 const fake=await engineServing(company);
 const printed=[]; const kept=console.error; console.error=(...args)=>{ printed.push(args.map(String).join(' ')); };
 try {
  made(fake,space,main,writer);
  const finished=async(request,person=sessions(fake))=>{ const answer=await change(person,fake,request).catch(()=>({status:'threw'})); return [answer.status,person.calls('begin_provider_key_change').length,person.calls('finish_provider_key_change')]; };
  const ended=(now_held,reached=[],answered=true)=>[{c:company,key_provider:'openrouter',now_held,reached,answered}];
  fake.settings.envFail.add(writer);
  assert.deepEqual(await finished({intent:'set',value:known}),[200,1,ended(true,[main])],'a set names only the profiles it gave key and model');
  fake.settings.envFail.clear();
  assert.deepEqual(await finished({intent:'remove'}),[200,1,ended(false)],'a removal lets the key go');
  assert.deepEqual(await finished({intent:'remove'}),[200,1,ended(false)],'and so does one that found nothing to remove');
  assert.deepEqual(await finished({intent:'set',value:known,provider:'nosuch'}),[400,1,[{c:company,key_provider:'nosuch',now_held:null,reached:[],answered:null}]],'a refused set leaves it as it was, an earlier unanswered set as uncertain as it was');
  assert.deepEqual(await finished({intent:'set',value:'short'}),[400,1,ended(null,[],null)],'so does a value the driver refuses before any Engine write');
  const silent={set:async()=>({state:'unreachable',model:null,profiles:null}),remove:async()=>({state:'unreachable',profiles:null})};
  assert.deepEqual(await withDriver(DRIVER,silent,()=>finished({intent:'set',value:known})),[503,1,ended(true,[],false)],'a set the Engine did not answer may be in the space, so later Agents wait, and its hold is marked unanswered');
  const answering=state=>({set:async()=>({state,model:null,profiles:null})});
  assert.deepEqual(await withDriver(DRIVER,answering('failed'),()=>finished({intent:'set',value:known})),[502,1,ended(true,[],false)],'so may a set that failed after its write was sent');
  assert.deepEqual(await withDriver(DRIVER,answering('refused'),()=>finished({intent:'set',value:known})),[502,1,ended(null,[],null)],'a set the Engine refused wrote nothing');
  const spaceless=()=>{ const person=sessions(fake); const rpc=person.db.rpc; person.db.rpc=async(name,args)=>name==='company_key_profiles'?{data:[],error:null}:rpc(name,args); return person; };
  assert.deepEqual(await finished({intent:'set',value:known},spaceless()),[409,1,ended(null,[],null)],'and so did a set with no space to write to');
  assert.deepEqual(await withDriver(DRIVER,silent,()=>finished({intent:'remove'})),[503,1,ended(null,[],null)],'a removal it did not answer never marks the hold unanswered, and leaves it as it was');
  const broken=()=>{ const person=sessions(fake); const rpc=person.db.rpc; person.db.rpc=async(name,args)=>{ if(name==='company_key_profiles') throw new Error('down'); return rpc(name,args); }; return person; };
  assert.deepEqual(await finished({intent:'set',value:known},broken()),['threw',1,ended(null,[],null)],'a set that threw before it asked the Engine to write leaves the hold as it was');
  assert.deepEqual(await finished({intent:'remove'},broken()),['threw',1,ended(null,[],null)],'a removal that threw leaves the hold as it was');
  assert.deepEqual(printed,[]);
 } finally { console.error=kept; await fake.close(); }
});

test('a change the database could not begin writes nothing to the Engine and asks the Owner to try again, so an Agent made meanwhile finds the key nowhere', async () => {
 const fake=await engineServing(company);
 const printed=[]; const kept=console.error; console.error=(...args)=>{ printed.push(args.map(String).join(' ')); };
 try {
  made(fake,space,main,writer);
  for(const request of [{intent:'set',value:known},{intent:'remove'}]) {
   fake.settings.managementRequests.length=0;
   const unbegun=sessions(fake,{failing:['begin_provider_key_change']});
   assert.deepEqual(await change(unbegun,fake,request),{status:502,body:{error:'keyFailed'}},request.intent);
   assert.deepEqual([fake.settings.managementRequests,unbegun.calls('company_key_profiles'),unbegun.calls('finish_provider_key_change')],[[],[],[]],`${request.intent}: no Engine request, no profile read and no finish`);
  }
  assert.deepEqual(printed,['Provider key change not begun XX000','Provider key change not begun XX000'],'each logged by its code only');
  assert.equal((await agentMade(fake)).state,'noModel','made, with no model to answer on');
  for(const profile of [space,main,writer,later]) assert.equal(envOf(fake,profile).OPENROUTER_API_KEY,undefined,`${profile} holds no key`);
 } finally { console.error=kept; await fake.close(); }
});

test('only the Owner\'s read settles the holds to what the space holds, naming only the providers whose name reads', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,space,main,writer);
  const owner=sessions(fake);
  assert.equal((await change(owner,fake,{intent:'set',value:known})).status,200);
  await read(owner,fake);
  assert.deepEqual(owner.calls('settle_provider_key_holds'),[{c:company,held:['openrouter']}]);
  const member=sessions(fake,{owner:false});
  await read(member,fake);
  assert.deepEqual(member.calls('settle_provider_key_holds'),[],'a member\'s read settles nothing');
  await change(owner,fake,{intent:'remove'});
  await read(owner,fake);
  assert.deepEqual(owner.calls('settle_provider_key_holds').at(-1),{c:company,held:[]});
  const odd={read:async()=>({state:'found',keys:[{provider:'openrouter',label:'OpenRouter',set:true},{provider:'Not a provider',label:'Odd',set:true},{provider:'deepseek',label:'DeepSeek',set:false}],lacking:[],leftover:[],unread:[]})};
  await withDriver(DRIVER,odd,()=>readCompanyKeys(owner.db,owner.service,{company}));
  assert.deepEqual(owner.calls('settle_provider_key_holds').at(-1),{c:company,held:['openrouter']},'a provider name that does not read is never sent');
  // A read that took the Engine's answers another read of its page asked (#3216) settles nothing: they may be from before a
  // change another process finished since. A read of its own settles again.
  const settles=()=>owner.calls('settle_provider_key_holds').length;
  const drawn=Date.now(); const before=settles();
  await inReadScope(()=>read(owner,fake),{since:drawn});
  assert.equal(settles(),before+1,'the read that asked the Engine settles');
  await inReadScope(()=>read(owner,fake),{since:drawn});
  assert.equal(settles(),before+1,'the read that took its answers does not');
  await inReadScope(()=>read(owner,fake));
  assert.equal(settles(),before+2,'a read of its own settles');
 } finally { await fake.close(); }
});

test('a set that gives no profile a model ends no wait, and a change the database could not finish changes nothing in the answer', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,space,main,writer,later);
  const extra=[{profile:later,kind:'agent',agent:agentId(later),name:'Writer later'}];
  fake.settings.modelOptionsFail=true;
  const unsettled=sessions(fake,{extra,waits:[later]});
  await change(unsettled,fake,{intent:'set',value:known});
  assert.deepEqual(unsettled.calls('finish_provider_key_change'),[{c:company,key_provider:'openrouter',now_held:true,reached:[],answered:true}],'no profile got its model, so every Agent still waits');
  fake.settings.modelOptionsFail=false;
  const failing=sessions(fake,{extra,failing:['finish_provider_key_change']});
  const printed=[]; const kept=console.error; console.error=(...args)=>{ printed.push(args.map(String).join(' ')); };
  let set;
  try { set=await change(failing,fake,{intent:'set',value:known}); } finally { console.error=kept; }
  assert.deepEqual(Object.keys(set.body).sort(),['agents','model','provider']);
  assert.deepEqual(printed,['Provider key change not finished XX000','Provider key change not finished XX000'],'tried once more, and each logged by its code only');
 } finally { await fake.close(); }
});

test('a written set is finished even when its first finish fails or a late round throws, naming the profiles the Engine wrote', async () => {
 const fake=await engineServing(company);
 const printed=[]; const kept=console.error; console.error=(...args)=>{ printed.push(args.map(String).join(' ')); };
 try {
  made(fake,space,main,writer,later);
  const extra=[{profile:later,kind:'agent',agent:agentId(later),name:'Writer later'}];
  const ended={c:company,key_provider:'openrouter',now_held:true,reached:[main,writer,later],answered:true};
  const once=sessions(fake,{extra,waits:[later],failingOnce:['finish_provider_key_change']});
  assert.equal((await change(once,fake,{intent:'set',value:known})).status,200);
  assert.deepEqual(once.calls('finish_provider_key_change'),[ended,ended],'the finish that failed is made once more');
  assert.deepEqual([...once.waiting],[],'and the wait of each profile the set wrote ends');
  assert.deepEqual(printed,['Provider key change not finished XX000']);
  const late=`ag-e${tail}`;
  made(fake,late);
  const throwing={set:async(target,key)=>{ if(key.profilesOnly) throw new Error('down'); return setProviderKey(target,key); }};
  const thrown=sessions(fake,{extra,waits:[later,late]});
  assert.equal((await withDriver(DRIVER,throwing,()=>change(thrown,fake,{intent:'set',value:known}))).status,200,'a late round that threw is a failed round of a set that took');
  assert.deepEqual(thrown.calls('finish_provider_key_change'),[ended],'it leaves the change finished, with the profiles written before it');
  assert.deepEqual([...thrown.waiting],[late]);
  assert.deepEqual(thrown.calls('record_unfinished_provider_key'),[{c:company,key_provider:'openrouter',missed:[late]}],'and the late profile is kept as unfinished');
 } finally { console.error=kept; await fake.close(); }
});

test('an Agent made while a set was writing waits on a profile the set did not name, so the set gives it the key too, for at most three more rounds', async () => {
 const fake=await engineServing(company);
 try {
  const late=`ag-e${tail}`;
  made(fake,space,main,writer,late);
  const owner=sessions(fake,{waits:[late]});
  assert.equal((await change(owner,fake,{intent:'set',value:known})).status,200);
  assert.equal(envOf(fake,late).OPENROUTER_API_KEY,known,'the late profile gets the key');
  assert.deepEqual([fake.settings.profiles.get(late).provider,fake.settings.profiles.get(late).model],['openrouter','anthropic/claude-opus-4.6'],'and the model');
  assert.deepEqual(owner.calls('finish_provider_key_change').map(call=>call.reached),[[main,writer],[late]],'and a second finish ends its wait');
  const endless=sessions(fake); const finish=endless.service.rpc; let fresh=0;
  endless.service.rpc=async(name,args)=>{ const answer=await finish(name,args); return name==='finish_provider_key_change'?{data:[`ag-${(++fresh).toString(16).padStart(32,'0')}`],error:null}:answer; };
  await change(endless,fake,{intent:'set',value:known});
  assert.equal(endless.calls('finish_provider_key_change').length,4,'the first finish and three more rounds');
 } finally { await fake.close(); }
});

test('a late round writes only the late profiles, never the space again, one it could not write is kept as unfinished, and the answer names both', async () => {
 const fake=await engineServing(company);
 try {
  const late=`ag-e${tail}`; const lost=`ag-7${tail}`;
  made(fake,space,main,writer,late,lost);
  fake.settings.envFail.add(lost);
  const joined=[{profile:lost,kind:'agent',agent:agentId(lost),name:'Lost'},{profile:late,kind:'agent',agent:agentId(late),name:'Late'}];
  const owner=sessions(fake,{waits:[late,lost],joined});
  const set=await change(owner,fake,{intent:'set',value:known});
  assert.equal(set.status,200);
  const spaceWrites=fake.settings.managementRequests.filter(request=>request.method==='PUT'&&profileOf(request.path)===space);
  assert.equal(spaceWrites.length,1,'the space key is written once');
  assert.equal(envOf(fake,late).OPENROUTER_API_KEY,known,'the late profile gets the key');
  assert.deepEqual(owner.calls('record_unfinished_provider_key'),[{c:company,key_provider:'openrouter',missed:[lost]}],'the late profile it could not write is kept as unfinished');
  assert.deepEqual(set.body.agents,[{agent:agentId(main),name:'Lead',written:true},{agent:agentId(writer),name:'Writer',written:true},
   {agent:agentId(lost),name:'Lost',written:false},{agent:agentId(late),name:'Late',written:true}],'the answer names the Agents the late rounds reached or missed after those listed first');
 } finally { await fake.close(); }
});

test('when the finish after a late round fails, the set finishes once more naming the late profile too, so its wait ends', async () => {
 const fake=await engineServing(company);
 try {
  const late=`ag-e${tail}`;
  made(fake,space,main,writer,late);
  const owner=sessions(fake,{waits:[late],joined:[{profile:late,kind:'agent',agent:agentId(late),name:'Late'}],failingSecond:['finish_provider_key_change']});
  assert.equal((await change(owner,fake,{intent:'set',value:known})).status,200);
  assert.equal(envOf(fake,late).OPENROUTER_API_KEY,known);
  assert.deepEqual(owner.calls('finish_provider_key_change').map(args=>args.reached),[[main,writer],[late],[main,writer,late]],'the failed finish is made once more with every profile written');
  assert.deepEqual([...owner.waiting],[],'and the late Agent no longer waits');
 } finally { await fake.close(); }
});

// #1099: a removed Agent's profile goes with it, so no key change or read keeps one. A row of the previous release's
// database that still lists one (kind 'removed', before the cutover) is neither written, emptied, named nor forgotten.
const removedRow=(profile,name)=>({profile,kind:'removed',agent:agentId(profile),name});

test('the Owner\'s read during a key change answers at once and settles nothing, and once none is under way it settles, forgetting nothing', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,space,main,writer,gone);
  fake.settings.profiles.get(gone).env={DEEPSEEK_API_KEY:'sk-deepseek-test-only-0123456789'};
  const owner=sessions(fake,{extra:[removedRow(gone,'Old ads')]});
  let open; const gate=new Promise(resolve=>{ open=resolve; });
  const gated={set:async(target,key)=>{ await gate; return setProviderKey(target,key); }};
  const changing=withDriver(DRIVER,gated,()=>changeCompanyKey(owner.db,owner.service,{company,provider:'openrouter',intent:'set',value:known}));
  let timer; const late=new Promise(resolve=>{ timer=setTimeout(()=>resolve('waited'),1000); });
  const during=await Promise.race([read(owner,fake),late]); clearTimeout(timer);
  assert.notEqual(during,'waited','the read never waits on the change under way');
  assert.deepEqual(owner.calls('settle_provider_key_holds'),[],'and settles nothing while it is under way');
  open();
  await changing;
  const after=await read(owner,fake);
  assert.equal(owner.calls('settle_provider_key_holds').length,1,'a read once it ended settles');
  assert.deepEqual([after.waiting,after.leftover,after.unknown],[[],[],[]],'a removed Agent is never named');
  assert.deepEqual(owner.calls('forget_agent_profile_leftovers'),[],'and nothing is forgotten');
 } finally { await fake.close(); }
});

test('removing a Provider key reaches every Agent that exists and names no removed one', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,space,main,writer,gone);
  for(const name of [space,main,writer,gone]) fake.settings.profiles.get(name).env={OPENROUTER_API_KEY:known};
  const owner=sessions(fake,{extra:[removedRow(gone,'Old writer')]});
  fake.settings.managementRequests.length=0;
  const removed=await change(owner,fake,{intent:'remove'});
  assert.equal(removed.status,200);
  assert.deepEqual(removed.body.agents,[{agent:agentId(main),name:'Lead',removed:true},{agent:agentId(writer),name:'Writer',removed:true}]);
  for(const name of [space,main,writer]) assert.equal(envOf(fake,name).OPENROUTER_API_KEY,undefined,name);
  assert.deepEqual(fake.settings.managementRequests.filter(request=>profileOf(request.path)===gone),[],'nothing is sent to a removed Agent\'s profile');
  assert.deepEqual(owner.calls('forget_agent_profile_leftovers'),[]);
  assert.deepEqual(owner.calls('record_unfinished_provider_key').flatMap(call=>call.missed),[],'and nothing of it is kept as missed');
 } finally { await fake.close(); }
});

test('a set writes every Agent that exists and no removed one', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,space,main,writer,gone);
  const owner=sessions(fake,{extra:[removedRow(gone,'Old writer')]});
  const set=await change(owner,fake,{intent:'set',value:known});
  assert.equal(set.status,200);
  assert.deepEqual(set.body.agents.map(one=>one.name),['Lead','Writer']);
  assert.equal(envOf(fake,gone).OPENROUTER_API_KEY,undefined);
  assert.deepEqual(owner.calls('record_unfinished_provider_key').flatMap(call=>call.missed),[]);
 } finally { await fake.close(); }
});

test('a profile a set missed whose Agent is removed since is never named, waiting, leftover or unknown', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,space,main,writer,gone);
  const extra=[{profile:gone,kind:'agent',agent:agentId(gone),name:'Old writer'}];
  const owner=sessions(fake,{extra});
  fake.settings.envFail.add(gone);
  await change(owner,fake,{intent:'set',value:known});
  fake.settings.envFail.clear();
  assert.deepEqual((await read(owner,fake)).waiting,[{agent:agentId(gone),name:'Old writer'}]);
  extra.splice(0,1);
  fake.settings.envReadFail.add(gone);
  const after=await read(owner,fake);
  assert.deepEqual([after.waiting,after.leftover,after.unknown],[[],[],[]]);
 } finally { await fake.close(); }
});

test('no key reaches an answer, a log line or a database call while a later Agent waits and runs', async () => {
 const fake=await engineServing(company);
 const printed=[]; const kept={};
 for(const level of ['log','info','warn','error','debug']) { kept[level]=console[level]; console[level]=(...args)=>{ printed.push(args.map(String).join(' ')); }; }
 try {
  const late=`ag-e${tail}`;
  made(fake,space,main,writer,late);
  const answers=[await change(sessions(fake),fake,{intent:'set',value:known})];
  const made_=await agentMade(fake);
  const owner=sessions(fake,{waits:[later,late],extra:[{profile:later,kind:'agent',agent:agentId(later),name:'Writer later'}]});
  answers.push(made_,await read(owner,fake),await change(owner,fake,{intent:'set',value:known}));
  assert.equal(envOf(fake,late).OPENROUTER_API_KEY,known,'the late profile got the key');
  answers.push(await read(owner,fake),await change(owner,fake,{intent:'remove'}),await read(owner,fake));
  for(const name of ['begin_provider_key_change','finish_provider_key_change']) assert.ok(owner.calls(name).length>0,`${name} was called`);
  assert.ok(owner.calls('finish_provider_key_change').some(call=>call.reached.includes(late)),'the late round was taken');
  const seen=JSON.stringify([answers,printed,owner.asked]);
  for(const secret of [known,known.slice(-4),`${known.slice(0,4)}...`,'OPENROUTER_API_KEY']) assert.ok(!seen.includes(secret),secret);
 } finally {
  for(const level of Object.keys(kept)) console[level]=kept[level];
  await fake.close();
 }
});

// #938: a new Agent starts on the main Agent's model. On a Company that runs on an API key, the Engine refuses that model
// on a profile holding no key of its own yet (web_routers/profiles.py 124-150), so the refusal does not hold the profile
// back: it is made, and the key wait gives it the Company's keys and then the main Agent's model.
test('a new Agent on a Company with an API key is made though its model waits for the key, and the key wait gives it the main Agent\'s', async () => {
 const fake=await engineServing(company);
 try {
  made(fake,space,main,writer);
  await change(sessions(fake),fake,{intent:'set',value:known});
  assert.deepEqual([fake.settings.profiles.get(main).provider,fake.settings.profiles.get(main).model],['openrouter','anthropic/claude-opus-4.6']);
  fake.settings.modelNeedsKey=true;
  const provided=await engineOn(fake,main).provideAgent({name:later,instructions:'You write for RS Learning.',mainAgent:main});
  assert.notEqual(provided.state,'failed','the profile is made, not left unconfirmed');
  assert.notEqual(provided.state,'refused');
  assert.equal(envOf(fake,later).OPENROUTER_API_KEY,undefined,'it holds no key yet');
  const given=await engineOn(fake,main).giveProviders({name:later,space,keeper:main});
  assert.equal(given.state,'provided',JSON.stringify(given));
  assert.equal(envOf(fake,later).OPENROUTER_API_KEY,known);
  assert.deepEqual([fake.settings.profiles.get(later).provider,fake.settings.profiles.get(later).model],['openrouter','anthropic/claude-opus-4.6'],'the main Agent\'s model, once the key is in');
 } finally { await fake.close(); }
});
