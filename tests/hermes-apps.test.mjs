import { test } from 'node:test';
import assert from 'node:assert/strict';
import { provideProfile } from '../lib/engine/agents.mjs';
import { readApps, prepareApp, prepareServer, prepareCommandServer, startAppSignIn, pollAppSignIn, cancelAppSignIn, finishAppSignIn, disconnectApp, turnOffApp, readWayBack, writeWayBack, testApp, testServer, replaceCommandKeys, replaceServerToken, appTestTimes } from '../lib/engine/apps.mjs';
import { profileConfig, companyProfile } from '../lib/agent-toolsets.mjs';
import { appByKey, apps, openDesignGuide } from '../lib/app-catalogue.mjs';
import { sandboxCommandOf, sandboxSecretOf } from '../lib/sandbox-command.mjs';
import { loopbackBack } from '../lib/app-loopback.mjs';
import { notOffered, unnamedRefusal } from './fake-hermes-app-sign-ins.mjs';
import { forgetOlderPlugins } from '../lib/engine/older-plugin.mjs';
import { fakeHermes } from './fake-hermes.mjs';

// The app driver (#30, #458) against a fake of the pinned release's MCP routes: the catalogued apps, a ready-made remote
// server, a server the Owner added, the three sign-in kinds and removal. No config it writes carries a tool filter, and
// no answer carries the Engine's text, a path or a token, but the reason a failed Test gives, redacted by the Engine (#947).
const company='10000000-0000-0000-0000-000000000002';
const b64=value=>Buffer.from(value,'utf8').toString('base64');
const entryKey=(profile,server,key)=>Object.keys(profile.env??{}).find(name=>sandboxSecretOf(server,name)&&name.endsWith(`__${key}`));
const refsOf=entry=>Object.entries(entry?.env??{});
const back=key=>`http://127.0.0.1:3000/api/apps/callback/${key}`;
async function companyEngine() {
 const fake=await fakeHermes();
 const name=companyProfile(company);
 const install={address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'};
 await provideProfile(install,{name,soul:'',config:profileConfig(name)});
 return {fake,target:{...install,profile:name},servers:()=>fake.settings.profiles.get(name).config.mcp_servers||{}};
}
const states=async target=>Object.fromEntries((await readApps(target)).apps.map(app=>[app.key,app.state]));
const signInState=url=>new URL(url).searchParams.get('state');
const remoteKeys=apps.filter(app=>app.source==='remote').map(app=>app.key);

test('the apps listed are the ready-made servers and the card that adds one, whatever the Engine offers', async () => {
 const {fake,target}=await companyEngine();
 try {
  const read=await readApps(target);
  assert.equal(read.state,'found');
  assert.deepEqual(read.apps.filter(app=>app.source==='remote').map(app=>app.key),remoteKeys);
  assert.equal(read.apps.find(app=>app.key==='own')?.source,'own');
  assert.equal(read.apps.find(app=>app.key==='klaviyo')?.state,'off');
  assert.equal(read.apps[0].installed,false);
 } finally { await fake.close(); }
});

test('connecting adds the server, writes it on with its way back and no tool filter, and the sign-in comes back through gtmworks', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  fake.settings.managementRequests.length=0;
  const started=await startAppSignIn(target,'klaviyo',back('klaviyo'));
  assert.equal(started.state,'started');
  assert.equal(new URL(started.url).protocol,'https:');
  assert.equal(new URL(started.url).searchParams.get('redirect_uri'),back('klaviyo'));
  const steps=fake.settings.managementRequests.map(request=>`${request.method} ${request.path?.split('?')[0]}`);
  assert.deepEqual(steps,['GET /api/config','POST /api/mcp/servers','GET /api/config','PUT /api/config','POST /api/plugins/gtmworks/server-restarts','POST /api/plugins/gtmworks/app-sign-ins/start']);
  assert.deepEqual(servers().klaviyo,{url:appByKey('klaviyo')?.url,auth:'oauth',enabled:true,oauth:{redirect_uri:back('klaviyo')}});
  assert.equal('tools' in servers().klaviyo,false,'no tool filter is written');
  assert.equal((await states(target)).klaviyo,'waiting','on, but not signed in yet (#1362)');
  assert.deepEqual(await pollAppSignIn(target,started.flow),{state:'waiting'});

  const finished=await finishAppSignIn(target,{key:'klaviyo',flow:started.flow,answer:{code:'vendor-code',state:signInState(started.url),iss:'https://auth.klaviyo.example',scope:'everything',redirect:'https://evil.example'}});
  assert.deepEqual(finished,{state:'approved'});
  assert.deepEqual(fake.settings.appCallbacks.map(search=>[...new URLSearchParams(search).keys()]),[['code','state','iss']],'only what OAuth returns goes on');
  assert.equal((await states(target)).klaviyo,'connected');
 } finally { await fake.close(); }
});

test('a server the previous version limited is cleared of its tool filter the next time it is turned on', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  fake.settings.profiles.get(target.profile).config.mcp_servers={klaviyo:{url:appByKey('klaviyo')?.url,auth:'oauth',enabled:true,tools:{include:['get_campaigns'],prompts:false,resources:false}}};
  fake.settings.appTokens.add(`${target.profile}:klaviyo`);
  fake.settings.managementRequests.length=0;
  assert.equal(await prepareApp(target,'klaviyo',back('klaviyo')),null);
  assert.equal('tools' in servers().klaviyo,false);
  assert.deepEqual(fake.settings.managementRequests.filter(request=>request.path?.startsWith('/api/mcp/servers')&&request.method==='PUT').length,1,'the whole-map replace clears it');
  assert.equal((await states(target)).klaviyo,'connected');
 } finally { await fake.close(); }
});

test('a tool filter set in the Engine\'s dashboard stays through a reconnect and a new token', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const entry=key=>fake.settings.profiles.get(target.profile).config.mcp_servers[key];
  const filters={klaviyo:{exclude:['delete_campaign']},'client-kb':{include:['search'],resources:false}};
  const kb=token=>prepareServer(target,{key:'client-kb',url:'https://kb.example/mcp',auth:'header',token,redirectUri:null});
  assert.equal(await prepareApp(target,'klaviyo',back('klaviyo')),null);
  assert.equal(await kb('mon-1'),null);
  for(const [key,tools] of Object.entries(filters)) entry(key).tools=structuredClone(tools);
  assert.equal(await prepareApp(target,'klaviyo',back('klaviyo')),null);
  assert.equal(await replaceServerToken(target,'client-kb','wed-2'),null);
  assert.deepEqual([servers().klaviyo.tools,servers()['client-kb'].tools],[filters.klaviyo,filters['client-kb']]);
 } finally { await fake.close(); }
});

test('an app with no sign-in is installed and turned on with no vendor window, and its state is the Engine’s reach', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  assert.equal(await prepareApp(target,'alltrails',null),null);
  assert.deepEqual(servers().alltrails,{url:appByKey('alltrails')?.url,enabled:true},'added then turned on, with no OAuth block');
  const tested=await testServer(target,'alltrails');
  assert.equal(tested.state,'connected');
  assert.deepEqual(tested.tools,['get_alltrails','delete_alltrails']);
  assert.equal((await states(target)).alltrails,'connected');
  assert.equal(fake.settings.appFlows.size,0,'no sign-in starts');
 } finally { await fake.close(); }
});

// #4864: an App whose client the Company makes at the vendor. Hermes's catalogue install wrote the secret to the profile's
// .env and named it in the server's settings; gtmworks does the same through Hermes's own routes.
test('an App that asks for a client of the Company\'s own keeps its secret in the profile\'s .env, and names it in the server\'s settings', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const listed=(await readApps(target)).apps.find(app=>app.key==='asana');
  assert.deepEqual(listed?.fields?.map(field=>[field.name,field.required]),[['ASANA_CLIENT_ID',true],['ASANA_CLIENT_SECRET',true]]);
  assert.equal(JSON.stringify(listed).includes('value'),false,'a field holds no value');
  assert.equal(await prepareApp(target,'asana',back('asana'),{fields:{ASANA_CLIENT_ID:'id'}}),'failed','an id with no secret is no client');
  assert.equal(servers().asana,undefined);
  const started=await startAppSignIn(target,'asana',back('asana'),{fields:{ASANA_CLIENT_ID:'id',ASANA_CLIENT_SECRET:'secret'}});
  assert.equal(started.state,'started');
  const own={redirect_uri:back('asana'),client_id:'id',client_secret:'${ASANA_CLIENT_SECRET}'};
  assert.deepEqual(servers().asana,{url:appByKey('asana')?.url,auth:'oauth',enabled:true,oauth:own});
  assert.equal(fake.settings.profiles.get(target.profile).env.ASANA_CLIENT_SECRET,'secret');
  // A reconnect with new values writes them in the same places; without values the ones there are kept.
  fake.settings.managementRequests.length=0;
  await cancelAppSignIn(target,started.flow);
  const rotated=await startAppSignIn(target,'asana',back('asana'),{fields:{ASANA_CLIENT_ID:'id-2',ASANA_CLIENT_SECRET:'rotated'}});
  assert.equal(rotated.state,'started');
  assert.deepEqual(servers().asana.oauth,{...own,client_id:'id-2'});
  await cancelAppSignIn(target,rotated.flow);
  fake.settings.managementRequests.length=0;
  assert.equal((await startAppSignIn(target,'asana',back('asana'))).state,'started');
  assert.deepEqual(servers().asana.oauth,{...own,client_id:'id-2'});
  assert.equal(fake.settings.managementRequests.some(request=>request.path?.startsWith('/api/mcp/servers')&&['POST','DELETE'].includes(request.method??'')),false,'the server stays, with its sign-in');
  // Removed, its secret goes with it, after the sign-in; the other keys of the profile stay.
  const env=()=>fake.settings.profiles.get(target.profile).env; env().OTHER_SECRET='kept';
  assert.equal(env().ASANA_CLIENT_SECRET,'rotated');
  fake.settings.managementRequests.length=0;
  assert.equal((await disconnectApp(target,'asana')).state,'disconnected');
  assert.deepEqual(env(),{OTHER_SECRET:'kept'});
  const steps=fake.settings.managementRequests.filter(request=>request.method==='DELETE'||request.path.endsWith('/leave')).map(request=>request.path.split('?')[0]);
  assert.deepEqual(steps,['/api/plugins/gtmworks/app-sign-ins/leave','/api/env','/api/mcp/servers/asana']);
 } finally { await fake.close(); }
});

