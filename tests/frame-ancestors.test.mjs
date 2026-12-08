import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import { refuseForeignFrames as gtmworks } from '../lib/frame-ancestors.mjs';
import { refuseForeignFrames as addon } from '../addons/plan-board/frame-ancestors.mjs';

// #1954: every response gtmworks serves (scripts/web-server.mjs) and every response the Plan board Add-on serves
// (addons/plan-board/app.mjs) refuses to be framed by another site, whichever way the route wrote its head, and a policy
// of the route's own (an attachment's sandbox) is kept beside it, not replaced. The two programs are built apart (the
// Add-on's image holds its own folder alone), so each holds its own copy, and both are held to the same cases and the same code here.
const routes={
 '/set':(response)=>{ response.setHeader('Content-Type','text/plain'); response.end('set'); },
 '/written':(response)=>response.writeHead(200,{'Content-Type':'text/plain'}).end('written'),
 '/reason':(response)=>response.writeHead(201,'Made',{'Content-Type':'text/plain'}).end('reason'),
 '/flat':(response)=>response.writeHead(200,['Content-Type','text/plain','Set-Cookie','a=1','Set-Cookie','b=2']).end('flat'),
 '/implicit':(response)=>response.end('implicit'),
 '/sandboxed':(response)=>response.writeHead(200,{'Content-Security-Policy':"sandbox; default-src 'none'"}).end('sandboxed'),
 '/sandbox-set':(response)=>{ response.setHeader('Content-Security-Policy',"sandbox"); response.end('sandbox-set'); },
 '/replaced':(response)=>{ response.setHeader('Content-Type','text/html'); response.writeHead(200,['Content-Type','text/plain']).end('replaced'); },
 '/no-reason':(response)=>response.writeHead(200,undefined,{'Content-Type':'text/plain'}).end('no-reason'),
 '/opened':(response)=>response.writeHead(200,{'Content-Security-Policy':'frame-ancestors *','X-Frame-Options':'ALLOWALL'}).end('opened'),
 '/denied':(response)=>response.writeHead(200,{'X-Frame-Options':'DENY'}).end('denied'),
 '/passed-on':(response)=>response.writeHead(200,{'Content-Security-Policy':"default-src 'none'; sandbox, frame-ancestors 'self'"}).end('passed-on'),
};
// A Plan card's embed view (#1789), at the Add-on's address and at gtmworks's, and paths that say `embed` but are no card.
const card='0a1b2c3d-4e5f-4061-8273-8495a6b7c8d9';
const framablePaths=[`/c/${card}?embed`,`/c/rs-learning/plan/c/${card}?embed`];
const refusedPaths=[`/c/${card}`,`/b/${card}?embed`,`/c/rs-learning/plan/b/${card}?embed`,`/c/rs-learning/plan/c/${card}`];
for(const path of [...framablePaths,...refusedPaths]) routes[path]=response=>response.writeHead(200,{'Content-Type':'text/html'}).end('embed');
for(const [name,refuseForeignFrames] of [['gtmworks',gtmworks],['the Plan board Add-on',addon]]) {
 test(`${name}: every response refuses frames from another site and keeps a route's own policy`,async()=>{
  const server=createServer((request,response)=>{ refuseForeignFrames(response,request.url); routes[request.url](response); });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const at=`http://127.0.0.1:${server.address().port}`;
  try {
   for(const path of ['/set','/written','/reason','/flat','/implicit','/replaced','/no-reason']) {
    const answer=await fetch(`${at}${path}`);
    assert.equal(answer.headers.get('content-security-policy'),"frame-ancestors 'self'",path);
    assert.equal(answer.headers.get('x-frame-options'),'SAMEORIGIN',path);
    assert.equal(await answer.text(),path.slice(1));
   }
   const reason=await fetch(`${at}/reason`);
   assert.equal(reason.status,201); assert.equal(reason.statusText,'Made'); assert.equal(reason.headers.get('content-type'),'text/plain');
   assert.deepEqual((await fetch(`${at}/flat`)).headers.getSetCookie(),['a=1','b=2']);
   // A list's name replaces the value set before it, as Node's own head does.
   assert.equal((await fetch(`${at}/replaced`)).headers.get('content-type'),'text/plain');
   assert.equal((await fetch(`${at}/no-reason`)).headers.get('content-type'),'text/plain');
   // A route's own policy stays, and the refusal is a second policy beside it: a browser enforces both.
   assert.equal((await fetch(`${at}/sandboxed`)).headers.get('content-security-policy'),"sandbox; default-src 'none', frame-ancestors 'self'");
   assert.equal((await fetch(`${at}/sandbox-set`)).headers.get('content-security-policy'),"sandbox, frame-ancestors 'self'");
   // Nothing a route or an answer passed on writes opens a frame: its own frame-ancestors is enforced beside the refusal,
   // which still holds, and X-Frame-Options is SAMEORIGIN unless the route's is the stricter DENY, kept as
   // frame-ancestors 'none' so a newer browser, which reads the policy over X-Frame-Options, does not loosen it.
   const opened=await fetch(`${at}/opened`);
   assert.equal(opened.headers.get('content-security-policy'),"frame-ancestors *, frame-ancestors 'self'");
   assert.equal(opened.headers.get('x-frame-options'),'SAMEORIGIN');
   const denied=await fetch(`${at}/denied`);
   assert.equal(denied.headers.get('x-frame-options'),'DENY');
   assert.equal(denied.headers.get('content-security-policy'),"frame-ancestors 'none'");
   // An answer passed on that already refuses (the Add-on's, through the gate) is not given the refusal twice.
   assert.equal((await fetch(`${at}/passed-on`)).headers.get('content-security-policy'),"default-src 'none'; sandbox, frame-ancestors 'self'");
   // A Plan card's embed view alone may be framed by another site (#1789), at the Add-on's address and at gtmworks's:
   // its `frame-ancestors *` and no X-Frame-Options, which no browser reads over a policy. Any other path says `self`
   // and SAMEORIGIN, `embed` in its query or not.
   for(const path of framablePaths) {
    const answer=await fetch(`${at}${path}`);
    assert.equal(answer.headers.get('content-security-policy'),'frame-ancestors *',path);
    assert.equal(answer.headers.get('x-frame-options'),null,path);
   }
   for(const path of refusedPaths) {
    const answer=await fetch(`${at}${path}`);
    assert.equal(answer.headers.get('content-security-policy'),"frame-ancestors 'self'",path);
    assert.equal(answer.headers.get('x-frame-options'),'SAMEORIGIN',path);
   }
  } finally { server.close(); }
 });
}

test('the Add-on\'s copy is the same code as gtmworks\'s, below its own head',()=>{
 const code=path=>{ const text=readFileSync(path,'utf8'); return text.slice(text.indexOf('const refusal')); };
 assert.equal(code('addons/plan-board/frame-ancestors.mjs'),code('lib/frame-ancestors.mjs'));
});
