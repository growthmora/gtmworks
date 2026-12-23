// An Outside assistant's first connection to an install (#3065, ADR 0051), as a standard MCP client makes it, starting
// at the install's own /mcp and with no endpoint typed in: the 401 names the protected resource metadata (RFC 9728),
// that names Supabase Auth's public address as the authorization server, and the authorization server's metadata
// (RFC 8414, at the well-known path built from that address) has that same address as its issuer and absolute endpoints
// under it. A blank or other issuer, or a relative endpoint, fails here: an MCP SDK refuses such metadata and the client
// never reaches consent. Then, through those discovered endpoints only: the client registers itself, the authorization
// request reaches gtmworks's sign-in and its real consent page, Approve gives a code whose token lists the person's
// Companies through /mcp and renews, Deny gives a client access_denied and no code, and a revoked grant is refused at
// /mcp and cannot renew. Approve is walked once with the scope `email`, as Hermes asks, and once with `openid email
// offline_access`, as ChatGPT asks (#4456): that one is also given an ID token, which the published key set verifies, and
// the gateway refuses both its tokens on writes to Auth and Storage.
// An ordinary sign-in opens the Company; the install's anon and service_role keys pass at Auth, the database's API and
// Storage; and a session made before the install was updated (EARLIER_ACCESS_TOKEN and EARLIER_REFRESH_TOKEN, when the
// caller kept one) still reads at all three and renews.
// CI runs this on stdin in a Node container on the install machine's network (scripts/ci-install-check.sh): the proxy
// area's fresh install behind HTTPS and the release-update area's install updated from the published release.
// No token, code, client id or cookie is printed: an assertion names a status, a path or a field, never a value, and
// compares a secret only as a yes or no, since a failed comparison prints both of its sides.
// CHECK_STEP=session instead prints the person's new session as EARLIER_ACCESS_TOKEN and EARLIER_REFRESH_TOKEN lines,
// for the caller to keep in a file of its own before an update and hand back after it.
//   APP_ORIGIN, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SIGN_IN_EMAIL, SIGN_IN_PASSWORD, COMPANY (a
//   Company name the person is in)
import assert from 'node:assert/strict';
import { createHash, randomBytes, verify } from 'node:crypto';

const origin=process.env.APP_ORIGIN, anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, service=process.env.SUPABASE_SERVICE_ROLE_KEY;
const email=process.env.SIGN_IN_EMAIL, password=process.env.SIGN_IN_PASSWORD, companyName=process.env.COMPANY;
assert.ok(origin&&anon&&service&&email&&password&&companyName,'APP_ORIGIN, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SIGN_IN_EMAIL, SIGN_IN_PASSWORD and COMPANY are set');
// The install runs self-hosted, where the app's sign-in keeps the session in this cookie (lib/supabase-settings.mjs).
const cookieName='sb-gtmworks-auth-token';
// A desktop client's loopback address: the client listens there for the redirect; here the redirect is only read.
const redirectUri='http://127.0.0.1:47123/callback';
const onOrigin=url=>url===origin||url.startsWith(`${origin}/`);
const pathOf=url=>{ try { return new URL(url,origin).pathname; } catch { return '(not a URL)'; } };
const isRedirect=answer=>answer.status>=300&&answer.status<400;

