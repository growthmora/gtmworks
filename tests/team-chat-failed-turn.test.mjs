import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { fakeHermes } from './fake-hermes.mjs';
import { readBotChat } from '../lib/engine/bot-chat.mjs';

// #3250: a Team chat Run the sender's page names that ended with no reply is tied to the message it delivered, by the
// delivery id the Run's record names and the stored message carries as `bot:<delivery_id>`; never to the chat's newest
// message, which in a shared chat can be another Member's, written after it.
// The reader imports its neighbours without `.ts`, as Next resolves them, and `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
const handle=new URL('lib/engine/handle.mjs',root).href;
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base?.href===handle&&/\/lib\/team-chat(-made)?\.ts$/.test(context.parentURL)) return {shortCircuit:true,url:`data:text/javascript,${encodeURIComponent(`export * from ${JSON.stringify(handle)}; export const agentEngine=async()=>globalThis.failedTurnTarget; export const seenAgents=async()=>[]; export const companyEngine=async()=>null;`)}`};
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {drawn,openTurn,runEndOf,teamChatPage,unansweredMessageId}=await import('../lib/team-chat.ts');
const {teamFiles}=await import('../lib/team-chat-files.ts');

const start=Date.UTC(2026,11,13,10,0,0)/1000;
let row=0;
const omarDelivery='a'.repeat(32);
const nourDelivery='b'.repeat(32);
const person=(name,text,delivery,seconds)=>({id:++row,role:'user',content:`Message from ${name}: ${text}`,platform_message_id:`bot:${delivery}`,timestamp:start+seconds});
const call=(id,seconds)=>({id:++row,role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name:'clarify',arguments:JSON.stringify({question:'Which plan?',choices:['Starter','Team']})}}],timestamp:start+seconds});
const result=(id,seconds)=>({id:++row,role:'tool',tool_call_id:id,tool_name:'clarify',content:JSON.stringify({responses:[{question:'Which plan?',choices_offered:['Starter','Team'],status:'answered',user_response:'Team'}],outcome:'submitted'}),timestamp:start+seconds});
const reply=(text,seconds)=>({id:++row,role:'assistant',content:text,finish_reason:'stop',timestamp:start+seconds});
const draw=session=>drawn({messages:session,context:session,from:0,newest:true,names:new Map(),agentName:'Mona',agents:new Map(),waits:new Map(),files:teamFiles('co-test')});
const failedOf=(session,delivery)=>{ const messages=draw(session); const id=unansweredMessageId(session,messages,delivery); return id===null?null:messages.find(message=>message.id===id)?.body??'?'; };

test('the failed Run is its own message, though another Member wrote after it',()=>{
 const session=[person('Omar','lost hello',omarDelivery,0),person('Nour','my hello',nourDelivery,5)];
 assert.equal(failedOf(session,omarDelivery),'lost hello');
});

test('the failed Run stays its own message once the Agent answered the other Member',()=>{
 const session=[person('Omar','lost hello',omarDelivery,0),person('Nour','my hello',nourDelivery,5),reply('Got it, Nour.',9)];
 assert.equal(failedOf(session,omarDelivery),'lost hello');
});

test('a settled question\'s card is no reply: the Run that failed after it is still its own message\'s',()=>{
 const session=[person('Omar','pick a plan',omarDelivery,0),call('q1',2),result('q1',20),person('Nour','my hello',nourDelivery,30)];
 assert.ok(draw(session).some(message=>message.kind==='asked'),'the card is drawn');
 assert.equal(failedOf(session,omarDelivery),'pick a plan');
});

test('a Routine\'s result begins another Turn: the Agent\'s answer to it is no reply to the failed message',()=>{
 const routine={id:++row,role:'user',content:'[Cronjob "Morning report" output — 2026-12-13 10:00] All good.',timestamp:start+10};
 const session=[person('Omar','lost hello',omarDelivery,0),routine,reply('Noted the report.',12),person('Nour','my hello',nourDelivery,30)];
 assert.ok(draw(session).some(message=>message.kind==='routine'),'the Routine is drawn');
 assert.equal(failedOf(session,omarDelivery),'lost hello');
});

test('a Run whose message the Agent answered is no failed turn',()=>{
 assert.equal(failedOf([person('Omar','hello',omarDelivery,0),reply('Your request was not processed.',3),person('Nour','my hello',nourDelivery,5)],omarDelivery),null);
});

