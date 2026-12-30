import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import WebSocket from 'ws';
import { pageOpenPath, pagesOpen } from '../lib/page-open.mjs';
import { enter } from '../lib/holding.mjs';

// An open page's one socket to its own build (#4495): it holds a version while the page is open, a signed-in person's alone.
/** @param {import('node:test').TestContext} t @param {any} person */
async function serving(t,person) {
 /** Each page's own beat, in the order they opened: the test's to give. @type {(()=>void)[]} */ const beat=[];
 const server=createServer(); const take=pagesOpen({person,beats:one=>{ beat.push(one); return ()=>{}; }});
 server.on('upgrade',(request,socket,head)=>void take(request,socket,head));
 server.listen(0,'127.0.0.1'); await once(server,'listening');
 t.after(()=>{ server.closeAllConnections(); server.close(); });
 const count=()=>new Promise((resolve,reject)=>server.getConnections((error,open)=>error?reject(error):resolve(open)));
 return {url:`ws://127.0.0.1:${/** @type {any} */(server.address()).port}${pageOpenPath}?dpl=g1`,count,beat};
}
const until=async(/** @type {()=>Promise<boolean>} */ check)=>{ for(const ends=Date.now()+5000;!await check();) { if(Date.now()>ends) assert.fail('waited too long'); await new Promise(resolve=>setTimeout(resolve,5)); } };

test('a page of a signed-in person is counted until it closes, a takeover leaves its socket, and one that stopped answering goes',async t=>{
 const {url,count,beat}=await serving(t,async()=>({db:{},person:'p',expiresAt:Date.now()}));
 const page=new WebSocket(url); await once(page,'open'); const quiet=new WebSocket(url,{autoPong:false}); await once(quiet,'open');
 t.after(()=>{ page.terminate(); quiet.terminate(); });
 // Another process holds from here on: the page's own build still serves its files.
 enter('follower','http://other:3000'); t.after(()=>enter('holder'));
 // The server answers the page's own ping only after it read the page's answer to its beat, as both are on one socket.
 for(let at=0;at<3;at++) { const pinged=once(page,'ping'); beat[0](); await pinged; const heard=once(page,'pong'); page.ping(); await heard; }
 beat[1](); beat[1](); await until(async()=>quiet.readyState===WebSocket.CLOSED);
 await until(async()=>await count()===1); assert.equal(page.readyState,WebSocket.OPEN);
 page.close();
 await until(async()=>await count()===0);
});

test('nobody else holds a version: a signed-out page, one on another site and a failed read are refused',async t=>{
 for(const person of [async()=>({refused:4401}),async()=>({refused:403}),async()=>{ throw new Error('the database is down'); }]) {
  const {url,count}=await serving(t,person);
  const page=new WebSocket(url); const [error]=await once(page,'error');
  assert.match(error.message,/403/);
  await until(async()=>await count()===0);
 }
});
