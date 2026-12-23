import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { docker, gatewayImage, nodeImage, present, skip } from './gateway-docker.mjs';

// An Outside assistant's token at the install's gateway (#2134, ADR 0051, item 1): Auth and Storage take it for the reads
// its connection needs and nothing else, and a person's own sign-in passes everywhere it did. nginx tells the two apart by
// the claim that names the OAuth client, as base64url writes it, so the token is tried with the claim at each place it can
// start. The install's own gateway image runs the very file it serves, before a stand-in that answers every request 200.
// It needs Docker: on CI a missing daemon fails it; elsewhere it is skipped, saying why.

const root=resolve(import.meta.dirname,'..');
const run=`gateway-assistant-${process.pid}`;
const sleep=(/** @type {number} */ ms)=>new Promise(done=>setTimeout(done,ms));
const encoded=(/** @type {object} */ value)=>Buffer.from(JSON.stringify(value)).toString('base64url');
/** A token as Auth writes one: the claims in Auth's order, with an email of a length of its own before the client's id. */
const token=(/** @type {string} */ email,/** @type {object} */ rest={})=>`${encoded({alg:'HS256',typ:'JWT'})}.${encoded({iss:'https://app.example.test/auth/v1',sub:'20000000-0000-0000-0000-000000000001',aud:'authenticated',email,role:'authenticated',...rest})}.c2lnbmF0dXJl`;
const client={client_id:'c2135000-0000-4000-8000-000000000001',scope:'email'};
/** The same token signed by the install's own ES256 key (#4456): its head is longer and names the key. */
const signedByKey=(/** @type {string} */ email)=>[encoded({alg:'ES256',kid:'2dfa070d-279e-405a-939f-afd2b9c3b96a',typ:'JWT'}),...token(email,{...client,scope:'openid email offline_access'}).split('.').slice(1)].join('.');
/** The ID token a client that asks for `openid` is given beside it, as Auth writes one: Auth takes its signature too. */
const idToken=(/** @type {string} */ email)=>[signedByKey(email).split('.')[0],encoded({iss:'https://app.example.test/auth/v1',sub:'20000000-0000-0000-0000-000000000001',aud:client.client_id,exp:1798043676,iat:1798040076,auth_time:1798040076,email,email_verified:true,phone_number_verified:false,client_id:client.client_id}),'c2lnbmF0dXJl'].join('.');
const emails=['a@example.com','ab@example.com','abc@example.com'];

let folder='', port=0;
before(async () => {
 if(skip) return;
 assert.ok(gatewayImage&&nodeImage,'the gateway and node images are pinned');
 present(gatewayImage); present(nodeImage);
 folder=mkdtempSync(join(tmpdir(),'gateway-assistant-'));
 writeFileSync(join(folder,'stand-in.mjs'),`import { createServer } from 'node:http';\nfor(const port of [3000,5000,9999]) createServer((asked,answer)=>{ asked.resume(); asked.on('end',()=>answer.end('passed')); }).listen(port);\n`);
 writeFileSync(join(folder,'default.conf'),readFileSync(join(root,'scripts/install-nginx.conf'),'utf8'));
 writeFileSync(join(folder,'real-ip.conf'),'');
 docker('network','create',run);
 docker('run','-d','--name',`${run}-web`,'--network',run,...['web','auth','rest','storage'].flatMap(name=>['--network-alias',name]),'-v',`${join(folder,'stand-in.mjs')}:/stand-in.mjs:ro`,/** @type {string} */ (nodeImage),'node','/stand-in.mjs');
 docker('run','-d','--name',`${run}-gateway`,'--network',run,'-p','127.0.0.1::8080','-v',`${join(folder,'default.conf')}:/etc/nginx/conf.d/default.conf:ro`,'-v',`${join(folder,'real-ip.conf')}:/etc/nginx/gtmworks-real-ip.conf:ro`,gatewayImage);
 port=Number(docker('port',`${run}-gateway`,'8080/tcp').split('\n')[0].split(':').pop());
 const passes=()=>fetch(`http://127.0.0.1:${port}/`,{signal:AbortSignal.timeout(1000)}).then(async answer=>{ await answer.text(); return answer.ok; },()=>false);
 for(const end=Date.now()+30000;!await passes();await sleep(100)) if(Date.now()>end) throw new Error('the gateway never passed a request on');
});
after(() => {
 if(skip) return;
 spawnSync('docker',['rm','-f',`${run}-gateway`,`${run}-web`],{stdio:'ignore'});
 spawnSync('docker',['network','rm',run],{stdio:'ignore'});
 if(folder) rmSync(folder,{recursive:true,force:true});
});

const asked=async (/** @type {string} */ method,/** @type {string} */ path,/** @type {string} */ bearer)=>{
 const answer=await fetch(`http://127.0.0.1:${port}${path}`,{method,headers:bearer?{authorization:`Bearer ${bearer}`}:{}});
 await answer.text();
 return answer.status;
};
const acts=[['PUT','/auth/v1/user'],['POST','/auth/v1/factors'],['POST','/auth/v1/logout'],['DELETE','/auth/v1/user/oauth/grants'],['POST','/auth/v1/oauth/authorizations/x/consent'],
 ['GET','/auth/v1/oauth/authorizations/x'],['GET','/auth/v1/reauthenticate'],['GET','/storage/v1/object/authenticated/creatives/x'],['POST','/storage/v1/object/creatives/x']];
const reads=[['GET','/auth/v1/user'],['GET','/auth/v1/user/oauth/grants'],['GET','/auth/v1/oauth/userinfo'],['POST','/mcp']];

test('an assistant\'s token passes the gateway for the reads its connection needs and is refused for every other request to Auth and Storage', { skip }, async () => {
 const starts=new Set(emails.map(email=>Buffer.from(token(email,client).split('.')[1],'base64url').toString().indexOf('"client_id"')%3));
 assert.equal(starts.size,3,'the claim is tried at each of its three places in base64url');
 assert.equal(new Set(emails.map(email=>Buffer.from(idToken(email).split('.')[1],'base64url').toString().indexOf('"client_id"')%3)).size,3,'in an ID token too');
 for(const email of emails) {
  for(const [kind,bearer] of [['secret-signed',token(email,client)],['key-signed',signedByKey(email)],['ID',idToken(email)]]) {
   for(const [method,path] of acts) assert.equal(await asked(method,path,bearer),403,`${method} ${path} with ${email}'s assistant's ${kind} token`);
   for(const [method,path] of reads) assert.equal(await asked(method,path,bearer),200,`${method} ${path} with ${email}'s assistant's ${kind} token`);
  }
 }
});

test('a person\'s own sign-in, and a request with none, pass the gateway as before', { skip }, async () => {
 for(const bearer of [...emails.map(email=>token(email)),token('client_id@example.com',{user_metadata:{note:'client_id'}}),''])
  for(const [method,path] of [...acts,...reads]) assert.equal(await asked(method,path,bearer),200,`${method} ${path}`);
});