// n8n's server is the Company's own: its address is what the person types, and a reconnect with none keeps it.
test('an App on a server of the Company\'s own is connected at the address typed, and only at an address', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  for(const fields of [{},{N8N_MCP_SERVER_URL:'not an address'},{N8N_MCP_SERVER_URL:'https://a:b@n8n.example/mcp'}]) assert.equal(await prepareApp(target,'n8n-official',back('n8n-official'),{fields}),'failed');
  assert.equal(servers()['n8n-official'],undefined);
  const at='https://n8n.example/mcp-server/http';
  assert.equal((await startAppSignIn(target,'n8n-official',back('n8n-official'),{fields:{N8N_MCP_SERVER_URL:at}})).state,'started');
  assert.equal(servers()['n8n-official'].url,at);
  assert.equal(await prepareApp(target,'n8n-official',back('n8n-official')),null);
  assert.equal(servers()['n8n-official'].url,at);
 } finally { await fake.close(); }
});

test('a ready-made remote server is added through the Engine’s server route, signed in, and a token server keeps its token out of the config', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  fake.settings.managementRequests.length=0;
  const started=await startAppSignIn(target,'meta-ads',back('meta-ads'));
  assert.equal(started.state,'started');
  const added=fake.settings.managementRequests.find(request=>request.path?.startsWith('/api/mcp/servers?')&&request.method==='POST');
  assert.deepEqual(added.body,{name:'meta-ads',url:'https://mcp.facebook.com/ads',auth:'oauth',profile:target.profile});
  assert.deepEqual(servers()['meta-ads'],{url:'https://mcp.facebook.com/ads',auth:'oauth',enabled:true,oauth:{redirect_uri:back('meta-ads')}});
  assert.equal('tools' in servers()['meta-ads'],false);

  assert.equal(await prepareApp(target,'x',null,{token:'x-token-value'}),null);
  assert.deepEqual(servers().x,{url:'https://api.x.com/mcp',headers:{Authorization:'Bearer ${MCP_X_API_KEY}'},enabled:true});
  assert.equal(JSON.stringify(servers()).includes('x-token-value'),false,'the token is not in the profile config');
  assert.equal(fake.settings.serverTokens.get(`${target.profile}:x`),'x-token-value');
 } finally { await fake.close(); }
});

test('Test answers the tools the server lists, by name only, and the Engine’s own reason when it does not answer', async () => {
 const {fake,target}=await companyEngine();
 try {
  fake.settings.appTools['meta-ads']=['get_campaigns','create_campaign'];
  fake.settings.appTokens.add(`${target.profile}:meta-ads`);
  await prepareApp(target,'meta-ads',back('meta-ads'));
  const listed=await testServer(target,'meta-ads');
  assert.deepEqual(listed,{state:'connected',tools:['get_campaigns','create_campaign']});
  assert.equal('reason' in listed,false,'an answer that connected carries no reason');
  fake.settings.appErrors['meta-ads']='Unsupported MCP-Protocol-Version: 2025-11-25';
  assert.deepEqual(await testServer(target,'meta-ads'),{state:'attention',tools:[],reason:'Unsupported MCP-Protocol-Version: 2025-11-25'});
  assert.deepEqual(await testServer(target,'not a key'),{state:'failed',tools:null});
 } finally { await fake.close(); }
});

test('a test that never reached the Engine reads unchecked, while a server that answered and refused reads attention', async () => {
 const {fake,target}=await companyEngine();
 try {
  fake.settings.appTools['klaviyo']=['get_campaigns'];
  fake.settings.appTokens.add(`${target.profile}:klaviyo`);
  await prepareApp(target,'klaviyo',back('klaviyo'));
  // The Engine answered its own failure: that says nothing about the app, so it is unchecked (#1025).
  fake.settings.managedFail=(method,path)=>method==='POST'&&path.startsWith('/api/mcp/servers/klaviyo/test')?500:null;
  assert.deepEqual(await testApp(target,'klaviyo'),{state:'unchecked'});
  assert.equal((await states(target)).klaviyo,'unchecked','the list reads it unchecked too');
  fake.settings.managedFail=null;
  // The Engine answered and the server refused the sign-in: attention with the Engine's own short reason (#947, #1025).
  fake.settings.appErrors['klaviyo']='Invalid key';
  assert.deepEqual(await testApp(target,'klaviyo'),{state:'attention',reason:'Invalid key'});
  assert.equal((await states(target)).klaviyo,'attention');
  fake.settings.appErrors={};
  // An answer with no verdict says nothing of the app either: unchecked, never a new sign-in.
  fake.settings.appVerdicts['klaviyo']={};
  assert.deepEqual(await testServer(target,'klaviyo'),{state:'failed',tools:null});
  assert.deepEqual(await testApp(target,'klaviyo'),{state:'unchecked'});
  fake.settings.appVerdicts={};
  // The management listener never answered within the test's deadline: still unchecked, never attention (#1025).
  fake.settings.managedDelay=(method,path)=>method==='POST'&&path.startsWith('/api/mcp/servers/klaviyo/test')?10500:null;
  assert.deepEqual(await testApp(target,'klaviyo'),{state:'unchecked'});
 } finally { await fake.close(); }
});

// #1362: Hermes says an OAuth server has no token only in the words of its test (hermes_cli/web_routers/mcp.py
// test_mcp_server, tools/mcp_oauth.py build_oauth_auth): no field or route tells it. Either sentence is an App never
// signed in to, which waits for its first sign-in; a token refused after it worked is attention.
test('an App never signed in to waits for its sign-in, and one whose token was refused needs attention', async () => {
 const {fake,target}=await companyEngine();
 try {
  await prepareApp(target,'meta-ads',back('meta-ads'));
  // The probe answered and no token is on disk.
  assert.deepEqual(await testServer(target,'meta-ads'),{state:'waiting',tools:[]});
  assert.deepEqual(await testApp(target,'meta-ads'),{state:'waiting'});
  assert.equal((await states(target))['meta-ads'],'waiting');
  // The probe itself refused to start a sign-in with no cached token, as the issue saw it.
  fake.settings.appErrors['meta-ads']="MCP OAuth for 'meta-ads': non-interactive environment and no cached tokens found. The OAuth flow requires browser authorization. Run `hermes mcp login meta-ads` interactively first to complete initial authorization, then cached tokens will be reused.";
  assert.deepEqual(await testApp(target,'meta-ads'),{state:'waiting'},'no command line reaches the person');
  // A token that worked and was then refused.
  fake.settings.appTokens.add(`${target.profile}:meta-ads`);
  fake.settings.appErrors['meta-ads']='HTTP 401 Unauthorized: invalid_token';
  assert.deepEqual(await testApp(target,'meta-ads'),{state:'attention',reason:'HTTP 401 Unauthorized: invalid_token'});
  // Any other reason that tells the person to run a command is left out; the state stays.
  fake.settings.appErrors['meta-ads']='Token refresh failed. Run `hermes mcp login meta-ads` again.';
  assert.deepEqual(await testApp(target,'meta-ads'),{state:'attention'});
  // A reason that only quotes a word is shown as before.
  fake.settings.appErrors['meta-ads']='Use the `Bearer` scheme for this server.';
  assert.deepEqual(await testApp(target,'meta-ads'),{state:'attention',reason:'Use the `Bearer` scheme for this server.'});
 } finally { await fake.close(); }
});

// #4621: a first try that failed leaves words like those of a sign-in that ended, so gtmworks's plugin says which Apps have
// never been signed in to, and such an App is not tested: the pinned release's test of it takes over a sign-in under way.
test('an App nobody signed in to waits whatever a test of it would say, and a vendor\'s JSON is no reason', async () => {
 const {fake,target}=await companyEngine();
 try {
  await prepareApp(target,'meta-ads',back('meta-ads'));
  const tests=()=>fake.settings.managed.filter(one=>one.method==='POST'&&String(one.path).includes('/meta-ads/test')).length;
  const refused='Registration failed: 400 {"error":"invalid_redirect_uri","error_description":"The provided redirect URIs are not approved for use by this authorization server."}';
  fake.settings.appErrors['meta-ads']='MCP OAuth requires browser authorization but no interactive session is available.';
  assert.deepEqual(await testServer(target,'meta-ads'),{state:'waiting',tools:[]});
  assert.equal(tests(),0,'a sign-in open at the vendor is left alone');
  // An earlier plugin cannot say so: the App is tested, and a registration that is refused is still no sign-in that ended.
  fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['GET /app-sign-ins/waiting']}; forgetOlderPlugins();
  fake.settings.appErrors['meta-ads']=refused;
  assert.deepEqual(await testApp(target,'meta-ads'),{state:'waiting'});
  assert.equal(tests(),1);
  fake.settings.earlierPlugin=null; forgetOlderPlugins();
  // One that was signed in and whose sign-in was taken back needs attention, with the words before the vendor's JSON.
  fake.settings.appTokens.add(`${target.profile}:meta-ads`);
  fake.settings.appErrors['meta-ads']='HTTP 401: {"error":"invalid_token","error_description":"revoked"}';
  assert.deepEqual(await testApp(target,'meta-ads'),{state:'attention',reason:'HTTP 401'});
  fake.settings.appErrors['meta-ads']='{"error":"invalid_token"}';
  assert.deepEqual(await testApp(target,'meta-ads'),{state:'attention'});
  fake.settings.appErrors['meta-ads']='Tools [ads, reports] are off {beta}';
  assert.deepEqual(await testApp(target,'meta-ads'),{state:'attention',reason:'Tools [ads, reports] are off {beta}'},'brackets in plain words stay');
 } finally { forgetOlderPlugins(); await fake.close(); }
});

