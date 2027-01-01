import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { createServerClient } from '@supabase/ssr';
import { checkCookie, checkPages } from '../lib/pages-check.mjs';
import { ownerKey, privateHeader } from '../lib/open-turns-read.mjs';
import { sessionOf } from '../lib/cookie-session.mjs';
import { tokenClaims } from '../lib/session-token.mjs';

// The private check of a new version (#4495): what it takes for one that is whole, and that each broken one is caught. That
// Auth and the database take the session is the isolated proof's (./ci.sh install pages-switch).
const build='gnew';
/** A version that answers as it should, but for what `broken` says of a path. @param {Record<string,()=>Response|Promise<Response>>} [broken] */
const version=(broken={})=>{
 /** @type {{path:string,cookie:string|null}[]} */
 const asked=[]; const page=(/** @type {string} */ of)=>new Response(`<html data-dpl-id="${of}"></html>`);
 const whole=/** @type {Record<string,()=>Response>} */({'/api/health':()=>Response.json({ok:true,db:true}),'/sign-in':()=>page(build),'/c/acme/home':()=>page(build),
  '/c/acme/plan/addon/api/me':()=>Response.json({role:'owner'}),'/c/acme/plan/addon/api/boards':()=>Response.json([]),'/api/conversations':()=>Response.json({error:'conversationNotAllowed'},{status:403})});
 const fetcher=/** @type {any} */(async(/** @type {string} */ url,/** @type {any} */ init)=>{ const path=new URL(url).pathname; asked.push({path,cookie:init.headers.cookie??null,...init.method==='POST'?{sent:JSON.parse(init.body),key:init.headers[privateHeader]}:{}}); return (broken[path]??whole[path])(); });
 return {asked,page,check:(more={})=>checkPages({origin:'http://web:3000',build,cookie:'c=1',slug:'acme',board:true,fetcher,...more})};
};

test('a version that is whole passes, asked as a signed-in person only where one is; an install with no Company or no Plan board is asked what it has',async()=>{
 const whole=version(); assert.deepEqual(await whole.check(),{ok:true});
 assert.deepEqual(whole.asked,[{path:'/api/health',cookie:null},{path:'/sign-in',cookie:null},{path:'/c/acme/home',cookie:'c=1'},{path:'/c/acme/plan/addon/api/me',cookie:'c=1'},{path:'/c/acme/plan/addon/api/boards',cookie:'c=1'}]);
 const bare=version(); assert.deepEqual(await bare.check({slug:'',cookie:'',board:false}),{ok:true}); assert.deepEqual(bare.asked.map(one=>one.path),['/api/health','/sign-in']);
});

test('each broken version is caught and named: a page that fails, one of another build or none, a board that does not answer, a database it cannot reach',async()=>{
 const {page}=version();
 for(const [path,answer,code] of /** @type {[string,()=>Response|Promise<Response>,string][]} */([
  ['/api/health',()=>Response.json({ok:true,db:false}),'app'],['/api/health',()=>Response.json({},{status:503}),'app'],['/sign-in',()=>page('gold'),'sign-in'],
  ['/c/acme/home',()=>new Response('',{status:500}),'company-page'],['/c/acme/home',()=>new Response('',{status:307}),'company-page'],['/c/acme/home',()=>new Response('<html></html>'),'company-page'],
  ['/c/acme/home',()=>new Response(`<html data-dpl-id="${build}"><i data-dpl-id="gold"></i>`),'company-page'],
  ['/c/acme/plan/addon/api/me',()=>Response.json({error:'planBoardUpdating'},{status:503}),'plan-board'],['/c/acme/plan/addon/api/boards',()=>Response.json({}),'plan-boards'],
  ['/sign-in',()=>{ throw new TypeError('fetch failed'); },'sign-in']])) {
  const found=await version({[path]:answer}).check();
  assert.equal(found.ok,false,path); assert.equal(found.ok===false&&found.code,code);
 }
});

test('a new process is asked several times over before anyone is let to it, and one that fails later on is caught too',async()=>{
 const whole=version(); assert.deepEqual(await whole.check({rounds:3}),{ok:true}); assert.equal(whole.asked.filter(one=>one.path==='/c/acme/home').length,3);
 let answered=0; const {page}=version();
 const tired=version({'/c/acme/home':()=>++answered<3?page(build):new Response('',{status:500})});
 assert.deepEqual(await tired.check({rounds:5}),{ok:false,code:'company-page',reason:'answered 500'}); assert.equal(answered,3);
});

