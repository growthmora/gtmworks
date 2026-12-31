import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { companyAsked, provesScreen } from './screen-asked.mjs';

// #5785: what an Agent's Team chat is drawn from is one read, which its page calls and GET /api/screens/team-chat answers.
const {GET}=await import('../app/api/screens/team-chat/route.ts');
const {teamChatScreen}=await import('../app/c/[slug]/team/[agent]/screen-read.ts');
const {landedRead}=await import('../lib/screen-read.ts');

const place=await companyAsked(); const {company,agent,profile,people,rows,functions,down,engine}=place;
after(()=>engine.close());
const roles=['owner','manager','contributor','viewer'], query=`&agent=${agent}`, address=`?slug=saltmarsh${query}`;
const at=Date.UTC(2026,0,2,10,0,0)/1000, delivery='a'.repeat(32), chat='bot-chat-1';
/** The Agent's Bot Chat, holding a message of each kind the page draws in a way of its own. */
function chatHeld() {
 engine.settings.botChats.set(profile,{id:chat,title:'Bot Chat'});
 engine.settings.sessions.set(chat,{profile,messages:[
  {role:'user',content:'Message from Nour Adel: Plan the spring launch',platform_message_id:`bot:${delivery}`},
  {role:'assistant',content:'',tool_calls:[{id:'t1',type:'function',function:{name:'terminal',arguments:'{"command":"ls"}'}}]},
  {role:'tool',tool_call_id:'t1',tool_name:'terminal',content:'{"output":"notes.md"}'},
  {role:'assistant',content:'**Done.** The plan is ready.',finish_reason:'stop'},
  {role:'user',content:'[Cronjob "Morning check" output — sent to this chat]\nAll is well.'},
  {role:'user',content:'Something the Engine says'},
 ].map((row,index)=>({id:index+1,timestamp:at+index,...row}))});
}
chatHeld();
rows.company_log.push({id:1,company_id:company,created_at:new Date().toISOString(),actor_kind:'agent',actor_id:null,actor_name:'Mira',subject:'agent',card_id:null,person_id:null,agent_id:agent,action:'agent_created',details:{},body:null,source:null,source_id:null,via:null});
functions.agent_face_states=()=>[{agent,state:'waiting',working:false,waiting:true,failed_at:null,failed_conversation:null,last_work_at:null,created_at:null,woken_at:null}];
functions.conversation_can_write=(_given,person)=>rows.members.some(row=>row.company_id===company&&row.person_id===person&&row.role!=='viewer');
functions.company_engine_target=()=>[{profile,profiles:[profile]}];
const whole=async()=>landedRead(await teamChatScreen({slug:'saltmarsh',agent}));
provesScreen(place,{screen:'team-chat',GET,query,back:`/c/saltmarsh/team/${agent}`,reads:[whole]});
const ask=(/** @type {string|null} */ who,asked=address)=>place.ask(GET,who,asked);

test('each Role is answered the chat and the Agent\'s details, with a composer and the shelf for whoever may use them',async()=>{
 for(const role of roles) {
  const {status,cache,body:{kind,person,data}}=await ask(role);
  assert.deepEqual([status,cache,kind,person,data.company,data.role],[200,'no-store','screen',people[role],{id:company,name:'Saltmarsh'},role],role);
  assert.deepEqual([data.name,data.agent.name,data.agent.main,data.agent.made,data.isNew,data.chat.agent],['Mira','Mira',true,null,false,{id:agent,name:'Mira'}],role);
  assert.deepEqual(data.chat.record.messages.map((/** @type {any} */ message)=>[message.author,message.kind??null,message.body]),
   [['person',null,'Plan the spring launch'],['agent',null,'**Done.** The plan is ready.'],['agent','routine','All is well.'],['engine','plain','Something the Engine says']],role);
  assert.deepEqual([data.chat.writer,data.chat.more],[role!=='viewer',false],role);
  assert.deepEqual(data.resumes,{goal:role!=='viewer',loop:role==='owner'||role==='manager'},role);
  assert.deepEqual([data.details.status,data.details.run,data.details.unread,data.details.log.count,data.details.log.entries.length],['waiting',null,false,1,1],role);
 }
});

test('an Agent made at the reader\'s request is new for them alone, until they open it',async()=>{
 const own=rows.hermes_agents[0], was={...own};
 Object.assign(own,{is_default:false,requested_by:people.owner,created_at:'2026-01-02T10:00:00.000Z',requester:{name:'Nour Adel'}});
 try {
  const [asker,other]=[(await ask('owner')).body.data,(await ask('manager')).body.data];
  assert.deepEqual([asker.isNew,asker.agent.made],[true,{at:'2026-01-02T10:00:00.000Z',by:'Nour Adel',mine:true}]);
  assert.deepEqual([other.isNew,other.agent.made.mine],[false,false]);
 } finally { Object.assign(own,was); }
});

test('an address that names no Agent the reader sees is "not found"',async()=>{
 for(const [who,asked] of [['owner','?slug=saltmarsh'],['owner','?slug=saltmarsh&agent=mira'],['owner',`?slug=saltmarsh&agent=${randomUUID()}`],['viewer',`${address}&agent=${agent}`]])
  assert.deepEqual(await ask(who,asked),{status:200,cache:'no-store',body:{kind:'missing'}},`${who} ${asked}`);
});