test('a reason longer than a card shows is cut between words, and empty words leave no reason', async () => {
 const {fake,target}=await companyEngine();
 try {
  await prepareApp(target,'meta-ads',back('meta-ads')); fake.settings.appTokens.add(`${target.profile}:meta-ads`);
  fake.settings.appErrors['meta-ads']='Unsupported MCP-Protocol-Version: 2025-11-25. '+'detail '.repeat(200);
  const tested=await testServer(target,'meta-ads');
  assert.equal(tested.state,'attention');
  assert.match(tested.reason,/^Unsupported MCP-Protocol-Version: 2025-11-25\. detail/);
  assert.ok(tested.reason.length<=200,`${tested.reason.length} characters`);
  assert.equal(tested.reason,tested.reason.trim());
  fake.settings.appErrors['meta-ads']='   ';
  assert.deepEqual(await testServer(target,'meta-ads'),{state:'attention',tools:[]},'nothing to say leaves no reason line');
  fake.settings.appErrors['meta-ads']='x'.repeat(500);
  assert.deepEqual(await testServer(target,'meta-ads'),{state:'attention',tools:[]},'a word longer than the card is dropped whole, never cut to its prefix');
 } finally { await fake.close(); }
});

test('a server the Owner added is removed from its profile, and an unknown key changes nothing', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  await prepareApp(target,'meta-ads',back('meta-ads'));
  servers()['my-crm']={url:'https://crm.example/mcp',enabled:true};
  assert.deepEqual(await disconnectApp(target,'my-crm'),{state:'disconnected',was:'on'});
  assert.equal(servers()['my-crm'],undefined);
  servers()['my-crm']={url:'https://crm.example/mcp',enabled:true};
  const read=await readApps(target);
  assert.equal(read.apps.find(app=>app.key==='my-crm')?.source,'custom');
  assert.equal(read.apps.find(app=>app.key==='my-crm')?.name,'my-crm');
 } finally { await fake.close(); }
});

test('a space the profile is not, the form’s own card and a refused key are refused before the Engine is asked', async () => {
 const {fake,target}=await companyEngine();
 try {
  const before=fake.settings.managementRequests.length;
  assert.deepEqual(await readApps({...target,profile:'default'}),{state:'failed',apps:null});
  assert.equal(await prepareApp(target,'own',null),'failed');
  assert.equal(await prepareApp(target,'not a key',null),'failed');
  assert.equal((await startAppSignIn(target,'own',back('own'))).state,'failed');
  assert.equal((await disconnectApp(target,'not a key')).state,'failed');
  assert.equal((await startAppSignIn({...target,profile:'default'},'klaviyo',back('klaviyo'))).state,'failed');
  assert.equal((await startAppSignIn(target,'klaviyo','javascript:alert(1)')).state,'failed');
  assert.equal(fake.settings.managementRequests.length,before,'the Engine was never asked');
 } finally { await fake.close(); }
});

test('a second sign-in takes the place of the first, a cancelled or unknown one never finishes, and a bad answer is not passed on as text', async () => {
 const {fake,target}=await companyEngine();
 try {
  const left=await startAppSignIn(target,'airtable',back('airtable'));
  const first=await startAppSignIn(target,'airtable',back('airtable'));
  assert.equal(first.state,'started','a window left open holds up no new press');
  assert.deepEqual(await pollAppSignIn(target,left.flow),{state:'failed'});
  // An earlier plugin starts none itself: the Engine's own route does, in the Agent's profile, one at a time.
  fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['POST /app-sign-ins/start']}; forgetOlderPlugins();
  assert.equal((await startAppSignIn(target,'airtable',back('airtable'))).state,'busy');
  assert.equal((await startAppSignIn(target,'klaviyo',back('klaviyo'))).state,'started');
  fake.settings.earlierPlugin=null; forgetOlderPlugins();
  assert.deepEqual(await cancelAppSignIn(target,first.flow),{state:'cancelled'});
  assert.deepEqual(await pollAppSignIn(target,first.flow),{state:'failed'});
  assert.deepEqual(await finishAppSignIn(target,{key:'airtable',flow:first.flow,answer:{code:'c',state:signInState(first.url)}}),{state:'expired'});
  const second=await startAppSignIn(target,'airtable',back('airtable'));
  assert.deepEqual(await finishAppSignIn(target,{key:'airtable',flow:second.flow,answer:{code:'c',state:'forged'}}),{state:'expired'});
  assert.deepEqual(await finishAppSignIn(target,{key:'airtable',flow:second.flow,answer:{error:'access_denied',state:signInState(second.url)}}),{state:'failed'});
  assert.deepEqual(await pollAppSignIn(target,'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa'),{state:'expired'});
  fake.settings.approveApps=false;
  const third=await startAppSignIn(target,'airtable',back('airtable'));
  assert.deepEqual(await finishAppSignIn(target,{key:'airtable',flow:third.flow,answer:{code:'c',state:signInState(third.url)},settle:2}),{state:'waiting'});
 } finally { await fake.close(); }
});

test('an own server may sign in over http, while a catalogue app still signs in over https only', async () => {
 const {fake,target}=await companyEngine();
 try {
  fake.settings.appAuthScheme='http';
  const https=await startAppSignIn(target,'my-oauth','http://127.0.0.1:3000/api/apps/callback/my-oauth',{url:'https://mcp.my-oauth.example/mcp',auth:'oauth'});
  assert.equal(https.state,'failed','an https server needs an https sign-in page');
  fake.settings.appFlows.clear();
  const started=await startAppSignIn(target,'my-oauth','http://127.0.0.1:3000/api/apps/callback/my-oauth',{url:'http://mcp.my-oauth.example/mcp',auth:'oauth'});
  assert.equal(started.state,'started','an http server on the Company network may sign in over http');
  assert.equal(new URL(started.url).protocol,'http:');
  const catalogue=await startAppSignIn(target,'klaviyo',back('klaviyo'));
  assert.equal(catalogue.state,'failed','a vendor page is https only');
 } finally { await fake.close(); }
});

test('a server added again with a new address or token replaces the old one; the same OAuth server keeps its sign-in', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  await prepareServer(target,{key:'my-crm',url:'https://one.example/mcp',auth:'none',redirectUri:null});
  assert.equal(servers()['my-crm'].url,'https://one.example/mcp');
  const mark=fake.settings.managementRequests.length;
  await prepareServer(target,{key:'my-crm',url:'https://two.example/mcp',auth:'none',redirectUri:null});
  assert.equal(servers()['my-crm'].url,'https://two.example/mcp');
  assert.deepEqual(fake.settings.managementRequests.slice(mark).filter(request=>request.path?.startsWith('/api/mcp/servers')).map(request=>request.method),['DELETE','POST']);

  await prepareServer(target,{key:'my-oauth',url:'https://oauth.example/mcp',auth:'oauth',redirectUri:back('my-oauth')});
  const kept=fake.settings.managementRequests.length;
  await prepareServer(target,{key:'my-oauth',url:'https://oauth.example/mcp',auth:'oauth',redirectUri:back('my-oauth')});
  assert.equal(fake.settings.managementRequests.slice(kept).filter(request=>request.path?.startsWith('/api/mcp/servers')&&request.method==='DELETE').length,0,'the same OAuth server keeps its sign-in');
 } finally { await fake.close(); }
});

// #2908 review: a new token waits for an Off of the same server asked before it ends, and an Off asked after it waits for
// it, so neither undoes the other: the server ends as the later one left it.
test('a new token and an Off of the same server never undo each other', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  assert.equal(await prepareServer(target,{key:'client-kb',url:'https://kb.example/mcp',auth:'header',token:'mon-1',redirectUri:null}),null);
  const [rotated,off]=await Promise.all([replaceServerToken(target,'client-kb','wed-2'),turnOffApp(target,'client-kb')]);
  assert.equal(rotated,null);
  assert.deepEqual(off,{state:'disconnected',was:'on'});
  assert.equal(servers()['client-kb']?.enabled,false,'the later Off holds');
  const [first,second]=await Promise.all([turnOffApp(target,'client-kb'),replaceServerToken(target,'client-kb','thu-3')]);
  assert.equal(first.state,'already');
  assert.equal(second,'off','an Off asked first is left to its switch');
  assert.equal(servers()['client-kb']?.enabled,false);
 } finally { await fake.close(); }
});

// Hermes has no route that updates a server, so a new token or new arguments remove it and add it again: what its own
// dashboard set on the entry, a slow server's time limits and an extra header, is given back.
test('a server added again keeps its time limits and extra headers, and a new address takes no header along', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const entry=key=>fake.settings.profiles.get(target.profile).config.mcp_servers[key];
  const tune=(key,more)=>Object.assign(entry(key),{timeout:600,connect_timeout:90},more);
  const add=url=>prepareServer(target,{key:'client-kb',url,auth:'header',token:'mon-1',redirectUri:null});
  assert.equal(await add('https://kb.example/mcp'),null);
  const own=entry('client-kb').headers;
  tune('client-kb',{headers:{...own,'X-Account':'42'}});
  assert.equal(await replaceServerToken(target,'client-kb','wed-2'),null);
  assert.deepEqual([servers()['client-kb'].timeout,servers()['client-kb'].connect_timeout],[600,90]);
  assert.deepEqual(servers()['client-kb'].headers,{...own,'X-Account':'42'},'the extra header stays beside the token');
  assert.equal(await add('https://moved.example/mcp'),null);
  assert.equal(servers()['client-kb'].timeout,undefined);
  assert.deepEqual(servers()['client-kb'].headers,own,'no header goes to another address');
  assert.equal(await prepareCommandServer(target,{key:'slow',command:'uvx',args:['slow-mcp'],keys:[]}),null);
  tune('slow');
  assert.equal(await prepareCommandServer(target,{key:'slow',command:'uvx',args:['slow-mcp','--all'],keys:[]}),null);
  assert.deepEqual([servers().slow.timeout,servers().slow.connect_timeout],[600,90]);
 } finally { await fake.close(); }
});

// #2253: every app write asks the plugin to reload that profile's MCP servers, so the Agent's open Conversations see the
// change on their next turn, with no new Conversation.
test('a server added, changed, turned off or removed asks the plugin to reload the profile', async () => {
 const {fake,target}=await companyEngine();
 const asked=()=>(fake.settings.serverRestarts.get(target.profile)??[]).map(one=>one.server);
 try {
  assert.equal(await prepareServer(target,{key:'my-crm',url:'https://one.example/mcp',auth:'none',redirectUri:null}),null);
  assert.deepEqual(asked(),['my-crm'],'an added server is asked for');
  assert.equal(await prepareServer(target,{key:'my-crm',url:'https://two.example/mcp',auth:'none',redirectUri:null}),null);
  assert.deepEqual(asked(),['my-crm','my-crm'],'a changed address is asked for');
  assert.deepEqual(await turnOffApp(target,'my-crm'),{state:'disconnected',was:'on'});
  assert.deepEqual(asked(),['my-crm','my-crm','my-crm'],'turning it off is asked for');
  assert.deepEqual(await disconnectApp(target,'my-crm'),{state:'disconnected',was:'off'});
  assert.deepEqual(asked(),['my-crm','my-crm','my-crm','my-crm'],'removing it is asked for');
 } finally { await fake.close(); }
});

