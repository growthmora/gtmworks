import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { refuseForeignFrames as gtmworks } from '../lib/frame-ancestors.mjs';
import { refuseForeignFrames as addon } from '../addons/plan-board/frame-ancestors.mjs';

// #1954: every response gtmworks serves (scripts/web-server.mjs) and every response the Plan board Add-on serves
// (addons/plan-board/app.mjs) refuses to be framed by another site, whichever way the route wrote its head, and a policy
// of the route's own (an attachment's sandbox) is kept beside it, not replaced. The two programs are built apart (the
// Add-on's image holds its own folder alone), so each holds its own copy, and both are held to the same cases here.
const routes={
 '/set':(response)=>{ response.setHeader('Content-Type','text/plain'); response.end('set'); },
 '/written':(response)=>response.writeHead(200,{'Content-Type':'text/plain'}).end('written'),
 '/reason':(response)=>response.writeHead(201,'Made',{'Content-Type':'text/plain'}).end('reason'),
 '/flat':(response)=>response.writeHead(200,['Content-Type','text/plain','Set-Cookie','a=1','Set-Cookie','b=2']).end('flat'),
 '/implicit':(response)=>response.end('implicit'),
 '/sandboxed':(response)=>response.writeHead(200,{'Content-Security-Policy':"sandbox; default-src 'none'"}).end('sandboxed'),
 '/sandbox-set':(response)=>{ response.setHeader('Content-Security-Policy',"sandbox"); response.end('sandbox-set'); },
 '/own-ancestors':(response)=>response.writeHead(200,{'Content-Security-Policy':"frame-ancestors https://partner.example",'X-Frame-Options':'DENY'}).end('own'),
};
for(const [name,refuseForeignFrames] of [['gtmworks',gtmworks],['the Plan board Add-on',addon]]) {
 test(`${name}: every response refuses frames from another site and keeps a route's own policy`,async()=>{
  const server=createServer((request,response)=>{ refuseForeignFrames(response); routes[request.url](response); });
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const at=`http://127.0.0.1:${server.address().port}`;
  try {
   for(const path of ['/set','/written','/reason','/flat','/implicit']) {
    const answer=await fetch(`${at}${path}`);
    assert.equal(answer.headers.get('content-security-policy'),"frame-ancestors 'self'",path);
    assert.equal(answer.headers.get('x-frame-options'),'SAMEORIGIN',path);
    assert.equal(await answer.text(),path.slice(1));
   }
   const reason=await fetch(`${at}/reason`);
   assert.equal(reason.status,201); assert.equal(reason.statusText,'Made'); assert.equal(reason.headers.get('content-type'),'text/plain');
   assert.deepEqual((await fetch(`${at}/flat`)).headers.getSetCookie(),['a=1','b=2']);
   // A route's own policy stays, and the refusal is a second policy beside it: a browser enforces both.
   assert.equal((await fetch(`${at}/sandboxed`)).headers.get('content-security-policy'),"sandbox; default-src 'none', frame-ancestors 'self'");
   assert.equal((await fetch(`${at}/sandbox-set`)).headers.get('content-security-policy'),"sandbox, frame-ancestors 'self'");
   // A path given its own allowed framers (#1789's embed) keeps them: the one place to say so is that route.
   const own=await fetch(`${at}/own-ancestors`);
   assert.equal(own.headers.get('content-security-policy'),'frame-ancestors https://partner.example');
   assert.equal(own.headers.get('x-frame-options'),'DENY');
  } finally { server.close(); }
 });
}
