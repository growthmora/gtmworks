import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { docker, gatewayImage, nodeImage, present, skip } from './gateway-docker.mjs';
import nextConfig from '../next.config.mjs';

// #3788: a page whose answer head is larger than nginx's default buffer (4k or 8k) passes through the gateway whole. The
// Agent's team page, signed in, sent a `Link` preload header and the auth cookies, and the gateway answered 502 ("upstream
// sent too big header"). This runs the install's own gateway image (docker-compose.install.yml) with the very file it
// serves (scripts/install-nginx.conf) in front of a stand-in web server whose every answer carries a 12 KB head, and asks
// it through each kind of location: the plain one, an unbuffered stream, a socket's and Supabase's.
// It needs Docker: on CI a missing daemon fails it; elsewhere it is skipped, saying why.

const root=resolve(import.meta.dirname,'..');
const run=`gateway-headers-${process.pid}`;
const sleep=(/** @type {number} */ ms)=>new Promise(done=>setTimeout(done,ms));

// The head a signed-in page sends, grown, from every service the gateway passes to (web, Auth, the REST API and Storage,
// each at its port): a a `Link` header preloading many files and the auth cookie in four chunks, as
// Supabase writes a long session. 12 KB in all: past nginx's largest default (8 KB), within the buffer the gateway sets
// and within what Node's own client reads (16 KB).
const standIn=`
import { createServer } from 'node:http';
const link=Array.from({length:40},(_,n)=>'</_next/static/media/font-'+n+'-'+'a'.repeat(40)+'.woff2>; rel=preload; as="font"; crossorigin=""; type="font/woff2"').join(', ');
const cookies=Array.from({length:4},(_,n)=>'sb-gtmworks-auth-token.'+n+'=base64-'+'b'.repeat(1800)+'; Path=/; SameSite=Lax');
for(const port of process.env.PORTS.split(',')) createServer((asked,answer)=>{ asked.resume(); asked.on('end',()=>{
 answer.writeHead(200,[['content-type','text/html'],['x-asked',asked.httpVersion+' '+asked.headers.connection],['link',link],...cookies.map(cookie=>['set-cookie',cookie])]);
 answer.end('<!doctype html><p>whole</p>');
}); }).listen(Number(port));
`;

let folder='', port=0;
before(async () => {
 if(skip) return;
 assert.ok(gatewayImage&&nodeImage,'the gateway and node images are pinned');
 present(gatewayImage); present(nodeImage);
 folder=mkdtempSync(join(tmpdir(),'gateway-headers-'));
 writeFileSync(join(folder,'stand-in.mjs'),standIn);
 writeFileSync(join(folder,'default.conf'),readFileSync(join(root,'scripts/install-nginx.conf'),'utf8'));
 // The gateway's file includes the trust file its start writes (scripts/install-gateway-real-ip.sh): empty here, as the
 // test asks from no proxy.
 writeFileSync(join(folder,'real-ip.conf'),'');
 docker('network','create',run);
 docker('run','-d','--name',`${run}-web`,'--network',run,...['web','auth','rest','storage'].flatMap(name=>['--network-alias',name]),'-e','PORTS=3000,5000,9999','-v',`${join(folder,'stand-in.mjs')}:/stand-in.mjs:ro`,/** @type {string} */ (nodeImage),'node','/stand-in.mjs');
 docker('run','-d','--name',`${run}-gateway`,'--network',run,'-p','127.0.0.1::8080','-v',`${join(folder,'default.conf')}:/etc/nginx/conf.d/default.conf:ro`,'-v',`${join(folder,'real-ip.conf')}:/etc/nginx/gtmworks-real-ip.conf:ro`,gatewayImage);
 port=Number(docker('port',`${run}-gateway`,'8080/tcp').split('\n')[0].split(':').pop());
 // The stand-in listens once its container has started: asked from the gateway's container over the run's network.
 const listening=()=>spawnSync('docker',['exec',`${run}-gateway`,'wget','-qO','/dev/null','-T','1','http://web:3000/'],{stdio:'ignore'}).status===0;
 for(const end=Date.now()+30000;!listening();await sleep(100)) if(Date.now()>end) throw new Error('the stand-in never listened');
 // #3793: nginx itself binds 8080 a moment after its container starts. Any answer from the published port proves it bound,
 // a 502 included: asking for a 200 would wait out a config without the buffers and hide the `502 !== 200` below.
 const bound=()=>fetch(`http://127.0.0.1:${port}/`,{signal:AbortSignal.timeout(1000)}).then(answer=>answer.body?.cancel().then(()=>true)??true,()=>false);
 for(const end=Date.now()+30000;!await bound();await sleep(100)) if(Date.now()>end) throw new Error('the gateway never listened on 8080');
});
after(() => {
 if(skip) return;
 spawnSync('docker',['rm','-f',`${run}-gateway`,`${run}-web`],{stdio:'ignore'});
 spawnSync('docker',['network','rm',run],{stdio:'ignore'});
 if(folder) rmSync(folder,{recursive:true,force:true});
});

