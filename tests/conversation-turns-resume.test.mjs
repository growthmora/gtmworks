import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { engineServing } from './engine-records.mjs';
import { resumeConversationTurns } from '../lib/conversation-turns-resume.mjs';
import { forgetTurns, openTurn, openTurns, openTurnsOf, sendTurn, turnEvents } from '../lib/engine/turns.mjs';

// #1486: when gtmworks's process starts again, the Turns that ran on the Engine's socket are found by asking the Engine
// which sessions run one, and each Conversation on one is followed again from its start, with no page open.
const rs='10000000-0000-0000-0000-000000000001';
const profile='rs-ads';
const agent=randomUUID();
after(()=>forgetTurns());
// Polled, never a fixed wait.
async function until(/** @type {()=>unknown} */ check,/** @type {string} */ what) {
 for(const ends=Date.now()+5000;!check();) { if(Date.now()>ends) assert.fail(`waited for ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); }
}

// The server's own database as the sweep reads it: every Company, and the function that answers the Conversations on the
// sessions the Engine names, each with its Agent and the Agent's profile (supabase/tests/conversations_of_sessions.sql). Any
// table but the Companies' refuses the server, as the real one does (#4650). `refusal`: what the function is refused with.
const closed={code:'42501',message:'permission denied for table conversations'};
const database=(/** @type {{id:string,session:string}[]} */ conversations,/** @type {string|string[]} */ company=rs,/** @type {{code:string,message:string}|null} */ refusal=null)=>{
 const asked=/** @type {{c:string,sessions:string[]}[]} */([]);
 const companies=[company].flat().map(id=>({id})).sort((a,b)=>a.id.localeCompare(b.id));
 const chain=(/** @type {string} */ table)=>{
  let range=/** @type {[number,number]} */([0,companies.length]);
  const query={
   select:()=>query,
   order:()=>query,
   range:(/** @type {number} */ from,/** @type {number} */ to)=>{ range=[from,to]; return query; },
   eq:()=>query, in:()=>query,
   then:(/** @type {(value:unknown)=>unknown} */ resolve)=>resolve(table==='companies'
    ?{data:companies.slice(range[0],range[1]+1),error:null}
    :{data:null,error:closed}),
  };
  return query;
 };
 return {asked,from:chain,rpc:(/** @type {string} */ name,/** @type {{c:string,sessions:string[]}} */ named)=>{
  assert.equal(name,'conversations_of_sessions'); asked.push(named);
  // A page at a time, 1,000 rows at most, as the REST layer answers (lib/read-whole.mjs).
  const rows=conversations.filter(row=>named.sessions.includes(row.session)).map(row=>({conversation:row.id,agent,session:row.session,profile}));
  return {order:()=>({range:async(/** @type {number} */ from,/** @type {number} */ to)=>refusal?{data:null,error:refusal}:{data:rows.slice(from,Math.min(to+1,from+1000)),error:null}})};
 }};
};

test('a Turn running when gtmworks starts again is followed from its start with no page open; a Conversation with none is not resumed',async()=>{
 const fake=await engineServing(rs);
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  const connection={address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile};
  const working=randomUUID(); const idle=randomUUID();
  const a=await openTurns(connection,{conversation:working,session:null});
  const b=await openTurns(connection,{conversation:idle,session:null});
  await sendTurn({conversation:idle,text:'REPLY done'});
  await sendTurn({conversation:working,text:'DELAY 1\nREPLY after the start'});
  const liveOf=(/** @type {unknown} */ stored)=>[...fake.settings.chat.live.values()].find(chat=>chat.stored===stored);
  const live=()=>liveOf(a.session);
  await until(()=>live()?.running&&!liveOf(b.session)?.running,'one Turn to run and the other to end');
  forgetTurns();
  const db=database([{id:working,session:/** @type {string} */(a.session)},{id:idle,session:/** @type {string} */(b.session)}]);
  assert.deepEqual(await resumeConversationTurns(db),{resumed:1,unread:0});
  // Only the session the Engine runs a Turn on was looked up.
  assert.deepEqual(db.asked,[{c:rs,sessions:[a.session]}]);
  assert.ok(openTurn(working));
  // Its Agent's face shows it working again (#1485).
  assert.deepEqual(openTurnsOf(rs).map(({conversation,agent})=>({conversation,agent})),[{conversation:working,agent}]);
  assert.equal(openTurn(idle),null);
  fake.settings.chat.release(/** @type {any} */(live()).live);
  await until(()=>turnEvents(working,0).some(event=>event.kind==='end'),'the Turn to end');
  assert.deepEqual(turnEvents(working,0).map(event=>event.kind==='delta'?event.text:event.kind),['turn','after ','the ','start','end']);
 } finally { forgetTurns(); await fake.close(); }
});

// #4650: a refused read was dropped with no line, so nobody could see that an update left the running Turns unfollowed.
test('a read the database refuses counts as unread, and the log names its code',async context=>{
 const fake=await engineServing(rs);
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  const connection={address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile};
  const working=randomUUID();
  const {session}=await openTurns(connection,{conversation:working,session:null});
  await sendTurn({conversation:working,text:'DELAY 1\nREPLY after the start'});
  const live=()=>[...fake.settings.chat.live.values()].find(chat=>chat.stored===session);
  await until(()=>live()?.running,'the Turn to run');
  forgetTurns();
  const said=context.mock.method(console,'error',()=>{});
  assert.deepEqual(await resumeConversationTurns(database([],rs,{code:'42501',message:'permission denied for function conversations_of_sessions'})),{resumed:0,unread:1});
  assert.equal(said.mock.callCount(),1); assert.match(said.mock.calls[0].arguments.join(' '),/not resumed.* 42501 permission denied/);
  assert.equal(openTurn(working),null);
  fake.settings.chat.release(/** @type {any} */(live()).live);
 } finally { forgetTurns(); await fake.close(); }
});

test('a Company whose Engine is not known yet is counted unread, so the sweep asks again later',async()=>{
 assert.deepEqual(await resumeConversationTurns(database([],randomUUID())),{resumed:0,unread:1});
});

// More Companies than one read answers: every one is asked, the last page's included.
test('every Company is swept, past the first page of them',async()=>{
 const many=Array.from({length:1203},()=>randomUUID());
 assert.deepEqual(await resumeConversationTurns(database([],many)),{resumed:0,unread:1203});
});

test('the Conversations of a Company are read to the end, past the 1,000 rows one answer holds',async()=>{
 const fake=await engineServing(rs);
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  const connection={address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile};
  const working=randomUUID();
  const {session}=await openTurns(connection,{conversation:working,session:null});
  await sendTurn({conversation:working,text:'DELAY 1\nREPLY after the start'});
  const live=()=>[...fake.settings.chat.live.values()].find(chat=>chat.stored===session);
  await until(()=>live()?.running,'the Turn to run');
  forgetTurns();
  // A thousand rows of the same Conversation stand before the last one, which only a second page holds.
  const db=database([...Array.from({length:1000},()=>({id:working,session:/** @type {string} */(session)})),{id:working,session:/** @type {string} */(session)}]);
  assert.equal((await resumeConversationTurns(db)).unread,0);
  assert.equal(db.asked.length,2);
  fake.settings.chat.release(/** @type {any} */(live()).live);
 } finally { forgetTurns(); await fake.close(); }
});