test('before it holds, its way of taking a message is asked too, with one the database refuses: an Agent nobody has, in a Conversation of its own',async()=>{
 const before=process.env.SUPABASE_SERVICE_ROLE_KEY; process.env.SUPABASE_SERVICE_ROLE_KEY='k';
 try {
  const whole=version(); assert.deepEqual(await whole.check({company:'c-1',rounds:2}),{ok:true});
  const sent=/** @type {any[]} */(whole.asked.filter(one=>one.path==='/api/conversations'));
  assert.equal(sent.length,2); assert.equal(new Set(sent.flatMap(one=>[one.sent.agent,one.sent.conversation,one.sent.sendKey])).size,6,'none that is anyone\'s');
  assert.deepEqual([sent[0].sent.company,sent[0].cookie,sent[0].key],['c-1','c=1',await ownerKey()]);
  // One that takes it, or fails at it, is not let near a person.
  for(const status of [200,500]) assert.deepEqual(await version({'/api/conversations':()=>Response.json({},{status})}).check({company:'c-1'}),{ok:false,code:'message',reason:`answered ${status}`});
 } finally { if(before===undefined) delete process.env.SUPABASE_SERVICE_ROLE_KEY; else process.env.SUPABASE_SERVICE_ROLE_KEY=before; }
});

test('the session is the app\'s own cookie, signed with the install\'s secret, for one person and ten minutes',async()=>{
 const cookie=checkCookie({secret:'s',issuer:'https://gtm.example/auth/v1',session:'00000000-0000-4000-8000-000000000002',person:'00000000-0000-4000-8000-000000000001'});
 const before=process.env.GTMWORKS_SELF_HOSTED; process.env.GTMWORKS_SELF_HOSTED='true';
 const found=await sessionOf(cookie); if(before===undefined) delete process.env.GTMWORKS_SELF_HOSTED; else process.env.GTMWORKS_SELF_HOSTED=before;
 assert.ok(found&&found.expiresAt-Date.now()<=600000&&found.expiresAt-Date.now()>590000);
 const [head,claims,signature]=found.token.split('.');
 assert.equal(createHmac('sha256','s').update(`${head}.${claims}`).digest('base64url'),signature);
 const said=JSON.parse(Buffer.from(claims,'base64url').toString());
 // A page takes it for one of this install's own Auth, and another install's does not (#3672).
 assert.equal(tokenClaims(found.token,{issuer:'https://gtm.example/auth/v1'})?.sub,said.sub); assert.equal(tokenClaims(found.token,{issuer:'https://other.example/auth/v1'}),null);
 assert.deepEqual([said.sub,said.session_id,said.role,said.aud,said.exp-said.iat],['00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000002','authenticated','authenticated',600]);
});

test('the app reads the session as good, and asks for no refresh, to the end of the tries of a check that began with the oldest one the switch still uses',async t=>{
 // What the switch itself counts by: how long its row lasts, and the age up to which it uses a session again.
 const [lasts,fresh]=spawnSync('/bin/sh',['-c','. ./scripts/pages-switch.sh; echo "$sw_lasts $sw_fresh"'],{encoding:'utf8'}).stdout.trim().split(' ').map(Number);
 const made=Date.now(), cookie=checkCookie({secret:'s',issuer:'https://gtm.example/auth/v1',session:'00000000-0000-4000-8000-000000000002',person:'00000000-0000-4000-8000-000000000001',now:made});
 const at=cookie.indexOf('='), value=cookie.slice(at+1);
 assert.equal(JSON.parse(Buffer.from(value.replace('base64-',''),'base64url').toString()).expires_in,lasts,'the cookie and the row end together');
 let clock=made; t.mock.method(Date,'now',()=>clock);
 const read=async(/** @type {number} */ age)=>{
  clock=made+age*1000; let asked=0;
  const client=createServerClient('https://gtm.example','anon',{cookieOptions:{name:cookie.slice(0,at)},cookies:{getAll:()=>[{name:cookie.slice(0,at),value}],setAll:()=>{}},global:{fetch:async()=>{ asked++; return Response.json({},{status:500}); }}});
  const {data,error}=await client.auth.getSession(); return {session:data.session?.access_token!==undefined,error:error?.name??null,asked};
 };
 // Twenty tries, each a page's whole limit of 15 seconds and the second before the next.
 for(const age of [0,31,fresh,fresh+20*16-1]) assert.deepEqual(await read(age),{session:true,error:null,asked:0},`${age} seconds old`);
 // The client's own margin is what the length has to leave room for: inside it the same session is no longer one.
 await assert.rejects(read(lasts-89),{name:'AuthSessionMissingError'});
});