async function sessionOf(who,secret) {
 const answer=await fetch(`${origin}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:anon,'content-type':'application/json'},body:JSON.stringify({email:who,password:secret})});
 assert.equal(answer.status,200,`the person signs in with their password (HTTP ${answer.status})`);
 return await answer.json();
}
const sessionCookie=session=>`${cookieName}=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`;
if(process.env.CHECK_STEP==='session') {
 const kept=await sessionOf(email,password);
 assert.ok(kept.access_token&&kept.refresh_token,'the sign-in gives a session');
 console.log(`EARLIER_ACCESS_TOKEN=${kept.access_token}\nEARLIER_REFRESH_TOKEN=${kept.refresh_token}`);
 process.exit(0);
}

async function readJson(answer,what) {
 const text=await answer.text();
 try { return JSON.parse(text); } catch { assert.fail(`${what} answers JSON (HTTP ${answer.status})`); }
}

// 1. Discovery, as a client does it from /mcp alone.
const unsigned=await fetch(`${origin}/mcp`,{method:'POST',headers:{'content-type':'application/json',accept:'application/json, text/event-stream'},
 body:JSON.stringify({jsonrpc:'2.0',id:1,method:'initialize',params:{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'check',version:'1'}}})});
assert.equal(unsigned.status,401,`/mcp without a token is refused with 401 (HTTP ${unsigned.status})`);
const resourceMetadata=/resource_metadata="([^"]+)"/.exec(unsigned.headers.get('www-authenticate')||'')?.[1];
assert.ok(resourceMetadata,'the 401 names the protected resource metadata');
assert.ok(onOrigin(resourceMetadata),`the protected resource metadata is on ${origin}: ${resourceMetadata}`);
const resourceAnswer=await fetch(resourceMetadata);
assert.equal(resourceAnswer.status,200,`the protected resource metadata answers (HTTP ${resourceAnswer.status})`);
const resource=await readJson(resourceAnswer,'the protected resource metadata');
assert.equal(resource.resource,`${origin}/mcp`,'the protected resource is the install\'s /mcp');
const issuer=resource.authorization_servers?.[0];
assert.equal(issuer,`${origin}/auth/v1`,'the protected resource names the install\'s own Supabase Auth address, with no trailing slash');
const issuerUrl=new URL(issuer);
const metadataUrl=`${issuerUrl.origin}/.well-known/oauth-authorization-server${issuerUrl.pathname}`;
const metadataAnswer=await fetch(metadataUrl);
assert.equal(metadataAnswer.status,200,`the authorization server metadata answers at ${pathOf(metadataUrl)} (HTTP ${metadataAnswer.status})`);
const metadata=await readJson(metadataAnswer,'the authorization server metadata');
const absoluteUnder=(field,suffix,value=metadata[field])=>{
 assert.equal(typeof value,'string',`${field} is given`);
 assert.ok(/^https?:\/\/[^/]/.test(value),`${field} is an absolute URL, not "${value}"`);
 assert.equal(value,`${issuer}${suffix}`,`${field} is under the issuer`);
};
assert.equal(metadata.issuer,issuer,`the issuer is the protected resource's authorization server, not "${metadata.issuer}"`);
absoluteUnder('authorization_endpoint','/oauth/authorize');
absoluteUnder('token_endpoint','/oauth/token');
absoluteUnder('registration_endpoint','/oauth/clients/register');
absoluteUnder('jwks_uri','/.well-known/jwks.json');
assert.ok(metadata.code_challenge_methods_supported?.includes('S256'),'the authorization server takes PKCE with S256');
// A client that reads OpenID Connect discovery instead finds the same issuer and endpoints.
const openIdAnswer=await fetch(`${issuer}/.well-known/openid-configuration`);
assert.equal(openIdAnswer.status,200,`OpenID Connect discovery answers (HTTP ${openIdAnswer.status})`);
const openId=await readJson(openIdAnswer,'OpenID Connect discovery');
assert.equal(openId.issuer,issuer,`OpenID Connect discovery names the same issuer, not "${openId.issuer}"`);
for(const field of ['authorization_endpoint','token_endpoint','registration_endpoint','jwks_uri']) assert.equal(openId[field],metadata[field],`OpenID Connect discovery gives the same ${field}`);
const keysAnswer=await fetch(metadata.jwks_uri);
assert.equal(keysAnswer.status,200,'the key set answers');
const {keys}=await readJson(keysAnswer,'the key set');
console.log(`Discovery: /mcp names ${issuer}, whose metadata has it as issuer and absolute endpoints under it`);

// 2. Sign-in and consent, through the discovered endpoints only.
const person=await sessionOf(email,password);
const cookie=sessionCookie(person);

async function register(name) {
 const answer=await fetch(metadata.registration_endpoint,{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({client_name:name,redirect_uris:[redirectUri],token_endpoint_auth_method:'none',grant_types:['authorization_code','refresh_token'],response_types:['code']})});
 assert.equal(answer.status,201,`${name} registers itself at the registration endpoint (HTTP ${answer.status})`);
 const client=await answer.json();
 assert.ok(client.client_id,`${name} is given a client id`);
 return client.client_id;
}
function pkce() {
 const verifier=randomBytes(32).toString('base64url');
 return {verifier,challenge:createHash('sha256').update(verifier).digest('base64url')};
}
// The authorization request, then the consent page it leads to: first signed out (gtmworks's sign-in, coming back to it),
// then signed in (the page names the client and holds Approve and Deny).
async function consentPage(clientId,name,challenge,state,scope='email') {
 const query=new URLSearchParams({response_type:'code',client_id:clientId,redirect_uri:redirectUri,code_challenge:challenge,code_challenge_method:'S256',state,scope,resource:`${origin}/mcp`});
 const asked=await fetch(`${metadata.authorization_endpoint}?${query}`,{redirect:'manual'});
 assert.ok(isRedirect(asked),`the authorization request redirects (HTTP ${asked.status})`);
 const consent=new URL(asked.headers.get('location')||'',metadata.authorization_endpoint);
 assert.ok(onOrigin(consent.href)&&consent.pathname==='/oauth/consent'&&consent.searchParams.get('authorization_id'),`the authorization request reaches gtmworks's consent page, not ${consent.origin}${consent.pathname}`);
 const signedOut=await fetch(consent,{redirect:'manual'});
 const signIn=new URL(signedOut.headers.get('location')||'/',consent);
 assert.ok(isRedirect(signedOut)&&signIn.pathname==='/sign-in'&&signIn.searchParams.get('next')===`${consent.pathname}${consent.search}`,
  `a signed-out person is sent to sign in and back to the consent page (HTTP ${signedOut.status} to ${signIn.pathname})`);
 const page=await fetch(consent,{headers:{cookie},redirect:'manual'});
 assert.equal(page.status,200,`the signed-in person sees the consent page (HTTP ${page.status})`);
 const html=await page.text();
 assert.ok(html.includes(name),`the consent page names ${name}`);
 // React writes a button's attributes in its own order (value before name), so each is read on its own.
 const decisions=[...html.matchAll(/<button\b[^>]*>/g)].filter(([button])=>/\bname="decision"/.test(button)).map(([button])=>/\bvalue="([^"]*)"/.exec(button)?.[1]);
 assert.ok(decisions.includes('approve')&&decisions.includes('deny'),`the consent page holds Approve and Deny, not ${JSON.stringify(decisions)}`);
 return {consent,html};
}
// Presses Approve or Deny as a browser without script submits the form: its hidden fields (the server action's own
// and the authorization id) and the button pressed. The answer is the redirect to the client's address.
async function decide({consent,html},decision) {
 const form=/<form[^>]*>([\s\S]*?)<\/form>/.exec(html)?.[1]||'';
 const body=new FormData();
 for(const [input] of form.matchAll(/<input[^>]*type="hidden"[^>]*>/g)) {
  const name=/name="([^"]*)"/.exec(input)?.[1];
  if(name) body.append(name.replaceAll('&amp;','&'),(/value="([^"]*)"/.exec(input)?.[1]||'').replaceAll('&amp;','&'));
 }
 body.append('decision',decision);
 const answer=await fetch(consent,{method:'POST',headers:{cookie,origin},body,redirect:'manual'});
 assert.ok(isRedirect(answer),`${decision} answers with a redirect (HTTP ${answer.status})`);
 const back=new URL(answer.headers.get('location')||'',consent);
 assert.equal(`${back.origin}${back.pathname}`,redirectUri,`${decision} sends the browser back to the client's address, not ${back.origin}${back.pathname}`);
 return back.searchParams;
}
async function token(form) {
 return await fetch(metadata.token_endpoint,{method:'POST',headers:{'content-type':'application/x-www-form-urlencoded'},body:new URLSearchParams(form)});
}
// A JSON-RPC call to /mcp with the assistant's token, as the Streamable HTTP transport sends it.
async function mcp(accessToken,id,method,params={}) {
 const answer=await fetch(`${origin}/mcp`,{method:'POST',headers:{authorization:`Bearer ${accessToken}`,'content-type':'application/json',accept:'application/json, text/event-stream','mcp-protocol-version':'2025-06-18'},
  body:JSON.stringify({jsonrpc:'2.0',id,method,params})});
 return {status:answer.status,body:answer.status===200?await readJson(answer,`/mcp ${method}`):null,challenge:answer.headers.get('www-authenticate')||''};
}

