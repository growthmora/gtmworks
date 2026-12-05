import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { PassThrough } from 'node:stream';
import { heldSockets } from '../lib/held-sockets.mjs';
import { joinedSocket } from '../lib/joined-socket.mjs';

// The sockets gtmworks carries behind a gate (#870, #1366) while their far side is still being asked: a browser whose
// right ends in that wait, or who goes away in it, leaves nothing open on either side.
const signedIn={token:'a-session',expiresAt:Date.now()+60000};

test('a browser socket still waiting for its far side is closed once the person\'s right is gone',{timeout:10000},async()=>{
 const join=heldSockets(async()=>false);
 const browser=new PassThrough();
 const joined=join(signedIn,'a-company',browser,'viewer');
 const started=Date.now();
 await new Promise(resolve=>browser.once('close',resolve));
 assert.ok(Date.now()-started<5000,`closed after ${Date.now()-started} ms`);
 // A far side that switches only now is closed, not kept.
 const far=new PassThrough();
 joined(far);
 assert.equal(far.destroyed,true);
});

test('a browser that goes away while the far side is asked stops the ask, and is answered with nothing',{timeout:10000},async()=>{
 /** @type {import('node:net').Socket|null} */
 let asked=null;
 const farClosed=new Promise(resolve=>{
  const server=createServer();
  server.on('upgrade',(_request,socket)=>{ asked=socket; socket.on('error',()=>{}); socket.resume(); socket.once('end',()=>{ socket.destroy(); server.close(); resolve(true); }); });
  server.listen(0,'127.0.0.1',()=>{
   const {port}=/** @type {import('node:net').AddressInfo} */(server.address());
   const browser=new PassThrough();
   const result=joinedSocket(new URL(`http://127.0.0.1:${port}/live`),{connection:'Upgrade',upgrade:'websocket'},browser,Buffer.alloc(0));
   const wait=setInterval(()=>{ if(asked) { clearInterval(wait); browser.destroy(); } },10);
   void result.then(far=>assert.equal(far,null));
  });
 });
 assert.equal(await farClosed,true);
});
