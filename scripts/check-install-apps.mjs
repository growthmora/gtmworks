// CI runs this on stdin inside /app in the installed web container, after check-install-profiles.mjs prepare, on the
// pinned Hermes release (#30, #458). It starts a small MCP server inside this container, on the Engine's own network, so
// the Engine can reach it by this service's name (`web`, port 9123); then it proves the three sign-in kinds of the
// Owner's own tool end to end through the gtmworks driver: added, tested (tools listed), on for one Agent profile, read
// back through the Engine with no tools.include, and removed. It also proves a catalogue app connects with no tool filter.
// A token never appears in a profile's config or in the output. It prints states only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';

const port=Number(process.env.FAKE_MCP_PORT||9123);
const host=process.env.FAKE_MCP_HOST||'web';
const publicUrl=process.env.FAKE_MCP_PUBLIC||`http://${host}:${port}`;
const token='check-install-token-value';
const oauthToken='check-install-oauth-token';
const codes=new Map();
const json=(response,status,body,headers={})=>{ response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store',...headers}); response.end(JSON.stringify(body)); };
const readBody=request=>new Promise(resolve=>{ let raw=''; request.on('data',chunk=>{raw+=chunk;}); request.on('end',()=>resolve(raw)); });
const origin=request=>`http://${request.headers.host||host+':'+port}`;
const bearer=request=>{ const value=String(request.headers.authorization||''); return value.startsWith('Bearer ')?value.slice(7):''; };

// A streamable HTTP MCP server: initialize, tools/list and tools/call. The token kind wants this script's token and the
// OAuth kind wants a token it issued; both answer 401 with the protected-resource metadata address, as the Python client
// expects. The OAuth kind also serves protected-resource and authorization-server metadata, dynamic client registration,
// authorize (a 302 with a code) and token.
const mcp=createServer(async(request,response)=>{
 try {
  const url=new URL(request.url,origin(request));
  const path=url.pathname;
  if(request.method==='GET'&&(path==='/'||path==='/health')) return json(response,200,{ok:true});
  if(path.includes('oauth-protected-resource')) {
   const suffix=path.replace(/^.*oauth-protected-resource/,'');
   return json(response,200,{resource:publicUrl+(suffix||'/oauth/mcp'),authorization_servers:[publicUrl]});
  }
  if(path.includes('oauth-authorization-server')||path.includes('openid-configuration')) {
   return json(response,200,{issuer:publicUrl,authorization_endpoint:`${publicUrl}/authorize`,token_endpoint:`${publicUrl}/token`,registration_endpoint:`${publicUrl}/register`,
    response_types_supported:['code'],grant_types_supported:['authorization_code','refresh_token'],code_challenge_methods_supported:['S256'],token_endpoint_auth_methods_supported:['none','client_secret_post']});
  }
  if(path==='/register'&&request.method==='POST') {
   const body=JSON.parse(await readBody(request)||'{}');
   return json(response,201,{client_id:'check-client',client_secret:'check-secret',redirect_uris:Array.isArray(body.redirect_uris)?body.redirect_uris:[],token_endpoint_auth_method:'client_secret_post'});
  }
  if(path==='/authorize'&&request.method==='GET') {
   const code=randomUUID(); codes.set(code,{challenge:url.searchParams.get('code_challenge'),redirect:url.searchParams.get('redirect_uri')});
   const back=new URL(String(url.searchParams.get('redirect_uri')));
   back.searchParams.set('code',code); if(url.searchParams.get('state')) back.searchParams.set('state',String(url.searchParams.get('state')));
   response.writeHead(302,{Location:back.href}); return response.end();
  }
  if(path==='/token'&&request.method==='POST') {
   const form=new URLSearchParams(await readBody(request));
   if(form.get('grant_type')==='refresh_token') return json(response,200,{access_token:oauthToken,token_type:'Bearer',expires_in:3600,refresh_token:'check-refresh'});
   const granted=codes.get(String(form.get('code')||'')); if(!granted) return json(response,400,{error:'invalid_grant'});
   codes.delete(String(form.get('code'))); return json(response,200,{access_token:oauthToken,token_type:'Bearer',expires_in:3600,refresh_token:'check-refresh'});
  }
  if(request.method!=='POST') { response.writeHead(405); return response.end(); }
  // Three servers on one port: the token kind, the OAuth kind, and one with no sign-in.
  const kind=path.startsWith('/token/')?'token':path.startsWith('/oauth/')?'oauth':'none';
  if(kind==='token'&&bearer(request)!==token) return json(response,401,{error:'unauthorized'},{'WWW-Authenticate':`Bearer resource_metadata="${publicUrl}/.well-known/oauth-protected-resource${path}"`});
  if(kind==='oauth'&&bearer(request)!==oauthToken) return json(response,401,{error:'unauthorized'},{'WWW-Authenticate':`Bearer resource_metadata="${publicUrl}/.well-known/oauth-protected-resource${path}"`});
  const body=JSON.parse(await readBody(request)||'{}');
  const answer=(result)=>({jsonrpc:'2.0',id:body.id,result});
  if(body.method==='initialize') return json(response,200,answer({protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'check-mcp',version:'1.0.0'}}),{'Mcp-Session-Id':'check-session'});
  if(String(body.method||'').startsWith('notifications/')) { response.writeHead(202); return response.end(); }
  if(body.method==='tools/list') return json(response,200,answer({tools:[{name:'echo',description:'Echo the text',inputSchema:{type:'object',properties:{text:{type:'string'}}}}]}),{'Mcp-Session-Id':'check-session'});
  if(body.method==='tools/call') return json(response,200,answer({content:[{type:'text',text:String(body.params?.arguments?.text||'')}],isError:false}),{'Mcp-Session-Id':'check-session'});
  return json(response,200,answer({}));
 } catch { try { response.writeHead(500); response.end(); } catch {} }
});
await new Promise((resolve,reject)=>{ mcp.once('error',reject); mcp.listen(port,'0.0.0.0',resolve); });

