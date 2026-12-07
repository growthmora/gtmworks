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

// The server's own database as the sweep reads it: every Company, and the Conversations on
// the sessions the Engine names, each with its Agent's profile.
const database=(/** @type {{id:string,hermes_session_id:string}[]} */ conversations,/** @type {string|string[]} */ company=rs)=>{
 const asked=/** @type {string[][]} */([]);
 const companies=[company].flat().map(id=>({id})).sort((a,b)=>a.id.localeCompare(b.id));
 const chain=(/** @type {string} */ table)=>{
  const filters=/** @type {Record<string,unknown>} */({});
  let range=/** @type {[number,number]} */([0,companies.length]);
  const query={
   select:()=>query,
   order:()=>query,
   range:(/** @type {number} */ from,/** @type {number} */ to)=>{ range=[from,to]; return query; },
   eq:(/** @type {string} */ column,/** @type {unknown} */ value)=>{ filters[column]=value; return query; },
   in:(/** @type {string} */ column,/** @type {string[]} */ values)=>{ asked.push(values); filters[column]=values; return query; },
   then:(/** @type {(value:unknown)=>unknown} */ resolve)=>resolve(table==='companies'
    ?{data:companies.slice(range[0],range[1]+1),error:null}
    :{data:conversations.filter(row=>/** @type {string[]} */(filters.hermes_session_id).includes(row.hermes_session_id)).map(row=>({...row,agent_id:agent,hermes_agents:{profile}})),error:null}),
  };
  return query;
 };
 return {asked,from:chain};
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
  const db=database([{id:working,hermes_session_id:/** @type {string} */(a.session)},{id:idle,hermes_session_id:/** @type {string} */(b.session)}]);
  assert.deepEqual(await resumeConversationTurns(db),{resumed:1,unread:0});
  // Only the session the Engine runs a Turn on was looked up.
  assert.deepEqual(db.asked,[[a.session]]);
  assert.ok(openTurn(working));
  // Its Agent's face shows it working again (#1485).
  assert.deepEqual(openTurnsOf(rs).map(({conversation,agent})=>({conversation,agent})),[{conversation:working,agent}]);
  assert.equal(openTurn(idle),null);
  fake.settings.chat.release(/** @type {any} */(live()).live);
  await until(()=>turnEvents(working,0).some(event=>event.kind==='end'),'the Turn to end');
  assert.deepEqual(turnEvents(working,0).map(event=>event.kind==='delta'?event.text:event.kind),['turn','after ','the ','start','end']);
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
