import { test } from 'node:test';
import assert from 'node:assert/strict';
import { engineServing } from './engine-records.mjs';
import { wakeAgentReplies } from '../lib/agent-replies.mjs';
import { agentTurn, openBotChat, sendBotChat } from '../lib/engine/bot-chat.mjs';

// #1031 (spec #1017): an Agent messages another from its team chat with the Engine's own message_agent, and the reply
// comes back into its Bot Chat; the pinned Engine wakes nobody then (docs/engine-probes/bot-mode.md, question 6). The
// worker's check starts one Run in the asking Agent's chat when a reply is its newest message, and never a second for
// the same reply.
const rs='10000000-0000-0000-0000-000000000001';
const [alpha,beta]=[`ag-${'a'.repeat(32)}`,`ag-${'b'.repeat(32)}`];
const agents=[{company_id:rs,profile:alpha},{company_id:rs,profile:beta}];
// The worker's database: the Agents' rows, read a page at a time.
const database={from:(/** @type {string} */ table)=>({select:()=>({order:()=>({range:async(/** @type {number} */ from,/** @type {number} */ to)=>
 table==='hermes_agents'?{data:agents.slice(from,to+1),error:null}:{data:null,error:{message:`unexpected ${table}`}}})})})};
const until=async(/** @type {()=>boolean} */ done)=>{ for(let tries=0;tries<200&&!done();tries++) await new Promise(resolve=>setTimeout(resolve,10)); assert.ok(done()); };

