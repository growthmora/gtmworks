import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// #3250: a Team chat Run the sender's page names that ended with no reply is tied to the message it delivered, by the
// delivery id the Run's record names and the stored message carries as `bot:<delivery_id>`; never to the chat's newest
// message, which in a shared chat can be another Member's, written after it.
// The reader imports its neighbours without `.ts`, as Next resolves them, and `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {drawn,openTurn,runEndOf,unansweredMessageId}=await import('../lib/team-chat.ts');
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

test('a Run whose message the Agent answered, by its reply or the Engine\'s closing line, is no failed turn',()=>{
 assert.equal(failedOf([person('Omar','hello',omarDelivery,0),reply('Your request was not processed.',3),person('Nour','my hello',nourDelivery,5)],omarDelivery),null);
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