// The row the pinned Engine closes a failed turn with: its own words, marked with the error.
const boundary=(seconds,meta={error:'HTTP 401: Incorrect API key provided',error_surface:{layer:'auth',code:'auth'}})=>({id:++row,role:'assistant',display_kind:'failed_turn',display_metadata:meta,finish_reason:'stop',
 content:'Your request was not processed. Send it again if you still want me to carry it out.',timestamp:start+seconds});

test('the Engine\'s line for a turn that failed or was cut short is never the Agent\'s words, and answers no message',async()=>{
 for(const meta of [undefined,null]) {
  const session=[person('Omar','lost hello',omarDelivery,0),boundary(3,meta)];
  assert.deepEqual(draw(session).map(message=>[message.author,message.kind,message.to,message.body]),[['person',undefined,undefined,'lost hello'],['engine','noReply','Mona','']]);
  assert.equal(failedOf(session,omarDelivery),'lost hello');
  const end=await endOf(session,{state:'failed',delivery:omarDelivery});
  assert.deepEqual([end.failed,end.runEnd,end.drawn,end.writing],['lost hello',{unstored:false,...(meta===undefined?{cause:'keyRefused'}:{})},['lost hello',''],false]);
  // Another Member's page names no Run: the chat is over, not writing.
  const now=session.map(message=>({...message,timestamp:Date.now()/1000}));
  assert.equal((await endOf(now)).writing,false);
 }
});

// A new tab knows no Run to ask: the Engine's own line still says why (#5856).
test('the line of a turn that failed keeps why, for a page that names no Run',()=>{
 const why=meta=>draw([person('Omar','lost hello',omarDelivery,0),boundary(3,meta)]).at(-1).why;
 const surface=(code,more)=>({error:'HTTP 4xx',error_surface:{layer:'provider',code,...more}});
 assert.deepEqual(why(surface('billing')),{cause:'noCredit'});
 assert.deepEqual(why(surface('rate_limit',{resets_at:start+3600})),{limited:true,resets:new Date((start+3600)*1000).toISOString()});
 assert.deepEqual(why(surface('server_error')),{});
});

// The Run's record holds the provider's words alone, which name no cause: the code on the Engine's line does.
test('a failed message says why, by the code the Engine marks its turn with, never another message\'s',()=>{
 const coded=(code,seconds)=>boundary(seconds,{error:'HTTP 4xx',error_surface:{layer:'provider',code}});
 for(const [code,cause] of [['auth','keyRefused'],['billing','noCredit'],['model_not_found','modelMissing'],['server_error',undefined],[undefined,undefined]]) {
  const session=[person('Omar','lost hello',omarDelivery,0),coded(code,3),person('Nour','my hello',nourDelivery,5),coded('billing',8)];
  assert.deepEqual(runEndOf({state:'failed',delivery:omarDelivery},session),{unstored:false,...(cause?{cause}:{})},String(code));
 }
 assert.deepEqual(runEndOf({state:'failed',delivery:omarDelivery},[person('Omar','lost hello',omarDelivery,0),person('Nour','my hello',nourDelivery,5),coded('auth',8)]),{unstored:false});
 // The line's code comes before the Run's own reading of the status: a spent budget answered 403 is no refused key.
 assert.deepEqual(runEndOf({state:'failed',delivery:omarDelivery,modelRefused:'key'},[person('Omar','lost hello',omarDelivery,0),coded('billing',3)]),{unstored:false,cause:'noCredit'});
});

test('a failed message that a rate limit ended says so, with the reset the Engine\'s line names',()=>{
 const limited=(surface)=>[person('Omar','lost hello',omarDelivery,0),boundary(3,{error:'HTTP 429',error_surface:{layer:'provider',...surface}})];
 const reset=Date.UTC(2026,11,30,12)/1000;
 for(const [surface,end] of [[{code:'rate_limit',resets_at:reset},{limited:true,resets:'2026-12-30T12:00:00.000Z'}],[{code:'rate_limit'},{limited:true}],[{code:'server_error',resets_at:reset},{}]]) {
  assert.deepEqual(runEndOf({state:'failed',delivery:omarDelivery},limited(surface)),{unstored:false,...end},JSON.stringify(surface));
 }
});