test('a chat that could not be read is the screen\'s own to say, beside the Agent\'s details',async t=>{
 t.mock.method(console,'error',()=>{});
 down.add('company_app_agents');
 try {
  const {status,body:{kind,data}}=await ask('owner');
  assert.deepEqual([status,kind,data.chat,data.name,data.agent.name,data.details.status],[200,'screen',null,'Mira','Mira','waiting']);
 } finally { down.delete('company_app_agents'); }
 // Its log alone unread is told as that, beside the chat, as the page draws the chat all the same.
 down.add('company_log');
 try {
  const {status,body:{data}}=await ask('owner');
  assert.deepEqual([status,data.chat.agent.name,data.details.unread,data.details.log],[200,'Mira',true,{entries:[],count:0}]);
 } finally { down.delete('company_log'); }
 // The Agent's own row alone unread leaves the chat with no details beside it.
 down.add('hermes_agents');
 try {
  const {data}=(await ask('owner')).body;
  assert.deepEqual([data.chat.agent.name,data.name,data.agent,data.isNew,data.details],['Mira','Mira',null,false,null]);
 } finally { down.delete('hermes_agents'); }
});

test('the page has the chat while its Agent\'s details are still on their way',async()=>{
 /** @type {() => void} */ let answer=()=>{}; const held=new Promise(resolve=>{ answer=()=>resolve(undefined); });
 await place.as('owner',async()=>{
  const {client}=/** @type {any} */(globalThis).__screen;
  /** @type {any} */(globalThis).__screen={client:()=>{ const db=client(), from=db.from; return {...db,from:(/** @type {string} */ table)=>{ const query=from(table); if(table!=='company_log') return query; const then=query.then; query.then=(/** @type {any} */ done)=>held.then(()=>then(done)); return query; }}; }};
  const read=await teamChatScreen({slug:'saltmarsh',agent});
  assert.ok(read.kind==='screen'&&read.data.chat);
  let come=false; void read.parts.details?.then(()=>{ come=true; });
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.equal(come,false);
  answer(); assert.equal((await read.parts.details)?.log.count,1);
 });
});

test('every kind of message, card and Step a chat draws is one JSON carries unchanged',async()=>{
 const call=(/** @type {string} */ id,/** @type {string} */ name,/** @type {object} */ args,/** @type {string} */ result)=>[
  {role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name,arguments:JSON.stringify(args)}}]},{role:'tool',tool_call_id:id,tool_name:name,content:result}];
 const said=(/** @type {string} */ content,more={})=>({role:'assistant',content,finish_reason:'stop',...more}), asks=(/** @type {string} */ words)=>({role:'user',content:`Message from Sam Reed: ${words}`,platform_message_id:`bot:${'b'.repeat(32)}`});
 engine.settings.sessions.get(chat).messages=[
  asks('Which budget?'),...call('q1','clarify',{question:'Which quarter?',choices:['Q1','Q2']},'{"question":"Which quarter?","user_response":"Q1"}'),
  ...call('q2','clarify',{question:'And who?'},'{"error":"timed out"}'),
  ...call('p1','terminal',{command:'rm -r old'},'{"output":"","exit_code":0,"approval":"Command required approval (recursive delete) and was approved by the user."}'),
  ...call('p2','terminal',{command:'rm -r all'},'{"output":"","exit_code":-1,"error":"BLOCKED: Command required approval (recursive delete) and was denied by the user.","status":"blocked"}'),
  ...call('w1','write_file',{path:'plan.md',content:'one'},'{"bytes_written":3,"files_modified":["plan.md"]}'),...call('r1','read_file',{path:'gone.md'},'{"error":"not found"}'),
  said('Here it is: MEDIA:/work/plan.md',{reasoning:'Think first.'}),
  {role:'user',content:'[kanban] Task t_1 completed.\nTitle: Write the brief\nAssignee: @someone\nBoard: default\n\nGo on.'},
  ...call('m1','message_agent',{target:'nobody',message:'Hello?'},'{"status":"queued"}'),{role:'user',content:'[IMPORTANT: Background process proc_1 completed (exit code 0).\nOutput: x]'},
  {role:'user',content:'Message from 🤖 basil: Ready.'},said('[SILENT]'),
  {role:'user',content:'⚠️ Cron \'Morning check\' failed: no answer'},{role:'user',content:'[Cronjob "Morning check" output — sent to this chat]\n⚠️ Cron \'Morning check\' failed: no answer'},
  asks('@file:`attachments/a.png`'),said('',{display_kind:'failed_turn'}),
 ].map((row,index)=>({id:index+1,timestamp:at+index,...row}));
 try {
  for(const who of ['owner','viewer']) {
   const read=await place.as(who,whole);
   assert.ok(read.kind==='screen'&&read.data.chat);
   assert.deepEqual(read.data.chat.record.messages.map(message=>message.kind??message.author),
    ['person','asked','asked','asked','agent','notice','profileTo','plain','plain','plain','routineFailed','person','noReply'],who);
   assert.deepStrictEqual(JSON.parse(JSON.stringify(read)),read,who);
  }
 } finally { chatHeld(); }
});