// A client connects with one scope, start to finish: approved, its code exchanged, the Companies listed, the token renewed
// and the Companies listed again with the new one.
async function connect(name,scope) {
 const clientId=await register(name);
 const {verifier,challenge}=pkce();
 const state=randomBytes(8).toString('hex');
 const approval=await decide(await consentPage(clientId,name,challenge,state,scope),'approve');
 assert.ok(approval.get('state')===state,'Approve hands back the client\'s state');
 assert.ok(approval.get('code')&&!approval.get('error'),'Approve gives the client a code');
 const exchanged=await token({grant_type:'authorization_code',code:approval.get('code'),client_id:clientId,redirect_uri:redirectUri,code_verifier:verifier});
 assert.equal(exchanged.status,200,`the code of a client that asked for "${scope}" is exchanged at the token endpoint (HTTP ${exchanged.status})`);
 const tokens=await exchanged.json();
 assert.ok(tokens.access_token&&tokens.refresh_token,'the client is given an access token and a refresh token');
 const started=await mcp(tokens.access_token,1,'initialize',{protocolVersion:'2025-06-18',capabilities:{},clientInfo:{name:'check',version:'1'}});
 assert.equal(started.status,200,`the client starts its MCP session (HTTP ${started.status})`);
 const companies=await companiesOf(tokens.access_token);
 const renewal=await token({grant_type:'refresh_token',refresh_token:tokens.refresh_token,client_id:clientId});
 assert.equal(renewal.status,200,`the client that asked for "${scope}" renews its token (HTTP ${renewal.status})`);
 const renewed=await renewal.json();
 assert.ok(renewed.access_token&&renewed.refresh_token,'the renewal gives an access token and a refresh token');
 await companiesOf(renewed.access_token);
 return {clientId,companies,idToken:tokens.id_token,accessToken:renewed.access_token,refreshToken:renewed.refresh_token};
}
async function companiesOf(accessToken) {
 const listed=await mcp(accessToken,2,'tools/call',{name:'list_companies',arguments:{}});
 assert.equal(listed.status,200,`list_companies answers (HTTP ${listed.status})`);
 const companies=JSON.parse(listed.body?.result?.content?.[0]?.text||'{}').companies||[];
 assert.ok(companies.find(row=>row.name===companyName)?.slug,`list_companies names ${companyName}`);
 return companies;
}
const decoded=part=>JSON.parse(Buffer.from(part||'','base64url').toString()||'{}');

