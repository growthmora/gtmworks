import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing, withDriver } from './engine-records.mjs';
import { keepBranchConversations } from '../lib/conversation-branch-adoption.mjs';
import { upkeepSchedule } from '../lib/upkeep-schedule.mjs';

// #1694: a branch's Engine copy left with no Conversation row, as when the row's write was refused or interrupted, is
// adopted by the slow check: a session over an hour old whose parent a row holds and that the Engine marks as a branch
// (model_config._branched_from) gets the parent row's person and Agent; nothing is deleted, and an Engine that does not
// answer or a list that cannot be read to its end changes nothing. The fake Engine speaks the pinned Engine's session
// list (tests/fake-hermes.mjs, docs/engine-probes/conversation-socket.md section 11), and this database is the worker's:
// conversation_drift lists the sessions rows hold, and branch_conversation_row makes the one row.
const rs='10000000-0000-0000-0000-000000000001';
const profile='rs-branch';
const person='20000000-0000-0000-0000-000000000001';
const agent='a1694000-0000-0000-0000-000000000001';
const parentRow={id:'c1694000-0000-0000-0000-000000000001',company_id:rs,person_id:person,agent_id:agent,hermes_session_id:'session_parent'};
const now=Date.UTC(2026,11,8,12,0,0);
const seconds=hours=>now/1000-hours*3600;

// The worker's database: the rows' sessions by profile, the parent row the check reads, and the adoption's one write. The
// adoption follows adopt_branch_conversation: a session a row of the same person and Agent already holds answers that row,
// another row's session is never taken over, and a person who may not write (a Viewer, a removed Member, a hidden Agent)
// gets nothing. Every adopt call is kept so a case can count them.
function database({held=[],parents=[parentRow],mayWrite=()=>true,drift=null}={}) {
 /** @type {Map<string,{id:string,person_id:string,agent_id:string,session:string}>} */ const rows=new Map();
 const adopted=[]; const driftPages=[];
 const groups=()=>drift??[{company_id:rs,profile,sessions:[...held,...rows.keys()]}];
 return {rows,adopted,driftPages,rpc:(/** @type {string} */ name,/** @type {any} */ args)=>{
  if(name==='conversation_drift') {
   const all=groups();
   return {range:(/** @type {number} */ from,/** @type {number} */ to)=>{ driftPages.push([from,to]); return Promise.resolve({data:all.slice(from,to+1),error:null}); }};
  }
  if(name!=='adopt_branch_conversation') return Promise.resolve({data:null,error:{message:`unexpected ${name}`}});
  const parent=parents.find(row=>row.company_id===args.c&&row.hermes_session_id===args.parent);
  if(!parent) return Promise.resolve({data:null,error:{message:'conversationNotFound',code:'P0002'}});
  adopted.push({...args,person:parent.person_id,original:parent.id});
  if(!mayWrite()) return Promise.resolve({data:null,error:{message:'conversationNotAllowed',code:'42501'}});
  const existing=[...rows.values()].find(row=>row.session===args.session);
  if(existing) return Promise.resolve({data:existing.person_id===parent.person_id&&existing.agent_id===parent.agent_id?existing.id:null,error:null});
  rows.set(args.session,{id:args.conversation,person_id:parent.person_id,agent_id:parent.agent_id,session:args.session});
  return Promise.resolve({data:args.conversation,error:null});
 }};
}
const fresh=()=>({memory:{drift:0},health:upkeepSchedule()});
/** @param {any} fake @param {string} id @param {{started:number,parent?:string,branchedFrom?:string}} row */
const session=(fake,id,{started,parent,branchedFrom})=>fake.settings.sessions.set(id,{profile,messages:[{role:'user',content:`in ${id}`,timestamp:started}],started_at:started,parent_session_id:parent,branched_from:branchedFrom});

test('a branch over an hour old with a parent a row holds is adopted for its person and Agent; the others are left',async()=>{
 const fake=await engineServing(rs);
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  session(fake,'session_parent',{started:seconds(3)});
  session(fake,'session_branch',{started:seconds(2),parent:'session_parent',branchedFrom:'session_parent'});
  session(fake,'session_fresh',{started:seconds(0.5),parent:'session_parent',branchedFrom:'session_parent'});
  session(fake,'session_noparent',{started:seconds(2)});
  session(fake,'session_unheld',{started:seconds(2),parent:'session_unknown',branchedFrom:'session_unknown'});
  session(fake,'session_compressed',{started:seconds(2),parent:'session_parent'});
  session(fake,'session_held',{started:seconds(2),parent:'session_parent',branchedFrom:'session_parent'});
  const db=database({held:['session_parent','session_held']});
  assert.deepEqual(await keepBranchConversations(db,{...fresh(),now:()=>now}),{adopted:1,refused:0});
  const made=[...db.rows.values()];
  assert.deepEqual(made.map(row=>({person_id:row.person_id,agent_id:row.agent_id,session:row.session})),
   [{person_id:person,agent_id:agent,session:'session_branch'}],'the parent row\'s person and Agent, the orphan\'s session');
  assert.equal(db.adopted.length,1,'only the branch is asked about');
  assert.deepEqual(fake.settings.managementRequests.filter(request=>request.method==='DELETE'),[],'nothing is deleted on the Engine');
 } finally { await fake.close(); }
});

