import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { engineServing } from './engine-records.mjs';
import { agentEngine } from '../lib/engine/handle.mjs';
import { revokeAgentPermission } from '../lib/standing-permissions.mjs';

// #1125: an Always allow pressed in a Conversation writes the Agent's list of standing permissions on the Engine, whose
// settings route replaces the whole list. It is handed to the Engine only under the Agent's hold, the one a revoke takes
// (begin_permission_delivery, agent_permission_revokes): while a revoke holds the Agent it is refused with a try-again
// line and nothing reaches the Engine or the person's record, and a revoke started while one is being delivered waits
// for it, so neither drops the other's entry. Allow once and Don't allow write no list and are never held back.
registerHooks({resolve(specifier,context,next) {
 return specifier==='server-only'?{url:'data:text/javascript,export {};',shortCircuit:true}:next(specifier,context);
}});
const {permitEngineRun}=await import('../lib/conversation-steer.ts');

const company='10000000-0000-0000-0000-000000000001';
const ads='3b000000-0000-0000-0000-000000000011';
const adsProfile=`ag-${ads.replaceAll('-','')}`;
const conversation='e6000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001', manager='20000000-0000-0000-0000-000000000002';
const profileOn=(fake,list)=>fake.settings.profiles.set(adsProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{command_allowlist:list},credentials:{}});
const allowlist=fake=>fake.settings.profiles.get(adsProfile).config.command_allowlist;

// The database every server process reads, as the migrations answer: one hold per Agent, taken while none stands or the
// one standing has run out, by a revoke or by an Always allow being delivered; the person's record of what they allowed.
const store=()=>({hold:/** @type {{by:string,until:string}|null} */(null),allowed:/** @type {string[]} */([]),noted:new Set(),runs:/** @type {string[]} */([])});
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
   if(name==='record_permission_allowed') { shared.allowed.push(...args.entries); return {data:args.entries.length,error:null}; }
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
  from:()=>{ const query={select:()=>query,eq:()=>query,maybeSingle:async()=>({data:{agent_id:ads,open_runs:shared.runs},error:null})}; return query; },
 };
 return {db,asked};
}

// A Run of Ads that waits on the request to use an app's tool, which Always allow keeps as mcp:meta-ads/create_campaign.
async function waiting(fake,shared) {
 fake.settings.approvals=()=>[{app:{server:'meta-ads',tool:'create_campaign'}}];
 const target=await agentEngine(database(shared,owner).db,{company,agent:ads});
 assert.equal(target.state,'found');
 const runs=/** @type {any} */(target.engine).runs;
 const run=await runs.start({conversation:`gtmworks-${crypto.randomUUID()}`,input:'Launch',idempotencyKey:crypto.randomUUID()});
 for(let read=0;read<50;read++) {
  const seen=await runs.read(run);
  if(seen.permission) { shared.runs.push(run); return {run,permission:seen.permission.id}; }
  await new Promise(resolve=>setTimeout(resolve,20));
 }
 throw new Error('the Run never asked');
}
const press=(shared,person,asking,choice)=>permitEngineRun(database(shared,person).db,{company,conversation,...asking,choice});

test('while a revoke holds the Agent, an Always allow is refused with a try-again line and nothing reaches the Engine or the record',async()=>{
 const fake=await engineServing(company);
 try {
  profileOn(fake,['recursive delete']);
  const shared=store(); const asking=await waiting(fake,shared);
  shared.hold={by:manager,until:new Date(Date.now()+60_000).toISOString()};
  assert.deepEqual(await press(shared,owner,asking,'always'),{error:'permissionRevokeBusy',status:409});
  assert.equal(fake.settings.permits.length,0,'nothing was handed to the Engine');
  assert.deepEqual(allowlist(fake),['recursive delete']);
  assert.deepEqual(shared.allowed,[],'nothing is recorded as allowed');
  assert.equal(shared.hold?.by,manager,'the revoke keeps its hold');
  // Once the revoke ends, the same press is taken: the Engine keeps the entry, the person's record names it, and the
  // hold the delivery took ends with it.
  shared.hold=null;
  const decided=await press(shared,owner,asking,'always');
  assert.equal('state' in decided&&decided.state,'decided');
  assert.deepEqual(allowlist(fake),['recursive delete','mcp:meta-ads/create_campaign']);
  assert.deepEqual(shared.allowed,['mcp:meta-ads/create_campaign']);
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
   const asking=await waiting(fake,shared);
   const {db,asked}=database(shared,owner);
   const decided=await permitEngineRun(db,{company,conversation,...asking,choice});
   assert.deepEqual('state' in decided&&[decided.state,decided.choice],['decided',choice]);
   assert.equal(asked.includes('begin_permission_delivery'),false,`${choice} asks for no hold`);
  }
  assert.deepEqual(allowlist(fake),['recursive delete']);
  assert.equal(shared.hold?.by,manager);
 } finally { await fake.close(); }
});