const approved=await connect('Check Assistant','email');
const company=approved.companies.find(row=>row.name===companyName);
console.log(`Consent: registered, signed in, approved, and list_companies names ${approved.companies.length} Company(ies)`);

const openIdClient=await connect('OpenID Assistant','openid email offline_access');
assert.ok(openIdClient.idToken,'a client that asked for openid is given an ID token');
const [idHead,idClaims,idSignature]=openIdClient.idToken.split('.');
const {alg,kid}=decoded(idHead);
const idKey=keys?.find(key=>key.kid===kid);
assert.ok(alg==='ES256'&&idKey,'the ID token is signed with ES256 by a key the key set publishes');
assert.ok(keys.every(key=>key.kty==='EC'&&!key.d&&!key.k),'the key set publishes public keys only');
assert.ok(verify('sha256',Buffer.from(`${idHead}.${idClaims}`),{key:idKey,format:'jwk',dsaEncoding:'ieee-p1363'},Buffer.from(idSignature||'','base64url')),'the ID token\'s signature verifies against the key set');
const said=decoded(idClaims);
assert.ok(said.iss===issuer&&said.aud===openIdClient.clientId&&said.sub===person.user?.id&&said.exp*1000>Date.now(),'the ID token names the issuer, the client and the person, and has not expired');
const byIdToken=await mcp(openIdClient.idToken,4,'tools/call',{name:'list_companies',arguments:{}});
assert.equal(byIdToken.status,401,`an ID token is no access token: /mcp refuses it (HTTP ${byIdToken.status})`);
console.log('OpenID: a client that asks for openid is given an ID token the key set verifies, lists the Companies and renews');
// Auth and Storage would take both tokens' signature, so the gateway refuses them there for anything but the connection's
// reads (scripts/install-nginx.conf). Its refusal is a page; Auth's and Storage's own are JSON, and prove nothing here.
for(const [kind,bearer] of [['access token',openIdClient.accessToken],['ID token',openIdClient.idToken]]) {
 for(const [method,path,where] of [['PUT','/auth/v1/user','Auth'],['POST','/storage/v1/object/no-such-bucket/check','Storage']]) {
  const answer=await fetch(`${origin}${path}`,{method,headers:{apikey:anon,authorization:`Bearer ${bearer}`,'content-type':'application/json'},body:'{}'});
  await answer.arrayBuffer();
  assert.ok(answer.status===403&&/^text\/html/.test(answer.headers.get('content-type')||''),`the gateway refuses an assistant's ${kind} on a write to ${where} (HTTP ${answer.status})`);
 }
}
console.log('Gateway: an assistant\'s access token and ID token are refused on writes to Auth and Storage');

