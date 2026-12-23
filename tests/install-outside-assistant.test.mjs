import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { generateKeyPairSync, sign } from 'node:crypto';
import { spawn } from 'node:child_process';
import { load } from 'js-yaml';
import { generateInstallEnv, missingInstallEnv, validateInstallEnv } from '../lib/install-env.mjs';
import { installJob } from './install-job.mjs';

// scripts/check-install-outside-assistant.mjs runs in the install proof against a real install's gateway and Supabase
// Auth (#3065). Here it runs against a stand-in for that install: once as a well-configured install answers, and once
// with each fault a client meets, the reported one first (Auth's metadata with a blank issuer and relative endpoints).
const slug='proxy-company-1', clientIds=['10000000-0000-4000-8000-000000000001','10000000-0000-4000-8000-000000000002','10000000-0000-4000-8000-000000000003'];
const clientNames=['Check Assistant','OpenID Assistant','Denied Assistant'];
const session={access_token:'person-token',refresh_token:'person-refresh',user:{id:'p'}};
const secrets=['person-token','person-refresh','assistant-token','assistant-refresh','the-code','earlier-token','earlier-refresh','service-key','id-signature',...clientIds,'proxy-owner-password'];
const part=value=>Buffer.from(JSON.stringify(value)).toString('base64url');

function install(fault='') {
 const authorizations=new Map(), grants=new Set(), codes=new Map();
 let registered=0;
 // Auth's own signing key, and the public half its key set publishes.
 const pair=generateKeyPairSync('ec',{namedCurve:'P-256'});
 const published={...pair.publicKey.export({format:'jwk'}),kid:'install-key',alg:'ES256',use:'sig',key_ops:['verify']};
 const idToken=(issuer,client)=>{
  const body=`${part({alg:'ES256',kid:'install-key',typ:'JWT'})}.${part({iss:issuer,sub:session.user.id,aud:client,exp:Math.floor(Date.now()/1000)+3600,client_id:client})}`;
  const signer=fault==='another key'?generateKeyPairSync('ec',{namedCurve:'P-256'}).privateKey:pair.privateKey;
  return `${body}.${sign('sha256',Buffer.from(body),{key:signer,dsaEncoding:'ieee-p1363'}).toString('base64url')}`;
 };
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
  // The gateway's own refusal of an assistant's token, a page, before Auth or Storage is asked.
  const assistants=bearer==='assistant-token'||(bearer.split('.').length===3&&fault!=='ID token let through');
  if(assistants&&(request.method==='PUT'&&url.pathname==='/auth/v1/user'||url.pathname.startsWith('/storage/v1/object/'))) return send(403,{'content-type':'text/html'},'<h1>403 Forbidden</h1>');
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
  if(url.pathname==='/auth/v1/.well-known/jwks.json') return json({keys:fault==='no key published'?[]:[published]});
  if(url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='password') return json(session);
  if(url.pathname==='/auth/v1/token'&&url.searchParams.get('grant_type')==='refresh_token') return JSON.parse(body).refresh_token==='earlier-refresh'?json(session):json({error:'invalid_grant'},400);
  if(url.pathname==='/auth/v1/user') return bearer==='earlier-token'?json({id:'p'}):json({msg:bearer==='anon'?'invalid claim: missing sub claim':'signature is invalid'},403);
  // The keys made with the install's secret, and every session, pass at Auth, the database's API and Storage.
  const held=[...(fault==='secret refused'?[]:['anon','service-key','earlier-token']),'person-token'];
  if(url.pathname==='/auth/v1/admin/users') return json({users:[]},bearer==='service-key'?200:403);
  if(url.pathname==='/rest/v1/') return json({},held.includes(bearer)?200:401);
  if(url.pathname==='/storage/v1/bucket') return json([],held.includes(bearer)?200:400);
  if(url.pathname==='/auth/v1/oauth/clients/register'&&request.method==='POST') return json({client_id:clientIds[registered++]},201);
  if(url.pathname==='/auth/v1/oauth/authorize') {
   const id=`auth-${authorizations.size}`;
   authorizations.set(id,Object.fromEntries(url.searchParams));
   return send(302,{location:fault==='no consent'?`${origin}/auth/v1/error`:`${origin}/oauth/consent?authorization_id=${id}`});
  }
  if(url.pathname==='/oauth/consent'&&request.method==='GET') {
   const id=url.searchParams.get('authorization_id');
   if(!signedIn) return send(307,{location:`/sign-in?next=${encodeURIComponent(`/oauth/consent?authorization_id=${id}`)}`});
   const name=clientNames[clientIds.indexOf(authorizations.get(id).client_id)];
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
   if(form.get('grant_type')==='authorization_code'&&codes.has(form.get('code'))) {
    const openid=codes.get(form.get('code')).scope.split(' ').includes('openid');
    // What the reported install answered: Auth signs no ID token with the shared secret (#4456).
    if(openid&&fault==='shared secret only') return json({error_code:'unexpected_failure',msg:'Error generating ID token'},500);
    grants.add('assistant-token');
    return json({access_token:'assistant-token',refresh_token:'assistant-refresh',...(openid?{id_token:idToken(issuer,form.get('client_id'))}:{})});
   }
   if(form.get('grant_type')==='refresh_token'&&grants.has('assistant-token')) return json({access_token:'assistant-token',refresh_token:'assistant-refresh'});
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
  NEXT_PUBLIC_SUPABASE_ANON_KEY:'anon',SUPABASE_SERVICE_ROLE_KEY:'service-key',SIGN_IN_EMAIL:'proxy-owner@example.com',SIGN_IN_PASSWORD:'proxy-owner-password',COMPANY:'Proxy Company',...env}});
 let output=''; child.stdout.on('data',data=>output+=data); child.stderr.on('data',data=>output+=data);
 child.stdin.end(readFileSync('scripts/check-install-outside-assistant.mjs'));
 const status=await new Promise(resolve=>child.on('close',resolve));
 server.close();
 return {status,output};
}