const key=process.env.ENGINE_KEY;
assert.ok(key,'the install key is in the web container');
const [{profile}]=JSON.parse(readFileSync('/tmp/check-install-profiles.json','utf8'));
const target={address:process.env.HERMES_ADDRESS||'http://gtmworks-engine-first:8642',managementAddress:process.env.HERMES_MANAGEMENT_ADDRESS||'http://gtmworks-engine-first:9119',profile,key};
const {prepareApp,prepareServer,startAppSignIn,finishAppSignIn,testServer,disconnectApp,readApps}=await import(`${process.cwd()}/lib/engine/apps.mjs`);
const {appUrl}=await import(`${process.cwd()}/lib/app-origin.mjs`);
async function manageAt(path,init={}) {
 const response=await fetch(`${target.managementAddress}${path}${path.includes('?')?'&':'?'}profile=${encodeURIComponent(profile)}`,{...init,headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json',...(init.headers||{})}});
 return {status:response.status,body:await response.json().catch(()=>null)};
}
const servers=async()=>(await manageAt('/api/config?include_defaults=false')).body?.mcp_servers||{};
const stateOf=async name=>(await readApps(target)).apps?.find(app=>app.key===name)?.state;
const back=key=>appUrl(`/api/apps/callback/${key}`).href;
const oauthStep=async url=>{
 const started=await fetch(url,{redirect:'manual'});
 const location=started.headers.get('location'); assert.ok(location,'the authorize page sends the browser back');
 const answer=new URL(location); return {code:answer.searchParams.get('code'),state:answer.searchParams.get('state')};
};

// A ready-made app: added, turned on with its way back, and no tool filter (ADR 0020).
const listed=await readApps(target);
assert.equal(listed.state,'found');
assert.ok(listed.apps.filter(app=>app.source==='remote').length>66,'every ready-made app is offered, though the pinned Engine has no catalogue');
assert.ok(listed.apps.some(app=>app.key==='klaviyo'),'a ready-made app is offered');
assert.equal(await prepareApp(target,'klaviyo',back('klaviyo')),null,'klaviyo added and turned on');
const catalogue=await servers();
assert.equal('tools' in catalogue.klaviyo,false,'connecting writes no tools.include');
assert.equal(catalogue.klaviyo.oauth?.redirect_uri,back('klaviyo'),'the sign-in comes back through gtmworks');
assert.equal(await stateOf('klaviyo'),'waiting','on, but nobody signed in yet: it waits for its first sign-in (#1362)');
assert.deepEqual(await finishAppSignIn(target,{key:'klaviyo',flow:'install-check-unknown-flow',answer:{code:'bogus',state:'bogus'}}),{state:'expired'});
assert.deepEqual(await disconnectApp(target,'klaviyo'),{state:'disconnected',was:'on'});

// The Owner's own tool: no sign-in, a token, and OAuth, each added to the one Agent profile, tested, read back and removed.
const kinds=[
 {key:'check-none',kind:'none',url:`${publicUrl}/none/mcp`},
 {key:'check-token',kind:'header',url:`${publicUrl}/token/mcp`,token},
 {key:'check-oauth',kind:'oauth',url:`${publicUrl}/oauth/mcp`},
];
for(const given of kinds) {
 assert.equal(await prepareServer(target,{key:given.key,url:given.url,auth:given.kind,token:given.token,redirectUri:given.kind==='oauth'?back(given.key):undefined}),null,`${given.key} added`);
 if(given.kind==='oauth') {
  const started=await startAppSignIn(target,given.key,back(given.key),{url:given.url,auth:'oauth'});
  assert.equal(started.state,'started',`${given.key} starts a sign-in`);
  const answer=await oauthStep(started.url);
  assert.deepEqual(await finishAppSignIn(target,{key:given.key,flow:started.flow,answer}),{state:'approved'},`${given.key} connects through gtmworks`);
  assert.equal(await stateOf(given.key),'connected');
 }
 const tested=await testServer(target,given.key);
 assert.equal(tested.state,'connected',`${given.key} answers`);
 assert.deepEqual(tested.tools,['echo'],`${given.key} lists its tool`);
 const read=await servers();
 assert.equal('tools' in read[given.key],false,`${given.key} carries no tool filter`);
 assert.equal(JSON.stringify(read).includes(token),false,`${given.key}: the token is not in the profile config`);
 assert.equal(await stateOf(given.key),'connected',`${given.key} is on for its Agent`);
 assert.deepEqual(await disconnectApp(target,given.key),{state:'disconnected',was:'on'},`${given.key} removed`);
 assert.equal((await servers())[given.key],undefined,`${given.key} left the profile`);
}
assert.equal(JSON.stringify(await servers()).includes(token),false,'no token in any profile config');

// #4561 (ADR 0083): an Agent that needs an App opens its box in the Conversation, with Hermes's own connections tool, and an
// Administrator's press connects it while the same Turn waits. The message is the Conversation's own Turn on the Engine's
// socket (startConversationTurn, #1511), followed to its end by this process, which holds the socket it runs on as the web
// process holds a person's; the press is the box's own, `/api/company-apps` as the person's browser asks it, and the vendor's
// way back is the app's own callback route. A Run nobody reads as it goes gets no box, and says which App waits. The App is
// the OAuth server this check serves, on the Agent's Apps screen under a name nothing signed in to before: Hermes keeps a
// sign-in's token after the server is removed, so an App this check connected earlier would need no press.
const toolPort=9124;
const connectionsCall=()=>`Use the App I asked for.\nCALL manage_connections ${JSON.stringify({action:'enable',connectors:[{name:'check-tool-oauth',mcp:true}]})}`;
const toolModel=createServer((request,response)=>{
 let raw=''; request.on('data',chunk=>{raw+=chunk;}); request.on('end',()=>{
  if(request.method!=='POST'||!request.url.endsWith('/chat/completions')) { response.writeHead(404); return response.end(); }
  const body=JSON.parse(raw||'{}'); const last=body.messages?.at(-1)??{};
  const text=message=>typeof message?.content==='string'?message.content:Array.isArray(message?.content)?message.content.map(part=>typeof part?.text==='string'?part.text:'').join(''):'';
  // The tool's answer is the last thing said: the Agent says how its App stands, or why it was refused. Otherwise the
  // person's ask is the last thing said, and the Agent calls the tool.
  let call=null, reply='ok';
  if(last.role==='tool') {
   const answer=(()=>{ try { return JSON.parse(String(last.content)); } catch { return null; } })();
   reply=answer?.targets?`${answer.targets.map(target=>`${target?.name} ${target?.state}`).join(', ')}. ${answer.note??''}`:String(answer?.error??answer?.status??'ok');
  } else {
   const asked=/CALL ([a-z_]+) (\{[^\n]*\})(?:\s|$)/.exec(text(last));
   let args=null; try { args=asked?JSON.parse(asked[2]):null; } catch { args=null; }
   if(args) call={id:`call_${Date.now()}`,type:'function',function:{name:asked[1],arguments:JSON.stringify(args)}};
  }
  const usage={prompt_tokens:20,completion_tokens:8,total_tokens:28};
  if(!body.stream) { response.writeHead(200,{'Content-Type':'application/json'}); return response.end(JSON.stringify({id:'fake',object:'chat.completion',created:0,model:body.model,choices:[{index:0,message:call?{role:'assistant',content:null,tool_calls:[call]}:{role:'assistant',content:reply},finish_reason:call?'tool_calls':'stop'}],usage})); }
  response.writeHead(200,{'Content-Type':'text/event-stream'});
  const chunk=(choices,extra={})=>response.write(`data: ${JSON.stringify({id:'fake',object:'chat.completion.chunk',created:0,model:body.model,choices,...extra})}\n\n`);
  chunk([{index:0,delta:call?{role:'assistant',tool_calls:[{index:0,...call}]}:{role:'assistant',content:reply},finish_reason:null}]);
  chunk([{index:0,delta:{},finish_reason:call?'tool_calls':'stop'}]);
  chunk([],{usage});
  response.end('data: [DONE]\n\n');
 });
});
await new Promise((resolve,reject)=>{ toolModel.once('error',reject); toolModel.listen(toolPort,'0.0.0.0',resolve); });
try {
 const {createClient}=await import('@supabase/supabase-js');
 const {createChunks,stringToBase64URL}=await import('@supabase/ssr');
 const {startConversationTurn}=await import(`${process.cwd()}/lib/conversation-start.mjs`);
 const {turnSettled,askedTurn,chooseTurn}=await import(`${process.cwd()}/lib/engine/handle.mjs`);
 const {chatOf}=await import(`${process.cwd()}/lib/open-turns.mjs`);
 const {supabaseSettings}=await import(`${process.cwd()}/lib/supabase-settings.mjs`);
 const {engineOf}=await import(`${process.cwd()}/lib/company-engine.mjs`);
 const options={auth:{persistSession:false,autoRefreshToken:false}};
 const settings=supabaseSettings();
 const service=createClient('http://gateway:8080',process.env.SUPABASE_SERVICE_ROLE_KEY,options);
 const person=createClient('http://gateway:8080',process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,options);
 const {data:{user}}=await person.auth.signInWithPassword({email:'proxy-owner@example.com',password:'proxy-owner-password'});
 assert.ok(user,'the first Company\'s Owner signs in');
 // The person's browser session, as the app's own sign-in leaves it: the auth server's session in the @supabase/ssr
 // cookie, so the app's routes read this request as the Owner's.
 const session=await fetch(`${settings.url}/auth/v1/token?grant_type=password`,{method:'POST',headers:{apikey:settings.anonKey,'Content-Type':'application/json'},body:JSON.stringify({email:'proxy-owner@example.com',password:'proxy-owner-password'})}).then(response=>{ assert.equal(response.status,200,'the auth server signs the Owner in'); return response.json(); });
 const cookieName=settings.cookieOptions?.name??`sb-${new URL(settings.url).hostname.split('.')[0]}-auth-token`;
 const stored={...session,...(session.expires_at?{}:{expires_at:Math.floor(Date.now()/1000)+Number(session.expires_in??3600)})};
 const cookie=createChunks(cookieName,`base64-${stringToBase64URL(JSON.stringify(stored))}`).map(chunk=>`${chunk.name}=${chunk.value}`).join('; ');
 const app='http://127.0.0.1:3000';
 const visit=async (path,init={})=>fetch(`${app}${path}`,{...init,redirect:'manual',headers:{...init.headers,cookie}});
 const companies=(await service.from('companies').select('id,slug')).data??[];
 let company=null;
 for(const row of companies) { const at=await engineOf(row.id,service); if(at?.address===target.address) { company=row.id; break; } }
 assert.ok(company,'the first Company runs on the Engine under check');
 const agents=(await person.from('hermes_agents').select('id,name,is_default,profile').eq('company_id',company)).data??[];
 const lead=agents.find(one=>one.profile===profile);
 assert.ok(lead?.is_default,`the main Agent runs on ${profile}`);
 assert.equal(await prepareServer(target,{key:'check-tool-oauth',url:`${publicUrl}/oauth/mcp`,auth:'oauth',redirectUri:back('check-tool-oauth')}),null,'the tool\'s App is on the Agent\'s Apps screen');
 assert.equal((await manageAt('/api/config',{method:'PUT',body:JSON.stringify({config:{model:{provider:'custom',default:'fake-model',base_url:`http://web:${toolPort}/v1`,api_key:'fake-model-key',context_length:128000}}})})).status,200,`${profile} asks this check's model`);
 // The Conversation is the person's own: only they read its row (the service role holds no grant on it).
 const sessionOf=async conversation=>(await person.from('conversations').select('hermes_session_id').eq('id',conversation).maybeSingle()).data?.hermes_session_id??null;
 const toolAnswers=async session=>{
  const page=await manageAt(`/api/sessions/${encodeURIComponent(session)}/messages?order=oldest&limit=50`);
  return (page.body?.messages??[]).filter(message=>message.role==='tool'&&message.tool_name==='manage_connections').map(message=>{ try { return JSON.parse(String(message.content)); } catch { return {raw:String(message.content)}; } });
 };
 // A Run nobody reads as it goes (the Run API): no box, no wait, and the App that is missing is named for the answer.
 const stranger=`install-check-connections-refused-${randomUUID()}`;
 const started=await fetch(`${target.address}/p/${encodeURIComponent(profile)}/v1/runs`,{method:'POST',headers:{Authorization:`Bearer ${key}`,'Content-Type':'application/json'},body:JSON.stringify({input:connectionsCall(),session_id:stranger})});
 assert.equal(started.status,202,'the refusing Run starts');
 const refusedRun=(await started.json()).run_id;
 for(let left=120;left>0;left--) {
  const read=await (await fetch(`${target.address}/p/${encodeURIComponent(profile)}/v1/runs/${encodeURIComponent(refusedRun)}`,{headers:{Authorization:`Bearer ${key}`}})).json();
  if(!['queued','started','running','claimed'].includes(read.status)) break;
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 assert.match(JSON.stringify((await toolAnswers(stranger)).at(-1)),/nobody reads this run as it goes.*check-tool-oauth still has to be connected/,'a Run with no chat gets no box, and says what waits');
 // An Administrator's Conversation: its Turn waits on the box, the press signs the App in at the vendor's own page and the
 // app's own callback, and the same Turn ends with the App connected.
 const conversation=randomUUID();
 const begun=await startConversationTurn(person,service,{company,person:user.id,conversation,agent:lead.id,message:connectionsCall(),sendKey:randomUUID()});
 assert.equal(begun.state,'started',JSON.stringify(begun));
 // The Turn runs on the Engine's LOCAL platform, where approvals.unattended_mode does not reach (probe bot-mode.md,
 // question 8): a call the Engine holds for its person is answered Allow once here, as the Conversation's card would be,
 // and named if the Turn still does not end.
 const asked=[]; const answered=new Set(); let watching=true; let box=null;
 const waitsOn=async()=>{ for(let left=360;left>0;left--) { if(box) return box; await new Promise(resolve=>setTimeout(resolve,250)); } return null; };
 void (async()=>{
  while(watching) {
   for(const [id,open] of chatOf(conversation)?.requests.entries()??[]) {
    if(open.turn===begun.run&&open.ask.kind==='box') box=open.ask;
    if(answered.has(id)||open.turn!==begun.run||open.ask.kind!=='permission') continue;
    answered.add(id);
    asked.push(String(askedTurn({conversation,turn:begun.run,request:id})?.command??''));
    await chooseTurn({conversation,turn:begun.run,request:id,choice:'once'}).catch(()=>{});
   }
   await new Promise(resolve=>setTimeout(resolve,500));
  }
 })();
 const turnOver=turnSettled(conversation,begun.run,{signal:AbortSignal.timeout(240000)});
 assert.deepEqual((await waitsOn())?.apps,['check-tool-oauth'],'the Turn waits on the App\'s box');
 const press=await visit('/api/company-apps',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,agent:lead.id,app:'check-tool-oauth',action:'connect'})});
 const pressed=await press.json();
 assert.equal(press.status,200,`the box's press starts the sign-in: ${JSON.stringify(pressed)}`);
 const link=new URL(pressed.url);
 assert.equal(link.searchParams.get('redirect_uri'),back('check-tool-oauth'),'the vendor sends the person back to gtmworks');
 const vendor=await fetch(link,{redirect:'manual'});
 const backTo=new URL(String(vendor.headers.get('location')));
 assert.equal((await visit(`${backTo.pathname}${backTo.search}`)).status,303,'the app answers the vendor\'s way back');
 const settled=await turnOver.finally(()=>{ watching=false; });
 assert.equal(settled?.outcome,'done',`the Conversation's Turn ends: ${JSON.stringify(settled)} (permission asked and allowed: ${JSON.stringify(asked)}; open requests: ${JSON.stringify([...(chatOf(conversation)?.requests.values()??[])].map(open=>open.ask))})`);
 const held=await sessionOf(conversation);
 assert.ok(held,`the Conversation holds its Engine session`);
 const answer=(await toolAnswers(held)).at(-1);
 assert.deepEqual(answer?.targets?.map(one=>[one.name,one.state]),[['check-tool-oauth','connected']],`the same Turn has the App: ${JSON.stringify(answer)}`);
 assert.match(String(answer.note),/carry on with what the person asked for/);
 let state='attention';
 for(let tries=0;tries<40&&state!=='connected';tries++) { await new Promise(resolve=>setTimeout(resolve,500)); state=await stateOf('check-tool-oauth'); }
 assert.equal(state,'connected','the Apps screen reads the App connected for that Agent');
 // The Activity log as the person reads it: the connect names who asked and, in its details, the App and the Agent.
 const logged=(await person.from('company_log').select('actor_id,action,details').eq('company_id',company).eq('action','app_connected')).data??[];
 assert.ok(logged.some(row=>row.actor_id===user.id&&row.details?.app==='check-tool-oauth'&&row.details?.agent_name===lead.name),`the Activity log names the person and the Agent: ${JSON.stringify(logged)}`);
 assert.deepEqual(await disconnectApp(target,'check-tool-oauth'),{state:'disconnected',was:'on'},'check-tool-oauth removed');
 console.log(JSON.stringify({connections:'no box in a Run nobody reads; the Conversation\'s Turn waited on the box; the press signed the App in through the app\'s own callback; the same Turn carried on; connected for the Agent; logged'}));
} finally { toolModel.close(); }

mcp.close();
console.log(JSON.stringify({profile,catalogue:'no tool filter; way back; unknown way back expired; disconnected',own:kinds.map(given=>`${given.key}: added, tested, on, read back, removed`)}));
// The socket this process holds for the Conversation's Turn would keep it alive (#1511).
process.exit(0);
