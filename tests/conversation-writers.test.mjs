import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

// #4482: who wrote each message of a Conversation two Members write in, and a reaction on a reply, once the Engine has
// written the session's rows again in the middle of a Turn (#4477). The page's own read and the reaction's own act run on
// the wire fake; the database's rows are the test's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
const handle=new URL('lib/engine/handle.mjs',root).href;
const handed=`data:text/javascript,${encodeURIComponent(`export * from ${JSON.stringify(handle)}; export const agentEngine=(...args)=>globalThis.writersEngine(...args);`)}`;
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 if(specifier==='./engine/handle.mjs'&&/\/lib\/conversation-(messages|react)\.ts$/.test(context.parentURL??'')) return {url:handed,shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {conversationMessagesPage}=await import('../lib/conversation-messages.ts');
const {reactToReply}=await import('../lib/conversation-react.ts');
const {conversationWriterAt,recordConversationWriter}=await import('../lib/conversation-writers.mjs');
const helpers=await import('./conversation-turns-helpers.mjs');
const {onTheFakeEngine,PROFILE,until,liveOf,writerRecords}=helpers;
const {openTurns,reactTurn,sendTurn,turnEvents}=await import('../lib/engine/turns.mjs');
const {findSessionMessage,readRowsNow,readSessionMessages}=await import('../lib/engine/sessions.mjs');
onTheFakeEngine();

const company=randomUUID(), owner=randomUUID(), administrator=randomUUID();
const names={[owner]:'The owner',[administrator]:'An Administrator'};
// The Conversation, its writers and the people, as the database's tables answer a read.
function made(conversation,session,writers) {
 const {connection}=helpers;
 globalThis.writersEngine=async()=>({state:'found',agent:{profile:PROFILE},engine:{profile:PROFILE,
  sessions:{messages:(stored,page)=>readSessionMessages(connection,stored,page),record:async()=>({state:'missing'}),
   find:(stored,matches,named)=>findSessionMessage(connection,stored,matches,named),rowsNow:(stored,rows)=>readRowsNow(connection,stored,rows)},
  files:{socketUploads:async()=>({state:'unreachable'}),sandbox:async()=>({state:'running'})},
  turns:{open:open=>openTurns(connection,open),react:reactTurn}}});
 const found={id:conversation,company_id:company,agent_id:randomUUID(),agent_name:'Lead',hermes_session_id:session,person_id:owner};
 const tables={conversations:()=>[found],people:()=>Object.entries(names).map(([id,name])=>({id,name,photo:null})),
  conversation_writers:()=>writers.records.map(each=>({...each,company_id:company}))};
 const db={rpc:async()=>({data:true,error:null}),from:table=>{
  let rows=tables[table]?.()??[];
  const chain={select:()=>chain,order:()=>chain,limit:()=>chain,not:()=>chain,is:()=>chain,
   eq:(key,value)=>{ rows=rows.filter(row=>row[key]===value); return chain; },in:(key,values)=>{ rows=rows.filter(row=>values.includes(row[key])); return chain; },
   maybeSingle:async()=>rows.length>1?{data:null,error:{code:'PGRST116'}}:{data:rows[0]??null,error:null},
   // Cut as the API cuts a read (supabase/config.toml max_rows).
   then:(resolve,reject)=>Promise.resolve({data:rows.slice(0,1000),error:null}).then(resolve,reject)};
  return chain;
 }};
 return {found,db:/** @type {any} */(db)};
}
const endOf=(conversation,turn)=>until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===turn),'the Turn to end');