test('a revoke started while an Always allow is being delivered waits for it, and the list then holds the allowed entry and lacks the revoked one',async()=>{
 const fake=await engineServing(company);
 try {
  profileOn(fake,['recursive delete','mcp:notion/create_page']);
  const shared=store(); const asking=await waiting(fake,shared);
  // The Engine holds the Always allow open until the revoke has started and waited a while.
  let reached=()=>{}; const arrived=new Promise(resolve=>{ reached=resolve; });
  let release=()=>{}; fake.settings.holdPermit=()=>{ reached(); return new Promise(resolve=>{ release=resolve; }); };
  const delivering=press(shared,owner,asking,'always');
  await arrived;
  let revokeDone=false;
  const revoking=revokeAgentPermission(database(shared,manager).db,{company,agent:ads,entry:'mcp:notion/create_page'}).finally(()=>{ revokeDone=true; });
  await new Promise(resolve=>setTimeout(resolve,1200));
  assert.equal(revokeDone,false,'the revoke waits for the delivery');
  assert.deepEqual(allowlist(fake),['recursive delete','mcp:notion/create_page'],'and has written nothing meanwhile');
  release();
  const decided=await delivering;
  assert.equal('state' in decided&&decided.state,'decided');
  assert.deepEqual(await revoking,{state:'revoked',logged:true});
  assert.deepEqual(allowlist(fake),['recursive delete','mcp:meta-ads/create_campaign'],'the allowed entry stays and the revoked one is gone');
  assert.equal(shared.hold,null,'both holds ended');
 } finally { await fake.close(); }
});

test('an Always allow whose delivery may still land keeps its hold, so no revoke reads the list until it has run out',async()=>{
 const fake=await engineServing(company); const engineFetch=globalThis.fetch;
 try {
  profileOn(fake,['recursive delete']);
  const shared=store(); const asking=await waiting(fake,shared);
  globalThis.fetch=async(url,init)=>String(url).endsWith('/approval')?Promise.reject(new Error('timeout')):engineFetch(url,init);
  assert.deepEqual(await press(shared,owner,asking,'always'),{error:'conversationEngineNotReached',status:502});
  globalThis.fetch=engineFetch;
  assert.equal(shared.hold?.by,owner,'the hold is left to run out by itself');
  assert.deepEqual(shared.allowed,[]);
 } finally { globalThis.fetch=engineFetch; await fake.close(); }
});

test('an Always allow on a flagged command records the entries the Engine kept, though its request names none (#1188)',async()=>{
 const fake=await engineServing(company);
 try {
  profileOn(fake,['mcp:notion/create_page']);
  fake.settings.keptDelay=100;
  const shared=store();
  fake.settings.approvals=()=>[{description:'recursive delete',command:'rm -rf /tmp/exports',keys:['recursive delete','delete in root path']}];
  const target=await agentEngine(database(shared,owner).db,{company,agent:ads});
  const runs=/** @type {any} */(target.engine).runs;
  const run=await runs.start({conversation:`gtmworks-${crypto.randomUUID()}`,input:'Clean up',idempotencyKey:crypto.randomUUID()});
  let permission=null;
  for(let read=0;read<50&&!permission;read++) { permission=(await runs.read(run)).permission?.id??null; if(!permission) await new Promise(resolve=>setTimeout(resolve,20)); }
  shared.runs.push(run);
  const decided=await press(shared,owner,{run,permission},'always');
  assert.equal('state' in decided&&decided.state,'decided');
  assert.deepEqual(shared.allowed,['recursive delete','delete in root path'],'the person\'s record names what the Engine kept');
  assert.equal(shared.hold,null);
 } finally { await fake.close(); }
});