test('the reply to an Agent\'s message starts one Run in its team chat, and no second one for the same reply',async()=>{
 const fake=await engineServing(rs);
 try {
  for(const profile of [alpha,beta]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.messageAsks=input=>input.includes('Ask Beta')?{target:beta,message:'How many leads came in?'}:null;
  fake.settings.messageAgentReply=()=>'42 leads.';
  const connection={address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile:alpha};
  const opened=await openBotChat(connection,{name:'Alpha'});
  assert.equal(opened.state,'found');
  const chat=/** @type {string} */(opened.session);
  const seen=new Map();
  // Nothing has come back yet: the check starts nothing.
  assert.deepEqual(await wakeAgentReplies(database,{seen}),{woken:0});
  await sendBotChat(connection,{session:chat,input:'Message from Mona: Ask Beta for the leads.',idempotencyKey:'send-1'});
  const notice=()=>fake.settings.sessions.get(chat)?.messages.some(message=>message.display_kind==='process_complete');
  await until(()=>!!notice());
  const before=fake.settings.runs.length;
  assert.deepEqual(await wakeAgentReplies(database,{seen}),{woken:1});
  const woken=fake.settings.runs.slice(before);
  assert.equal(woken.length,1);
  assert.equal(woken[0].profile,alpha);
  assert.equal(woken[0].sessionId,chat,'the Run is in the asking Agent\'s own team chat');
  // The same reply, asked again before the Run has started: no second Run.
  assert.deepEqual(await wakeAgentReplies(database,{seen}),{woken:0});
  // An Agent whose store was not written since is not read again: the pass is told so, and gets no list.
  await until(()=>!!woken[0].liveDone);
  await wakeAgentReplies(database,{seen});
  const listed=[...seen].filter(([key])=>key.startsWith('list ')).length;
  assert.equal(listed,2,'both Agents\' lists are settled');
  const from=fake.settings.managementRequests.length;
  assert.deepEqual(await wakeAgentReplies(database,{seen}),{woken:0});
  const asked=()=>fake.settings.managementRequests.slice(from).map(request=>String(request.path).split('?')[0].split('/').at(-1));
  assert.deepEqual(asked(),['session-marks'],'one ask for both Agents (#4510)');
  // A plugin that cannot tell of many: one ask an Agent, each naming what it saw last, as before.
  fake.settings.marksGone=true;
  assert.deepEqual(await wakeAgentReplies(database,{seen}),{woken:0});
  assert.deepEqual(asked().slice(1),['session-marks','session-list','session-list']);
  fake.settings.marksGone=false;
  // And asked again after it ran: none.
  assert.deepEqual(await wakeAgentReplies(database,{seen:new Map()}),{woken:0},'a worker started afresh finds the reply answered');
  assert.equal(fake.settings.runs.length,before+1);
  // Beta's own chat holds the message and its reply, and nothing woke Beta again: its newest message is its reply.
  assert.equal(fake.settings.sessions.get(fake.settings.botChats.get(beta).id).messages.at(-1).role,'assistant');
 } finally { await fake.close(); }
});

test('a worker started afresh with a reply still unanswered starts its one Run, and a replay of it starts none',async()=>{
 const fake=await engineServing(rs);
 try {
  for(const profile of [alpha,beta]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.messageAsks=input=>input.includes('ask')?{target:'hermes',message:'Ping.'}:null;
  fake.settings.liveHold=false;
  const connection={address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile:alpha};
  const chat=/** @type {string} */((await openBotChat(connection,{name:'Alpha'})).session);
  await sendBotChat(connection,{session:chat,input:'Message from Mona: ask the root.',idempotencyKey:'send-2'});
  await until(()=>!!fake.settings.sessions.get(chat)?.messages.some(message=>message.display_kind==='process_complete'));
  const before=fake.settings.runs.length;
  // Two workers' passes at once, each with its own memory: the Engine's idempotency replays the one Run.
  const [one,two]=await Promise.all([wakeAgentReplies(database,{seen:new Map()}),wakeAgentReplies(database,{seen:new Map()})]);
  assert.equal(one.woken+two.woken>=1,true);
  assert.equal(fake.settings.runs.length,before+1);
 } finally { await fake.close(); }
});

test('a reply that landed before the asking turn stored its last words, a page of calls back, still starts its one Run',async()=>{
 const fake=await engineServing(rs);
 try {
  for(const profile of [alpha,beta]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.messageAsks=input=>input.includes('Ask Beta')?{target:beta,message:'Leads?'}:null;
  const connection={address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile:alpha};
  const chat=/** @type {string} */((await openBotChat(connection,{name:'Alpha'})).session);
  await sendBotChat(connection,{session:chat,input:'Message from Mona: Ask Beta.',idempotencyKey:'send-3'});
  const messages=()=>fake.settings.sessions.get(chat)?.messages??[];
  await until(()=>messages().some(message=>message.display_kind==='process_complete'));
  // The asking turn's reply stored after the notice, as a slow turn would: that turn began before the reply came back.
  const at=messages().findIndex(message=>message.display_kind==='process_complete');
  const [notice]=messages().splice(at,1); const last=messages().pop();
  // Its calls and their results after the reply fill more than a page, so the check reads back to its latest user turn.
  const at2=Date.now()/1000;
  for(let n=0;n<60;n++) messages().push({role:'tool',tool_call_id:`call_${n}`,tool_name:'terminal',content:'{}',timestamp:at2});
  messages().splice(at,0,notice); messages().push(last);
  const before=fake.settings.runs.length;
  assert.deepEqual(await wakeAgentReplies(database,{seen:new Map()}),{woken:1});
  assert.equal(fake.settings.runs.length,before+1);
 } finally { await fake.close(); }
});

test('a reply too long for the Engine\'s notice still starts one Run, and the chat reads it back from the Agent\'s log (#3548)',async()=>{
 const fake=await engineServing(rs);
 try {
  for(const profile of [alpha,beta]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.messageAsks=input=>input.includes('Ask Beta')?{target:beta,message:'The week\'s leads, by source?'}:null;
  const long='الليدز اللي دخلت الأسبوع ده: ٤٢، والمصادر اتراجعت.\n'.repeat(30).trim();
  fake.settings.messageAgentReply=()=>long;
  fake.settings.messageAgentLogs=true;
  const connection={address:fake.address,managementAddress:fake.managementAddress,key:fake.settings.key,profile:alpha};
  const chat=/** @type {string} */((await openBotChat(connection,{name:'Alpha'})).session);
  await sendBotChat(connection,{session:chat,input:'Message from Mona: Ask Beta for the leads.',idempotencyKey:'send-long'});
  const messages=()=>fake.settings.sessions.get(chat)?.messages??[];
  await until(()=>messages().some(message=>message.display_kind==='process_complete'));
  const notice=messages().find(message=>message.display_kind==='process_complete');
  assert.match(notice.content,/showing last 0 chars\]\n\]\n\n\[INTERNAL NOTIFICATION/u,'the Engine kept none of the reply in its notice');
  assert.deepEqual(agentTurn(notice,messages()),[{kind:'unread',profile:beta}],'before the Agent read its log, the reply is neither shown nor called undelivered');
  const before=fake.settings.runs.length;
  assert.deepEqual(await wakeAgentReplies(database,{seen:new Map()}),{woken:1});
  await until(()=>!!fake.settings.runs[before]?.liveDone);
  assert.deepEqual(agentTurn(notice,messages()),[{kind:'answered',profile:beta,body:long}]);
  assert.deepEqual(await wakeAgentReplies(database,{seen:new Map()}),{woken:0},'the log read in the woken turn wakes nothing more');
  assert.equal(fake.settings.runs.length,before+1);
 } finally { await fake.close(); }
});

test('an Engine that does not answer wakes nothing and fails no pass',async()=>{
 const fake=await engineServing(rs);
 await fake.close();
 assert.deepEqual(await wakeAgentReplies(database,{seen:new Map()}),{woken:0});
});
