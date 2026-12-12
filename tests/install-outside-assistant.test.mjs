import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { load } from 'js-yaml';
import { installJob } from './install-job.mjs';

// scripts/check-install-outside-assistant.mjs runs in the install proof against a real install's gateway and Supabase
// Auth (#3065). Here it runs against a stand-in for that install: once as a well-configured install answers, and once
// with each fault a client meets, the reported one first (Auth's metadata with a blank issuer and relative endpoints).
const slug='proxy-company-1', clientIds=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002'];
const session={access_token:'person-token',refresh_token:'person-refresh',user:{id:'p'}};
const secrets=['person-token','person-refresh','assistant-token','assistant-refresh','the-code','earlier-token','earlier-refresh',...clientIds,'proxy-owner-password'];

function install(fault='') {
 const authorizations=new Map(), grants=new Set(), codes=new Map();
 let registered=0;
 const server=createServer(async (request,response)=>{
  const origin=`http://127.0.0.1:${server.address().port}`, url=new URL(request.url,origin), issuer=`${origin}/auth/v1`;
  let body=''; for await(const chunk of request) body+=chunk;
  const send=(status,headers={},text='')=>{ response.writeHead(status,headers); response.end(text); };
  const json=(value,status=200)=>send(status,{'content-type':'application/json'},JSON.stringify(value));
  const signedIn=(request.headers.cookie||'').includes(`sb-gtmworks-auth-token=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`);
  const bearer=(request.headers.authorization||'').replace(/^Bearer /,'');
  // Supabase Auth's metadata, as GoTrue builds it from GOTRUE_JWT_ISSUER: blank, every endpoint is relative.
  const base=fault==='blank issuer'?'':fault==='other issuer'?'http://localhost:9999':issuer;
  const metadata={issuer:base,authorization_endpoint:`${base}/oauth/authorize`,token_endpoint:`${base}/oauth/token`,
   registration_endpoint:`${base}/oauth/clients/register`,jwks_uri:`${base}/.well-known/jwks.json`,code_challenge_methods_supported:['S256','plain']};
  if(url.pathname==='/mcp') {
   const challenge=error=>send(401,{'www-authenticate':`Bearer ${error}resource_metadata="${origin}/.well-known/oauth-protected-resource"`});
   if(!bearer) return challenge('');
   if(!grants.has(bearer)) return challenge('error="invalid_token", ');
   const call=JSON.parse(body);
   if(call.method==='initialize') return json({jsonrpc:'2.0',id:call.id,result:{protocolVersion:'2025-06-18',capabilities:{tools:{}},serverInfo:{name:'gtmworks',version:'source'}}});
   return json({jsonrpc:'2.0',id:call.id,result:{content:[{type:'text',text:JSON.stringify({companies:[{slug,name:'Proxy Company'}]})}]}});
  }
  if(url.pathname==='/.well-known/oauth-protected-resource') return json({resource:`${origin}/mcp`,authorization_servers:[fault==='trailing slash'?`${issuer}/`:issuer]});
  if(url.pathname==='/.well-known/oauth-authorization-server/auth/v1') return json(metadata);
  if(url.pathname==='/auth/v1/.well-known/openid-configuration') return json(metadata);
  if(url.pathname==='/auth/v1/.well-known/jwks.json') return json({keys:[]});
  if(url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password') return json(session);
  if(url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='refresh_token') return JSON.parse(body).refresh_token==='earlier-refresh'?json(session):json({error:'invalid_grant'},400);
  if(url.pathname==='/auth/v1/user') return bearer==='earlier-token'?json({id:'p'}):json({error:'bad_jwt'},401);
  if(url.pathname==='/auth/v1/oauth/clients/register'&&request.method==='POST') return json({client_id:clientIds[registered++]},201);
  if(url.pathname==='/auth/v1/oauth/authorize') {
   const id=`auth-${authorizations.size}`;
   authorizations.set(id,Object.fromEntries(url.searchParams));
   return send(302,{location:fault==='no consent'?`${origin}/auth/v1/error`:`${origin}/oauth/consent?authorization_id=${id}`});
  }
  if(url.pathname==='/oauth/consent'&&request.method==='GET') {
   const id=url.searchParams.get('authorization_id');
   if(!signedIn) return send(307,{location:`/sign-in?next=${encodeURIComponent(`/oauth/consent?authorization_id=${id}`)}`});
   const name=authorizations.get(id).client_id===clientIds[0]?'Check Assistant':'Denied Assistant';
   return send(200,{'content-type':'text/html'},`<h1>${name} wants to act as you</h1><form action="" encType="multipart/form-data" method="POST"><input type="hidden" name="$ACTION_ID_abc"/><input type="hidden" name="authorization_id" value="${id}"/><button class="btn btn--primary" value="approve" name="decision">Approve</button><button class="btn btn--secondary" value="deny" name="decision">Deny</button></form>`);
  }
  if(url.pathname==='/oauth/consent'&&request.method==='POST') {
   assert.ok(signedIn&&request.headers.origin===origin&&body.includes('$ACTION_ID_abc'),'the decision is the signed-in form, sent from the origin');
   const id=/name="authorization_id"\r\n\r\n([^\r]+)/.exec(body)[1], asked=authorizations.get(id);
   if(/name="decision"\r\n\r\ndeny/.test(body)) return send(303,{location:`${asked.redirect_uri}?error=access_denied&state=${asked.state}${fault==='code on deny'?'&code=the-code':''}`});
   codes.set('the-code',asked);
   return send(303,{location:`${asked.redirect_uri}?code=the-code&state=${asked.state}`});
  }
  if(url.pathname==='/auth/v1/oauth/token') {
   const form=new URLSearchParams(body);
   if(form.get('grant_type')==='authorization_code'&&codes.has(form.get('code'))) { grants.add('assistant-token'); return json({access_token:'assistant-token',refresh_token:'assistant-refresh'}); }
   if(form.get('grant_type')==='refresh_token'&&grants.has('assistant-token')) return json({access_token:'assistant-token'});
   return json({error:'invalid_grant'},400);
  }
  if(url.pathname===`/api/account/assistants/${clientIds[0]}`&&request.method==='DELETE'&&signedIn) { if(fault!=='revoke kept') grants.clear(); return json({revoked:true}); }
  if(url.pathname===`/c/${slug}/home`) return signedIn?send(200,{},'<h1>Proxy Company</h1>'):send(307,{location:'/sign-in'});
  send(404);
 });
 return new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(server)));
}