test('a turn that failed after its Steps keeps them, as one cut off',()=>{
 const session=[person('Omar','look it up',omarDelivery,0),...steps(1,2),boundary(3)];
 const last=draw(session).at(-1);
 assert.deepEqual([last.author,last.cut,last.body,last.steps.list.length],['agent',true,'',1]);
 assert.equal(failedOf(session,omarDelivery),'look it up');
});

test('a Run with no delivery, or one whose message the page does not hold, names no message',()=>{
 const session=[person('Nour','my hello',nourDelivery,5)];
 assert.equal(failedOf(session,omarDelivery),null);
 assert.equal(failedOf(session,undefined),null);
});

// #3548: another Agent's reply coming back into this chat is drawn under that Agent's name; it is no answer of this Agent's.
const reach=`ag-${'c'.repeat(32)}`;
const agentReply=(text,seconds)=>({id:++row,role:'user',display_kind:'process_complete',timestamp:start+seconds,
 content:`[IMPORTANT: Background process proc_000000000001 completed normally (exit code 0).\nCommand: python bot_mode_dm.py --run-delivery query-file /tmp/hermes-dm-0/dm-1.txt hermes -p ${reach}\nOutput:\n${JSON.stringify({reply:text,status:'settled'})}\n]`});
const drawWithReach=session=>drawn({messages:session,context:session,from:0,newest:true,names:new Map(),agentName:'Mona',agents:new Map([[reach,{id:'reach',name:'Reach'}]]),waits:new Map(),files:teamFiles('co-test')});

test('another Agent\'s reply is no answer: the Run that failed after it is still its own message\'s, and the turn is open',()=>{
 const session=[person('Omar','ask Reach',omarDelivery,0),agentReply('42 leads.',5)];
 const messages=drawWithReach(session);
 assert.equal(messages.at(-1)?.kind,'fromAgent');
 const id=unansweredMessageId(session,messages,omarDelivery);
 assert.equal(messages.find(message=>message.id===id)?.body,'ask Reach');
 // Drawn now, with Mona's own answer still to come: the chat is writing.
 const now=messages.map(message=>({...message,created_at:new Date().toISOString()}));
 assert.equal(openTurn(now),true);
 assert.equal(openTurn([...now,{id:99,author:'agent',author_name:'Mona',body:'Reach says 42.',created_at:new Date().toISOString()}]),false);
});

// #4397: a Run that failed before its model call never stored its message, so no stored message can be marked.
test('a Run that ended with no reply and whose message the session never stored says so, with its cause',()=>{
 const session=[person('Nour','my hello',nourDelivery,5)];
 assert.deepEqual(runEndOf({state:'failed',delivery:omarDelivery,modelRefused:'key'},session),{unstored:true,cause:'keyRefused'});
 assert.deepEqual(runEndOf({state:'failed',delivery:omarDelivery,noModel:true},session),{unstored:true,cause:'noModel'});
 assert.deepEqual(runEndOf({state:'failed',delivery:omarDelivery,modelRefused:'access',resetsAt:'2026-12-24T10:00:00.000Z'},session),{unstored:true,cause:'noAccess',resets:'2026-12-24T10:00:00.000Z'});
 for(const state of ['failed','stopped','lost']) assert.deepEqual(runEndOf({state},session),{unstored:true},state);
 assert.deepEqual(runEndOf({state:'failed',delivery:nourDelivery,modelRefused:'credit'},session),{unstored:false,cause:'noCredit'});
 assert.deepEqual(runEndOf({state:'completed',delivery:omarDelivery},session),{unstored:false});
});

test('a Run still open, paused or not read now, or none named, says nothing of its message',()=>{
 for(const state of ['running','paused','unreachable']) assert.equal(runEndOf({state},[]),null,state);
 assert.equal(runEndOf(null,[]),null);
});

// #5179: the page is the chat's newest 50 rows, tool calls included, so a long Turn pushes the message that began it off it.
/** What the chat's newest page says of the Run it names, read from the fake Engine by the real reader. `failed`: the words the
 * chat's pages draw under the id it names, as the browser marks it. `requests`: how many the newest page cost. */
