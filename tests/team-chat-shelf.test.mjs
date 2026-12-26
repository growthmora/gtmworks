import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createRequire, registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { goalMessage, loopMessage } from './fake-hermes-socket/team-shelf.mjs';
import { standingTurn } from '../lib/standing-turn.mjs';

// #5069 (ADR 0097): the shelf of a Team chat on gtmworks's side of the Engine: who may do each act, the route a page asks, the
// line the live read says it with, and the one short line the chat draws for a Turn the Engine began by itself. The Engine is
// played here (`world`); the way to it is tests/conversation-turns-team-shelf.test.mjs's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
const handle=new URL('lib/engine/handle.mjs',root).href;
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base?.href===handle&&context.parentURL?.endsWith('/lib/team-chat-shelf.ts')) return {shortCircuit:true,url:`data:text/javascript,${encodeURIComponent('export const agentEngine=async(db,target)=>globalThis.teamShelfWorld.target(target);')}`};
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const shelfLib=await import('../lib/team-chat-shelf.ts');
const {drawn}=await import('../lib/team-chat.ts');
const {teamFiles}=await import('../lib/team-chat-files.ts');
const require=createRequire(import.meta.url); const server=require('next/server');
const company=randomUUID(), agent=randomUUID(), person=randomUUID();
const acts=['goal.pause','goal.resume','goal.clear','loop.pause','loop.resume','loop.stop'];
const standing={goal:{title:'Draft the plan',state:'paused'},loop:null};
let world;
test.beforeEach(()=>{ world=globalThis.teamShelfWorld={role:'contributor',asked:[],answer:{state:'done',shelf:standing},engine:'found',
 target:async()=>({state:world.engine,agent:{name:'Mona'},engine:{teamChat:{control:async asked=>{ world.asked.push(asked); return world.answer; }}}})}; });