// #2253: a refused reload after turning an unchanged entry back on restores the off state, so a save reported failed
// leaves nothing on that the caller skips its Activity line for.
test('a refused reload when re-enabling an unchanged command server puts it back off', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  assert.equal(await prepareCommandServer(target,{key:'no-keys',command:'uvx',args:['quiet-mcp'],keys:[]}),null);
  assert.deepEqual(await turnOffApp(target,'no-keys'),{state:'disconnected',was:'on'});
  assert.equal(servers()['no-keys'].enabled,false);
  fake.settings.serverRestartFail.add(`${target.profile}:no-keys`);
  assert.equal(await prepareCommandServer(target,{key:'no-keys',command:'uvx',args:['quiet-mcp'],keys:[]}),'failed');
  assert.equal(servers()['no-keys'].enabled,false,'the entry the caller reports failed stays off');
 } finally { await fake.close(); }
});

test('a server key that is an Object prototype name is added like any other', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  fake.settings.profiles.get(target.profile).config.mcp_servers={};
  assert.equal(await prepareServer(target,{key:'constructor',url:'https://crm.example/mcp',auth:'none',redirectUri:null}),null);
  assert.equal(servers().constructor.url,'https://crm.example/mcp');
  assert.ok(fake.settings.managementRequests.some(request=>request.path?.startsWith('/api/mcp/servers?')&&request.method==='POST'));
 } finally { await fake.close(); }
});

test('clearing one server\'s tool filter leaves another server in the profile unchanged', async () => {
 const {fake,target}=await companyEngine();
 try {
  const canva={url:'https://mcp.canva.example/mcp',auth:'oauth',enabled:false,oauth:{redirect_uri:back('canva')}};
  fake.settings.profiles.get(target.profile).config.mcp_servers={klaviyo:{url:appByKey('klaviyo')?.url,auth:'oauth',enabled:true,tools:{include:['get_campaigns'],prompts:false,resources:false}},canva};
  fake.settings.appTokens.add(`${target.profile}:klaviyo`);
  assert.equal(await prepareApp(target,'klaviyo',back('klaviyo')),null);
  const read=fake.settings.profiles.get(target.profile).config.mcp_servers;
  assert.equal('tools' in read.klaviyo,false);
  assert.deepEqual(read.canva,canva,'the other server is untouched');
 } finally { await fake.close(); }
});

test('a state never carries the Engine\'s error text, a path or a token', async () => {
 const {fake,target}=await companyEngine();
 try {
  fake.settings.appsUnreachable.add('klaviyo'); fake.settings.appTokens.add(`${target.profile}:klaviyo`);
  await prepareApp(target,'klaviyo',back('klaviyo'));
  const token='hdr-value-7391';
  assert.equal(await prepareServer(target,{key:'my-crm',url:'https://crm.example/mcp',auth:'header',token,redirectUri:null}),null);
  const read=await readApps(target);
  assert.equal(read.apps.find(app=>app.key==='klaviyo').state,'attention');
  assert.equal(read.apps.find(app=>app.key==='my-crm')?.auth,'header');
  // A preset carries its key names, one of which holds the word TOKEN; its value, and no secret field, Engine path or name, does.
  // Asana's fields are named for what a person types, one of them its client's secret.
  const state=JSON.stringify(read.apps.map(app=>({...app,fields:undefined})));
  assert.doesNotMatch(state,/\/opt|secret|hermes/i);
  assert.equal(state.includes(token),false,'no token value');
  assert.doesNotMatch(state,/"token"\s*:/i);
 } finally { await fake.close(); }
});

test('a server installed for a sign-in is removed again when its config cannot be written, and no sign-in starts', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  fake.settings.failStep='config';
  assert.equal(await prepareApp(target,'airtable',back('airtable')),'failed');
  assert.equal(servers().airtable,undefined);
  assert.deepEqual(await startAppSignIn(target,'airtable',back('airtable')),{state:'failed',flow:null,url:null});
  assert.equal(servers().airtable,undefined);
  assert.equal(fake.settings.appFlows.size,0,'no sign-in starts');
  fake.settings.failStep='';
  assert.equal(await prepareApp(target,'airtable',back('airtable')),null);
  assert.equal('tools' in servers().airtable,false);
 } finally { await fake.close(); }
});

// #1021: a command server's keys are saved in the Agent profile's own secrets, its entry holds only the `${…}` reference,
// the card reads the names back and never a value, and Remove deletes them again.
test('a command server\'s keys are saved in the profile, referenced by its entry, and removed with it', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  const keys=[{name:'ODOO_API_KEY',value:'odoo-secret-value'},{name:'GA4_TOKEN',value:'łódź\ndvořák'}];
  fake.settings.managementRequests.length=0;
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys}),null);
  assert.equal(profile.env[entryKey(profile,'odoo','ODOO_API_KEY')],b64('odoo-secret-value'));
  assert.equal(profile.env[entryKey(profile,'odoo','GA4_TOKEN')],b64('łódź\ndvořák'),'a value with a line break and accented letters is stored whole');
  const added=refsOf(servers().odoo);
  assert.equal(added.length,2,'the entry holds only the references');
  for(const [name,value] of added) assert.equal(value,`\${${name}}`);
  assert.equal(new Set(added.map(([name])=>name.replace(/__[a-f0-9]{8}__[A-Z0-9_]+$/,''))).size,1,'one generation for both keys');
  assert.equal(JSON.stringify(servers()).includes('odoo-secret-value'),false,'no value is in the profile config');
  assert.equal(servers().odoo.args.at(-1).includes('odoo-secret-value'),false,'no value is in the ssh command');
  assert.ok(fake.settings.managementRequests.filter(request=>request.method==='GET'&&request.path?.startsWith('/api/config')).every(request=>request.path.includes('include_defaults=false')),'the saved config is read, never the expanded one');
  const card=(await readApps(target)).apps.find(app=>app.key==='odoo');
  assert.deepEqual([card?.source,card?.auth,card?.command,card?.args,card?.keys],[ 'custom','command','uvx',['odoo-mcp'],['ODOO_API_KEY','GA4_TOKEN']]);
  assert.equal(JSON.stringify(card).includes('secret-value'),false,'the card holds names only');
  // A key row taken away with a later save drops its value from the profile.
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[keys[0]]}),null);
  assert.equal(entryKey(profile,'odoo','GA4_TOKEN'),undefined,'the key row taken away is gone');
  assert.equal(refsOf(servers().odoo).length,1);
  assert.deepEqual(await testServer(target,'odoo'),{state:'connected',tools:['get_odoo','delete_odoo']});
  assert.deepEqual(await disconnectApp(target,'odoo'),{state:'disconnected',was:'on'});
  assert.equal(entryKey(profile,'odoo','ODOO_API_KEY'),undefined);
  assert.equal(servers().odoo,undefined);
  // A bad key row never reaches the Engine.
  const before=fake.settings.managementRequests.length;
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:[],keys:[{name:'odoo_api_key',value:'x'}]}),'failed');
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:[],keys:[{name:'ODOO_API_KEY',value:'a\u0000b'}]}),'failed');
  assert.equal(fake.settings.managementRequests.length,before,'the Engine was never asked');
 } finally { await fake.close(); }
});

// #1022: a key given as a file is saved like any key and marked in the entry, so the card reads it back as a file; turning
// "as a file" off for a later save writes the entry again.
test('a command server\'s key given as a file is saved by reference and read back as a file', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  const keys=[{name:'GOOGLE_APPLICATION_CREDENTIALS',value:'{"type":"service_account"}',file:true},{name:'GA4_PROPERTY',value:'123'}];
  assert.equal(await prepareCommandServer(target,{key:'ga4',command:'uvx',args:['analytics-mcp'],keys}),null);
  assert.equal(profile.env[entryKey(profile,'ga4','GOOGLE_APPLICATION_CREDENTIALS')],b64('{"type":"service_account"}'),'a file key\'s value is kept like any key\'s');
  assert.equal(refsOf(servers().ga4).length,2,'the entry holds only the references');
  assert.match(servers().ga4.args.at(-1),/ @GOOGLE_APPLICATION_CREDENTIALS GTMW_KEY_GA4__[a-f0-9]{8}__GOOGLE_APPLICATION_CREDENTIALS GA4_PROPERTY /);
  assert.equal(JSON.stringify(servers()).includes('service_account'),false,'no value is in the profile config');
  const card=(await readApps(target)).apps.find(app=>app.key==='ga4');
  assert.deepEqual([card?.keys,card?.files],[['GOOGLE_APPLICATION_CREDENTIALS','GA4_PROPERTY'],['GOOGLE_APPLICATION_CREDENTIALS']]);
  assert.equal(await prepareCommandServer(target,{key:'ga4',command:'uvx',args:['analytics-mcp'],keys:keys.map(key=>({name:key.name,value:key.value}))}),null);
  const again=(await readApps(target)).apps.find(app=>app.key==='ga4');
  assert.deepEqual([again?.keys,'files' in (again??{})],[['GOOGLE_APPLICATION_CREDENTIALS','GA4_PROPERTY'],false],'a key no longer a file reads back as a value');
  assert.equal(await prepareCommandServer(target,{key:'ga4',command:'uvx',args:[],keys:[{name:'A',value:'x',file:'yes'}]}),'failed','"as a file" is true or false');
 } finally { await fake.close(); }
});

