import { test, after, mock } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { randomUUID } from 'node:crypto';
import { engineServing } from './engine-records.mjs';
import { forgetTurns, openTurns, sendTurn } from '../lib/engine/turns.mjs';
import { revokeAgentPermission } from '../lib/standing-permissions.mjs';
import { chatOf } from '../lib/open-turns.mjs';
import { settle } from '../lib/engine/turns/requests.mjs';
import { asking, guarded, until } from './conversation-turns-helpers.mjs';

// #1125: an Always allow pressed in a Conversation writes the Agent's list of standing permissions on the Engine, whose
// settings route replaces the whole list. It is handed to the Engine only under the Agent's hold, the one a revoke takes
// (begin_permission_delivery, agent_permission_revokes): while a revoke holds the Agent it is refused with a try-again
// line and nothing reaches the Engine or the person's record, and a revoke started while one is being delivered waits
// for it, so neither drops the other's entry. Allow once and Don't allow write no list and are never held back. Since
// #1511 every Conversation's request is its Turn's on the Engine's socket (lib/conversation-steer.ts permitConversationTurn).
registerHooks({resolve(specifier,context,next) {
 return specifier==='server-only'?{url:'data:text/javascript,export {};',shortCircuit:true}:next(specifier,context);
}});
const {permitConversationTurn}=await import('../lib/conversation-steer.ts');
after(()=>forgetTurns());

const company='10000000-0000-0000-0000-000000000001';
const ads='3b000000-0000-0000-0000-000000000011';
const adsProfile=`ag-${ads.replaceAll('-','')}`;
const owner='20000000-0000-0000-0000-000000000001', manager='20000000-0000-0000-0000-000000000002';
const profileOn=(fake,list)=>fake.settings.profiles.set(adsProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{command_allowlist:list},credentials:{}});
const allowlist=fake=>fake.settings.profiles.get(adsProfile).config.command_allowlist;

// The database every server process reads, as the migrations answer: one hold per Agent, taken while none stands or the
// one standing has run out, by a revoke or by an Always allow being delivered; the person's record of what they allowed.
// `recording`: the person's record waits for it, as a slow database would, while the delivery holds the Agent.
// `failing`: how many writes of the record fail before one is taken, as a database blip would answer.
const store=()=>({hold:/** @type {{by:string,until:string}|null} */(null),allowed:/** @type {string[]} */([]),noted:new Set(),recording:/** @type {Promise<unknown>|null} */(null),failing:0});
function database(shared,person) {
 const asked=[];
 const take=()=>{
  if(shared.hold&&Date.parse(shared.hold.until)>Date.now()) return null;
  shared.hold={by:person,until:new Date(Date.now()+60_000).toISOString()};
  return shared.hold.until;
 };
 const done={data:null,error:null};
 const db={
  rpc:async(name,args)=>{
   asked.push(name);
   if(name==='permission_choices') return {data:['once','always','deny'],error:null};
   if(name==='conversation_can_write') return {data:true,error:null};
   if(name==='company_app_agents') return {data:[{agent:ads,name:'Ads',connection:'f1000000-0000-0000-0000-000000000011',profile:adsProfile,main:false,own:true}],error:null};
   if(name==='begin_permission_delivery') return {data:take(),error:null};
   if(name==='end_permission_delivery') { if(shared.hold?.by===person&&shared.hold.until===args.held) shared.hold=null; return done; }
   if(name==='record_permission_allowed') { await shared.recording; if(shared.failing>0) { shared.failing--; return {data:null,error:{code:'08006',message:'connection lost'}}; } shared.allowed.push(...args.entries); return {data:args.entries.length,error:null}; }
   if(name==='check_permission_revoke') return done;
   if(name==='begin_permission_revoke') return {data:take()!==null,error:null};
   if(name==='end_permission_revoke') { if(shared.hold?.by===person) shared.hold=null; return done; }
   if(name==='extend_permission_revoke') return done;
   if(name==='agent_permission_sending') return {data:[],error:null};
   if(name==='agent_permission_inflight') return {data:shared.allowed.filter(entry=>!shared.noted.has(entry)),error:null};
   if(name==='note_permission_revoked') { shared.noted.add(args.entry); return {data:new Date().toISOString(),error:null}; }
   if(name==='forget_permission_revoked') { shared.noted.delete(args.entry); return done; }
   if(name==='log_permission_revoked') return done;
   return {data:null,error:{message:`unexpected ${name}`}};
  },
  from:()=>{ const query={select:()=>query,eq:()=>query,maybeSingle:async()=>({data:{id:'conversation',agent_id:ads},error:null})}; return query; },
 };
 return {db,asked};
}