test('a client finds sign-in from /mcp alone, reaches consent, lists the Companies once approved, is told access_denied once denied and refused once revoked, and an earlier session still reads', async () => {
 const {status,output}=await check(await install(),{EARLIER_ACCESS_TOKEN:'earlier-token',EARLIER_REFRESH_TOKEN:'earlier-refresh'});
 assert.equal(status,0,output);
 for(const line of ['Discovery: /mcp names','Consent: registered, signed in, approved','OpenID: a client that asks for openid','Gateway: an assistant\'s access token and ID token are refused','Denial:','Revocation:','Ordinary sign-in:','Keys: a new session, the anon key and the service_role key','Earlier session:']) assert.ok(output.includes(line),`${line}\n${output}`);
 for(const secret of secrets) assert.ok(!output.includes(secret),`the output holds no ${secret}`);
});

for(const [fault,said] of [['blank issuer','the issuer is the protected resource\'s authorization server, not ""'],['other issuer','not "http://localhost:9999"'],
 ['trailing slash','with no trailing slash'],['no consent','reaches gtmworks\'s consent page'],['code on deny','Deny gives the client no code'],
 ['revoke kept','a revoked assistant is refused at /mcp'],
 ['shared secret only','the code of a client that asked for "openid email offline_access" is exchanged at the token endpoint (HTTP 500)'],
 ['no key published','by a key the key set publishes'],['another key','the ID token\'s signature verifies against the key set'],
 ['ID token let through','the gateway refuses an assistant\'s ID token on a write to Auth (HTTP 403)'],
 ['secret refused','the anon key passes at the database\'s API (HTTP 401)']]) {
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

// #4456: Auth signs an OpenID ID token with an asymmetric key only, so the install makes one and keeps its secret as a
// key that verifies. The pinned images' own reading of these values is the install proof's.
test('a new install and an update of an older one give Auth a signing key of their own, with the secret still verifying, and an update changes no key it finds', () => {
 const env=generateInstallEnv();
 assert.doesNotThrow(()=>validateInstallEnv(env,{complete:true}));
 const older={...env}; delete older.SUPABASE_JWT_SIGNING_KEYS; delete older.SUPABASE_JWT_VERIFY_KEYS;
 const added=missingInstallEnv(older), updated={...older,...added};
 assert.deepEqual(Object.keys(added),['SUPABASE_JWT_SIGNING_KEYS','SUPABASE_JWT_VERIFY_KEYS'],'nothing else is made again');
 assert.throws(()=>validateInstallEnv(older,{complete:true}),/SUPABASE_JWT_SIGNING_KEYS/);
 assert.doesNotThrow(()=>validateInstallEnv(older),'the containers of the release before still start');
 assert.doesNotThrow(()=>validateInstallEnv(updated,{complete:true}));
 assert.deepEqual(missingInstallEnv(updated),{},'the next update makes no other key');
 for(const made of [env,updated]) {
  const [key,secret]=JSON.parse(made.SUPABASE_JWT_SIGNING_KEYS), {keys:[open,same]}=JSON.parse(made.SUPABASE_JWT_VERIFY_KEYS);
  assert.deepEqual([key.kty,key.crv,key.alg,key.key_ops],['EC','P-256','ES256',['sign']]);
  assert.deepEqual([secret.alg,secret.key_ops,Buffer.from(secret.k,'base64url').toString()],['HS256',['verify'],made.SUPABASE_JWT_SECRET],'the secret verifies and signs no more');
  assert.deepEqual(same,secret);
  assert.deepEqual([open.kid,open.x,open.y,open.key_ops,'d' in open],[key.kid,key.x,key.y,['verify'],false],'the database\'s API and Storage hold no private key');
  // One line with no space, quote at its start or dollar: Docker's and Compose's env files both take it as it is.
  for(const value of [made.SUPABASE_JWT_SIGNING_KEYS,made.SUPABASE_JWT_VERIFY_KEYS]) assert.match(value,/^[[{][^\s$'#]+[\]}]$/);
 }
 assert.notEqual(env.SUPABASE_JWT_SIGNING_KEYS,updated.SUPABASE_JWT_SIGNING_KEYS);
 // Lost alone, the public part is made again from the key Auth already signs with.
 const lost={...env}; delete lost.SUPABASE_JWT_VERIFY_KEYS;
 assert.deepEqual(missingInstallEnv(lost),{SUPABASE_JWT_VERIFY_KEYS:env.SUPABASE_JWT_VERIFY_KEYS});
 const other=generateInstallEnv();
 for(const invalid of ['replace-me','[]',other.SUPABASE_JWT_SIGNING_KEYS]) assert.throws(()=>validateInstallEnv({...env,SUPABASE_JWT_SIGNING_KEYS:invalid}),error=>/^SUPABASE_JWT_SIGNING_KEYS must be/.test(error.message)&&!error.message.includes(invalid),'a wrong value is named and never printed');
 assert.throws(()=>validateInstallEnv({...env,SUPABASE_JWT_VERIFY_KEYS:other.SUPABASE_JWT_VERIFY_KEYS}),/^Error: SUPABASE_JWT_VERIFY_KEYS must be/);
});

test('Auth alone is given the private key, the database\'s API and Storage check with its public part, and all three read as before until the installer has added them', () => {
 const {services}=load(readFileSync('docker-compose.install.yml','utf8'));
 assert.equal(services.auth.environment.GOTRUE_JWT_KEYS,'${SUPABASE_JWT_SIGNING_KEYS:-[]}');
 assert.equal(services.auth.environment.GOTRUE_JWT_SECRET,'${SUPABASE_JWT_SECRET}');
 assert.equal(services.rest.environment.PGRST_JWT_SECRET,'${SUPABASE_JWT_VERIFY_KEYS:-${SUPABASE_JWT_SECRET}}');
 assert.equal(services.storage.environment.JWT_JWKS,'${SUPABASE_JWT_VERIFY_KEYS:-}');
 assert.equal(services.storage.environment.AUTH_JWT_SECRET,'${SUPABASE_JWT_SECRET}');
 for(const [name,service] of Object.entries(services)) if(name!=='auth') assert.doesNotMatch(JSON.stringify(service),/SUPABASE_JWT_SIGNING_KEYS/,`${name} is not given the private key`);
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
 // #4456: Docker takes the last of two values of one name, so the check runs with the keys as they were before the update.
 const keysKept=update.indexOf("grep -E '^(NEXT_PUBLIC_SUPABASE_ANON_KEY|SUPABASE_SERVICE_ROLE_KEY)=' .env.install >> earlier-session.env");
 assert.ok(keysKept>kept&&keysKept<updated,'the anon and service_role keys are kept before the update too');
 assert.ok(update.indexOf('rm -f earlier-session.env',checked)>checked,'the kept session is removed once read');
});
