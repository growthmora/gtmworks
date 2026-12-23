import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// #3332: the Engine's row of a background delegation's result (display_kind `async_delegation_complete`) is its own
// instructions and the sub-agents' raw results, never a turn: the Team chat keeps it out of the thread, as the private
// Conversation does (#1488), on every page, while the Agent's replies around it stay once each.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {drawn,delegationOpen}=await import('../lib/team-chat.ts');
const {teamFiles}=await import('../lib/team-chat-files.ts');

const start=Date.UTC(2026,11,13,10,0,0)/1000;
const payload='[ASYNC DELEGATION BATCH COMPLETE — deleg_demo]\ninternal-only';
const person={id:1,role:'user',content:'Message from Omar: research our rivals',platform_message_id:`bot:${'a'.repeat(32)}`,timestamp:start};
const ack={id:2,role:'assistant',content:'On it, I handed this to two helpers.',finish_reason:'stop',timestamp:start+5};
const back={id:3,role:'user',display_kind:'async_delegation_complete',display_metadata:{delegation_id:'deleg_demo'},content:payload,timestamp:start+60};
const answer={id:4,role:'assistant',content:'Here is what they found.',finish_reason:'stop',timestamp:start+70};
const draw=(messages,context=messages,from=0,newest=true)=>drawn({messages,context,from,newest,names:new Map(),agentName:'Mona',agents:new Map(),waits:new Map(),files:teamFiles('co-test')});
const shows=thread=>thread.some(message=>/ASYNC DELEGATION|internal-only/.test(message.body));

test('the delegation\'s result row is not drawn; the acknowledgement and the answer stay once each',()=>{
 const session=[person,ack,back,answer];
 const thread=draw(session);
 assert.equal(shows(thread),false);
 assert.deepEqual(thread.filter(message=>message.author==='agent').map(message=>message.body),[ack.content,answer.content]);
});

test('a page holding the row alone, or an older page ending on it, draws nothing of it',()=>{
 assert.deepEqual(draw([back]),[]);
 const session=[person,ack,back,answer];
 assert.equal(shows(draw(session.slice(0,3),session,0,false)),false);
});

test('a Member quoting the same words is still drawn',()=>{
 const quoted={id:5,role:'user',content:`Message from Omar: ${payload}`,platform_message_id:`bot:${'a'.repeat(32)}`,timestamp:start+80};
 assert.equal(draw([quoted])[0]?.author,'person');
 assert.match(draw([quoted])[0]?.body??'',/internal-only/);
});

test('a chat whose newest row is a fresh delegation result is still writing; an answered or old one is not',()=>{
 const now=Date.now()/1000;
 assert.equal(delegationOpen([person,ack,{...back,timestamp:now-30}]),true);
 assert.equal(delegationOpen([person,ack,{...back,timestamp:now-30},{...answer,timestamp:now}]),false);
 assert.equal(delegationOpen([person,ack,{...back,timestamp:now-20*60}]),false);
 // The Agent working on the result, through a call and its answer, is still writing.
 const working={id:6,role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id:'t1',type:'function',function:{name:'web_search',arguments:'{}'}}],timestamp:now-10};
 const result={id:7,role:'tool',tool_call_id:'t1',tool_name:'web_search',content:'{}',timestamp:now-5};
 assert.equal(delegationOpen([person,ack,{...back,timestamp:now-30},working]),true);
 assert.equal(delegationOpen([person,ack,{...back,timestamp:now-30},working,result]),true);
 assert.equal(delegationOpen([person,ack]),false);
});
