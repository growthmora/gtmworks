import { test } from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

// #5828: what lib/team-chat.ts keeps of a Stop, by when it was sent. The Engine and the database's client are played; the function
// that writes the row is supabase/tests/team_chat_stop_moment.sql's.
const root=pathToFileURL(`${process.cwd()}/`), handle=new URL('lib/engine/handle.mjs',root).href;
const isFile=(/** @type {URL} */ url)=>existsSync(url)&&statSync(url).isFile();
const played=(/** @type {string} */ source)=>({shortCircuit:true,url:`data:text/javascript,${encodeURIComponent(source)}`});
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return played('export {};');
 if(specifier==='@supabase/supabase-js'&&context.parentURL?.endsWith('/lib/team-chat.ts')) return played('export const createClient=()=>({rpc:async(name,args)=>{ globalThis.stopKept.push([name,args]); return {error:null}; }});');
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base?.href===handle&&context.parentURL?.endsWith('/lib/team-chat.ts')) return played(`export * from ${JSON.stringify(handle)}; export const agentEngine=async()=>({state:'found',engine:{teamChat:{stop:async()=>globalThis.stopAnswer}}});`);
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(isFile(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {stopTeamChat}=await import('../lib/team-chat.ts');

const world=/** @type {any} */(globalThis);
const stop={company:'10000000-0000-4000-8000-000000000001',agent:'30000000-0000-4000-8000-000000000001',person:'20000000-0000-4000-8000-000000000001'};
const db=/** @type {any} */({rpc:async()=>({data:true,error:null})});
const kept=(/** @type {string|null} */ ago)=>[['write_team_chat_stop',{c:stop.company,agent:stop.agent,person:stop.person,generation:4,session:'chat-a',ago}]];

test('a stop that stood is kept at once, with the moment of its write',async()=>{
 world.stopKept=[]; world.stopAnswer={state:'stopped',generation:4,session:'chat-a'};
 assert.deepEqual(await stopTeamChat(db,stop),{state:'stopped'});
 assert.deepEqual(world.stopKept,kept(null));
});

test('a stop told of only once its watch is attached again is kept with how long ago it was sent, whatever the server\'s clock says',async t=>{
 t.mock.method(Date,'now',()=>0); let /** @type {any} */ settle;
 world.stopKept=[]; world.stopAnswer={state:'unreachable',later:new Promise(resolve=>{ settle=resolve; })};
 assert.deepEqual(await stopTeamChat(db,stop),{state:'unreachable'});
 assert.deepEqual(world.stopKept,[],'nobody is named before the Engine said what became of the Turn');
 settle({generation:4,session:'chat-a',at:performance.now()-60000}); await new Promise(resolve=>setImmediate(resolve));
 const {ago}=world.stopKept[0][1];
 assert.match(ago,/^60\.\d{3} seconds$/); assert.deepEqual(world.stopKept,kept(ago));
});