// A Turn of Ads on the Engine's socket that waits on the request to use an app's tool, which Always allow keeps as
// mcp:meta-ads/create_campaign.
const key='mcp:meta-ads/create_campaign';
async function waiting(fake) {
 fake.settings.chat.tools.set('create_campaign',guarded(key));
 const conversation=randomUUID();
 await openTurns({address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile:adsProfile},{conversation,session:null});
 const sent=await sendTurn({conversation,text:'CALL create_campaign {}\nREPLY launched'});
 const {ask}=await asking(conversation,'permission');
 return {conversation,run:sent.turn,permission:ask.id};
}
const press=(shared,person,asking,choice)=>permitConversationTurn(database(shared,person).db,{company,...asking,choice});

test('while a revoke holds the Agent, an Always allow is refused with a try-again line and nothing reaches the Engine or the record',async()=>{
 const fake=await engineServing(company);
 try {
  profileOn(fake,['recursive delete']);
  const shared=store(); const asking=await waiting(fake);
  shared.hold={by:manager,until:new Date(Date.now()+60_000).toISOString()};
  assert.deepEqual(await press(shared,owner,asking,'always'),{error:'permissionRevokeBusy',status:409});
  assert.deepEqual(allowlist(fake),['recursive delete']);
  assert.deepEqual(shared.allowed,[],'nothing is recorded as allowed');
  assert.equal(shared.hold?.by,manager,'the revoke keeps its hold');
  // Once the revoke ends, the same press is taken: the Engine keeps the entry, the person's record names it, and the
  // hold the delivery took ends with it.
  shared.hold=null;
  const decided=await press(shared,owner,asking,'always');
  assert.equal('state' in decided&&decided.state,'decided');
  assert.deepEqual(allowlist(fake),['recursive delete',key]);
  assert.deepEqual(shared.allowed,[key]);
  assert.equal(shared.hold,null,'the delivery\'s hold ends once the Engine answered');
 } finally { await fake.close(); }
});

test('Allow once and Don\'t allow are not held back by a revoke, and take no hold',async()=>{
 const fake=await engineServing(company);
 try {
  profileOn(fake,['recursive delete']);
  const shared=store();
  shared.hold={by:manager,until:new Date(Date.now()+60_000).toISOString()};
  for(const choice of /** @type {const} */(['once','deny'])) {
   const asking=await waiting(fake);
   const {db,asked}=database(shared,owner);
   const decided=await permitConversationTurn(db,{company,...asking,choice});
   assert.deepEqual('state' in decided&&[decided.state,decided.choice],['decided',choice]);
   assert.equal(asked.includes('begin_permission_delivery'),false,`${choice} asks for no hold`);
   assert.equal(asked.includes('record_permission_allowed'),false,`${choice} records nothing as allowed`);
  }
  assert.deepEqual(allowlist(fake),['recursive delete']);
  assert.equal(shared.hold?.by,manager);
 } finally { await fake.close(); }
});