async function endOf(session,held,stops=[]) {
 const fake=await fakeHermes();
 try {
  fake.settings.sessions.set('bot-1',{profile:'co-test',messages:session});
  const connection={address:fake.address,managementAddress:fake.managementAddress,profile:'co-test',key:fake.settings.key};
  const company='10000000-0000-4000-8000-000000000001', agent='30000000-0000-4000-8000-000000000001';
  globalThis.failedTurnTarget={state:'found',agent:{agent,name:'Mona',profile:'co-test'},engine:{profile:'co-test',files:{},runs:{read:async()=>held},
   botChat:{find:async()=>({state:'found',session:'bot-1'}),read:(id,page)=>readBotChat(connection,id,page)}}};
  const db={from:()=>({}),rpc:async name=>({data:name==='conversation_can_write'?true:name==='team_chat_stops_since'?stops:[],error:null})};
  const page=await teamChatPage(db,{company,agent,make:false,run:'run-1'});
  assert.equal(page.state,'found');
  const requests=fake.settings.managementRequests.length; const thread=[...page.record.messages];
  for(let last=page;page.failedMessage!==null&&last.more;) { last=await teamChatPage(db,{company,agent,make:false,offset:last.nextOffset}); assert.equal(last.state,'found'); thread.push(...last.record.messages); }
  const failed=page.failedMessage===null?null:thread.find(message=>message.id===page.failedMessage)?.body??'?';
  return {failed,runEnd:page.runEnd,drawn:page.record.messages.map(message=>message.body),writing:page.writing,requests};
 } finally { await fake.close(); }
}
const steps=(count,seconds)=>Array.from({length:count},(_,n)=>{ const id=`step-${seconds}-${n}`; return [
 {id:++row,role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name:'web_search',arguments:'{"query":"q"}'}}],timestamp:start+seconds},
 {id:++row,role:'tool',tool_call_id:id,tool_name:'web_search',content:'{"success":true}',timestamp:start+seconds}]; }).flat();

test('a Run that ended without a reply after more rows than a page holds still names its message, which the session stored',async()=>{
 for(const state of ['failed','stopped','lost']) {
  const {failed,runEnd,drawn}=await endOf([person('Nour','my hello',nourDelivery,0),reply('Hello.',5),person('Omar','the long job',omarDelivery,10),...steps(40,20)],{state,delivery:omarDelivery});
  assert.deepEqual({failed,runEnd},{failed:'the long job',runEnd:{unstored:false}},state);
  assert.deepEqual(drawn,[],'the page stays the newest rows');
 }
});

test('its message is found past another Member\'s long Turn, and one the Agent answered before the page is no failed turn',async()=>{
 const asked=person('Omar','lost hello',omarDelivery,0);
 const after=[person('Nour','my hello',nourDelivery,30),...steps(40,40),reply('Got it, Nour.',50)];
 const lost=await endOf([asked,...steps(3,10),...after],{state:'failed',delivery:omarDelivery,modelRefused:'credit'});
 assert.deepEqual([lost.failed,lost.runEnd],['lost hello',{unstored:false,cause:'noCredit'}]);
 const answered=await endOf([asked,reply('Your request was not processed.',12),...after],{state:'failed',delivery:omarDelivery});
 assert.deepEqual([answered.failed,answered.runEnd],[null,{unstored:false}]);
});

test('a message found nowhere stays unstored, looked for over a bounded number of pages, and only for a Run that ended so',async()=>{
 const long=[person('Nour','my hello',nourDelivery,0),...steps(600,10),person('Nour','and this',nourDelivery,20),...steps(30,30),reply('Done.',40)];
 const gone=await endOf(long,{state:'failed',delivery:omarDelivery});
 assert.deepEqual([gone.failed,gone.runEnd],[null,{unstored:true}]);
 assert.ok(gone.requests<=11,`${gone.requests} requests`);
 for(const state of ['running','completed']) assert.ok((await endOf(long,{state,delivery:omarDelivery})).requests<=3,state);
});

// A Turn a person stopped while a step ran: the Engine's call, its blocked result, and the empty row it marks and hides.
const stoppedRow=seconds=>({id:++row,role:'assistant',content:'',display_kind:'hidden',display_metadata:{interrupted:true},timestamp:start+seconds});
test('a message whose Turn a person stopped is not said to be unanswered: the line naming who stopped it says how it ended',async()=>{
 const session=[person('Omar','look it up',omarDelivery,0),...steps(1,2),stoppedRow(3)];
 const held={state:'stopped',delivery:omarDelivery};
 const at=new Date((start+3)*1000).toISOString();
 assert.equal((await endOf(session,held,[{stopped_at:at,name:'Mona'}])).failed,null);
 // A stop no name was kept for draws no words beside the Steps, so the line under the message is all that says it ended.
 assert.equal((await endOf(session,held)).failed,'look it up');
});
