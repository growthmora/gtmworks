import { test } from 'node:test';
import assert from 'node:assert/strict';
import { globSync } from 'node:fs';
import { createRequire } from 'node:module';
import { createServer, request } from 'node:http';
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
// A Plan card's embed view (#1789): the card's own page in the Add-On, at gtmworks's address and through the gate, and
// paths that only look like one, which stay refused. `own` is the program that serves `/c/<card>` itself.
const card='0a1b2c3d-4e5f-4061-8273-8495a6b7c8d9';
const embedPaths={
 gtmworks:[`/c/rs-learning/plan/addon/c/${card}?embed`],
 'the Plan board Add-on':[`/c/${card}?embed`],
};
const refusedPaths=[`/c/${card}`,`/b/${card}?embed`,`/c/rs-learning/plan/b/${card}?embed`,`/c/rs-learning/plan/c/${card}`,
 `/c/rs-learning/plan/c/${card}?embed`,`/c/rs-learning/plan/addon/c/${card}`,`/c/rs-learning/plan/x/c/${card}?embed`,
 `/c/rs-learning/plan/addon/x/c/${card}?embed`,`/c/rs-learning/plan/c/${card}/embed`];
for(const path of [...new Set([...Object.values(embedPaths).flat(),...refusedPaths,`/c/${card}?embed`])]) routes[path]=response=>response.writeHead(200,{'Content-Type':'text/html'}).end('embed');
for(const [name,refuseForeignFrames,own] of [['gtmworks',gtmworks,false],['the Plan board Add-on',addon,true]]) {
 // Only the program that serves the card at `/c/<card>` itself opens it there; gtmworks's `/c/<card>` is a Company page.
 const refused=own?refusedPaths:[...refusedPaths,`/c/${card}?embed`];
 test(`${name}: every response refuses frames from another site and keeps a route's own policy`,async()=>{
  const server=createServer((request,response)=>{ refuseForeignFrames(response,request.url,own); routes[request.url](response); });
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
   // A Plan card's embed view alone may be framed by another site (#1789): its `frame-ancestors *` and no
   // X-Frame-Options, which no browser reads over a policy. Any other path says `self` and SAMEORIGIN, even one that
   // only ends like the card's address.
   for(const path of embedPaths[name]) {
    const answer=await fetch(`${at}${path}`);
    assert.equal(answer.headers.get('content-security-policy'),'frame-ancestors *',path);
    assert.equal(answer.headers.get('x-frame-options'),null,path);
   }
   for(const path of refused) {
    const answer=await fetch(`${at}${path}`);
    assert.equal(answer.headers.get('content-security-policy'),"frame-ancestors 'self'",path);
    assert.equal(answer.headers.get('x-frame-options'),'SAMEORIGIN',path);
   }
  } finally { server.close(); }
 });
}

test('a request target that does not parse is refused as any other, not thrown out of the request listener (#1789)',async()=>{
 const server=createServer((request,response)=>{ // A target of its own, sent as it is: `//?embed` parses as no URL.
  assert.equal(request.url,'//?embed');
  gtmworks(response,request.url,false);
  response.writeHead(200,{'Content-Type':'text/plain'}).end('made');
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const port=/** @type {import('node:net').AddressInfo} */(server.address()).port;
 const answer=await new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path:'//?embed'},(answered)=>{ answered.resume(); answered.on('end',()=>resolve(answered)); });
  asked.on('error',reject); asked.end();
 });
 try {
  assert.equal(answer.statusCode,200);
  assert.equal(answer.headers['content-security-policy'],"frame-ancestors 'self'");
  assert.equal(answer.headers['x-frame-options'],'SAMEORIGIN');
 } finally { server.close(); }
});

test('the Add-on\'s copy is the same code as gtmworks\'s, below its own head',()=>{
 const code=path=>{ const text=readFileSync(path,'utf8'); return text.slice(text.indexOf('const refusal')); };
 assert.equal(code('addons/plan-board/frame-ancestors.mjs'),code('lib/frame-ancestors.mjs'));
});

test('every page draws its pictures, fonts and stylesheets from gtmworks alone, and the programs behind their gates keep their own',async()=>{
 const {default:nextConfig,drawnFromHere}=await import('../next.config.mjs');
 const {pathToRegexp}=createRequire(import.meta.url)('next/dist/compiled/path-to-regexp');
 const rules=(await nextConfig.headers?.()??[]).map(({source,headers})=>({at:pathToRegexp(source),policy:headers.find(({key})=>key==='Content-Security-Policy')?.value}));
 const policyOf=(/** @type {string} */ path)=>rules.filter(({at,policy})=>policy&&at.test(path)).map(({policy})=>policy);
 // Each page of the app, read from its files, so one added later is held too.
 const pages=globSync('app/**/page.tsx').map(file=>`/${file.split('/').slice(1,-1).filter(part=>!part.startsWith('(')).flatMap(part=>part.startsWith('[[')?[]:part.startsWith('[')?['a-1']:[part]).join('/')}`);
 assert.ok(pages.length>5&&pages.includes('/c/a-1')&&pages.includes('/sign-in'),pages.join(' '));
 for(const page of [...pages,'/c/a-1/chat/b','/c/a-1/plan/b/c','/c/hermes/chat']) assert.deepEqual(policyOf(page),[drawnFromHere],page);
 for(const program of ['/c/a-1/hermes','/c/a-1/hermes/assets/x.js','/c/a-1/plan/addon','/c/a-1/plan/addon/b/1','/api/agent-files','/_next/static/x.js']) assert.deepEqual(policyOf(program),[],program);
 // A route of a Company answers a file or a program, not a page, and says its own policy: Next would put the page's in its place.
 const answers=globSync('app/c/**/route.ts').map(file=>`/${file.split('/').slice(1,-1).flatMap(part=>part.startsWith('[[')?[]:part.startsWith('[')?['a-1']:[part]).join('/')}`);
 assert.ok(answers.includes('/c/a-1/files/board/a-1/a-1')&&answers.includes('/c/a-1/agent-files/a-1'),answers.join(' '));
 for(const answer of answers) assert.deepEqual(policyOf(answer),[],answer);
 const said=Object.fromEntries(drawnFromHere.split('; ').map(rule=>[rule.split(' ')[0],rule.split(' ').slice(1).join(' ')]));
 assert.deepEqual(said,{'img-src':"'self' data: blob:",'font-src':"'self' data:",'style-src':"'self' 'unsafe-inline'"});
});