const db={rpc:async()=>({data:[],error:null}),auth:{getUser:async()=>({data:{user:world.user===null?null:{id:person}}})},from:()=>{ const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>({data:world.role?{role:world.role}:null,error:null})}; return chain; }};
/** A route file as it is, on the imports a test gives. */
function route(path,imports) {
 const {outputText}=ts.transpileModule(readFileSync(path,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const exports={}; const given={'next/server':server,'@/lib/supabase':{supabase:async()=>db},'@/lib/uuid.mjs':require('../lib/uuid.mjs'),'@/lib/app-origin.mjs':{crossSiteWrite:headers=>headers.get('sec-fetch-site')==='cross-site'},...imports};
 const stub=new Proxy({},{get:(_,each)=>each==='__esModule'?true:async()=>null});
 runInNewContext(outputText,{exports,require:name=>given[name]??(name.startsWith('@/')?stub:require(name)),URL,URLSearchParams,Error,Response,ReadableStream,TextEncoder,AbortController,AbortSignal,process,setTimeout,clearTimeout,Array,Object,JSON});
 return exports;
}

test('whoever writes pauses either, clears a goal and stops a loop; each is set going again by a Role that may start it; a Viewer does nothing',()=>{
 const may=role=>acts.filter(act=>shelfLib.mayAct(role,act));
 assert.deepEqual(may('viewer'),[]); assert.deepEqual(may(null),[]);
 assert.deepEqual(may('contributor'),acts.filter(act=>act!=='loop.resume'));
 assert.deepEqual([may('manager'),may('owner')],[acts,acts]);
 assert.deepEqual(['viewer','contributor','manager'].map(shelfLib.shelfResumes),[{goal:false,loop:false},{goal:true,loop:false},{goal:true,loop:true}]);
});

test('the route takes an Agent and one of six acts, reads the Role again, and names nothing else to the Engine',async()=>{
 const asks=(body,headers={},permission='allowed')=>route('app/api/team-chat-shelf/route.ts',{'@/lib/team-chat-shelf':shelfLib,'@/lib/route-permissions.mjs':{routePermission:async()=>permission}})
  .POST(new server.NextRequest('http://app.test/api/team-chat-shelf',{method:'POST',headers:{'content-type':'application/json',...headers},body:typeof body==='string'?body:JSON.stringify(body)}));
 const said=async answer=>[answer.status,(await answer.json()).error];
 const ok=await asks({company,agent,act:'loop.stop'});
 assert.deepEqual([ok.status,await ok.json()],[200,{shelf:standing}]); assert.deepEqual(world.asked,[{agent,company,act:'loop.stop'}]);
 assert.equal((await asks({company,agent,act:'goal.clear',setAt:1798303769.8276308})).status,200); assert.deepEqual(world.asked[1],{agent,company,act:'goal.clear',setAt:1798303769.8276308});
 world.asked.length=0;
 for(const bad of ['{',[],{company,agent},{company,agent,act:'goal.edit'},{company,agent,act:'interrupt'},{company,agent,act:'loop.stop',session:'s'},{company,agent,act:'loop.stop',method:'x'},{company,agent,act:'loop.stop',setAt:'1'},{company,agent:'x',act:'loop.stop'}]) assert.equal((await asks(bad)).status,400,JSON.stringify(bad));
 assert.equal((await asks({company,agent,act:'loop.stop'},{'sec-fetch-site':'cross-site'})).status,403);
 // A Viewer is refused by the route's own Role, and by the act's when that lets them through.
 assert.deepEqual(await said(await asks({company,agent,act:'goal.pause'},{},'refused')),[403,'teamChatNotAllowed']);
 for(const [role,act] of [['viewer','goal.pause'],['viewer','loop.stop'],['contributor','loop.resume'],[null,'goal.clear']]) { world.role=role; assert.deepEqual(await said(await asks({company,agent,act})),[403,'teamChatNotAllowed'],`${role} ${act}`); }
 world.user=null; assert.equal((await asks({company,agent,act:'goal.pause'})).status,401);
 assert.deepEqual(world.asked,[],'the Engine was asked nothing');
 world.user=undefined; world.role='contributor';
 for(const [state,status,error] of [['older',409,'agentsOlder'],['declined',409,'teamChatUnsettled'],['unreachable',503,'teamChatShelfFailed'],['replaced',409,'teamChatShelfReplaced'],['failed',502,'teamChatShelfFailed']]) { world.answer={state}; assert.deepEqual(await said(await asks({company,agent,act:'goal.pause'})),[status,error]); }
 for(const [engine,status,error] of [['missing',404,'teamChatNotFound'],['unreachable',503,'teamChatShelfFailed']]) { world.engine=engine; assert.deepEqual(await said(await asks({company,agent,act:'goal.pause'})),[status,error]); }
});

test('the live read says the shelf as it begins and at each change, beside a Turn\'s lines, and nothing of one it was not told',async()=>{
 const live=before=>{
  const told={}; const engine={teamChat:{watch:(_of,_attached,shelf)=>{ told.shelf=shelf; if(before!==undefined) shelf(before); return {leave:()=>{ told.left=true; }}; }}};
  const idle=async function* (signal) { while(!signal.aborted) await new Promise(resolve=>setTimeout(resolve,5)); };
  const {GET}=route('app/api/team-chat-live/route.ts',{'@/lib/route-permissions.mjs':{routePermission:async()=>'allowed'},'@/lib/engine/handle.mjs':{agentEngine:async()=>({state:'found',agent:{main:false,profile:'ag-1'},engine})},'@/lib/live-beat.mjs':{withBeat:lines=>lines},'@/lib/team-chat-live.mjs':{teamChatLines:(_agent,signal)=>idle(signal),whileAllowed:lines=>lines},'@/lib/team-chat':{teamChatChoices:[]},'@/lib/holding.mjs':{untilMoved:lines=>lines},'@/lib/cookie-session.mjs':{sessionEnded:async()=>false}});
  return {told,answer:GET(new server.NextRequest(`http://app.test/api/team-chat-live?company=${company}&agent=${agent}`))};
 };
 const opened=live(standing); const answer=await opened.answer; assert.equal(answer.status,200);
 const lines=answer.body.getReader(); const next=async()=>JSON.parse(new TextDecoder().decode((await lines.read()).value));
 assert.deepEqual(await next(),{shelf:standing},'what stands is the first line');
 opened.told.shelf(null); assert.deepEqual(await next(),{shelf:null},'with neither any more, no shelf');
 await lines.cancel();
 const quiet=live(undefined); const read=(await quiet.answer).body.getReader();
 assert.equal(await Promise.race([read.read(),new Promise(resolve=>setTimeout(()=>resolve('nothing'),60))]),'nothing'); await read.cancel();
});

const start=1_900_000_000; let row=0;
const from=(content,more={})=>({role:'user',content,display_kind:'internal_notification',timestamp:start+ ++row,message_uid:`uid-${row}`,...more});
const answered=content=>({role:'assistant',content,finish_reason:'stop',timestamp:start+ ++row,message_uid:`uid-${row}`});
const member=(words,by='a')=>from(`Message from Mona: ${words}`,{platform_message_id:`bot:${by.repeat(32)}`});
const goal={title:'Draft the launch plan',contract:{}}; const contract={title:'Draft the launch plan',contract:{outcome:'Five dated weeks',verification:'the file is there',constraints:'no prices'}};
const loop={prompt:'Check the inbox',mode:'interval',interval_seconds:300,ticks_fired:3,until:''};

test('each message the Engine begins such a Turn with is one line with none of its words, whatever the goal or the loop holds',()=>{
 const messages=[member('start'),answered('Started.'),from(goalMessage(goal)),answered('Week one is done.'),from(goalMessage(contract)),answered('Week two is done.'),from(goalMessage(goal),{display_kind:'hidden'}),answered('Going on.'),
  from(loopMessage(loop)),answered('Two new letters.'),from(loopMessage({...loop,mode:'self_paced',interval_seconds:0,ticks_fired:4,until:'the inbox is empty'})),answered('It is empty.\n\nLOOP_COMPLETE'),
  from('[Checking the blocker on your paused goal]\nGoal: Draft the launch plan\nThe goal paused waiting on this external condition: a sign-in'),answered('Not yet.')];
 const page=drawn({messages,context:messages,from:0,newest:true,names:new Map(),agentName:'Lead',agents:new Map(),waits:new Map(),files:teamFiles('ag-1')});
 assert.deepEqual(page.map(message=>[message.author,message.kind??null,message.loopRun??null,message.body]),[
  ['person',null,null,'start'],['agent',null,null,'Started.'],['engine','goalTurn',null,''],['agent',null,null,'Week one is done.'],['engine','goalTurn',null,''],['agent',null,null,'Week two is done.'],['engine','goalTurn',null,''],['agent',null,null,'Going on.'],
  ['engine','loopTurn',3,''],['agent',null,null,'Two new letters.'],['engine','loopTurn',4,''],['agent',null,null,'It is empty.'],['engine','goalTurn',null,''],['agent',null,null,'Not yet.']]);
 assert.doesNotMatch(JSON.stringify(page),/standing goal|wakeup|LOOP_COMPLETE|Recurring|Completion contract|next concrete step|Stop condition|blocker/);
});

test('a Member who writes the Engine\'s first line, or a reply that quotes it, stays their own message',()=>{
 assert.equal(standingTurn(member('[/loop wakeup #1, every 5m]')),null); assert.equal(standingTurn(answered('[/loop wakeup #1, every 5m]')),null);
 for(const words of ['[Continuing toward','[/loop wakeup]','see [/loop wakeup #2, every 5m]','']) assert.equal(standingTurn(from(words)),null,words);
 assert.deepEqual(standingTurn(from('[Continuing toward your standing goal — a quality gate failed]\nGoal: x')),{kind:'goal'});
 assert.deepEqual(standingTurn(from('[/loop wakeup #12, self-paced]\nRecurring task: x')),{kind:'loop',run:12});
});
