import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// #1133, #3078: the page's own read keeps a sign-in the newest Turn's connections tool started, before it answers, so the
// link it draws finds its sign-in. Only a page that may hold such an answer asks the Engine for it, so the newest messages
// are not held by that read; one whose reads back stopped short of its Turn's start may hold it unseen, and still asks.
// The session reader imports its neighbours without `.ts`, as Next resolves them, and `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {newestTurnMaySignIn}=await import('../lib/conversation-messages.ts');
const {connectionsTool}=await import('../lib/company-apps.mjs');

let row=0;
const at=()=>({id:++row,timestamp:1700000000+row});
const person=text=>({role:'user',content:text,...at()});
const step=()=>({role:'assistant',content:'',tool_calls:[{function:{name:'terminal'}}],...at()});
const tool=name=>({role:'tool',tool_name:name,content:'{}',...at()});
const reply=text=>({role:'assistant',content:text,finish_reason:'stop',...at()});

test('a page whose newest Turn is whole and holds no connections answer asks for no sign-in', () => {
 assert.equal(newestTurnMaySignIn([],[person('Plan the launch'),reply('Here is the plan.')]),false);
 // The reads back reached the Turn's start: the whole Turn is seen and holds none.
 assert.equal(newestTurnMaySignIn([person('Plan the launch'),step()],[tool('terminal'),reply('Here is the plan.')]),false);
});

test('a connections answer on the page or in the reads back to its Turn\'s start asks for the sign-in', () => {
 assert.equal(newestTurnMaySignIn([],[person('Connect the CRM'),tool(connectionsTool),reply('Open this link.')]),true);
 assert.equal(newestTurnMaySignIn([person('Connect the CRM'),tool(connectionsTool)],[step(),reply('Open this link.')]),true);
});

test('a page whose reads back stopped short of its Turn\'s start may hold the answer unseen, and asks', () => {
 // A Turn longer than the page whose reads back failed: the page starts mid-Turn, with no prefix.
 assert.equal(newestTurnMaySignIn([],[step(),tool('terminal'),reply('Open this link.')]),true);
 // Reads back that ran out before the Turn's start.
 assert.equal(newestTurnMaySignIn([step(),tool('terminal')],[step(),reply('Open this link.')]),true);
 // An empty page holds nothing.
 assert.equal(newestTurnMaySignIn([],[]),false);
});