// A probe's keys are saved under the probe's own name and go with it, so a Test leaves neither a server nor its keys.
test('a command server probed with keys leaves neither the server nor its keys behind', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  const keys=[{name:'ODOO_API_KEY',value:'probe-secret-value'}];
  assert.equal(await prepareCommandServer(target,{key:'odoo_probe',command:'uvx',args:['odoo-mcp'],keys}),null);
  assert.equal(profile.env[entryKey(profile,'odoo_probe','ODOO_API_KEY')],b64('probe-secret-value'));
  assert.deepEqual(await testServer(target,'odoo_probe'),{state:'connected',tools:['get_odoo_probe','delete_odoo_probe']});
  assert.deepEqual(await disconnectApp(target,'odoo_probe'),{state:'disconnected',was:'on'});
  assert.equal(entryKey(profile,'odoo_probe','ODOO_API_KEY'),undefined);
  assert.equal(servers().odoo_probe,undefined);
 } finally { await fake.close(); }
});

// #1037: two servers whose names begin alike (one a 63-letter name, the other that name and a hyphen) keep their own keys:
// removing or saving the first leaves the second's keys and entry untouched.
test('removing a server leaves the keys of another server whose name begins with its own', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  const first='a'.repeat(63); const second=`${first}-`;
  assert.equal(await prepareCommandServer(target,{key:second,command:'uvx',args:['second'],keys:[{name:'TOKEN',value:'second-value'}]}),null);
  assert.equal(await prepareCommandServer(target,{key:first,command:'uvx',args:['first'],keys:[{name:'TOKEN',value:'first-value'}]}),null);
  assert.equal(await prepareCommandServer(target,{key:first,command:'uvx',args:['first'],keys:[{name:'TOKEN',value:'first-again'}]}),null);
  assert.equal(profile.env[entryKey(profile,second,'TOKEN')],b64('second-value'),'a save of the first keeps the second\'s key');
  assert.deepEqual(await disconnectApp(target,first),{state:'disconnected',was:'on'});
  assert.equal(entryKey(profile,first,'TOKEN'),undefined);
  assert.equal(servers()[first],undefined);
  assert.equal(profile.env[entryKey(profile,second,'TOKEN')],b64('second-value'),'removing the first keeps the second\'s key');
  assert.deepEqual(refsOf(servers()[second]).map(([name])=>profile.env[name]),[b64('second-value')],'the second entry still reads its key');
 } finally { await fake.close(); }
});

// #1037: a failed write or entry leaves no key behind on a first Add, and a failed replacement puts the old entry back
// with its keys still in the profile; only the new names are cleaned.
test('a failed command server Add leaves no key, and a failed replacement keeps the old entry and its keys', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  const keys=[{name:'ODOO_API_KEY',value:'one'},{name:'GA4_TOKEN',value:'two'}];
  fake.settings.envWriteFail.add('__GA4_TOKEN');
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys}),'failed');
  assert.deepEqual(profile.env,{},'the first key written is cleaned');
  assert.equal(servers().odoo,undefined);
  fake.settings.envWriteFail.clear();
  fake.settings.serverCreateFail.add(`${target.profile}:odoo`);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys}),'failed');
  assert.deepEqual(profile.env,{},'a failed first entry leaves no key');
  assert.equal(servers().odoo,undefined);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys}),null);
  const oldName=entryKey(profile,'odoo','ODOO_API_KEY'), oldTokenName=entryKey(profile,'odoo','GA4_TOKEN');
  const oldKey=profile.env[oldName], oldToken=profile.env[oldTokenName];
  fake.settings.serverCreateFail.add(`${target.profile}:odoo`);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp','--v2'],keys:[{name:'NEW_KEY',value:'three'}]}),'failed');
  assert.equal(servers().odoo.args.at(-1).includes("'--v2'"),false,'the old command is back');
  assert.equal(entryKey(profile,'odoo','NEW_KEY'),undefined,'the new name is cleaned');
  assert.equal(profile.env[oldName],oldKey,'the old key is untouched');
  assert.equal(profile.env[oldTokenName],oldToken,'the old key the new entry did not name is untouched');
 } finally { await fake.close(); }
});

// #1037: a replacement whose old entry the Engine refuses to delete keeps that entry as it was and leaves no staged key.
test('a refused delete of the old entry during a replacement keeps it and deletes the staged keys', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'old-value'}]}),null);
  const before={env:{...profile.env},entry:JSON.stringify(servers().odoo)};
  fake.settings.serverDeleteFail.add(`${target.profile}:odoo`);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'new-value'}]}),'failed');
  assert.equal(JSON.stringify(servers().odoo),before.entry,'the old entry is as it was');
  assert.deepEqual(profile.env,before.env,'only the old generation is left: the staged one is gone');
 } finally { await fake.close(); }
});

// #1037: an Add whose entry the Engine saved before its answer was lost leaves neither that entry nor its keys.
test('a first Add whose answer was lost after the entry was saved removes the entry and its keys', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  fake.settings.serverCreateLost.add(`${target.profile}:odoo`);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'lost-value'}]}),'unreachable');
  assert.equal(servers().odoo,undefined,'no entry is left reading deleted keys');
  assert.deepEqual(profile.env??{},{},'no key is left');
 } finally { await fake.close(); }
});

// #1037: when the config read after a lost answer cannot be read, nothing says the entry is gone: its keys stay.
test('a lost answer followed by an unreadable config read keeps the staged keys the saved entry reads', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  fake.settings.serverCreateLost.add(`${target.profile}:odoo`);
  fake.settings.configGarbleAt.set(target.profile,2);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'kept-value'}]}),'unreachable');
  assert.deepEqual(refsOf(servers().odoo).map(([name])=>profile.env[name]),[b64('kept-value')],'the saved entry still reads its key');
 } finally { await fake.close(); }
});

// #1037: two saves of one server in one profile run one after the other, so a failed one never rolls back the other's.
test('two saves of one server at once leave the one that succeeded installed with its keys', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  fake.settings.serverCreateFail.add(`${target.profile}:odoo`);
  fake.settings.managementRequests.length=0;
  const [first,second]=await Promise.all([
   prepareCommandServer(target,{key:'odoo',command:'uvx',args:['first'],keys:[{name:'ODOO_API_KEY',value:'first-value'}]}),
   prepareCommandServer(target,{key:'odoo',command:'uvx',args:['second'],keys:[{name:'ODOO_API_KEY',value:'second-value'}]}),
  ]);
  assert.deepEqual([first,second],['failed',null]);
  assert.match(servers().odoo.args.at(-1),/'second'$/);
  assert.deepEqual(refsOf(servers().odoo).map(([name])=>profile.env[name]),[b64('second-value')],'the installed entry reads its own key');
  assert.equal(Object.keys(profile.env).length,1,'the failed save left no key');
  // The second save starts only once the first has ended, its rollback included.
  const said=fake.settings.managementRequests.map(request=>JSON.stringify(request.body??''));
  const lastFirst=said.findLastIndex(body=>body.includes(b64('first-value'))||body.includes("'first'"));
  const firstSecond=said.findIndex(body=>body.includes(b64('second-value'))||body.includes("'second'"));
  assert.ok(lastFirst>=0&&firstSecond>lastFirst,'no request of the second save comes between the first save\'s');
 } finally { await fake.close(); }
});

// #1037: a transport error during a replacement puts the old entry back and leaves its generation untouched.
test('a transport error while replacing a keyed server puts the old entry and its keys back', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  const old=[{name:'ODOO_API_KEY',value:'old-secret'}];
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:old}),null);
  const oldName=entryKey(profile,'odoo','ODOO_API_KEY'), oldValue=profile.env[oldName];
  fake.settings.serverCreateDrop.add(`${target.profile}:odoo`);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp','--v2'],keys:[{name:'NEW_KEY',value:'new-secret'}]}),'unreachable');
  assert.equal(servers().odoo.args.at(-1).includes("'--v2'"),false,'the old command is back');
  assert.equal(profile.env[oldName],oldValue,'the old value is untouched');
  assert.equal(entryKey(profile,'odoo','NEW_KEY'),undefined,'the staged name is gone');
 } finally { await fake.close(); }
});

// #1037: a Remove the Engine refuses leaves the server and its keys together; the next Remove takes both.
test('a failed Remove leaves the server and its keys, and a retry removes both', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'keep-me'}]}),null);
  const at=entryKey(profile,'odoo','ODOO_API_KEY');
  fake.settings.serverDeleteFail.add(`${target.profile}:odoo`);
  assert.deepEqual(await disconnectApp(target,'odoo'),{state:'failed'});
  assert.equal(servers().odoo.command,'ssh','the server stays');
  assert.equal(profile.env[at],b64('keep-me'),'its key stays');
  assert.deepEqual(await disconnectApp(target,'odoo'),{state:'disconnected',was:'on'});
  assert.equal(servers().odoo,undefined);
  assert.equal(profile.env[at],undefined);
 } finally { await fake.close(); }
});

// #1037: a key cleanup that fails after the server left puts the card back, so the next Remove can finish.
test('a failed key cleanup after the server left puts the card back for the next Remove', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'keep-me'}]}),null);
  const at=entryKey(profile,'odoo','ODOO_API_KEY');
  fake.settings.envDeleteFail.add('__ODOO_API_KEY');
  assert.deepEqual(await disconnectApp(target,'odoo'),{state:'failed'});
  assert.equal(servers().odoo.command,'ssh','the card is back for a retry');
  assert.equal(servers().odoo.enabled,false,'and switched off, so no Run starts it without its key');
  assert.equal(profile.env[at],b64('keep-me'),'the key is still there');
  fake.settings.envDeleteFail.clear();
  assert.deepEqual(await disconnectApp(target,'odoo'),{state:'disconnected',was:'off'});
  assert.equal(servers().odoo,undefined);
  assert.equal(profile.env[at],undefined);
 } finally { await fake.close(); }
});