const denied=await register('Denied Assistant');
const deniedState=randomBytes(8).toString('hex');
const refusal=await decide(await consentPage(denied,'Denied Assistant',pkce().challenge,deniedState),'deny');
assert.ok(refusal.get('error')==='access_denied','Deny gives the client access_denied');
assert.ok(refusal.get('state')===deniedState,'Deny hands back the client\'s state');
assert.ok(!refusal.has('code'),'Deny gives the client no code');
console.log('Denial: the client is told access_denied and given no code');

const revoked=await fetch(`${origin}/api/account/assistants/${approved.clientId}`,{method:'DELETE',headers:{cookie,origin}});
assert.equal(revoked.status,200,`the person revokes the assistant (HTTP ${revoked.status})`);
const afterRevoke=await mcp(approved.accessToken,3,'tools/call',{name:'list_companies',arguments:{}});
assert.equal(afterRevoke.status,401,`a revoked assistant is refused at /mcp (HTTP ${afterRevoke.status})`);
assert.match(afterRevoke.challenge,/error="invalid_token"/,'the refusal tells the client to sign in again');
const afterRevocation=await token({grant_type:'refresh_token',refresh_token:approved.refreshToken,client_id:approved.clientId});
assert.notEqual(afterRevocation.status,200,'a revoked assistant cannot renew its token');
console.log('Revocation: the assistant is refused at /mcp and cannot renew');

// 3. Ordinary sign-in, the install's own keys, and a session made before the update.
const opensHome=async (who,label)=>{
 const home=await fetch(`${origin}/c/${company.slug}/home`,{headers:{cookie:who},redirect:'manual'});
 assert.equal(home.status,200,`${label} opens the Company home (HTTP ${home.status}${home.headers.get('location')?` to ${pathOf(home.headers.get('location'))}`:''})`);
};
await opensHome(cookie,'an ordinary sign-in');
console.log('Ordinary sign-in: the Company home opens');
// Each checks the signature before it answers: a token signed by a key it does not hold is refused, not answered 200.
const reads=async (bearer,label)=>{
 for(const [path,where] of [['/rest/v1/','the database\'s API'],['/storage/v1/bucket','Storage']]) {
  const answer=await fetch(`${origin}${path}`,{headers:{apikey:anon,authorization:`Bearer ${bearer}`}});
  await answer.arrayBuffer();
  assert.equal(answer.status,200,`${label} passes at ${where} (HTTP ${answer.status})`);
 }
};
await reads(person.access_token,'a new session');
await reads(anon,'the anon key');
await reads(service,'the service_role key');
const asService=await fetch(`${origin}/auth/v1/admin/users?per_page=1`,{headers:{apikey:anon,authorization:`Bearer ${service}`}});
assert.equal(asService.status,200,`the service_role key passes at Auth (HTTP ${asService.status})`);
// The anon key names no person, which is what Auth says once its signature has passed.
const asAnon=await fetch(`${origin}/auth/v1/user`,{headers:{apikey:anon,authorization:`Bearer ${anon}`}});
assert.ok(/missing sub claim/.test(await asAnon.text()),`the anon key's signature passes at Auth (HTTP ${asAnon.status})`);
console.log('Keys: a new session, the anon key and the service_role key pass at Auth, the database\'s API and Storage');
const earlierAccess=process.env.EARLIER_ACCESS_TOKEN, earlierRefresh=process.env.EARLIER_REFRESH_TOKEN;
if(earlierAccess&&earlierRefresh) {
 const user=await fetch(`${origin}/auth/v1/user`,{headers:{apikey:anon,authorization:`Bearer ${earlierAccess}`}});
 assert.equal(user.status,200,`the access token made before the update still reads its person (HTTP ${user.status})`);
 await reads(earlierAccess,'the access token made before the update');
 const fresh=await fetch(`${origin}/auth/v1/token?grant_type=refresh_token`,{method:'POST',headers:{apikey:anon,'content-type':'application/json'},body:JSON.stringify({refresh_token:earlierRefresh})});
 assert.equal(fresh.status,200,`the session made before the update renews (HTTP ${fresh.status})`);
 const renewal=await fresh.json();
 await opensHome(sessionCookie(renewal),'the session made before the update, renewed,');
 console.log('Earlier session: it still reads at Auth, the database\'s API and Storage, renews and opens the Company home');
}