test('a revoke started while an Always allow is being delivered waits for it, and the list then holds the allowed entry and lacks the revoked one',async()=>{
 const fake=await engineServing(company);
 try {
  profileOn(fake,['recursive delete','mcp:notion/create_page']);
  const shared=store(); const asking=await waiting(fake);
  // The delivery holds the Agent until the revoke has started and waited a while: its record waits for that.
  let release=()=>{}; shared.recording=new Promise(resolve=>{ release=resolve; });
  const delivering=press(shared,owner,asking,'always');
  // Polled, never a fixed wait: the Engine has the entry while the delivery still holds the Agent.
  for(const ends=Date.now()+5000;!allowlist(fake).includes(key);) { if(Date.now()>ends) assert.fail('the Always allow did not reach the Engine'); await new Promise(resolve=>setTimeout(resolve,5)); }
  let revokeDone=false;
  const revoking=revokeAgentPermission(database(shared,manager).db,{company,agent:ads,entry:'mcp:notion/create_page'}).finally(()=>{ revokeDone=true; });
  await new Promise(resolve=>setTimeout(resolve,1200));
  assert.equal(revokeDone,false,'the revoke waits for the delivery');
  assert.deepEqual(allowlist(fake),['recursive delete','mcp:notion/create_page',key],'and has written nothing meanwhile');
  release();
  const decided=await delivering;
  assert.equal('state' in decided&&decided.state,'decided');
  assert.deepEqual(await revoking,{state:'revoked',logged:true});
  assert.deepEqual(allowlist(fake),['recursive delete',key],'the allowed entry stays and the revoked one is gone');
  assert.equal(shared.hold,null,'both holds ended');
 } finally { await fake.close(); }
});

// An Always allow whose answer was lost: the fake Engine takes the choice and drops the socket before it says so, and
// leaves the request open for the test to settle it, as the Engine's own word would (#1693).
async function lostReply(fake,shared,asking) {
 fake.settings.chat.dropOnAnswer=true;
 fake.settings.chat.dropAnswerSettles=false;
 const pressed=press(shared,owner,asking,'always');
 await until(()=>!chatOf(asking.conversation)?.attached,'the answer to be lost');
 const chat=chatOf(asking.conversation);
 return {pressed,settleWith:(/** @type {any} */ how)=>settle(chat,asking.permission,how)};
}

 test('an Always allow whose reply was lost is recorded once against the person who pressed it when the Engine settles it as always, and its hold ends (#1693)',async()=>{
 const fake=await engineServing(company);
 try {
  profileOn(fake,['recursive delete']);
  const shared=store(); const asking=await waiting(fake);
  // The socket is cut after the Engine took the answer and before it said so: whether it landed is not known. The Engine
  // settles it as always, read back with the missed events once the socket is back, and its profile is read back to name
  // only the key it kept.
  fake.settings.chat.dropOnAnswer=true;
  assert.deepEqual(await press(shared,owner,asking,'always'),{error:'conversationEngineNotReached',status:502},'the person is still told the Engine was not reached');
  assert.deepEqual(allowlist(fake),['recursive delete',key],'the Engine kept the key');
  assert.deepEqual(shared.allowed,[key],'the person who pressed it is recorded once');
  assert.equal(shared.hold,null,'the late settlement ends the delivery\'s hold');
 } finally { await fake.close(); }
});

test('an Always allow whose reply was lost and whose keys the Engine did not keep records nothing, so a later revoke cannot write them back (#1693)',async()=>{
 const fake=await engineServing(company);
 try {
  profileOn(fake,['recursive delete']);
  const shared=store(); const asking=await waiting(fake);
  // The holder settles it Always from its own delivery, but the Engine's profile holds no such key (another answer
  // surface took the request): nothing is recorded, so a later revoke writes no key back into the allowlist.
  const {pressed,settleWith}=await lostReply(fake,shared,asking);
  settleWith({choice:'always'});
  assert.deepEqual(await pressed,{error:'conversationEngineNotReached',status:502});
  assert.deepEqual(allowlist(fake),['recursive delete'],'the Engine kept nothing');
  assert.deepEqual(shared.allowed,[],'so the person\'s record names nothing');
  assert.equal(shared.hold?.by,owner,'the hold is left to run out by itself');
 } finally { await fake.close(); }
});

test('an Always allow whose reply was lost and settles as once or deny records nothing, and its hold runs out by itself (#1693)',async()=>{
 for(const choice of /** @type {const} */(['once','deny'])) {
  const fake=await engineServing(company);
  try {
   profileOn(fake,['recursive delete']);
   const shared=store(); const asking=await waiting(fake);
   const {pressed,settleWith}=await lostReply(fake,shared,asking);
   settleWith({choice});
   assert.deepEqual(await pressed,{error:'conversationEngineNotReached',status:502});
   assert.deepEqual(shared.allowed,[],`${choice} records nothing`);
   assert.equal(shared.hold?.by,owner,'the hold is left to run out by itself');
  } finally { await fake.close(); }
 }
});