async function check(server,env={}) {
 const child=spawn(process.execPath,['--input-type=module','-'],{env:{...process.env,APP_ORIGIN:`http://127.0.0.1:${server.address().port}`,
  NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon',SIGN_IN_EMAIL:'proxy-owner@example.com',SIGN_IN_PASSWORD:'proxy-owner-password',COMPANY:'Proxy Company',...env}});
 let output=''; child.stdout.on('data',data=>output+=data); child.stderr.on('data',data=>output+=data);
 child.stdin.end(readFileSync('scripts/check-install-outside-assistant.mjs'));
 const status=await new Promise(resolve=>child.on('close',resolve));
 server.close();
 return {status,output};
}

test('a client finds sign-in from /mcp alone, reaches consent, lists the Companies once approved, is told access_denied once denied and refused once revoked, and an earlier session still reads', async () => {
 const {status,output}=await check(await install(),{EARLIER_ACCESS_TOKEN:'earlier-token',EARLIER_REFRESH_TOKEN:'earlier-refresh'});
 assert.equal(status,0,output);
 for(const line of ['Discovery: /mcp names','Consent: registered, signed in, approved','Denial:','Revocation:','Ordinary sign-in:','Earlier session:']) assert.ok(output.includes(line),`${line}\n${output}`);
 for(const secret of secrets) assert.ok(!output.includes(secret),`the output holds no ${secret}`);
});

for(const [fault,said] of [['blank issuer','the issuer is the protected resource\'s authorization server, not ""'],['other issuer','not "http://localhost:9999"'],
 ['trailing slash','with no trailing slash'],['no consent','reaches gtmworks\'s consent page'],['code on deny','Deny gives the client no code'],
 ['revoke kept','a revoked assistant is refused at /mcp']]) {
 test(`the check fails an install with ${fault}, and prints no secret as it fails`, async () => {
  const {status,output}=await check(await install(fault));
  assert.notEqual(status,0,output);
  assert.ok(output.includes(said),output);
  for(const secret of secrets) assert.ok(!output.includes(secret),`the failure holds no ${secret}:\n${output}`);
 });
}

test('the install advertises its own public Auth address as the issuer, on a fresh install and an update alike', () => {
 const auth=load(readFileSync('docker-compose.install.yml','utf8')).services.auth.environment;
 // APP_ORIGIN is a bare origin (scripts/install.sh, lib/install-env.mjs checks SUPABASE_PUBLIC_URL equals it), so the
 // issuer has no trailing slash and equals the address /mcp's metadata names (lib/outside-assistant.mjs).
 assert.equal(auth.GOTRUE_JWT_ISSUER,'${APP_ORIGIN:?Run scripts/install.sh}/auth/v1','never blank: a blank issuer is the reported fault');
 assert.equal(auth.API_EXTERNAL_URL,'${SUPABASE_PUBLIC_URL}/auth/v1');
});

test('the check keeps a session for the caller only when asked, as two lines and nothing else', async () => {
 const {status,output}=await check(await install(),{CHECK_STEP:'session'});
 assert.equal(status,0,output);
 assert.equal(output,'EARLIER_ACCESS_TOKEN=person-token\nEARLIER_REFRESH_TOKEN=person-refresh\n');
});

// The proof's text as the install job runs it (tests/install-job.mjs), and one area of it.
const proof=installJob().steps.find(step=>step.name==='the install proof').run;
const areaOf=name=>proof.slice(proof.indexOf(`\n${name}() {`),proof.indexOf('\n}\n',proof.indexOf(`\n${name}() {`)));

test('the install proof runs the check on the proxy area\'s fresh install and on the release-update area\'s updated one, with a session made before the update', () => {
 assert.match(areaOf('outside_assistant_check'),/node --input-type=module - < "\$root\/scripts\/check-install-outside-assistant\.mjs"/,'one helper runs the check');
 assert.match(areaOf('proxy'),/outside_assistant_check "\$public" --add-host app\.gtmworks\.test:127\.0\.0\.1 [^\n]*NODE_EXTRA_CA_CERTS=\/ca\.crt/,'the proxy area runs it through the HTTPS proxy');
 const update=areaOf('stable_release_update');
 const kept=update.indexOf('(umask 077; outside_assistant_check http://localhost:3000 -e CHECK_STEP=session > earlier-session.env)');
 const updated=update.indexOf('sh install.sh update'), checked=update.indexOf('outside_assistant_check http://localhost:3000 --env-file earlier-session.env');
 assert.ok(kept>0&&kept<updated&&updated<checked,'the session is kept, readable by no one else, before the update, and the check runs after it with that session');
 assert.ok(update.indexOf('rm -f earlier-session.env',checked)>checked,'the kept session is removed once read');
});
