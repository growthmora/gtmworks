import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { once } from 'node:events';
import WebSocket from 'ws';
import { pageOpenPath, pagesOpen } from '../lib/page-open.mjs';
import { enter } from '../lib/holding.mjs';
import { holdingAnswer, startsAs } from '../lib/takeover.mjs';
import { ownerKey } from '../lib/open-turns-read.mjs';
import { setWebPlace } from '../lib/web-place.mjs';

// An open page's one socket to its own build (#4495): it holds a version while the page is open, a signed-in person's alone.
/** @param {import('node:test').TestContext} t @param {any} person */
async function serving(t,person,build=/** @type {string|null} */(null)) {
 /** Each page's own beat, in the order they opened: the test's to give. @type {(()=>void)[]} */ const beat=[];
 const server=createServer(); const take=pagesOpen({person,build,beats:one=>{ beat.push(one); return ()=>{}; }});
 server.on('upgrade',(request,socket,head)=>void take(request,socket,head));
 server.listen(0,'127.0.0.1'); await once(server,'listening');
 t.after(()=>{ server.closeAllConnections(); server.close(); });
 const count=()=>new Promise((resolve,reject)=>server.getConnections((error,open)=>error?reject(error):resolve(open)));
 return {url:`ws://127.0.0.1:${/** @type {any} */(server.address()).port}${pageOpenPath}?dpl=g1`,count,beat,at:(/** @type {string} */ dpl)=>`ws://127.0.0.1:${/** @type {any} */(server.address()).port}${pageOpenPath}?dpl=${dpl}`};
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

// What a page is told of the build that serves (#5814): by the updater's word once it cannot go back, or by the one process there is.
process.env.SUPABASE_SERVICE_ROLE_KEY??='test-only-key';
const signedIn=async()=>({db:{},person:'p',expiresAt:Date.now()});
/** A page of the build `dpl`, and every word it was told. @param {import('node:test').TestContext} t @param {string} url */
async function pageAt(t,url) {
 /** @type {string[]} */ const told=[]; const page=new WebSocket(url); page.on('message',word=>told.push(String(word)));
 await once(page,'open'); t.after(()=>page.terminate());
 // The server's word to a page that opened goes before its answer to the page's own ping.
 return async()=>{ const heard=once(page,'pong'); page.ping(); await heard; return told; };
}
/** The updater's or another process's word to this one, as the web server's door hands it over. @param {object} body */
const says=async body=>{ const answer=await holdingAnswer(await ownerKey(),async()=>body); return answer.status; };
/** @param {import('node:test').TestContext} t */
const alone=t=>t.after(async()=>{ enter('holder'); setWebPlace({as:null,holder:null,from:null,beside:null}); await says({ask:'settled'}); });

test('a page of the version before is told of the new one once, on the socket it has, when the updater says it serves for good',async t=>{
 alone(t);
 enter('follower','http://new:3000'); setWebPlace({as:'page',holder:'http://new:3000'});
 const {at}=await serving(t,signedIn,'gA');
 const page=await pageAt(t,at('gA')); assert.deepEqual(await page(),[],'nothing in the ten minutes in which the pages may go back');
 assert.equal(await says({ask:'serves',build:'gBnew'}),200); assert.deepEqual(await page(),['gBnew']);
 // The updater says so each minute: a page is told once, and one that opens its socket again is told as it does.
 await says({ask:'serves',build:'gBnew'}); assert.deepEqual(await page(),['gBnew']);
 assert.deepEqual(await (await pageAt(t,at('gA')))(),['gBnew']);
 for(const build of [undefined,'','g b','x'.repeat(200)]) assert.equal(await says({ask:'serves',build}),400);
});

test('the version that serves tells a page of neither build as it connects, never in the ten minutes, and its own pages nothing',async t=>{
 alone(t);
 enter('holder'); setWebPlace({as:'owner',from:'http://old:3000'});
 const {at}=await serving(t,signedIn,'gBnew');
 const own=await pageAt(t,at('gBnew')), slept=await pageAt(t,at('gLongAgo'));
 assert.deepEqual([await own(),await slept()],[[],[]]);
 await says({ask:'serves',build:'gBnew'}); assert.deepEqual([await own(),await slept()],[[],['gBnew']]);
 // The switch over and the version before gone: the one process there is needs nobody's word.
 await says({ask:'settled'}); assert.deepEqual(await (await pageAt(t,at('gOlderStill')))(),['gBnew']); assert.deepEqual(await own(),[]);
});

test('after the pages went back a page of the version taken back is told the one before, and a page of the serving build nothing (#5906)',async t=>{
 alone(t);
 // The process that was taken back: it had said its own build before, and follows now.
 enter('holder'); setWebPlace({as:'owner',from:'http://old:3000'});
 const {at}=await serving(t,signedIn,'gBnew');
 const page=await pageAt(t,at('gBnew')); await says({ask:'serves',build:'gBnew'}); assert.deepEqual(await page(),[]);
 enter('follower','http://old:3000'); setWebPlace({as:'page',holder:'http://old:3000',from:null});
 assert.deepEqual(await page(),[],'nothing by itself');
 for(let minute=0;minute<2;minute++) assert.equal(await says({ask:'serves',build:'gAold'}),200);
 assert.deepEqual(await page(),['gAold'],'once');
 // The same word at the version before, which holds again: its own pages are told nothing.
 enter('holder'); setWebPlace({as:'owner',holder:null,from:'http://new:3000'});
 const before=await serving(t,signedIn,'gAold'), own=await pageAt(t,before.at('gAold')), other=await pageAt(t,before.at('gBnew'));
 await says({ask:'serves',build:'gAold'}); assert.deepEqual([await own(),await other()],[[],['gAold']]);
});

test('after the pages went back no page is told anything before the updater says so, whichever way the version before holds again',async t=>{
 alone(t);
 const {at}=await serving(t,signedIn,'gA');
 enter('holder');
 // It took back from the new one, which answered; or saw it gone, and holds by itself beside its container.
 for(const place of [{from:'http://new:3000',beside:null},{from:null,beside:'http://new:3000'}]) {
  setWebPlace({as:'owner',holder:null,...place});
  assert.deepEqual([await (await pageAt(t,at('gA')))(),await (await pageAt(t,at('gBnew')))()],[[],[]]);
 }
 // Both started again within the ten minutes, this one last: it holds, and the other's container is there still.
 const other=createServer((request,response)=>{ response.end('{"phase":"page"}'); }); other.listen(0,'127.0.0.1'); await once(other,'listening'); t.after(()=>{ other.closeAllConnections(); other.close(); });
 setWebPlace({as:'owner',holder:null,beside:null,from:`http://127.0.0.1:${/** @type {any} */(other.address()).port}`}); assert.equal(await startsAs(),'owner');
 assert.deepEqual(await (await pageAt(t,at('gLongAgo')))(),[]);
 // Told before, by hand gone back after: the word is void from the moment this one begins to take back.
 enter('follower','http://new:3000'); await says({ask:'serves',build:'gBnew'});
 for(const next of /** @type {const} */(['taking','claiming','holder'])) { enter(next,next==='holder'?null:'http://new:3000'); assert.deepEqual(await (await pageAt(t,at('gA')))(),[],next); }
 // Started again by Docker, the one kept beside is a page process, and its pages are told as before.
 enter('page','http://new:3000'); assert.deepEqual(await (await pageAt(t,at('gA')))(),['gBnew']);
});