test('two Members\' messages each name their own writer after the Engine wrote the session\'s rows again, and a reaction on a moved reply is kept',async()=>{
 const conversation=randomUUID(); const writers=writerRecords(); const {fake}=helpers;
 const {session}=await openTurns(helpers.connection,{conversation,session:null});
 const {found,db}=made(conversation,session,writers);
 // Sent as lib/conversation-start.mjs sends it: the row the answer names recorded at once, the uid once the holder knows it.
 const send=async(person,text)=>{
  const sendKey=randomUUID(); const record=(row,uid)=>recordConversationWriter(writers.service,{company,conversation,sendKey,person,row,uid});
  const sent=await sendTurn({conversation,text,key:sendKey,onRow:record}); await record(sent.row); return sent;
 };
 const stored=()=>fake.settings.sessions.get(session).messages;
 const shown=async()=>{
  const page=await conversationMessagesPage(db,company,found,{offset:0,limit:50}); assert.equal(page.state,'found');
  return page.messages.filter(message=>message.author==='person').map(message=>[message.body.split('\n')[0],message.author_name]);
 };
 await endOf(conversation,(await send(owner,'one\nREPLY first')).turn);
 await endOf(conversation,(await send(administrator,'two\nREPLY second')).turn);
 const running=await send(administrator,'three\nDELAY 1\nREPLY third');
 await until(()=>fake.settings.chat.held.has(liveOf(session).live),'the Turn to be held');
 await until(()=>writers.records.length===3&&writers.records.every(record=>record.message_uid),'each record to be told its message\'s uid');
 const each=[['one','The owner'],['two','An Administrator'],['three','An Administrator']];
 assert.deepEqual(await shown(),each);
 const reply=stored().find(row=>row.role==='assistant'&&row.content==='first').id;
 const drawn=stored().filter(row=>row.role==='user').map(row=>row.id);
 fake.settings.chat.rewriteRows(session);
 const moved=stored().filter(row=>row.role==='user');
 assert.equal(moved.some(row=>drawn.includes(row.id)),false,'every message is on another row');
 assert.deepEqual(await shown(),each);
 // The main Agent's acts are logged under the writer of the Turn's message, found the same way.
 assert.equal(await conversationWriterAt(db,{company,conversation,row:moved[2].id,uid:moved[2].message_uid,fallback:owner}),administrator);
 assert.equal(await conversationWriterAt(db,{company,conversation,row:moved[2].id,fallback:owner}),owner,'by its new row alone nobody is found');
 fake.settings.chat.release(liveOf(session).live);
 await endOf(conversation,running.turn);
 // A reaction on the reply, named by the row the page drew it on, is written on the row that holds it now.
 assert.deepEqual(await reactToReply(db,{company,conversation,row:reply,reaction:'love',person:owner}),{mine:'love',agent:null});
 assert.deepEqual(stored().find(row=>row.role==='assistant'&&row.content==='first').display_metadata.reactions.map(({emoji,author})=>[emoji,author]),[['❤️','user']]);
});

test('a record with no uid is found by its row, and one that names another message\'s uid is not',async()=>{
 const conversation=randomUUID(); const writers=writerRecords(); const {db}=made(conversation,'s',writers);
 const record=(person,row,uid)=>recordConversationWriter(writers.service,{company,conversation,sendKey:randomUUID(),person,row,uid});
 await record(administrator,11); await record(administrator,12,'u12');
 const at=(row,uid)=>conversationWriterAt(db,{company,conversation,row,uid,fallback:owner});
 assert.equal(await at(11,'u11'),administrator);
 assert.equal(await at(12),administrator,'a message whose uid is not known');
 assert.equal(await at(12,'another'),owner);
 assert.equal(await at(null),owner);
});

test('in a Conversation of more than 1,000 people\'s messages, the newest and the oldest each name their own writer (#4542)',async()=>{
 const conversation=randomUUID(); const writers=writerRecords(); const {fake}=helpers;
 const {session}=await openTurns(helpers.connection,{conversation,session:null});
 const {found,db}=made(conversation,session,writers);
 await endOf(conversation,(await sendTurn({conversation,text:'first\nREPLY ok'})).turn);
 const {messages}=fake.settings.sessions.get(session);
 const [like]=messages.splice(0);
 for(let n=1;n<=1100;n++) messages.push({...like,id:n,row_id:n,message_uid:`u${n}`,content:`message ${n}`});
 // Every other message is the Administrator's. The records come in no stated order, the oldest messages' last here, and
 // some know no uid.
 const writerOf=n=>n%2?administrator:owner;
 for(let n=1100;n>=1;n--) writers.records.push({conversation_id:conversation,send_key:randomUUID(),person_id:writerOf(n),message_row:n,message_uid:n%3?`u${n}`:null});
 const shown=async offset=>{
  const page=await conversationMessagesPage(db,company,found,{offset,limit:50}); assert.equal(page.state,'found');
  return page.messages.filter(message=>message.author==='person').map(message=>[message.row,message.author_name]);
 };
 const page=from=>Array.from({length:50},(_,at)=>[from+at,names[writerOf(from+at)]]);
 assert.deepEqual(await shown(0),page(1051));
 assert.deepEqual(await shown(1050),page(1));
});
