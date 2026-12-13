import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// #3194: a Turn the Engine closed with its bare failed-turn boundary is drawn as a Turn that did not finish (with Try
// again), whoever's Turn it was; only a boundary gtmworks's plugin marked after its person's Stop is drawn stopped.
// The session reader imports its neighbours without `.ts`, as Next resolves them, and `server-only` is Next's.
const root=pathToFileURL(`${process.cwd()}/`);
const file=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {pageMessages}=await import('../lib/conversation-messages.ts');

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
