import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import WebSocket from 'ws';
import { pageOpenPath, pagesOpen } from '../lib/page-open.mjs';
import { enter } from '../lib/holding.mjs';

// An open page's one socket to its own build (#4495): it holds a version while the page is open, a signed-in person's alone.
/** @param {import('node:test').TestContext} t @param {any} person */
async function serving(t,person,beat=20) {
 const server=createServer(); const take=pagesOpen({person,beat});
 server.on('upgrade',(request,socket,head)=>void take(request,socket,head));
 server.listen(0,'127.0.0.1'); await once(server,'listening');
 t.after(()=>{ server.closeAllConnections(); server.close(); });
 const count=()=>new Promise((resolve,reject)=>server.getConnections((error,open)=>error?reject(error):resolve(open)));
 return {url:`ws://127.0.0.1:${/** @type {any} */(server.address()).port}${pageOpenPath}?dpl=g1`,count};
}
const until=async(/** @type {()=>Promise<boolean>} */ check)=>{ for(const ends=Date.now()+5000;!await check();) { if(Date.now()>ends) assert.fail('waited too long'); await new Promise(resolve=>setTimeout(resolve,5)); } };

test('a page of a signed-in person is counted until it closes, a takeover leaves its socket, and one that stopped answering goes',async t=>{
 const {url,count}=await serving(t,async()=>({db:{},person:'p',expiresAt:Date.now()}));
 const page=new WebSocket(url), quiet=new WebSocket(url,{autoPong:false});
 let left=0; quiet.on('close',()=>{ left++; });
 await Promise.all([once(page,'open'),once(quiet,'open')]);
 // Another process holds from here on: the page's own build still serves its files.
 enter('follower','http://other:3000'); t.after(()=>enter('holder'));
 await until(async()=>left===1);
 assert.equal(await count(),1); assert.equal(page.readyState,WebSocket.OPEN);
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