test('the rows\' groups are read every page, so one behind the first 1,000 is not missed',async()=>{
 const fake=await engineServing(rs);
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  session(fake,'session_parent',{started:seconds(3)});
  session(fake,'session_branch',{started:seconds(2),parent:'session_parent',branchedFrom:'session_parent'});
  const drift=[...Array.from({length:1000},()=>({company_id:rs,profile:'no-such-profile',sessions:[]})),
   {company_id:rs,profile,sessions:['session_parent']}];
  const db=database({held:['session_parent'],drift});
  assert.deepEqual(await keepBranchConversations(db,{...fresh(),now:()=>now}),{adopted:1,refused:0});
  assert.deepEqual(db.driftPages,[[0,999],[1000,1999]],'the group behind the first page is read');
  assert.deepEqual([...db.rows.values()].map(row=>row.session),['session_branch']);
 } finally { await fake.close(); }
});

test('a second pass, or two passes at once, makes one row and asks nothing again once it is held',async()=>{
 const fake=await engineServing(rs);
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  session(fake,'session_parent',{started:seconds(3)});
  session(fake,'session_branch',{started:seconds(2),parent:'session_parent',branchedFrom:'session_parent'});
  const db=database({held:['session_parent']});
  const at={memory:{drift:0},health:upkeepSchedule(),now:()=>now};
  assert.deepEqual(await keepBranchConversations(db,at),{adopted:1,refused:0});
  assert.deepEqual(await keepBranchConversations(db,{...at,memory:{drift:0}}),{adopted:0,refused:0},'the row now holds the session');
  assert.equal(db.rows.size,1);

  const other=database({held:['session_parent']});
  const [first,second]=await Promise.all([
   keepBranchConversations(other,{memory:{drift:0},health:upkeepSchedule(),now:()=>now}),
   keepBranchConversations(other,{memory:{drift:0},health:upkeepSchedule(),now:()=>now})]);
  assert.equal(other.rows.size,1,'two workers make one row');
  assert.equal(first.adopted+second.adopted,2,'both saw the branch and the one row answers them');
 } finally { await fake.close(); }
});

test('a person who may not write leaves the Engine copy and its session, and the next pass adopts it once they may',async()=>{
 const fake=await engineServing(rs);
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  session(fake,'session_parent',{started:seconds(3)});
  session(fake,'session_branch',{started:seconds(2),parent:'session_parent',branchedFrom:'session_parent'});
  let mayWrite=false; const db=database({held:['session_parent'],mayWrite:()=>mayWrite});
  assert.deepEqual(await keepBranchConversations(db,{...fresh(),now:()=>now}),{adopted:0,refused:1});
  assert.equal(db.rows.size,0,'no row is made');
  assert.ok(fake.settings.sessions.has('session_branch'),'the Engine copy stays');
  assert.deepEqual(fake.settings.managementRequests.filter(request=>request.method==='DELETE'),[],'nothing is deleted');
  mayWrite=true;
  assert.deepEqual(await keepBranchConversations(db,{memory:{drift:0},health:upkeepSchedule(),now:()=>now}),{adopted:1,refused:0},'the next pass adopts');
 } finally { await fake.close(); }
});

test('an Engine that does not answer, or a list that cannot be read to its end, changes nothing',async()=>{
 const fake=await engineServing(rs);
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  session(fake,'session_parent',{started:seconds(3)});
  session(fake,'session_branch',{started:seconds(2),parent:'session_parent',branchedFrom:'session_parent'});
  const db=database({held:['session_parent']});
  fake.settings.sessionListStatus=503;
  assert.deepEqual(await keepBranchConversations(db,{...fresh(),now:()=>now}),{adopted:0,refused:0});
  assert.equal(db.rows.size,0);
  fake.settings.sessionListStatus=null;
  // A page of 100 sessions with more after it, then an Engine that stops answering: the list was not read to its end.
  const many=Array.from({length:100},(_,at)=>({id:`session_${at}`,parent:'session_parent',branchedFrom:'session_parent',started:new Date(seconds(2)*1000).toISOString()}));
  const unread=await withDriver({list:'sessions.list'},{list:async(/** @type {any} */ _connection,/** @type {any} */ page)=>page.offset===0?{state:'found',sessions:many,total:101}:{state:'unreachable',sessions:null,total:0}},
   ()=>keepBranchConversations(database({held:['session_parent']}),{memory:{drift:0},health:upkeepSchedule(),now:()=>now}));
  assert.deepEqual(unread,{adopted:0,refused:0});
 } finally { await fake.close(); }
});

test('the check runs once every five minutes, and a pass that changed nothing is not asked again before it',async()=>{
 const fake=await engineServing(rs);
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  session(fake,'session_parent',{started:seconds(3)});
  session(fake,'session_branch',{started:seconds(2),parent:'session_parent',branchedFrom:'session_parent'});
  const db=database({held:['session_parent']});
  const memory={drift:now-300000}; const options={memory,health:upkeepSchedule(),now:()=>now};
  assert.deepEqual(await keepBranchConversations(db,options),{adopted:1,refused:0});
  const asked=fake.settings.managementRequests.length;
  assert.deepEqual(await keepBranchConversations(db,{...options,now:()=>now+299000}),{adopted:0,refused:0});
  assert.equal(fake.settings.managementRequests.length,asked,'nothing is asked before its five minutes');
 } finally { await fake.close(); }
});
