import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { randomUUID } from 'node:crypto';

// #3194: a Turn the Engine closed with its bare failed-turn boundary is drawn as a Turn that did not finish (with Try
// again), whoever's Turn it was; only a boundary gtmworks's plugin marked after its person's Stop is drawn stopped.
// The session reader imports its neighbours without `.ts`, as Next resolves them, and `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
// #3233: the page's read finds its Agent's Engine through the database; here it is handed the fake Engine's profile, and
// every other act of the Engine handle is the real one, so the read waits on this process's own stop mark.
const handle=new URL('lib/engine/handle.mjs',root).href;
const handed=`data:text/javascript,${encodeURIComponent(`export * from ${JSON.stringify(handle)}; export const agentEngine=(...args)=>globalThis.stoppedBoundaryEngine(...args);`)}`;
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 if(specifier==='./engine/handle.mjs'&&context.parentURL?.endsWith('/lib/conversation-messages.ts')) return {url:handed,shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {pageMessages,conversationMessagesPage}=await import('../lib/conversation-messages.ts');
// The fake Engine and its connection are live bindings, made before the first case: read through the module.
const helpers=await import('./conversation-turns-helpers.mjs');
const {onTheFakeEngine,PROFILE,until,ended}=helpers;
const {openTurns,openTurn,sendTurn,stopTurn}=await import('../lib/engine/turns.mjs');
const {readSessionMessages}=await import('../lib/engine/sessions.mjs');
onTheFakeEngine();

const asked={id:1,role:'user',content:'Make the gallery ad',timestamp:1};
const boundary=(meta)=>({id:2,role:'assistant',content:'Your request was not processed. Send it again if you still want me to carry it out.',display_kind:'failed_turn',display_metadata:meta,timestamp:2});
const agentRows=(rows)=>pageMessages(rows,[],[],'Lead',{profile:'ag-1'},true).filter(message=>message.author==='agent').map(message=>({stopped:!!message.stopped,cut:!!message.cut}));

test('a bare boundary is drawn as a Turn that did not finish, not as the person\'s stop (#3194)', () => {
 assert.deepEqual(agentRows([asked,boundary(null)]),[{stopped:false,cut:true}]);
});

test('a boundary marked by its person\'s Stop is drawn stopped (#3194)', () => {
 assert.deepEqual(agentRows([asked,boundary({interrupted:true})]),[{stopped:true,cut:false}]);
 assert.deepEqual(agentRows([asked,boundary('{"interrupted": true}')]),[{stopped:true,cut:false}]);
});

// #3233: the read of a Conversation's newest page waits for the mark this process asks for after its person's Stop
// (lib/conversation-messages.ts, read.mjs stopMarked), so a Turn stopped a moment ago is drawn stopped, never as one that
// did not finish.
test('the newest page read just after a Stop waits for its mark and draws the Turn stopped (#3233)', async () => {
 const conversation=randomUUID();
 const {fake,connection}=helpers;
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY never seen'});
 await until(()=>openTurn(conversation),'the Turn to open');
 let release; fake.settings.turnStopHold=new Promise(resolve=>{ release=resolve; });
 globalThis.stoppedBoundaryEngine=async()=>({state:'found',agent:{profile:PROFILE},engine:{profile:PROFILE,
  sessions:{messages:(stored,page)=>readSessionMessages(connection,stored,page),record:async()=>({state:'missing'})},
  files:{socketUploads:async()=>({state:'unreachable'}),sandbox:async()=>({state:'running'})}}});
 try {
  assert.equal(await stopTurn({conversation}),'stopped');
  await ended(conversation);
  await until(()=>fake.settings.turnStops.at(-1)?.session===session,'the mark to be asked for');
  const found={id:conversation,agent_id:randomUUID(),agent_name:'Lead',hermes_session_id:session};
  const reading=conversationMessagesPage(/** @type {any} */(null),randomUUID(),found,{offset:0,limit:50});
  const early=await Promise.race([reading.then(()=>'read'),new Promise(resolve=>setTimeout(()=>resolve('waiting'),100))]);
  assert.equal(early,'waiting','the read waits while the mark is on its way');
  release();
  const page=await reading;
  assert.equal(page.state,'found');
  assert.deepEqual(page.messages.filter(message=>message.author==='agent').map(message=>({stopped:!!message.stopped,cut:!!message.cut})),[{stopped:true,cut:false}]);
 } finally { fake.settings.turnStopHold=null; release?.(); delete globalThis.stoppedBoundaryEngine; }
});