// #5145: an Odoo server with no way out of the sandbox listed its tools, so its Test was green while every read failed.
test('a server that lists its tools and cannot reach its own service needs attention, with its own reason and its tools', async () => {
 const {fake,target}=await companyEngine();
 const asked=()=>fake.settings.managementRequests.filter(request=>request.path?.includes('/gtmworks/app-reach')).length;
 try {
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'env',args:['/usr/local/bin/uvx','mcp-server-odoo==0.9.0'],keys:[{name:'ODOO_API_KEY',value:'odoo-secret'}]}),null);
  assert.equal((await testServer(target,'odoo')).state,'connected');
  assert.equal(asked(),0,'a server that does not list the tool is not read from');
  const tools=['search_records','get_current_context']; fake.settings.appTools.odoo=tools;
  assert.deepEqual(await testServer(target,'odoo'),{state:'connected',tools});
  assert.equal(asked(),1);
  fake.settings.appsUnreached.odoo='Cannot connect to Odoo with odoo-secret: the host name does not resolve';
  assert.deepEqual(await testServer(target,'odoo',{secrets:['odoo-secret']}),{state:'attention',tools,reason:'Cannot connect to Odoo with [redacted]: the host name does not resolve'});
  assert.deepEqual(await testServer(target,'odoo'),{state:'attention',tools},'no value can be named, so no reason is passed on');
  assert.equal((await testApp(target,'odoo')).state,'attention','and its card does not say Connected');
  fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['POST /app-reach']}; forgetOlderPlugins();
  assert.deepEqual(await testServer(target,'odoo'),{state:'connected',tools},'a plugin that cannot ask says nothing against the test');
 } finally { fake.settings.earlierPlugin=null; forgetOlderPlugins(); await fake.close(); }
});

// #1037: a later test of a keyed server has no copy of its values, so its reason is left out rather than guessed at.
test('a keyed server tested without its values says attention and no reason', async () => {
 const {fake,target}=await companyEngine();
 try {
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'odoo-secret'}]}),null);
  fake.settings.appErrors.odoo='could not start with odoo-secret';
  assert.deepEqual(await testServer(target,'odoo'),{state:'attention',tools:[]},'no value can be named, so no reason is passed on');
  assert.deepEqual(await testServer(target,'odoo',{secrets:['odoo-secret']}),{state:'attention',tools:[],reason:'could not start with [redacted]'},'with the value, it is redacted');
  // Two values where one holds the other: the longer goes whole, in whichever order they were given.
  fake.settings.appErrors.odoo='Invalid tenant-token-long-private-suffix';
  for(const secrets of [['tenant-token','tenant-token-long-private-suffix'],['tenant-token-long-private-suffix','tenant-token']]) {
   assert.deepEqual(await testServer(target,'odoo',{secrets}),{state:'attention',tools:[],reason:'Invalid [redacted]'},secrets.join(' then '));
  }
 } finally { await fake.close(); }
});

// #1023: a rotated key replaces its value in the profile under a new name the entry reads, the key not typed again keeps
// its own value, and the old value is gone; the server keeps its command and stays on.
test('replacing a key\'s value writes it under a new name, keeps the others, and leaves no old value', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'old-odoo'},{name:'GA4_TOKEN',value:'kept-ga4'}]}),null);
  const oldName=entryKey(profile,'odoo','ODOO_API_KEY'), keptName=entryKey(profile,'odoo','GA4_TOKEN');
  const command=servers().odoo.args.at(-1).replace(/GTMW_KEY_\S+/g,'');
  assert.equal(await replaceCommandKeys(target,'odoo',[{name:'ODOO_API_KEY',value:'new-odoo'}]),null);
  const newName=entryKey(profile,'odoo','ODOO_API_KEY');
  assert.notEqual(newName,oldName,'the new value has a name of its own, so the next start reads it');
  assert.equal(profile.env[oldName],undefined,'the old value is gone from the profile');
  assert.equal(profile.env[newName],b64('new-odoo'));
  assert.equal(profile.env[keptName],b64('kept-ga4'),'the key not typed again keeps its value');
  assert.deepEqual(Object.values(profile.env).sort(),[b64('kept-ga4'),b64('new-odoo')].sort(),'no other value is left');
  assert.deepEqual(refsOf(servers().odoo).map(([name])=>profile.env[name]).sort(),[b64('kept-ga4'),b64('new-odoo')].sort(),'the entry reads the new value and the kept one');
  assert.equal(servers().odoo.args.at(-1).replace(/GTMW_KEY_\S+/g,''),command,'the command and its key names are the same');
  assert.notEqual(servers().odoo.enabled,false,'it stays on');
  assert.deepEqual(sandboxCommandOf(servers().odoo)?.keys,['ODOO_API_KEY','GA4_TOKEN'],'the card reads the same names in the same order');
  // A name the server does not read, a server without keys or one not there is refused before anything changes.
  const before=JSON.stringify([profile.env,servers()]);
  assert.equal(await replaceCommandKeys(target,'odoo',[{name:'OTHER_KEY',value:'x'}]),'failed');
  assert.equal(await replaceCommandKeys(target,'odoo',[]),'failed');
  assert.equal(await replaceCommandKeys(target,'odoo',[{name:'ODOO_API_KEY',value:'a\u0000b'}]),'failed');
  assert.equal(await replaceCommandKeys(target,'missing',[{name:'ODOO_API_KEY',value:'x'}]),'failed');
  assert.equal(JSON.stringify([profile.env,servers()]),before,'nothing changed');
 } finally { await fake.close(); }
});

// #2253, #1108: the Engine reconnects a server only when its name is added or removed, so a key replaced under the same
// name would reach a running Agent only at the gateway's next start, and an added one only at its housekeeping. Every
// save asks the plugin to reload the profile, before the old value is deleted on a replacement.
test('a first Add and a replaced key both ask the plugin to reload the profile', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'old-odoo'}]}),null);
  const added=fake.settings.serverRestarts.get(target.profile)??[];
  assert.deepEqual(added.map(one=>one.server),['odoo'],'a first Add asks the reload too');
  assert.deepEqual(added[0].entry,servers().odoo,'asked with the new entry already installed');
  const oldName=entryKey(profile,'odoo','ODOO_API_KEY');
  assert.equal(await replaceCommandKeys(target,'odoo',[{name:'ODOO_API_KEY',value:'new-odoo'}]),null);
  const asked=fake.settings.serverRestarts.get(target.profile)??[];
  assert.deepEqual(asked.map(one=>one.server),['odoo','odoo'],'the replaced server is asked again');
  assert.deepEqual(asked[1].entry,servers().odoo,'it is asked with the new entry already installed');
  assert.notEqual(asked[1].entry.enabled,false,'and on');
  const at=fake.settings.managementRequests.findLastIndex(request=>request.path?.startsWith('/api/plugins/gtmworks/server-restarts'));
  const oldGone=fake.settings.managementRequests.findIndex(request=>request.method==='DELETE'&&request.path?.startsWith('/api/env')&&request.body?.key===oldName);
  assert.ok(at>=0&&oldGone>at,'the old value is deleted only after the reload is asked');
 } finally { await fake.close(); }
});

// #1108: an ask the plugin refuses fails the replacement like any other step: the old entry is put back with its value.
test('a replacement whose restart is refused puts the old entry back with its value', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'old-odoo'}]}),null);
  const before={env:{...profile.env},refs:refsOf(servers().odoo).map(([name])=>name)};
  fake.settings.serverRestartFail.add(`${target.profile}:odoo`);
  assert.equal(await replaceCommandKeys(target,'odoo',[{name:'ODOO_API_KEY',value:'new-odoo'}]),'failed');
  assert.deepEqual(profile.env,before.env,'the old value is untouched and the new one is gone');
  assert.deepEqual(refsOf(servers().odoo).map(([name])=>name),before.refs,'the entry in place reads the old value');
 } finally { await fake.close(); }
});

// #1023, #1022: a replaced key, and a kept one, stays a value or a file as it was.
test('a rotation keeps each key a value or a file as it was', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  assert.equal(await prepareCommandServer(target,{key:'ga4',command:'uvx',args:['analytics-mcp'],keys:[{name:'GOOGLE_APPLICATION_CREDENTIALS',value:'old-file',file:true},{name:'GA4_PROPERTY',value:'1'},{name:'OTHER_FILE',value:'kept-file',file:true}]}),null);
  assert.equal(await replaceCommandKeys(target,'ga4',[{name:'GOOGLE_APPLICATION_CREDENTIALS',value:'new-file'},{name:'GA4_PROPERTY',value:'2'}]),null);
  assert.deepEqual(sandboxCommandOf(servers().ga4)?.files,['GOOGLE_APPLICATION_CREDENTIALS','OTHER_FILE'],'the replaced file key and the kept one are files still');
  assert.equal(profile.env[entryKey(profile,'ga4','GOOGLE_APPLICATION_CREDENTIALS')],b64('new-file'));
  assert.equal(profile.env[entryKey(profile,'ga4','OTHER_FILE')],b64('kept-file'));
 } finally { await fake.close(); }
});

// #1023: a rotation the Engine refuses part way keeps the entry and every value it reads, and leaves no staged value.
test('a failed replacement keeps the old values the entry reads and leaves no new one', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const profile=fake.settings.profiles.get(target.profile);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'old-odoo'},{name:'GA4_TOKEN',value:'kept-ga4'}]}),null);
  const before={env:{...profile.env},entry:JSON.stringify(servers().odoo)};
  fake.settings.serverCreateFail.add(`${target.profile}:odoo`);
  assert.equal(await replaceCommandKeys(target,'odoo',[{name:'ODOO_API_KEY',value:'new-odoo'}]),'failed');
  assert.deepEqual(profile.env,before.env,'the old values are untouched and the new one is gone');
  assert.deepEqual(refsOf(servers().odoo).map(([name])=>profile.env[name]).sort(),[b64('kept-ga4'),b64('old-odoo')].sort(),'the entry back in place reads the old values');
 } finally { await fake.close(); }
});

