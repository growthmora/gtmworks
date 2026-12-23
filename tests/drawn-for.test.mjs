import { test } from 'node:test';
import assert from 'node:assert/strict';
import { drawnForAnother, drawnForHeader, fetchFor } from '../lib/drawn-for.mjs';

// A page left open for one person, on a browser where another has signed in since, writes nothing in the other's name: each
// write says whom its page was drawn for, and the request proxy refuses one drawn for anyone but the person signed in.
const omar='20000000-0000-0000-0000-000000000001', mona='20000000-0000-0000-0000-000000000003', origin='https://app.example.test';

test('a write of a page drawn for another person is refused; their own, a read, one that names nobody and one with no session are the route\'s to answer',()=>{
 for(const method of ['POST','PUT','PATCH','DELETE','post']) {
  assert.equal(drawnForAnother({method,drawnFor:omar,signedIn:mona}),true,method);
  assert.equal(drawnForAnother({method,drawnFor:omar,signedIn:omar}),false,method);
  assert.equal(drawnForAnother({method,drawnFor:null,signedIn:mona}),false,method);
  assert.equal(drawnForAnother({method,drawnFor:omar,signedIn:undefined}),false,method);
 }
 for(const method of ['GET','HEAD','OPTIONS']) assert.equal(drawnForAnother({method,drawnFor:omar,signedIn:mona}),false,method);
});

test('a page names its person on each write to gtmworks and nowhere else, keeps what the write carries, and stops once it goes',async()=>{
 /** @type {{input:any,init:any}[]} */ const sent=[]; let standing=true;
 const fetching=fetchFor(/** @type {any} */(async(/** @type {any} */ input,/** @type {any} */ init)=>{ sent.push({input,init}); return new Response(); }),{person:omar,origin,on:()=>standing});
 const named=()=>new Headers(sent.at(-1)?.init?.headers).get(drawnForHeader);
 await fetching('/api/team-chat',{method:'POST',headers:{'content-type':'application/json'},body:'{}',keepalive:true});
 assert.equal(named(),omar);
 assert.equal(new Headers(sent.at(-1)?.init.headers).get('content-type'),'application/json');
 assert.equal(sent.at(-1)?.init.body,'{}'); assert.equal(sent.at(-1)?.init.keepalive,true);
 await fetching(new URL('/c/acme/plan/addon/api/cards/1/comments',origin),{method:'POST'}); assert.equal(named(),omar);
 await fetching(new Request(`${origin}/api/projects`,{method:'POST',headers:{'x-own':'kept'}}));
 assert.equal(named(),omar); assert.equal(new Headers(sent.at(-1)?.init.headers).get('x-own'),'kept');
 for(const [input,init] of /** @type {[any,any][]} */([['/api/sidebar',undefined],['/api/sidebar',{method:'GET'}],['https://elsewhere.example.test/x',{method:'POST'}]])) { await fetching(input,init); assert.equal(named(),null,String(input)); }
 standing=false;
 await fetching('/api/team-chat',{method:'POST'}); assert.equal(named(),null);
});