test('an Always allow whose reply was lost and whose request settled closed records nothing, and its hold runs out by itself (#1693)',async()=>{
 const fake=await engineServing(company);
 try {
  profileOn(fake,['recursive delete']);
  const shared=store(); const asking=await waiting(fake);
  const {pressed,settleWith}=await lostReply(fake,shared,asking);
  settleWith({closed:true});
  assert.deepEqual(await pressed,{error:'conversationEngineNotReached',status:502});
  assert.deepEqual(shared.allowed,[]);
  assert.equal(shared.hold?.by,owner,'the hold is left to run out by itself');
 } finally { await fake.close(); }
});

test('an Always allow whose reply was lost and whose request never settles within the bound records nothing, and its hold runs out by itself (#1693)',async()=>{
 const fake=await engineServing(company);
 try {
  profileOn(fake,['recursive delete']);
  const shared=store(); const asking=await waiting(fake);
  const {pressed}=await lostReply(fake,shared,asking);
  assert.deepEqual(await pressed,{error:'conversationEngineNotReached',status:502});
  assert.deepEqual(shared.allowed,[]);
  assert.equal(shared.hold?.by,owner,'the hold is left to run out by itself');
 } finally { await fake.close(); }
});

test('an Always allow on a flagged command several rules matched records each key the Engine kept (#1188)',async()=>{
 const fake=await engineServing(company);
 try {
  profileOn(fake,['mcp:notion/create_page']);
  const shared=store();
  fake.settings.chat.tools.set('clean_exports',{approval:()=>({command:'rm -rf /tmp/exports',description:'recursive delete',pattern_key:'recursive delete',pattern_keys:['recursive delete','delete in root path']}),run:()=>({cleaned:true})});
  const conversation=randomUUID();
  await openTurns({address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile:adsProfile},{conversation,session:null});
  const sent=await sendTurn({conversation,text:'CALL clean_exports {}\nREPLY cleaned'});
  const {ask}=await asking(conversation,'permission');
  const decided=await press(shared,owner,{conversation,run:sent.turn,permission:ask.id},'always');
  assert.equal('state' in decided&&decided.state,'decided');
  assert.deepEqual(shared.allowed,['recursive delete','delete in root path'],'the person\'s record names what the Engine kept');
  assert.deepEqual(allowlist(fake),['mcp:notion/create_page','recursive delete','delete in root path']);
  assert.equal(shared.hold,null);
 } finally { await fake.close(); }
});

// #3786: the record of who allowed an Always allow is about a person; a failed write of it is tried again, and one that
// still fails is logged by name (the Company, the Agent, the entries), never dropped. The person is still told it was
// decided, because the Engine took the choice.
test('a failed record of who allowed an Always allow is tried again, and logged by name when every try fails (#3786)',async()=>{
 const fake=await engineServing(company);
 const logged=mock.method(console,'error',()=>{});
 try {
  profileOn(fake,['recursive delete']);
  const shared=store(); shared.failing=1;
  const decided=await press(shared,owner,await waiting(fake),'always');
  assert.equal('state' in decided&&decided.state,'decided');
  assert.deepEqual(shared.allowed,[key],'the second try writes the record');
  assert.equal(logged.mock.callCount(),0,'a write taken on a later try logs nothing');
  assert.equal(shared.hold,null);

  // The Engine asks again once the entry is off its list.
  profileOn(fake,['recursive delete']);
  const lost=store(); lost.failing=Infinity;
  const still=await press(lost,owner,await waiting(fake),'always');
  assert.equal('state' in still&&still.state,'decided','the Engine took the choice, so it is still decided');
  assert.deepEqual(lost.allowed,[]);
  assert.equal(logged.mock.callCount(),1,'one line once every try failed');
  const line=JSON.parse(String(logged.mock.calls[0].arguments[0]));
  assert.deepEqual({...line,conversation:undefined},{event:'permission_allowed_not_recorded',company,agent:ads,conversation:undefined,entries:[key],code:'08006'});
  assert.equal(lost.hold,null,'the delivery\'s hold still ends');
 } finally { logged.mock.restore(); await fake.close(); }
});