// #1023: turning a keyed server off for one Agent keeps its card in that Agent's profile, switched off, and deletes that
// profile's keys only; another Agent's copy keeps its own. Turning it on again asks for the values and writes them anew.
test('turning a keyed server off for one Agent removes that Agent\'s keys only', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  const other={...target,profile:`${target.profile}-writer`};
  await provideProfile({...target,profile:'default'},{name:other.profile,soul:'',config:profileConfig(other.profile)});
  const mine=fake.settings.profiles.get(target.profile), theirs=fake.settings.profiles.get(other.profile);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'lead-value'}]}),null);
  assert.equal(await prepareCommandServer(other,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'writer-value'}]}),null);
  assert.notEqual(servers().odoo.args.at(-1),theirs.config.mcp_servers.odoo.args.at(-1),'each copy starts from its own Agent\'s folder');
  assert.deepEqual(await turnOffApp(target,'odoo'),{state:'disconnected',keys:['ODOO_API_KEY'],was:'on'});
  assert.deepEqual(Object.keys(mine.env).filter(name=>sandboxSecretOf('odoo',name)),[],'this Agent\'s keys are gone');
  assert.equal(servers().odoo.enabled,false,'its card stays, switched off');
  assert.deepEqual((await readApps(target,{test:false})).apps.find(app=>app.key==='odoo')?.keys,['ODOO_API_KEY'],'the card still names its keys');
  assert.deepEqual(refsOf(theirs.config.mcp_servers.odoo).map(([name])=>theirs.env[name]),[b64('writer-value')],'the other Agent keeps its own');
  assert.notEqual(theirs.config.mcp_servers.odoo.enabled,false);
  assert.equal(await prepareCommandServer(target,{key:'odoo',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value:'lead-again'}]}),null);
  assert.deepEqual(refsOf(servers().odoo).map(([name])=>mine.env[name]),[b64('lead-again')],'turned on again with the values typed again');
  // A rotation that comes after the turn-off never turns the server back on: it is off, and its values are asked again.
  assert.deepEqual(await turnOffApp(target,'odoo'),{state:'disconnected',keys:['ODOO_API_KEY'],was:'on'});
  assert.equal(await replaceCommandKeys(target,'odoo',[{name:'ODOO_API_KEY',value:'late-rotation'}]),'off');
  assert.equal(servers().odoo.enabled,false,'still off');
  assert.deepEqual(Object.keys(mine.env).filter(name=>sandboxSecretOf('odoo',name)),[],'and no value was written');
  // A leftover key with no entry to read its name from is named whole, a name holding `__` included.
  mine.env['GTMW_KEY_ODOO__0a1b2c3d__PROBE__TOKEN']=b64('left');
  servers().odoo={...servers().odoo,enabled:true,env:{},args:['-T','x']};
  assert.deepEqual(await turnOffApp(target,'odoo'),{state:'disconnected',keys:['PROBE__TOKEN'],was:'on'});
  // #2908 (#2609): a copy already off that still holds a key loses it, and says it was off, never on.
  mine.env['GTMW_KEY_ODOO__0a1b2c3d__ODOO_API_KEY']=b64('left-while-off');
  assert.deepEqual(await turnOffApp(target,'odoo'),{state:'disconnected',keys:['ODOO_API_KEY'],was:'off'});
  // A server with no key turns off as before, and names none.
  servers()['my-crm']={url:'https://crm.example/mcp',enabled:true};
  assert.deepEqual(await turnOffApp(target,'my-crm'),{state:'disconnected',was:'on'});
 } finally { await fake.close(); }
});

// Open Design is the Owner's (decision 0079, ADR 0035): its card is the own-tool form filled in for a command in the work
// sandbox, and once added under its name it is a command server like any other. No path makes, keys or removes a design
// profile: nothing gtmworks asks the Engine names an `od-` profile.
test('Open Design is a preset of the command card: a form until its server is added, then one command server card', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  fake.settings.managementRequests.length=0;
  const preset=apps.find(app=>app.key==='open-design');
  assert.equal(preset?.source,'own');
  assert.deepEqual(preset.preset,{command:'node',args:['/home/pn/open-design/apps/daemon/dist/cli.js','mcp','--daemon-url','http://127.0.0.1:7456']});
  const before=(await readApps(target,{test:false})).apps.filter(app=>app.key==='open-design');
  assert.deepEqual(before.map(app=>[app.source,app.installed,app.state]),[['own',false,'off']]);
  assert.deepEqual(before[0].preset,preset.preset,'the card carries what the form is filled with');
  assert.equal(await prepareApp(target,'open-design',null),'failed','nothing connects Open Design but the command card');
  assert.equal(await prepareCommandServer(target,{key:'open-design',...preset.preset}),null);
  assert.equal(sandboxCommandOf(servers()['open-design'])?.command,'node','a command server like any other, run in the work sandbox');
  const after=(await readApps(target,{test:false})).apps.filter(app=>app.key==='open-design');
  assert.equal(after.length,1,'one card per name: the server stands for the preset');
  assert.deepEqual({source:after[0].source,name:after[0].name,auth:after[0].auth,command:after[0].command,args:after[0].args,docs:after[0].docs,installed:after[0].installed},
   {source:'custom',name:'Open Design',auth:'command',command:'node',args:preset.preset.args,docs:openDesignGuide,installed:true});
  assert.deepEqual(await turnOffApp(target,'open-design'),{state:'disconnected',was:'on'},'off for one Agent keeps it, as for any server the Owner added');
  assert.equal(servers()['open-design'].enabled,false);
  assert.deepEqual(await disconnectApp(target,'open-design'),{state:'disconnected',was:'off'});
  assert.equal(servers()['open-design'],undefined);
  assert.equal((await readApps(target,{test:false})).apps.find(app=>app.key==='open-design')?.source,'own','the form is back');
  const named=fake.settings.managementRequests.map(request=>`${request.method} ${request.path}`).filter(request=>/od-|\/api\/profiles(?:\?|$)/.test(request));
  assert.deepEqual(named,[],'no design profile is listed, made or keyed');
 } finally { await fake.close(); }
});

test('a vendor that refuses only the way back is told from one that registers no App', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  fake.settings.wayBackTaken['tiktok-ads']='loopback';
  assert.equal((await startAppSignIn(target,'tiktok-ads',back('tiktok-ads'))).reason,'redirect');
  assert.equal(await readWayBack(target,'tiktok-ads'),back('tiktok-ads'));
  const entry=servers()['tiktok-ads'];
  assert.equal(await writeWayBack(target,'tiktok-ads',loopbackBack),null);
  assert.deepEqual(servers()['tiktok-ads'],{...entry,oauth:{...entry.oauth,redirect_uri:loopbackBack}},'the rest of the entry stays');
  assert.equal((await startAppSignIn(target,'tiktok-ads',loopbackBack,{prepared:true})).state,'started');
  assert.equal(await writeWayBack(target,'own',loopbackBack),'failed');
  assert.equal(await readWayBack(target,'klaviyo'),null);
  // The same refusal in other words, and a refusal of something else.
  for(const [words,reason] of [['Registration failed: 400 Invalid redirect URI: must be localhost','redirect'],['Registration failed: 422 redirect_uris[0] is not allowed','redirect'],['Registration failed: 403 forbidden','registration'],['access denied','other']]) {
   fake.settings.appAuthFailure={status:502,detail:words};
   const said=await startAppSignIn(target,'klaviyo',back('klaviyo'));
   assert.equal(said.state==='vendorRefused'?said.reason:'other',reason,words);
  }
  // What the pinned Engine says of a flow that ended before there was a page (docs/engine-probes/app-life.md, K and P).
  fake.settings.appAuthFailure=null;
  for(const [words,state,reason] of [
   ["MCP OAuth 'asana': this provider does not support automatic client registration (its authorization server advertises no registration_endpoint), so the SDK's fallback would POST https://app.asana.com/register and fail",'vendorRefused','registration'],
   ["'klaviyo' only allows pre-approved OAuth clients — it rejected client registration (403), so no browser flow can start.",'vendorRefused','registration'],
   // #4791: a server that answered with no sign-in asked for.
   ['The server responded, but no OAuth token was obtained — this provider may require a manually-registered OAuth client.','vendorRefused','registration'],
   ['Registration failed: 429 {"error":"too_many_requests"}','vendorRefused','other'],
   ['Could not read authorization-server metadata (500 from https://mcp.klaviyo.com/.well-known/oauth-authorization-server); dynamic client registration then fell back to a guessed endpoint on the MCP host and failed: Registration failed: 404 {}','vendorRefused','other'],
   ['Invalid registration response: expected value at line 1 column 1','vendorRefused','other'],
   ['Timed out waiting for MCP authorization URL','vendorRefused','silent'],['All connection attempts failed','vendorRefused','silent'],
   ['CancelledError','failed',undefined],['MCP event loop is not running','failed',undefined]]) {
   fake.settings.appAuthError.klaviyo=words;
   const said=await startAppSignIn(target,'klaviyo',back('klaviyo'));
   assert.deepEqual([said.state,said.reason,said.detail],[state,reason,words]);
   assert.ok(!said.otherBack,`another way back changes nothing: ${words}`);
  }
  // #5888: a refused field that may be the address is worth the other way back; registration said to be not offered is not.
  for(const [words,otherBack] of [[unnamedRefusal,true],[notOffered,false],
   ...['This server only allows pre-approved OAuth clients','Dynamic client registration is disabled'].map(said=>[`Registration failed: 400 {"error":"invalid_client_metadata","error_description":"${said}"}`,false]),
   ['Registration failed: 400 {"error":"invalid_client_metadata","error_description":"This server does not support automatic client registration"}',false]]) {
   fake.settings.appAuthError.klaviyo=words;
   const said=await startAppSignIn(target,'klaviyo',back('klaviyo'));
   assert.deepEqual([said.state,said.reason,said.otherBack],['vendorRefused','registration',otherBack],words);
  }
 } finally { await fake.close(); }
});

// #4791: the address Hermes's catalogue gave Hugging Face asked nobody to sign in, so a Connect writes the one that does,
// over the plain one an earlier try left too.
test('Hugging Face is connected at the address that asks for its sign-in, one saved by an earlier try included', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  // tests/app-catalogue.test.mjs holds the address that asks.
  const asks=appByKey('hugging_face')?.url, plain='https://mcp.hugging_face.example/mcp';
  assert.ok(asks&&asks!==plain);
  assert.equal((await startAppSignIn(target,'hugging_face',back('hugging_face'))).state,'started');
  assert.equal(servers().hugging_face.url,asks);
  servers().hugging_face.url=plain;
  assert.equal((await startAppSignIn(target,'hugging_face',back('hugging_face'))).state,'started');
  assert.equal(servers().hugging_face.url,asks);
  assert.equal(servers().hugging_face.oauth.redirect_uri,back('hugging_face'));
 } finally { await fake.close(); }
});

