import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { fakeHermes } from './fake-hermes.mjs';
import { readBotChat } from '../lib/engine/bot-chat.mjs';

// #5142: a page of a Team chat was 50 stored rows, tool calls and their answers included, so a press on "Load earlier messages"
// brought one message or none. The Engine is the fake one, read by the real reader; who sees the Agent is played.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
const handle=new URL('lib/engine/handle.mjs',root).href;
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base?.href===handle&&/\/lib\/team-chat(-made)?\.ts$/.test(context.parentURL)) return {shortCircuit:true,url:`data:text/javascript,${encodeURIComponent(`export * from ${JSON.stringify(handle)}; export const agentEngine=(db,target)=>globalThis.teamEarlierEngine(db,target); export const seenAgents=async()=>[]; export const companyEngine=async()=>null;`)}`};
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {teamChatPage}=await import('../lib/team-chat.ts');

const profile='co-earlier', company='10000000-0000-4000-8000-000000000001', agent='30000000-0000-4000-8000-000000000001';
const person=text=>[{role:'user',content:`Message from Mona: ${text}`}];
const reply=text=>[{role:'assistant',content:text,finish_reason:'stop'}];
const steps=(turn,count)=>Array.from({length:count},(_,n)=>{ const id=`call-${turn}-${n}`; return [{role:'assistant',content:'',finish_reason:'tool_calls',tool_calls:[{id,type:'function',function:{name:'web_search',arguments:'{"query":"q"}'}}]},{role:'tool',tool_call_id:id,tool_name:'web_search',content:'{"success":true}'}]; }).flat();
const rowsOf=groups=>groups.flat().map((row,n)=>({...row,id:n+1,timestamp:1_790_000_000+n}));

/** Every page of a chat holding `rows`, from the newest to its start, each with how many requests it cost. `between`: what happens after each. */
async function walk(rows,between=()=>{}) {
 const fake=await fakeHermes();
 try {
  const session={profile,messages:rows}; fake.settings.sessions.set('bot-1',session);
  const connection={address:fake.address,managementAddress:fake.managementAddress,profile,key:fake.settings.key};
  const engine={profile,files:{},runs:{read:async()=>null},botChat:{find:async()=>({state:'found',session:'bot-1'}),read:(id,page)=>readBotChat(connection,id,page)}};
  globalThis.teamEarlierEngine=async()=>({state:'found',agent:{agent,name:'Lead',profile},engine});
  const db={from:()=>({}),rpc:async name=>({data:name==='conversation_can_write'?true:[],error:null})};
  const pages=[];
  for(let offset=0;;) {
   const before=fake.settings.managementRequests.length;
   const page=await teamChatPage(db,{company,agent,make:false,offset});
   assert.equal(page.state,'found');
   pages.push({messages:page.record.messages,requests:fake.settings.managementRequests.length-before});
   if(!page.more) return pages;
   assert.ok(page.nextOffset>offset&&pages.length<60,'each page goes on past the last');
   offset=page.nextOffset; between(session);
  }
 } finally { await fake.close(); }
}
const said=pages=>pages.toReversed().flatMap(page=>page.messages.map(message=>message.body));

test('one load of a chat full of tool calls holds at least three messages, and the loads together every message once, in order',async()=>{
 const turns=Array.from({length:14},(_,n)=>n);
 const pages=await walk(rowsOf(turns.map(n=>[...person(`Ask ${n}`),...steps(n,30+n%3),...reply(`Answer ${n}`)])));
 assert.deepEqual(said(pages),turns.flatMap(n=>[`Ask ${n}`,`Answer ${n}`]));
 for(const page of pages.slice(1,-1)) assert.ok(page.messages.length>=3,`${page.messages.length} messages`);
 // Each reply keeps every Step of its Turn, wherever a page ends.
 assert.deepEqual(pages.toReversed().flatMap(page=>page.messages).filter(message=>message.author==='agent').map(message=>message.steps.list.length),turns.map(n=>30+n%3));
 assert.ok(Math.max(...pages.map(page=>page.requests))<=6,`requests: ${pages.map(page=>page.requests)}`);
});

test('a chat that grows while it is read back skips no message',async()=>{
 const turns=Array.from({length:10},(_,n)=>n);
 const pages=await walk(rowsOf(turns.map(n=>[...person(`Ask ${n}`),...steps(n,40),...reply(`Answer ${n}`)])),session=>{ const id=session.messages.length+1; session.messages.push({role:'tool',tool_call_id:'later',tool_name:'terminal',content:'ok',id,timestamp:1_790_000_000+id}); });
 assert.deepEqual([...new Set(said(pages))],turns.flatMap(n=>[`Ask ${n}`,`Answer ${n}`]));
});

test('a Turn longer than one load goes back is passed in a few loads, its messages and those before it drawn once',async()=>{
 const pages=await walk(rowsOf([person('First'),reply('Hello.'),person('The long job'),steps(1,900),reply('Done.'),person('Thanks')]));
 assert.deepEqual(said(pages),['First','Hello.','The long job','Done.','Thanks']);
 assert.ok(pages.length<=6,`${pages.length} loads for 1,805 rows`);
});