test('a page whose answer head passes 8 KB reaches the browser whole through every kind of gateway location (#3788)', { skip }, async () => {
 const places=[
  {what:'the Agent\'s team page (location /)',path:'/c/acme-1/team/agent-1'},
  {what:'a Company\'s Hermes dashboard (unbuffered, upgradable)',path:'/c/acme-1/hermes/'},
  {what:'the Conversation\'s live read (unbuffered)',path:'/api/conversation-live'},
  {what:'Auth',path:'/auth/v1/user'},{what:'the REST API',path:'/rest/v1/companies'},{what:'Storage',path:'/storage/v1/object/x'},
 ];
 for(const {what,path} of places) {
  const answer=await fetch(`http://127.0.0.1:${port}${path}`,{headers:{cookie:'sb-gtmworks-auth-token=base64-member'},signal:AbortSignal.timeout(20000)});
  const head=[...answer.headers].reduce((bytes,[name,value])=>bytes+name.length+value.length+4,0);
  assert.equal(answer.status,200,`${what}: answered, not refused by the gateway`);
  assert.ok(head>10000,`${what}: the head that came through is ${head} bytes`);
  assert.equal(answer.headers.getSetCookie().length,4,`${what}: every cookie came through`);
  assert.match(await answer.text(),/whole/);
 }
});

test('an answer the gateway passes on from another service than the web server is drawn as data, never as a page of gtmworks (#4858)', { skip }, async () => {
 // Every location of the file that passes to a service of the install, read from the file: one added later is held here too.
 const locations=[...readFileSync(join(root,'scripts/install-nginx.conf'),'utf8').matchAll(/^ {4}location (?:= |~ |\^~ )?(\S+) \{([\s\S]*?)(?:^ {4}\}| \})$/gm)]
  .map(([,path,block])=>({path,to:[...block.matchAll(/set \$\w+ (\w+):\d+;/g)].map(match=>match[1])}));
 assert.equal(locations.flatMap(({to})=>to).length,(readFileSync(join(root,'scripts/install-nginx.conf'),'utf8').match(/proxy_pass /g)??[]).length,'every proxy_pass of the file is in a location read here');
 const others=locations.filter(({to})=>to.some(name=>name!=='web'));
 assert.ok(others.length>=4,`the locations that pass to another service: ${others.map(({path})=>path).join(', ')}`);
 for(const {path} of others) {
  const answer=await fetch(`http://127.0.0.1:${port}${path}`,{signal:AbortSignal.timeout(20000)});
  assert.equal(answer.status,200,path); await answer.body?.cancel();
  const policies=(answer.headers.get('content-security-policy')??'').split(',').map(policy=>policy.trim());
  assert.ok(policies.includes("sandbox; default-src 'none'"),`${path}: ${policies.join(' | ')}`);
  assert.ok(policies.includes("frame-ancestors 'self'"),`${path}: ${policies.join(' | ')}`);
  assert.equal(answer.headers.get('x-content-type-options'),'nosniff',path);
 }
});

test('a request goes to the service behind on a connection of its own, closed after its answer, whatever the pinned nginx does by itself (#3651)', { skip }, async () => {
 for(const [path,asked] of [['/c/acme-1/team/agent-1','1.0 undefined'],['/auth/v1/user','1.0 undefined'],['/rest/v1/companies','1.0 undefined'],['/storage/v1/object/x','1.0 undefined'],['/api/conversation-live','1.1 close']]) {
  const answer=await fetch(`http://127.0.0.1:${port}${path}`,{signal:AbortSignal.timeout(20000)}); await answer.body?.cancel();
  assert.equal(answer.headers.get('x-asked'),asked,path);
 }
});

test('the `Link` header a page sends is held to 1000 bytes, where Next allows 6000 (#3788)', () => {
 // Next's own default would let it alone fill most of nginx's 8 KB, before a single cookie.
 assert.equal(nextConfig.reactMaxHeadersLength,1000);
});