// #914: Meta refuses OAuth dynamic client registration, so its server signs in with the install's own Meta app: its id
// (and a secret, when the install has one) are written into the server's oauth config, the config Hermes reads to skip
// registration, and the vendor's page is asked for with that id.
test('a vendor that refuses dynamic registration signs in with the install\'s own client, written for its server', async () => {
 const {fake,target,servers}=await companyEngine();
 try {
  fake.settings.dcrRefused.add('meta-ads');
  fake.settings.appAuthPages['meta-ads']='https://www.facebook.com/v27.0/dialog/oauth';
  const started=await startAppSignIn(target,'meta-ads',back('meta-ads'),{client:{id:'1234567890',secret:'meta-app-secret'}});
  assert.equal(started.state,'started');
  const page=new URL(started.url);
  assert.equal(`${page.origin}${page.pathname}`,'https://www.facebook.com/v27.0/dialog/oauth');
  assert.equal(page.searchParams.get('client_id'),'1234567890');
  assert.deepEqual(servers()['meta-ads'].oauth,{redirect_uri:back('meta-ads'),client_id:'1234567890',client_secret:'meta-app-secret'});
  assert.equal(JSON.stringify(started).includes('meta-app-secret'),false,'the secret goes only to the Engine');
 } finally { await fake.close(); }
});

test('a sign-in the vendor refuses says why, and hands Hermes\'s words on only for the log', async () => {
 const {fake,target}=await companyEngine();
 try {
  fake.settings.dcrRefused.add('meta-ads');
  const refused=await startAppSignIn(target,'meta-ads',back('meta-ads'));
  assert.equal(refused.state,'vendorRefused');
  assert.equal(refused.reason,'registration');
  assert.equal(refused.url,null);
  assert.match(refused.detail,/^Registration failed: 400 .*Dynamic registration is not available/);
  // Hermes's own text is bounded: a long answer never reaches the log whole.
  assert.ok(refused.detail.length<=400);
  // A fault of Hermes's own is the Engine's, never blamed on the vendor; the vendor's refusal in its words still is.
  fake.settings.appAuthFailure={status:500,detail:'Internal error at /opt/data/mcp'};
  assert.deepEqual(await startAppSignIn(target,'tiktok-ads',back('tiktok-ads')),{state:'failed',flow:null,url:null,detail:'Internal error at /opt/data/mcp'});
  fake.settings.appAuthFailure={status:502,detail:'Registration failed: 400 invalid_client_metadata'};
  assert.equal((await startAppSignIn(target,'tiktok-ads',back('tiktok-ads'))).reason,'registration');
  // Only an explicit refusal is the vendor's: a registration that timed out is a fault, with Hermes's words for the log.
  fake.settings.appAuthFailure={status:502,detail:'Dynamic client registration request timed out'};
  assert.deepEqual(await startAppSignIn(target,'tiktok-ads',back('tiktok-ads')),{state:'failed',flow:null,url:null,detail:'Dynamic client registration request timed out'});
  // The reason is read from the whole answer, before its words are bounded.
  fake.settings.appAuthFailure={status:502,detail:`${'x'.repeat(450)} Registration failed: 400 invalid_client_metadata`};
  assert.equal((await startAppSignIn(target,'tiktok-ads',back('tiktok-ads'))).reason,'registration');
 } finally { await fake.close(); }
});

test('one Engine’s app tests reach it one after another, whatever profile they are for, and another Engine’s do not wait (#1363)', async () => {
 const {fake,target}=await companyEngine();
 const other=await companyEngine();
 /** @type {()=>void} */ let release=()=>{};
 try {
  const agent={...target,profile:'agent-one'};
  await provideProfile({...target,profile:'default'},{name:agent.profile,soul:'',config:profileConfig(agent.profile)});
  for(const at of [target,agent,other.target]) assert.equal(await prepareApp(at,'alltrails',null),null);
  await prepareApp(target,'meta-ads',back('meta-ads')); fake.settings.appTokens.add(`${target.profile}:meta-ads`);
  const held=new Promise(resolve=>{ release=()=>resolve(undefined); });
  const testOf=path=>/^\/api\/mcp\/servers\/([^/]+)\/test\?profile=([^&]+)/.exec(path)?.slice(1).map(decodeURIComponent).join('@');
  /** @type {()=>void} */ let arrive=()=>{}; const arrived=new Promise(resolve=>{ arrive=()=>resolve(undefined); });
  fake.settings.managedDelay=(method,path)=>{ if(method!=='POST'||testOf(path)!==`meta-ads@${target.profile}`) return null; arrive(); return held; };
  fake.settings.managed.length=0;
  const tests=()=>fake.settings.managed.flatMap(request=>request.method==='POST'&&testOf(request.path||'')?[testOf(request.path||'')]:[]);
  const first=testServer(target,'meta-ads');
  const second=testServer(target,'alltrails');
  const third=testServer(agent,'alltrails');
  await arrived;
  assert.deepEqual(tests(),[`meta-ads@${target.profile}`],'the first test reached the Engine');
  assert.deepEqual(await testServer(other.target,'alltrails'),{state:'connected',tools:['get_alltrails','delete_alltrails']},'another Engine’s test does not wait');
  await new Promise(resolve=>setTimeout(resolve,50));
  assert.deepEqual(tests(),[`meta-ads@${target.profile}`],'the next test waits while the first is with the Engine');
  release();
  assert.equal((await first).state,'connected');
  assert.equal((await second).state,'connected','the working app answers once the first has');
  assert.equal((await third).state,'connected');
  assert.deepEqual(tests(),[`meta-ads@${target.profile}`,`alltrails@${target.profile}`,`alltrails@${agent.profile}`],'in the order they were asked');
 } finally { release(); await fake.close(); await other.fake.close(); }
});

test('a test the Engine never answered keeps its turn for the Engine’s whole probe bound from when it failed, while its caller is answered at once (#1363)', async () => {
 const {fake,target}=await companyEngine();
 const times={...appTestTimes};
 /** @type {()=>void} */ let release=()=>{};
 try {
  Object.assign(appTestTimes,{answer:200,probe:900});
  assert.equal(await prepareApp(target,'alltrails',null),null);
  await prepareApp(target,'meta-ads',back('meta-ads')); fake.settings.appTokens.add(`${target.profile}:meta-ads`);
  const held=new Promise(resolve=>{ release=()=>resolve(undefined); });
  // When the Engine was asked for the next App. The first App's test is not looked for: on a machine that stands still, its
  // caller can give up before the Engine has read it (#4861).
  const asked=/** @type {number[]} */([]);
  fake.settings.managedDelay=(method,path)=>{
   const key=/^\/api\/mcp\/servers\/([^/]+)\/test\?/.exec(path)?.[1];
   if(method!=='POST'||!key) return null;
   if(key==='alltrails') asked.push(Date.now());
   return key==='meta-ads'?held:null;
  };
  const first=testServer(target,'meta-ads');
  const second=testServer(target,'alltrails');
  assert.equal((await first).state,'unreachable','its caller is answered when its own bound runs out');
  const failed=Date.now();
  assert.deepEqual(asked,[],'the next test is not asked yet when the caller is answered');
  // Only the first test is there to run out of time: the next one, not sent yet, has the whole of its own bound.
  appTestTimes.answer=times.answer;
  assert.equal((await second).state,'connected');
  assert.equal(asked.length,1);
  // Fails for a caller answered only once the turn is over too: the next test is then asked right after the answer.
  assert.ok(asked[0]-failed>=appTestTimes.probe-20,`the next test waited the probe bound from the caller's answer (${asked[0]-failed} ms)`);
 } finally { Object.assign(appTestTimes,times); release(); await fake.close(); }
});

// Measured on the pinned Engine: one App out of reach that five Agents have held every other App at "Checking…" for 250 s.
test('an App whose server hangs is asked for one Agent: the list’s other tests of it get no answer at once, and other Apps wait for one bound, not one for each Agent', async () => {
 const {fake,target}=await companyEngine();
 const times={...appTestTimes};
 /** @type {()=>void} */ let release=()=>{};
 try {
  // A test reads its bound as it is sent, so only the hung App's is sent under a short one, and the turn it keeps is long
  // enough to be asked in: a machine that stands still for a second and a half fails nothing here (#4880).
  appTestTimes.probe=3000;
  const agents=['agent-one','agent-two'].map(profile=>({...target,profile}));
  for(const agent of agents) await provideProfile({...target,profile:'default'},{name:agent.profile,soul:'',config:profileConfig(agent.profile)});
  for(const at of [target,...agents]) assert.equal(await prepareApp(at,'alltrails',null),null);
  assert.equal(await prepareApp(target,'deepwiki',null),null);
  const held=new Promise(resolve=>{ release=()=>resolve(undefined); });
  /** @type {string[]} */ const tests=[];
  // At most once, not exactly: on a machine that stands still, its caller can give up before the Engine has read it (#4861).
  const hungAskedAtMostOnce=()=>tests.filter(key=>key==='alltrails').length<=1;
  /** @type {()=>void} */ let reached=()=>{};
  const workingReached=new Promise(resolve=>{ reached=()=>resolve(undefined); });
  fake.settings.managedDelay=(method,path)=>{
   const key=/^\/api\/mcp\/servers\/([^/]+)\/test\?/.exec(path)?.[1];
   if(method!=='POST'||!key) return null;
   tests.push(key); reached(); return key==='alltrails'?held:null;
  };
  const working=testApp(target,'deepwiki');
  await workingReached;
  appTestTimes.answer=200;
  const hung=await Promise.all([target,...agents].map(at=>testApp(at,'alltrails')));
  assert.deepEqual(hung.map(one=>one.state),['unchecked','unchecked','unchecked']);
  appTestTimes.answer=times.answer;
  assert.equal((await working).state,'connected');
  assert.ok(hungAskedAtMostOnce(),`the Engine is asked for one Agent (${tests})`);
  assert.equal((await testApp(agents[0],'alltrails')).state,'unchecked','one asked while its turn is kept is answered too');
  assert.equal((await testApp(target,'deepwiki')).state,'connected','another App waits for that one bound');
  assert.ok(hungAskedAtMostOnce(),`and for no other since (${tests})`);
  assert.equal(tests.filter(key=>key==='deepwiki').length,2);
  release(); fake.settings.managedDelay=null;
  assert.equal((await testApp(agents[1],'alltrails')).state,'connected','and once its turn is over the App is asked again');
 } finally { Object.assign(appTestTimes,times); release(); await fake.close(); }
});
