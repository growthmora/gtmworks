import { forgetOlderPlugins } from '../lib/engine/older-plugin.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { withDriver, engineServing as servingEngine } from './engine-records.mjs';
import { provideProfile } from '../lib/engine/agents.mjs';
import { readApps, testApp, startAppSignIn, pollAppSignIn, cancelAppSignIn, finishAppSignIn, disconnectApp, prepareServer } from '../lib/engine/apps.mjs';
import { readUsage } from '../lib/engine/sessions.mjs';
import { profileConfig, companyProfile } from '../lib/agent-toolsets.mjs';
import { changeCompanyApp, readCompanyApps, finishCompanyAppSignIn, noteToolSignIns, callbackOf, readAgentSession, readAgentTools, readCompanyUsage, readAgentUsage, testAgentTool, testCompanyApp } from '../lib/company-apps.mjs';
import { changeCompanyServer, serverOf } from '../lib/company-servers.mjs';
import { loopbackBack } from '../lib/app-loopback.mjs';
import { mergedState } from '../lib/app-catalogue.mjs';
import { sandboxSecretOf } from '../lib/sandbox-command.mjs';
import { repository } from '../lib/repository.mjs';
import { forgetKept, measuredRead } from '../lib/settings-part-kept.mjs';
// The driver calls a test answers its own way, by their names before #782, as the Engine handle names them.
const DRIVER={'read':'apps.read','testApp':'apps.test','session':'sessions.read','usage':'sessions.usage','prepare':'apps.prepare','prepareServer':'apps.prepareServer','prepareCommand':'apps.prepareCommandServer','test':'apps.testServer','start':'apps.startSignIn','poll':'apps.pollSignIn','cancel':'apps.cancelSignIn','finish':'apps.finishSignIn','disconnect':'apps.disconnect','turnOff':'apps.turnOff'};

// The install's plugin arrives with every Engine (#1056): an app write asks it to reload the profile (#2253), and its
// route answers on each profile. A test of an older Engine turns it off on its own fake.
const engineServing=async(company,options={})=>{
 const fake=await servingEngine(company,options);
 return fake;
};

// The service behind /api/company-apps and the vendor's way back (#30): only the Owner changes an app, checked for
// every step, and only for an Agent whose profile is its own; a Member reads each Agent's state; the browser gets the
// vendor's page and states, never the Engine's flow or a profile; the way back is handed on only for the person's own
// open sign-in, in its Agent's profile, and each connect and disconnect is logged once with its Agent.
const company='10000000-0000-0000-0000-000000000002';
const b64=value=>Buffer.from(value,'utf8').toString('base64');
const entryKey=(profile,server,key)=>Object.keys(profile.env??{}).find(name=>sandboxSecretOf(server,name)&&name.endsWith(`__${key}`));
const [owner,member]=['20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000005'];
const [lead,writer,analyst,helper]=['3a000000-0000-0000-0000-000000000011','3a000000-0000-0000-0000-000000000021','3a000000-0000-0000-0000-000000000031','3a000000-0000-0000-0000-000000000041'];
const agentProfile=id=>`ag-${id.replaceAll('-','')}`;
// company_app_agents as the database answers the Owner: Lead keeps the Company's profile; Writer and Analyst moved to
// their own; Helper has not moved yet and shares Lead's.
const leadRow={agent:lead,name:'Lead',connection:'f0000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:true,own:true};
const writerRow={agent:writer,name:'Writer',connection:'f0000000-0000-0000-0000-000000000021',profile:agentProfile(writer),main:false,own:true};
const analystRow={agent:analyst,name:'Analyst',connection:'f0000000-0000-0000-0000-000000000031',profile:agentProfile(analyst),main:false,own:true};
const helperRow={agent:helper,name:'Helper',connection:'f0000000-0000-0000-0000-000000000011',profile:companyProfile(company),main:false,own:false};

// The person's own session as the database answers it: is_company_owner, company_engine_target, the three app
// functions, and the sign-ins row-level security shows an Owner. The service role only reads the Connection's key.
function sessions(fake,{person,isOwner,canManage=isOwner,signIns,agents=[leadRow]}) {
 const asked=[]; const logged=[]; const calls=[]; const loggedAt=new WeakMap();
 // The rows `record_app_connected_missing` wrote (#3042, #3111): the only ones a correction may follow (#3180).
 const repaired=new WeakSet();
 // #3042: `logFails` Activity log writes fail before one is written again.
 const control={logFails:0};
 const db={rpc:async(name,args)=>{
   asked.push(name); calls.push([name,args]);
   if(name==='can_manage_company') return {data:canManage,error:null};
   if(name==='is_company_owner') return {data:isOwner,error:null};
   if(name==='company_engine_target') return {data:[{profile:companyProfile(args.c)}],error:null};
   if(name==='company_app_agents') return {data:agents,error:null};
   if(!isOwner) return {data:null,error:{code:'42501'}};
   if(name==='start_app_sign_in') {
    // #2193: with the observed sign-in passed, the database replaces only the newest open row the read saw (or none);
    // anything else was started after the read, and the answer may not take it over.
    const open=signIns.filter(row=>row.started_by===person&&row.app===args.app_key&&!row.finished_at)
     .sort((a,b)=>Date.parse(b.started_at)-Date.parse(a.started_at));
    if('observed_flow' in args&&open[0]&&(open[0].flow_id!==args.observed_flow||open[0].started_at!==args.observed_at)) return {data:false,error:null};
    signIns.splice(0,signIns.length,...signIns.filter(row=>row.started_by!==person||row.app!==args.app_key||row.finished_at));
    signIns.push({company_id:args.c,agent_id:args.agent,app:args.app_key,flow_id:args.flow,started_by:person,finished_at:null,started_at:new Date(Date.now()+signIns.length*1000).toISOString(),companies:{slug:'rs-consultations'}});
    return {data:true,error:null};
   }
   if(name==='finish_app_sign_in') { const open=signIns.find(row=>row.app===args.app_key&&row.flow_id===args.flow&&row.started_by===person&&!row.finished_at); if(open) { open.finished_at='now'; logged.push(['app_connected',open.app,open.agent_id]); } return {data:open?[{company_id:open.company_id,slug:'rs-consultations'}]:[],error:null}; }
   // As the database writes it: an empty key list is no keys (nullif, #2908).
   if(name==='record_app_disconnected'&&control.logFails>0) { control.logFails-=1; return {data:null,error:{message:'the log did not answer'}}; }
   if(name==='record_app_disconnected') { const row=['app_disconnected',args.app_key,args.agent,...(args.env_names?.length?[args.env_names]:[])]; loggedAt.set(row,Date.now()); logged.push(row); return {data:null,error:null}; }
   if(name==='record_app_keys_replaced') { logged.push(['app_keys_replaced',args.app_key,args.agent,args.env_names]); return {data:null,error:null}; }
   if((name==='record_app_connected'||name==='record_app_connected_missing'||name==='record_app_disconnected_missing')&&control.logFails>0) { control.logFails-=1; return {data:null,error:{message:'the log did not answer'}}; }
   if(name==='record_app_connected') { logged.push(['app_connected',args.app_key,args.agent,...(args.env_names?.length?[args.env_names]:[])]); return {data:null,error:null}; }
   // As the database decides it (#3042): the line is written only when the latest app line for that Agent and App is none
   // or a turn-off.
   if(name==='record_app_connected_missing') {
    const latest=logged.filter(row=>(row[0]==='app_connected'||row[0]==='app_disconnected')&&row[1]===args.app_key&&row[2]===args.agent).at(-1);
    if(latest?.[0]==='app_connected') return {data:false,error:null};
    // #3111: a turn-off logged since the step began writes no line.
    if(latest&&typeof args.began==='string'&&(loggedAt.get(latest)??0)>=Date.parse(args.began)-5000) return {data:null,error:null};
    const row=['app_connected',args.app_key,args.agent,...(args.env_names?.length?[args.env_names]:[])];
    logged.push(row); repaired.add(row); return {data:true,error:null};
   }
   // As the database decides it (#3180): a correction only while the latest line is the repaired On this step wrote.
   if(name==='record_app_disconnected_missing') {
    const latest=logged.filter(row=>(row[0]==='app_connected'||row[0]==='app_disconnected')&&row[1]===args.app_key&&row[2]===args.agent).at(-1);
    if(latest?.[0]!=='app_connected'||!repaired.has(latest)) return {data:false,error:null};
    const row=['app_disconnected',args.app_key,args.agent,...(args.env_names?.length?[args.env_names]:[])];
    loggedAt.set(row,Date.now()); logged.push(row); return {data:true,error:null};
   }
   return {data:null,error:{message:'unexpected'}};
  },
  from:table=>{
   assert.equal(table,'company_app_sign_ins');
   const filters=[];
   const chain={select:()=>chain,eq:(column,value)=>{filters.push([column,value]);return chain;},is:(column,value)=>{filters.push([column,value]);return chain;},order:()=>chain,limit:()=>chain,
    maybeSingle:async()=>({data:isOwner?signIns.filter(row=>filters.every(([column,value])=>row[column]===value)).sort((a,b)=>Date.parse(b.started_at)-Date.parse(a.started_at))[0]??null:null,error:null})};
   return chain;
  }};
 // The install's Hermes is the fake (#342): the code reaches it as it reaches the bundled one.
 process.env.BUNDLED_HERMES_URL=fake.address; process.env.HERMES_API_KEY='test-only-key';
 const service={};
 return {db,service,asked,logged,calls,control};
}
// The fake's management listener is not on port 9119 of the run address, so the driver is pointed at it.
function driverAt(fake) {
 const at=target=>({...target,managementAddress:fake.managementAddress});
 return {read:(target,options)=>readApps(at(target),options),testApp:(target,key)=>testApp(at(target),key),start:(target,key,back)=>startAppSignIn(at(target),key,back),poll:(target,flow)=>pollAppSignIn(at(target),flow),
  cancel:(target,flow)=>cancelAppSignIn(at(target),flow),finish:(target,signIn)=>finishAppSignIn(at(target),signIn),disconnect:(target,key)=>disconnectApp(at(target),key)};
}
// A profile in the fake Engine, and an app as gtmworks leaves it there after a sign-in: on, with its way back, and no
// tool filter (ADR 0020).
const makeProfile=(fake,name)=>fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
const installed=key=>({url:`https://mcp.${key}.example/mcp`,auth:'oauth',enabled:true,oauth:{redirect_uri:`http://localhost:3000/api/apps/callback/${key}`}});
const serversOf=(fake,name)=>fake.settings.profiles.get(name).config.mcp_servers||{};
const profileOf=path=>new URL(path,'http://management').searchParams.get('profile');

test('only an Owner connects, follows or disconnects an app; a Member reads the states', async () => {
 const fake=await engineServing(company);
 try {
  const install={address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'};
  await provideProfile(install,{name:companyProfile(company),soul:'',config:profileConfig(companyProfile(company))});
  const driver=driverAt(fake);
  const signIns=[];
  const someone=sessions(fake,{person:member,isOwner:false,signIns});
  for(const action of ['connect','poll','cancel','disconnect']) {
   assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyApp(someone.db,{company,agent:lead,person:member,app:'klaviyo',action})),{status:403,body:{error:'appsNotAllowed'}});
  }
  assert.equal(fake.settings.appFlows.size,0,'a member never reaches the Engine');
  assert.equal((await withDriver(DRIVER,driver,()=>readCompanyApps(someone.db,{company})))?.find(app=>app.key==='klaviyo')?.state,'off');

  const omar=sessions(fake,{person:owner,isOwner:true,signIns});
  const change=(action,app='klaviyo')=>withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,agent:lead,person:owner,app,action}));
  // A key no profile holds is an App removed meanwhile (#2614): said so, never as a wrong request.
  assert.deepEqual(await change('connect','nope'),{status:409,body:{error:'appsGone'}},'a key no profile holds');
  const started=await change('connect');
  assert.equal(started.status,200);
  assert.deepEqual(Object.keys(started.body),['url']);
  const url=new URL(String(started.body.url));
  assert.equal(url.searchParams.get('redirect_uri'),'http://localhost:3000/api/apps/callback/klaviyo');
  assert.deepEqual(await change('poll'),{status:200,body:{status:'waiting'}});
  const again=await change('connect');
  assert.equal(again.status,200);
  assert.equal([...fake.settings.appFlows.values()].filter(flow=>flow.status==='authorization_required').length,1,'a sign-in left open gives way to the new one');
  const vendorState=new URL(String(again.body.url)).searchParams.get('state');

  assert.deepEqual(await withDriver(DRIVER,driver,()=>finishCompanyAppSignIn(someone.db,{person:member,app:'klaviyo',answer:{code:'c',state:vendorState}})),{slug:null,outcome:'failed'});
  assert.equal(fake.settings.appCallbacks.length,0,'nothing reaches the Engine without the person\'s own sign-in');
  assert.deepEqual(await withDriver(DRIVER,driver,()=>finishCompanyAppSignIn(omar.db,{person:owner,app:'klaviyo',answer:{code:'c',state:vendorState}})),{slug:'rs-consultations',outcome:'connected'});
  assert.deepEqual(await change('poll'),{status:200,body:{status:'connected',agents:[lead]}});
  assert.deepEqual(await withDriver(DRIVER,driver,()=>finishCompanyAppSignIn(omar.db,{person:owner,app:'klaviyo',answer:{code:'c',state:vendorState}})),{slug:null,outcome:'failed'},'a finished sign-in\'s answer is never applied to another one');
  assert.equal(fake.settings.appCallbacks.length,1,'the second way back reaches the Engine for no sign-in');
  assert.equal(omar.logged.length,1,'the browser\'s next ask writes no second line');
  assert.equal((await withDriver(DRIVER,driver,()=>readCompanyApps(omar.db,{company})))?.find(app=>app.key==='klaviyo')?.state,'connected');

  assert.deepEqual(await change('disconnect'),{status:200,body:{status:'off'}});
  assert.deepEqual(omar.asked.filter(name=>name==='record_app_disconnected'),['record_app_disconnected']);
  assert.deepEqual(omar.logged,[['app_connected','klaviyo',lead],['app_disconnected','klaviyo',lead]]);
  assert.equal((await withDriver(DRIVER,driver,()=>readCompanyApps(omar.db,{company})))?.find(app=>app.key==='klaviyo')?.state,'off');
  assert.doesNotMatch(JSON.stringify([started,again]),/flow|hermes|opt\//i);
 } finally { await fake.close(); }
});

test('each Agent\'s state is read from its own profile: connected, waiting for a sign-in or off, and an app on before the move is the main Agent\'s', async () => {
 const fake=await engineServing(company);
 try {
  const driver=driverAt(fake);
  for(const name of [companyProfile(company),agentProfile(writer),agentProfile(analyst)]) makeProfile(fake,name);
  // Klaviyo was connected in the Company's profile before any Agent moved; nobody signed in for Writer yet, so it waits
  // for its sign-in (#1362).
  fake.settings.profiles.get(companyProfile(company)).config.mcp_servers={klaviyo:installed('klaviyo')};
  fake.settings.appTokens.add(`${companyProfile(company)}:klaviyo`);
  fake.settings.profiles.get(agentProfile(writer)).config.mcp_servers={klaviyo:installed('klaviyo')};
  const missing={agent:'3a000000-0000-0000-0000-000000000051',name:'Designer',connection:'f0000000-0000-0000-0000-000000000051',profile:'ag-3a000000000000000000000000000051',main:false,own:true};
  const someone=sessions(fake,{person:member,isOwner:false,signIns:[],agents:[leadRow,writerRow,analystRow,helperRow,missing]});
  const read=fake.settings.managementRequests.length;
  const apps=await withDriver(DRIVER,driver,()=>readCompanyApps(someone.db,{company}));
  const klaviyo=apps?.find(app=>app.key==='klaviyo');
  assert.deepEqual(klaviyo?.agents.map(agent=>[agent.name,agent.state]),[['Lead','connected'],['Writer','waiting'],['Analyst','off'],['Helper','connected'],['Designer',null]]);
  assert.equal(klaviyo?.state,'connected');
  assert.deepEqual(klaviyo?.agents[0],{id:lead,name:'Lead',connection:leadRow.connection,main:true,own:true,state:'connected'},'nothing but the Agent and its state, never its profile');
  assert.deepEqual(apps?.find(app=>app.key==='canva')?.agents.map(agent=>agent.state),['off','off','off','off',null]);
  assert.equal(apps?.find(app=>app.key==='canva')?.state,'off');
  assert.doesNotMatch(JSON.stringify(apps),/profile|co-|ag-|hermes|opt\//i);
  // #2478: the catalogue is the same list for every profile, so it is the Company's own profile's; which of its servers
  // each Agent has, and has on, is that Agent's own profile's saved settings, each read once, the shared one too.
  const catalogueReads=fake.settings.managementRequests.slice(read).filter(request=>request.path?.startsWith('/api/mcp/catalog'));
  assert.ok(catalogueReads.length>0&&catalogueReads.every(request=>profileOf(request.path)===companyProfile(company)),'the catalogue read is the Company\'s own profile\'s');
  const settingsReads=fake.settings.managementRequests.slice(read).filter(request=>request.path?.startsWith('/api/config?')&&request.path.includes('include_defaults=false'));
  assert.deepEqual(settingsReads.map(request=>profileOf(request.path)).sort(),[companyProfile(company),agentProfile(analyst),agentProfile(writer),missing.profile].sort(),'each profile\'s own settings are read once, the shared one too');
 } finally { await fake.close(); }
});

// #898: Settings, Apps lists at once; each app that is on reads checking for its Agents until its own test answers.
test('the list is read without a test, each app on reads checking, and its own test gives its state and each Agent\'s', async () => {
 const fake=await engineServing(company);
 try {
  const driver=driverAt(fake);
  for(const name of [companyProfile(company),agentProfile(writer),agentProfile(analyst)]) makeProfile(fake,name);
  fake.settings.profiles.get(companyProfile(company)).config.mcp_servers={klaviyo:installed('klaviyo')};
  fake.settings.appTokens.add(`${companyProfile(company)}:klaviyo`);
  fake.settings.profiles.get(agentProfile(writer)).config.mcp_servers={klaviyo:installed('klaviyo')};
  const someone=sessions(fake,{person:member,isOwner:false,signIns:[],agents:[leadRow,writerRow,analystRow,helperRow]});
  const listed=await withDriver(DRIVER,driver,()=>readCompanyApps(someone.db,{company,test:false}));
  const klaviyo=listed?.find(app=>app.key==='klaviyo');
  assert.deepEqual(klaviyo?.agents.map(agent=>[agent.name,agent.state]),[['Lead','checking'],['Writer','checking'],['Analyst','off'],['Helper','checking']]);
  assert.equal(klaviyo?.state,'checking');
  assert.equal(listed?.find(app=>app.key==='canva')?.state,'off');
  const tested=await withDriver(DRIVER,driver,()=>testCompanyApp(someone.db,{company,app:'klaviyo'}));
  assert.deepEqual(tested,{state:'connected',agents:[{id:lead,state:'connected'},{id:writer,state:'waiting'},{id:analyst,state:'off'},{id:helper,state:'connected'}]});
  // A refused server carries the Engine's own short reason beside each Agent it refused (#947, #1025).
  // A test's verdict is kept for the Company for a while (#2612); the server's answer below changes behind gtmworks's back.
  forgetKept();
  fake.settings.appErrors.klaviyo='Invalid key';
  // Writer never signed in, so its App waits for that whatever a test of it would say (#4621).
  assert.deepEqual(await withDriver(DRIVER,driver,()=>testCompanyApp(someone.db,{company,app:'klaviyo'})),{state:'attention',agents:[
   {id:lead,state:'attention',reason:'Invalid key'},{id:writer,state:'waiting'},{id:analyst,state:'off'},{id:helper,state:'attention',reason:'Invalid key'}]});
  fake.settings.appErrors={};
  assert.equal(await withDriver(DRIVER,driver,()=>testCompanyApp(someone.db,{company,app:'not a key'})),null);
  // A test no Agent's own profile answered is no answer: the app reads checking and is tested again, never off.
  const silent={...driver,read:async()=>({state:'unreachable',apps:null})};
  assert.equal(await withDriver(DRIVER,silent,()=>testCompanyApp(someone.db,{company,app:'klaviyo'})),null);
 } finally { await fake.close(); }
});

// #782: a Conversation's session is read on its Agent's profile as the Engine handle gives it to the reader. An Agent
// hidden from them (company_app_agents does not list it) is not seen, from the handle, and the Engine is not asked.
test('an Agent\'s session is read from its own profile as the reader sees it, and one hidden from them is not seen and never asked', async () => {
 const fake=await engineServing(company);
 try {
  const at=Date.now()/1000;
  fake.settings.sessions.set('s-writer',{profile:agentProfile(writer),messages:[{role:'user',content:'Plan the week',timestamp:at-5},{role:'assistant',content:'Done.',timestamp:at}]});
  fake.settings.sessions.set('s-analyst',{profile:agentProfile(analyst),messages:[{role:'user',content:'Numbers',timestamp:at}]});
  const sees=sessions(fake,{person:member,isOwner:false,signIns:[],agents:[leadRow,writerRow]});
  const read=await readAgentSession(sees.db,{company,agent:writer,session:'s-writer'});
  assert.ok(read&&read!=='notSeen'&&read.turns.length===1,'the reader who sees Writer reads its session');
  const asked=fake.settings.managementRequests.length;
  assert.equal(await readAgentSession(sees.db,{company,agent:analyst,session:'s-analyst'}),'notSeen','Analyst is hidden from this reader');
  assert.equal(fake.settings.managementRequests.length,asked,'nothing is asked of the Engine for a hidden Agent');
  const ownerSees=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow,analystRow]});
  const own=await readAgentSession(ownerSees.db,{company,agent:analyst,session:'s-analyst'});
  assert.ok(own&&own!=='notSeen'&&own.turns.length===1,'the Owner, who sees every Agent, reads it');
  assert.equal(await readAgentSession(ownerSees.db,{company,agent:writer,session:'s-analyst'}),null,'a session of another profile is not read on this one');
 } finally { await fake.close(); }
});

// #3996: an Agent's page reads its own usage through the handle as the reader sees it: the Agent must be one they see,
// any Role that sees it may read it, a hidden Agent reads missing and the Engine is not asked, and only 7, 30 or 90 days
// are a period.
test('an Agent\'s own usage is read for a reader who sees it, and a hidden Agent reads missing with nothing asked', async () => {
 const fake=await engineServing(company);
 try {
  const now=Date.now()/1000; const day=new Date((now-60)*1000).toISOString().slice(0,10);
  fake.settings.sessions.set('u-writer',{profile:agentProfile(writer),messages:[],input_tokens:5000,output_tokens:60,model:'openai/gpt-5.5',started_at:now-60});
  fake.settings.sessions.set('u-analyst',{profile:agentProfile(analyst),messages:[],input_tokens:1200,output_tokens:34,model:'anthropic/claude-opus-4.6',started_at:now-60});
  const driver={usage:(target,days)=>readUsage({...target,managementAddress:target.profile===agentProfile(analyst)?'http://8.8.8.8:2':fake.managementAddress},days)};
  const sees=sessions(fake,{person:member,isOwner:false,signIns:[],agents:[leadRow,writerRow]});
  const read=await withDriver(DRIVER,driver,()=>readAgentUsage(sees.db,{company,agent:writer,days:30}));
  assert.equal(read.state,'found');
  assert.deepEqual({input:read.usage.input,output:read.usage.output,sessions:read.usage.sessions,apiCalls:read.usage.apiCalls,cost:read.usage.cost,actual:read.usage.actual,byKind:read.usage.byKind,skills:read.usage.skills,tools:read.usage.tools},
   {input:5000,output:60,sessions:1,apiCalls:0,cost:3.14,actual:0,byKind:{conversations:5060,teamChat:0,tasks:0,routines:0,other:0},skills:[],tools:[]});
  assert.deepEqual(read.usage.daily,[{day,sessions:1,cost:3.14,input:5000,output:60,apiCalls:0}]);
  const asked=fake.settings.managementRequests.length;
  assert.deepEqual(await withDriver(DRIVER,driver,()=>readAgentUsage(sees.db,{company,agent:analyst,days:30})),{state:'missing',usage:null},'Analyst is hidden from this reader');
  assert.equal(fake.settings.managementRequests.length,asked,'nothing is asked of the Engine for a hidden Agent');
  assert.deepEqual(await withDriver(DRIVER,driver,()=>readAgentUsage(sees.db,{company,agent:writer,days:10})),{state:'invalid',usage:null});
  assert.equal(fake.settings.managementRequests.length,asked,'no Engine call for a period other than 7, 30 or 90 days');
  const ownerSees=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow,analystRow]});
  assert.equal((await withDriver(DRIVER,driver,()=>readAgentUsage(ownerSees.db,{company,agent:analyst,days:90}))).state,'unreachable','a profile the Engine does not answer is unknown, never zero');
 } finally { await fake.close(); }
});

// #204, #1058: an Agent's details list its own profile's apps (connected, waiting for a sign-in, needing attention, or
// turned off for it). The Apps it was once asked for are not listed from a copy of the request: the Engine's profile
// is the only record. Another Agent's profile, an app not on gtmworks's list, and an Engine that cannot be read give none of them.
test('an Agent\'s connected tools are its own profile\'s apps with their states', async () => {
 const fake=await engineServing(company);
 try {
  const driver=driverAt(fake);
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  fake.settings.profiles.get(companyProfile(company)).config.mcp_servers={amplitude:installed('amplitude')};
  fake.settings.appTokens.add(`${companyProfile(company)}:amplitude`);
  fake.settings.profiles.get(agentProfile(writer)).config.mcp_servers={canva:installed('canva'),klaviyo:installed('klaviyo'),notion:{...installed('notion'),enabled:false}};
  fake.settings.appTokens.add(`${agentProfile(writer)}:canva`);
  const someone=sessions(fake,{person:member,isOwner:false,signIns:[],agents:[leadRow,writerRow]});
  const db=someone.db;
  const tools=agent=>withDriver(DRIVER,driver,()=>readAgentTools(db,{company,agent}));
  assert.deepEqual(await tools(writer),[
   {key:'canva',name:'Canva',mark:'C',state:'connected'},
   {key:'klaviyo',name:'Klaviyo',mark:'K',state:'waiting'},
   {key:'notion',name:'Notion',mark:'N',state:'turnedOff'},
  ]);
  assert.deepEqual(await tools(lead),[{key:'amplitude',name:'Amplitude',mark:'A',state:'connected'}],'two Agents of one Company, two lists');
  assert.equal(await tools(analyst),null,'an Agent not listed for the person');
  const causes=[];
  assert.equal(await withDriver(DRIVER,{read:async()=>({state:'unreachable',apps:null})},()=>readAgentTools(db,{company,agent:writer,cause:cause=>causes.push(cause)})),null);
  assert.deepEqual(causes,['unreachable'],'a failed read names its cause (#770)');
  // #770: listed without the tests, an app that is on reads checking, and its own test answers its state.
  assert.deepEqual((await withDriver(DRIVER,driver,()=>readAgentTools(db,{company,agent:writer,test:false}))).map(tool=>tool.state),['checking','checking','turnedOff']);
  assert.deepEqual(await withDriver(DRIVER,driver,()=>testAgentTool(db,{company,agent:writer,app:'canva'})),{state:'connected'});
  assert.deepEqual(await withDriver(DRIVER,driver,()=>testAgentTool(db,{company,agent:writer,app:'klaviyo'})),{state:'waiting'},'never signed in to: no Engine words (#1362)');
  assert.equal(await withDriver(DRIVER,driver,()=>testAgentTool(db,{company,agent:analyst,app:'canva'})),null,'an Agent not listed for the person');
 } finally { await fake.close(); }
});

test('the card\'s state is connected when any Agent of its own is, else attention when any is, else off', () => {
 const of=(...states)=>states.map(([own,state])=>({own,state}));
 assert.equal(mergedState(of([true,'off'],[true,'attention'],[true,'connected'])),'connected');
 assert.equal(mergedState(of([true,'off'],[true,'attention'],[true,null])),'attention');
 assert.equal(mergedState(of([true,'off'],[true,null],[false,'connected'])),'off','an Agent on the main profile adds nothing of its own');
 assert.equal(mergedState([]),'off');
 assert.equal(mergedState(of([true,'attention'],[true,'checking'])),'checking','an Agent still being tested may yet be connected (#898)');
 assert.equal(mergedState(of([true,'attention'],[true,'unchecked'])),'attention','a refusal is a real problem beside a test that never ran (#1025)');
 assert.equal(mergedState(of([true,'off'],[true,'unchecked'])),'unchecked','one Agent the Engine did not test is not off (#1025)');
 assert.equal(mergedState(of([true,'checking'],[true,'unchecked'])),'checking','a test still running may yet connect (#898)');
});

test('an app turned on for one Agent is in that Agent\'s profile and no other, and off removes it from there', async () => {
 const fake=await engineServing(company);
 try {
  const driver=driverAt(fake);
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const signIns=[];
  const omar=sessions(fake,{person:owner,isOwner:true,signIns,agents:[leadRow,writerRow,helperRow]});
  const change=(action,agent)=>withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,agent,person:owner,app:'klaviyo',action}));
  const mark=fake.settings.managementRequests.length;
  const started=await change('connect',writer);
  assert.equal(started.status,200);
  const vendorState=new URL(String(started.body.url)).searchParams.get('state');
  assert.deepEqual(await withDriver(DRIVER,driver,()=>finishCompanyAppSignIn(omar.db,{person:owner,app:'klaviyo',answer:{code:'c',state:vendorState}})),{slug:'rs-consultations',outcome:'connected'});
  assert.deepEqual(await change('poll',writer),{status:200,body:{status:'connected',agents:[writer]}});
  const scoped=fake.settings.managementRequests.slice(mark).filter(request=>/^\/api\/(config|mcp\/(catalog|servers))/.test(request.path||''));
  assert.ok(scoped.length>=4,'the catalogue, the config and the sign-in were asked');
  assert.deepEqual([...new Set(scoped.map(request=>profileOf(request.path)))],[agentProfile(writer)],'every request names Writer\'s profile');
  assert.equal('tools' in serversOf(fake,agentProfile(writer)).klaviyo,false,'connecting writes no tool filter');
  assert.equal(serversOf(fake,companyProfile(company)).klaviyo,undefined,'Lead\'s profile has none of it');
  assert.ok(fake.settings.appTokens.has(`${agentProfile(writer)}:klaviyo`));
  assert.deepEqual((await withDriver(DRIVER,driver,()=>readCompanyApps(omar.db,{company})))?.find(app=>app.key==='klaviyo')?.agents.map(agent=>[agent.name,agent.state]),
   [['Lead','off'],['Writer','connected'],['Helper','off']]);

  const off=fake.settings.managementRequests.length;
  assert.deepEqual(await change('disconnect',writer),{status:200,body:{status:'off'}});
  assert.deepEqual(fake.settings.managementRequests.slice(off).map(request=>[request.method,profileOf(request.path)]),[['GET',agentProfile(writer)],['GET',agentProfile(writer)],['POST',null],['DELETE',agentProfile(writer)],['POST',agentProfile(writer)]],'the entry and the profile\'s env are read, its sign-in is taken (#4449), the server is removed before its keys, then its profile reloaded');
  assert.equal(serversOf(fake,agentProfile(writer)).klaviyo,undefined,'Writer\'s next Run is offered none of its tools');
  assert.deepEqual(omar.logged,[['app_connected','klaviyo',writer],['app_disconnected','klaviyo',writer]]);

  // Disconnect with no Agent: off for every Agent that has it, each logged with its Agent.
  fake.settings.profiles.get(companyProfile(company)).config.mcp_servers={klaviyo:installed('klaviyo')};
  fake.settings.profiles.get(agentProfile(writer)).config.mcp_servers={klaviyo:installed('klaviyo'),notion:installed('notion')};
  assert.deepEqual(await change('disconnect',undefined),{status:200,body:{status:'off'}});
  assert.deepEqual([serversOf(fake,companyProfile(company)),Object.keys(serversOf(fake,agentProfile(writer)))],[{},['notion']]);
  assert.deepEqual(omar.logged.slice(2),[['app_disconnected','klaviyo',lead],['app_disconnected','klaviyo',writer]]);
 } finally { await fake.close(); }
});

test('only an Agent whose profile is its own is changed: one on the main profile or not listed is refused before the Engine is asked', async () => {
 const fake=await engineServing(company);
 try {
  const driver=driverAt(fake);
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,helperRow]});
  const someone=sessions(fake,{person:member,isOwner:false,signIns:[],agents:[leadRow]});
  const mark=fake.settings.managementRequests.length;
  for(const action of ['connect','poll','cancel','disconnect']) {
   assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,agent:helper,person:owner,app:'klaviyo',action})),{status:409,body:{error:'appsAgentNotOwn'}},`${action}: Helper shares Lead's profile`);
   assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,agent:writer,person:owner,app:'klaviyo',action})),{status:409,body:{error:'appsAgentNotOwn'}},`${action}: an Agent not listed`);
   assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyApp(someone.db,{company,agent:lead,person:member,app:'klaviyo',action})),{status:403,body:{error:'appsNotAllowed'}},`${action}: a Member`);
  }
  for(const agent of ['not-an-id',42,null]) assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,agent,person:owner,app:'klaviyo',action:'connect'})),{status:400,body:{error:'appsInvalid'}});
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,person:owner,app:'klaviyo',action:'connect'})),{status:400,body:{error:'appsInvalid'}},'a connect names its Agent');
  assert.equal(fake.settings.managementRequests.length,mark,'the Engine was never asked');
  assert.deepEqual([omar.logged,someone.asked.filter(name=>name!=='is_company_owner')],[[],[]]);
 } finally { await fake.close(); }
});

// #347: the usage screen's numbers are each Agent's Hermes profile's own, read for an Owner or a Manager (#32, the
// database checks can_manage_company); a profile two Agents still share is one row with both names, so nothing is
// counted twice, a profile Hermes cannot answer for has unknown usage, never zero, and the cost and the per-model rows
// come with each profile (#3369).
test('an Owner or a Manager reads each Agent\'s token use and cost from its own profile with its per-model rows, and anyone else reads none',async()=>{
 const fake=await engineServing(company);
 try {
  const now=Date.now()/1000;
  fake.settings.sessions.set('s-lead',{profile:companyProfile(company),messages:[],input_tokens:1200,output_tokens:34,model:'anthropic/claude-opus-4.6',started_at:now-60});
  fake.settings.sessions.set('s-writer',{profile:agentProfile(writer),messages:[],input_tokens:5000,output_tokens:60,model:'openai/gpt-5.5',started_at:now-60});
  fake.settings.sessions.set('s-old',{profile:agentProfile(writer),messages:[],input_tokens:9,output_tokens:9,model:'openai/gpt-5.5',started_at:now-40*86400});
  const driver={usage:(target,days)=>readUsage({...target,managementAddress:target.profile===agentProfile(analyst)?'http://8.8.8.8:2':fake.managementAddress},days)};
  const agents=[leadRow,writerRow,analystRow,helperRow];
  const owner_=sessions(fake,{person:owner,isOwner:true,signIns:[],agents});
  const day=new Date((now-60)*1000).toISOString().slice(0,10);
  const hours=Array(24).fill(0); hours[new Date((now-60)*1000).getUTCHours()]=1;
  const expected=[
   {agents:[{id:lead,name:'Lead'},{id:helper,name:'Helper'}],input:1200,output:34,sessions:1,cost:0.77,actual:0,apiCalls:0,daily:[{day,sessions:1,cost:0.77,input:1200,output:34,apiCalls:0}],models:[{model:'anthropic/claude-opus-4.6',input:1200,output:34,sessions:1,cost:0.77}],skills:[],tools:[],byKind:{conversations:1234,teamChat:0,tasks:0,routines:0,other:0},hours,streak:null,failedRun:false},
   {agents:[{id:writer,name:'Writer'}],input:5000,output:60,sessions:1,cost:3.14,actual:0,apiCalls:0,daily:[{day,sessions:1,cost:3.14,input:5000,output:60,apiCalls:0}],models:[{model:'openai/gpt-5.5',input:5000,output:60,sessions:1,cost:3.14}],skills:[],tools:[],byKind:{conversations:5060,teamChat:0,tasks:0,routines:0,other:0},hours,streak:null,failedRun:false},
   {agents:[{id:analyst,name:'Analyst'}],input:null,output:null,sessions:null,cost:null,actual:null,apiCalls:null,daily:null,models:null,skills:null,tools:null,byKind:null,hours:null,streak:null,failedRun:null}];
  assert.deepEqual(await withDriver(DRIVER,driver,()=>readCompanyUsage(owner_.db,{company,days:30})),expected);
  // The database function is named by its own parameter: a call it cannot resolve answers no role at all (#32).
  assert.deepEqual(owner_.calls.find(([name])=>name==='can_manage_company')?.[1],{target:company});
  const manager=sessions(fake,{person:member,isOwner:false,canManage:true,signIns:[],agents});
  assert.deepEqual(await withDriver(DRIVER,driver,()=>readCompanyUsage(manager.db,{company,days:30})),expected,'a Manager reads their Company\'s usage');
  const someone=sessions(fake,{person:member,isOwner:false,signIns:[],agents});
  assert.equal(await withDriver(DRIVER,driver,()=>readCompanyUsage(someone.db,{company,days:30})),null);
  assert.ok(!someone.asked.includes('company_app_agents'),'nothing is read for someone who is neither Owner nor Manager');
 } finally { await fake.close(); }
});

// #458: an Owner adds a server by address. A Manager changes nothing; a command is refused before the Engine is asked; a
// token goes only to the Engine, never to a database call, a log row or a response; a no-sign-in server is on at once; an
// OAuth one comes back through gtmworks; and Remove takes a made server off every Agent profile it was on.
test('only an Owner adds or tests an own server, and a command beside an address or not one program is refused before any Engine call', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const someone=sessions(fake,{person:member,isOwner:false,signIns:[],agents:[leadRow]});
  const mark=fake.settings.managementRequests.length;
  for(const action of ['add','test']) assert.deepEqual(await changeCompanyServer(someone.db,{company,person:member,agent:lead,action,name:'My CRM',url:'https://crm.example/mcp',kind:'none'}),{status:403,body:{error:'appsNotAllowed'}},action);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const add=(extra={})=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'none',...extra});
  // A command comes only as the sandbox kind (#459), never beside an address, so nothing can reach the Engine's container.
  assert.deepEqual(await add({command:'node',args:['server.js']}),{status:400,body:{error:'appsServerInvalid'}});
  assert.deepEqual(await add({kind:'command',command:'node',args:['server.js']}),{status:400,body:{error:'appsServerInvalid'}},'a command server has no address');
  for(const [command,args] of [['',[]],['node server.js',[]],['node','server.js'],['node',['a\nb']],[undefined,[]]]) {
   assert.deepEqual(await add({kind:'command',url:undefined,command,args}),{status:400,body:{error:'appsServerInvalid'}},String(command));
  }
  // #2607: a catalogue name is taken, and the answer names that App so its page can be opened.
  assert.deepEqual(await add({name:'Stripe'}),{status:409,body:{error:'appsNameTaken',key:'stripe'}},'a catalogue name is never a made server');
  assert.deepEqual(await add({url:'ftp://crm.example/mcp'}),{status:400,body:{error:'appsServerInvalid'}});
  assert.deepEqual(await add({url:'https://user:pass@crm.example/mcp'}),{status:400,body:{error:'appsServerInvalid'}});
  assert.deepEqual(await add({kind:'header'}),{status:400,body:{error:'appsTokenInvalid'}});
  assert.equal(fake.settings.managementRequests.length,mark,'the Engine was never asked');
 } finally { await fake.close(); }
});

test('a command server is handed to the Engine as ssh into the work sandbox, from the Agent\'s own folder, and reads back as typed', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  const result=await changeCompanyServer(omar.db,{company,person:owner,agent:writer,action:'add',name:'Design tool',kind:'command',command:'node',args:['/work/tools/server.mjs','--quiet']});
  assert.deepEqual(result,{status:200,body:{key:'design-tool',state:'connected'}});
  const server=serversOf(fake,agentProfile(writer))['design-tool'];
  assert.equal(server.command,'ssh','the Engine starts ssh, never the Owner\'s command in its own container');
  assert.ok(server.args.includes('pn@sandbox'));
  assert.equal(server.args.at(-1),`builtin cd -- /work/${agentProfile(writer)} || exit 126; exec 'node' '/work/tools/server.mjs' '--quiet'`);
  assert.equal(serversOf(fake,companyProfile(company))['design-tool'],undefined,'only the Agent it was added for');
  assert.deepEqual(omar.logged,[['app_connected','design-tool',writer]]);
  const read=target=>readApps({...target,managementAddress:fake.managementAddress});
  const card=(await withDriver(DRIVER,{read},()=>readCompanyApps(omar.db,{company})))?.find(app=>app.key==='design-tool');
  assert.deepEqual({source:card?.source,auth:card?.auth,command:card?.command,args:card?.args,url:card?.url},{source:'custom',auth:'command',command:'node',args:['/work/tools/server.mjs','--quiet'],url:undefined});
  assert.deepEqual(card?.agents.map(agent=>[agent.name,agent.state]),[['Lead','off'],['Writer','connected']]);
  // An Agent whose own server reads no key carries an empty list; one without the server carries none (#1037).
  assert.deepEqual(card?.agents.map(agent=>agent.keys),[undefined,[]]);

  // On for Lead too: Lead's copy starts in Lead's own folder, from the command Writer's profile records.
  assert.deepEqual(await withDriver(DRIVER,{read},()=>changeCompanyApp(omar.db,{company,person:owner,agent:lead,app:'design-tool',action:'connect'})),{status:200,body:{status:'connected'}});
  assert.equal(serversOf(fake,companyProfile(company))['design-tool'].args.at(-1),`builtin cd -- /work/${companyProfile(company)} || exit 126; exec 'node' '/work/tools/server.mjs' '--quiet'`);
 } finally { await fake.close(); }
});

test('Test probes a command server without leaving it, and Add never replaces a server of that name with another command', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const ask=(action,args)=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action,name:'Design tool',kind:'command',command:'od',args});
  const tested=await ask('test',['mcp']);
  assert.equal(tested.status,200);
  assert.equal(tested.body.state,'connected');
  assert.deepEqual(serversOf(fake,companyProfile(company)),{},'the profile is unchanged');
  assert.equal((await ask('add',['mcp'])).status,200);
  // #2607: the same name with another command is another server: refused with that App named, the first one kept.
  assert.deepEqual(await ask('add',['mcp','--daemon-url','http://127.0.0.1:7456']),{status:409,body:{error:'appsNameTaken',key:'design-tool'}});
  assert.match(serversOf(fake,companyProfile(company))['design-tool'].args.at(-1),/exec 'od' 'mcp'$/);
  // The same server again is one this Agent has: nothing is written and no line says it was added again (#2609).
  assert.deepEqual(await ask('add',['mcp']),{status:200,body:{key:'design-tool',state:'had'}});
  assert.equal(omar.logged.length,1);
 } finally { await fake.close(); }
});

// #1021: a command server's keys go into the Agent profile's own secrets, its entry holds only the references, and no
// response, log row or card holds a value. Test probes with them under the probe's own names and leaves nothing behind;
// Remove deletes them from the profile.
test('a command server\'s keys are saved in the Agent\'s profile and never reach a response, a log row or the card', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const profile=fake.settings.profiles.get(companyProfile(company));
  const value='odoo-secret-value';
  const keys=[{name:'ODOO_API_KEY',value}];
  const probe=await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'test',name:'Odoo',kind:'command',command:'uvx',args:['odoo-mcp'],keys});
  assert.deepEqual(probe,{status:200,body:{key:'odoo',state:'connected',tools:['get_odoo_probe','delete_odoo_probe']}});
  assert.deepEqual(Object.keys(profile.env??{}).filter(name=>sandboxSecretOf('odoo_probe',name)),[],'a probe leaves no key');
  assert.equal(serversOf(fake,companyProfile(company)).odoo_probe,undefined);
  const added=await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'Odoo',kind:'command',command:'uvx',args:['odoo-mcp'],keys});
  assert.deepEqual(added,{status:200,body:{key:'odoo',state:'connected'}});
  assert.equal(profile.env[entryKey(profile,'odoo','ODOO_API_KEY')],b64(value));
  const server=serversOf(fake,companyProfile(company)).odoo;
  const refs=Object.entries(server.env);
  assert.equal(refs.length,1,'the entry holds only the reference');
  assert.match(refs[0][0],/^GTMW_KEY_ODOO__[a-f0-9]{8}__ODOO_API_KEY$/);
  assert.equal(refs[0][1],`\${${refs[0][0]}}`);
  assert.equal(JSON.stringify([probe,added,omar.calls,omar.logged,server]).includes(value),false,'no value in a response, a database call, a log row or the entry');
  assert.deepEqual(omar.logged,[['app_connected','odoo',lead,['ODOO_API_KEY']]],'the Activity log names the server and its keys, never a value');
  const card=(await withDriver(DRIVER,driverAt(fake),()=>readCompanyApps(omar.db,{company})))?.find(app=>app.key==='odoo');
  assert.deepEqual([card?.auth,card?.command,card?.args,card?.keys],['command','uvx',['odoo-mcp'],['ODOO_API_KEY']]);
  assert.deepEqual(card?.agents.find(one=>one.id===lead)?.keys,['ODOO_API_KEY'],'each Agent carries its own server\'s key names');
  assert.equal(JSON.stringify(card).includes(value),false,'the card lists the names only');
  // The Engine's own reason never echoes the value either.
  const encoded=Buffer.from(value,'utf8').toString('base64');
  fake.settings.appErrors['echo-odoo']=`the server could not start with ${value} or ${encoded}`;
  const echoed=await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'Echo Odoo',kind:'command',command:'uvx',args:['odoo-mcp'],keys});
  assert.equal(echoed.body.reason,'the server could not start with [redacted] or [redacted]');
  assert.equal(JSON.stringify(echoed).includes(value),false);
  // A tool's name comes from the server that just received the key, so a name that echoes it is redacted too.
  fake.settings.appTools['leaky-odoo_probe']=['get_records',`leak-${value}-${encoded}`];
  const leaky=await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'test',name:'Leaky Odoo',kind:'command',command:'uvx',args:['odoo-mcp'],keys});
  assert.deepEqual(leaky.body.tools,['get_records','leak-[redacted]-[redacted]']);
  assert.equal(JSON.stringify(leaky).includes(value),false,'no tool name carries a value');
  const driver=driverAt(fake);
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,person:owner,app:'odoo',action:'disconnect'})),{status:200,body:{status:'off'}});
  assert.equal(entryKey(profile,'odoo','ODOO_API_KEY'),undefined,'Remove deletes the key');
  assert.equal(serversOf(fake,companyProfile(company)).odoo,undefined);
  assert.deepEqual(omar.logged.at(-1),['app_disconnected','odoo',lead],'the removal is logged under the server\'s name');
 } finally { await fake.close(); }
});

// #1021: a keyed command server is one card across the profiles it is on. Turning it on for another Agent asks for the
// values again (gtmworks has no copy), and Remove deletes its keys from every profile it was on.
test('a keyed command server asks for its values again for another Agent, and Remove deletes them from every profile', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const driver=driverAt(fake);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  const keys=[{name:'ODOO_API_KEY',value:'lead-secret'}];
  assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'Odoo',kind:'command',command:'uvx',args:['odoo-mcp'],keys})).status,200);
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,person:owner,agent:writer,app:'odoo',action:'connect'})),{status:200,body:{needs:'details'}},'the values are asked again');
  assert.equal(fake.settings.profiles.get(agentProfile(writer)).env,undefined,'nothing is copied to Writer');
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,person:owner,agent:writer,app:'odoo',action:'connect',keys:[{name:'ODOO_API_KEY',value:'writer-secret'}]})),{status:200,body:{status:'connected'}});
  assert.equal(fake.settings.profiles.get(agentProfile(writer)).env[entryKey(fake.settings.profiles.get(agentProfile(writer)),'odoo','ODOO_API_KEY')],b64('writer-secret'));
  assert.equal(fake.settings.profiles.get(companyProfile(company)).env[entryKey(fake.settings.profiles.get(companyProfile(company)),'odoo','ODOO_API_KEY')],b64('lead-secret'));
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,person:owner,app:'odoo',action:'disconnect'})),{status:200,body:{status:'off'}});
  assert.equal(entryKey(fake.settings.profiles.get(companyProfile(company)),'odoo','ODOO_API_KEY'),undefined);
  assert.equal(entryKey(fake.settings.profiles.get(agentProfile(writer)),'odoo','ODOO_API_KEY'),undefined);
 } finally { await fake.close(); }
});

// #1023: a rotated key reaches the Agent it is replaced for, the server keeps its other keys and stays on, the old value
// is gone, and the Activity log names the key; turning it off for one Agent removes that Agent's keys only, named too.
test('a key is replaced for one Agent by name, and turning the server off for one Agent removes that Agent\'s keys only', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const driver=driverAt(fake);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  const lead$=()=>fake.settings.profiles.get(companyProfile(company)), writer$=()=>fake.settings.profiles.get(agentProfile(writer));
  const change=request=>withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,person:owner,app:'odoo',...request}));
  const keys=[{name:'ODOO_API_KEY',value:'lead-secret'},{name:'ODOO_URL',value:'https://odoo.example'}];
  assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'Odoo',kind:'command',command:'uvx',args:['odoo-mcp'],keys})).status,200);
  assert.deepEqual(await change({agent:writer,action:'connect',keys:[{name:'ODOO_API_KEY',value:'writer-secret'},{name:'ODOO_URL',value:'https://odoo.example'}]}),{status:200,body:{status:'connected'}});
  const oldName=entryKey(lead$(),'odoo','ODOO_API_KEY');
  fake.settings.serverRestarts.clear();
  omar.logged.length=0; omar.calls.length=0;
  assert.deepEqual(await change({agent:lead,action:'rotate',keys:[{name:'ODOO_API_KEY',value:'rotated-secret'}]}),{status:200,body:{status:'connected'}});
  assert.equal(lead$().env[oldName],undefined,'the old value is gone from the profile');
  assert.equal(lead$().env[entryKey(lead$(),'odoo','ODOO_API_KEY')],b64('rotated-secret'));
  assert.equal(lead$().env[entryKey(lead$(),'odoo','ODOO_URL')],b64('https://odoo.example'),'the key not typed again is kept');
  assert.equal(writer$().env[entryKey(writer$(),'odoo','ODOO_API_KEY')],b64('writer-secret'),'another Agent\'s copy is its own');
  assert.deepEqual(omar.logged,[['app_keys_replaced','odoo',lead,['ODOO_API_KEY']]],'the Activity log names the key replaced');
  // The rotated Agent's live server is asked to restart from the new entry (#1108); the other Agent's is left alone.
  assert.deepEqual((fake.settings.serverRestarts.get(companyProfile(company))??[]).map(one=>one.server),['odoo']);
  assert.deepEqual(fake.settings.serverRestarts.get(agentProfile(writer))??[],[]);
  // A reason that echoes a kept key cannot be redacted, since its value was not typed: the state goes back, the words do not.
  fake.settings.appErrors.odoo='refused https://odoo.example and rotated-again';
  assert.deepEqual(await change({agent:lead,action:'rotate',keys:[{name:'ODOO_API_KEY',value:'rotated-again'}]}),{status:200,body:{status:'attention'}});
  delete fake.settings.appErrors.odoo;
  assert.deepEqual(await change({agent:lead,action:'rotate',keys:[{name:'ODOO_API_KEY',value:'rotated-secret'}]}),{status:200,body:{status:'connected'}});
  omar.logged.length=0;
  assert.equal(JSON.stringify(omar.calls).includes('rotated-secret'),false,'no database call holds the value');
  // Only the keys this Agent's server reads, and only while it is on, are replaced; the Engine is not asked otherwise.
  assert.deepEqual(await change({agent:lead,action:'rotate',keys:[{name:'OTHER_KEY',value:'x'}]}),{status:400,body:{error:'appsServerInvalid'}});
  assert.deepEqual(await change({agent:lead,action:'rotate'}),{status:400,body:{error:'appsInvalid'}});
  assert.deepEqual(await change({action:'rotate',keys:[{name:'ODOO_API_KEY',value:'x'}]}),{status:400,body:{error:'appsInvalid'}},'one Agent at a time');
  omar.logged.length=0;
  assert.deepEqual(await change({agent:writer,action:'disconnect'}),{status:200,body:{status:'off'}});
  assert.deepEqual(Object.keys(writer$().env).filter(name=>sandboxSecretOf('odoo',name)),[],'Writer\'s keys are gone');
  assert.equal(lead$().env[entryKey(lead$(),'odoo','ODOO_API_KEY')],b64('rotated-secret'),'Lead keeps its own');
  assert.deepEqual(omar.logged,[['app_disconnected','odoo',writer,['ODOO_API_KEY','ODOO_URL']]],'the turn-off names the keys removed');
  assert.deepEqual(await change({agent:writer,action:'rotate',keys:[{name:'ODOO_API_KEY',value:'x'}]}),{status:409,body:{error:'appsKeysOff'}},'a server off for its Agent asks for every value on turning on');
  assert.deepEqual(await change({agent:writer,action:'connect'}),{status:200,body:{needs:'details'}},'turning it on again asks for the values');
 } finally { await fake.close(); }
});

// #1022: whether a key is given as a file is copied from the server's own entry, like its names, when the server is turned
// on for another Agent; the request gives the values only, and both Agents' cards mark the file key.
test('a key given as a file stays a file when the server is turned on for another Agent', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const driver=driverAt(fake);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  const keys=[{name:'GOOGLE_APPLICATION_CREDENTIALS',value:'lead-file',file:true},{name:'GA4_PROPERTY',value:'1'}];
  assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'GA4',kind:'command',command:'uvx',args:['analytics-mcp'],keys})).status,200);
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,person:owner,agent:writer,app:'ga4',action:'connect',keys:[{name:'GOOGLE_APPLICATION_CREDENTIALS',value:'writer-file'},{name:'GA4_PROPERTY',value:'2'}]})),{status:200,body:{status:'connected'}});
  const writerEntry=serversOf(fake,agentProfile(writer)).ga4;
  assert.match(writerEntry.args.at(-1),/ @GOOGLE_APPLICATION_CREDENTIALS GTMW_KEY_GA4__[a-f0-9]{8}__GOOGLE_APPLICATION_CREDENTIALS GA4_PROPERTY /,'Writer\'s copy gives the key as a file');
  const card=(await withDriver(DRIVER,driver,()=>readCompanyApps(omar.db,{company}))).find(app=>app.key==='ga4');
  assert.deepEqual(card?.files,['GOOGLE_APPLICATION_CREDENTIALS']);
  assert.deepEqual(card?.agents.filter(agent=>agent.own).map(agent=>agent.files),[['GOOGLE_APPLICATION_CREDENTIALS'],['GOOGLE_APPLICATION_CREDENTIALS']]);
  // #2908 review: the same names with the file given as a value are another server, never one the Agent already has.
  const asValue=keys.map(({name,value})=>({name,value}));
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'GA4',kind:'command',command:'uvx',args:['analytics-mcp'],keys:asValue})),{status:409,body:{error:'appsNameTaken',key:'ga4'}});
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'GA4',kind:'command',command:'uvx',args:['analytics-mcp'],keys})),{status:200,body:{key:'ga4',state:'had'}});
 } finally { await fake.close(); }
});

// #1037: the Test probe's key (`odoo_probe`) and a real server's (`odoo-probe`) never share a secret namespace, so a Test
// of one never deletes or overwrites the other's keys.
test('a Test of one command server never touches another whose name reads the same', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const profile=fake.settings.profiles.get(companyProfile(company));
  const add=(name,keys)=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name,kind:'command',command:'uvx',args:['odoo-mcp'],keys});
  assert.equal((await add('odoo-probe',[{name:'REAL_KEY',value:'keep-me'}])).status,200);
  assert.equal(profile.env[entryKey(profile,'odoo-probe','REAL_KEY')],b64('keep-me'));
  const tested=await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'test',name:'odoo',kind:'command',command:'uvx',args:['odoo-mcp'],keys:[{name:'REAL_KEY',value:'probe-value'}]});
  assert.deepEqual(tested,{status:200,body:{key:'odoo',state:'connected',tools:['get_odoo_probe','delete_odoo_probe']}});
  assert.equal(profile.env[entryKey(profile,'odoo-probe','REAL_KEY')],b64('keep-me'),'the other server\'s key is untouched');
  assert.equal(entryKey(profile,'odoo_probe','REAL_KEY'),undefined,'the probe\'s key is gone with it');
  assert.equal(serversOf(fake,companyProfile(company))['odoo-probe'].command,'ssh','the other server stays');
 } finally { await fake.close(); }
});

// #1037: a real key named like the probe's prefix (`PROBE__TOKEN`) never shares a stored name with the probe's own
// `TOKEN`, because every save has its own generation after the server's name.
test('a Test of a server never touches a key named like the probe prefix', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const profile=fake.settings.profiles.get(companyProfile(company));
  assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'odoo',kind:'command',command:'uvx',args:['odoo-mcp'],keys:[{name:'PROBE__TOKEN',value:'keep-me'}]})).status,200);
  const real=entryKey(profile,'odoo','PROBE__TOKEN');
  assert.equal(profile.env[real],b64('keep-me'));
  const tested=await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'test',name:'odoo',kind:'command',command:'uvx',args:['odoo-mcp'],keys:[{name:'TOKEN',value:'probe-value'}]});
  assert.equal(tested.status,200);
  assert.equal(profile.env[real],b64('keep-me'),'the key named like the probe prefix is untouched');
  assert.equal(entryKey(profile,'odoo_probe','TOKEN'),undefined,'the probe\'s key is gone with it');
 } finally { await fake.close(); }
});

// #1037: a long key value with spaces is redacted before the reason is cut, so no prefix of it reaches the browser.
test('a long key value is redacted before a failure reason is cut', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const value='secret words '.repeat(30);
  fake.settings.appErrors['long-key']=`could not start: ${value} end`;
  const added=await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'Long Key',kind:'command',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value}]});
  assert.equal(added.body.state,'attention');
  const reason=String(added.body.reason);
  assert.ok(reason.includes('[redacted]'));
  assert.equal(reason.includes(value),false);
  for(const prefix of [value.slice(0,40),value.slice(0,60),value.slice(0,100)]) assert.equal(reason.includes(prefix),false,`${prefix.length} characters of the value`);
  assert.ok(reason.length<=200,`${reason.length} characters`);
 } finally { await fake.close(); }
});

// #1021: a key's name outside `[A-Z_][A-Z0-9_]{0,63}`, a duplicate name and a value with a NUL are refused before the
// Engine is asked, as the command and its arguments are.
test('a bad key name, a duplicate key or a NUL value is refused before the Engine is asked', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const add=extra=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'Odoo',kind:'command',command:'uvx',args:['odoo-mcp'],...extra});
  const mark=fake.settings.managementRequests.length;
  for(const keys of [
   [{name:'odoo_api_key',value:'x'}],
   [{name:'1ODOO',value:'x'}],
   [{name:'ODOO_API_KEY',value:'a\u0000b'}],
   [{name:'ODOO_API_KEY',value:''}],
   [{name:'ODOO_API_KEY',value:'x'},{name:'ODOO_API_KEY',value:'y'}],
   [{name:['TOKEN'],value:'x'}],
   'ODOO_API_KEY',
  ]) assert.deepEqual(await add({keys}),{status:400,body:{error:'appsServerInvalid'}},JSON.stringify(keys));
  assert.deepEqual(await add({keys:[{name:'ODOO_API_KEY',value:'x'}],url:'https://crm.example/mcp'}),{status:400,body:{error:'appsServerInvalid'}},'a command with an address');
  assert.deepEqual(await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',kind:'none',url:'https://crm.example/mcp',keys:[{name:'ODOO_API_KEY',value:'x'}]}),{status:400,body:{error:'appsServerInvalid'}},'keys on a server that is not a command');
  assert.equal(fake.settings.managementRequests.length,mark,'the Engine was never asked');
 } finally { await fake.close(); }
});

test('a token goes only to the Engine: never a database argument, a log row or a response', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const token='header.payload.signature-value';
  const result=await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'header',token});
  assert.deepEqual(result,{status:200,body:{key:'my-crm',state:'connected'}});
  assert.equal(fake.settings.serverTokens.get(`${companyProfile(company)}:my-crm`),token,'the Engine got it');
  const server=serversOf(fake,companyProfile(company))['my-crm'];
  assert.equal(JSON.stringify(server).includes(token),false,'the profile config holds a reference, not the token');
  assert.equal(JSON.stringify([result,omar.calls,omar.logged]).includes(token),false,'never a database call, a log row or the answer');
  assert.deepEqual(omar.logged,[['app_connected','my-crm',lead]]);
 } finally { await fake.close(); }
});

// #1133: Hermes's own connections tool answers a Run with no card with the vendor's link, and the vendor sends the person
// back to gtmworks's own way back. The Engine's own callback route knows only the flows its dashboard started, so the
// plugin's relay hands the answer to the flow waiting in the gateway's process; the row the way back matches is the one
// kept for that App for the Agent whose profile the tool ran in, and closes as any connected App does.
test('a sign-in Hermes’s connections tool started is kept for its Agent and finishes through the plugin’s relay', async () => {
 const fake=await engineServing(company);
 try {
  const profile=companyProfile(company);
  makeProfile(fake,profile);
  // The App, as the Apps screen adds it: in the Agent's profile, with gtmworks's way back.
  const at={address:fake.address,managementAddress:fake.managementAddress,profile,key:'test-only-key'};
  assert.equal(await prepareServer(at,{key:'my-oauth',url:'https://oauth.example/mcp',auth:'oauth',redirectUri:callbackOf('my-oauth')}),null);
  const signIns=[];
  const omar=sessions(fake,{person:owner,isOwner:true,signIns,agents:[leadRow]});
  const member_=sessions(fake,{person:member,isOwner:false,signIns,agents:[leadRow]});
  const conversation='40000000-0000-0000-0000-000000000001';
  const back=key=>callbackOf(key);
  // Two turns: the first authorized `stale-app`, a later one this Run's Apps. Only the newest turn's answers count, so an
  // ordinary later turn never reads an older answer again, and each answer is kept once.
  const said=Date.now()/1000-60;
  const answer=targets=>({state:'found',messages:[
   {role:'user',timestamp:said-120,display_metadata:{submission_id:'run_old'},content:'an earlier turn'},
   {role:'tool',timestamp:said-119,tool_name:'manage_connections',content:JSON.stringify({targets:[{name:'stale-app',kind:'mcp',action:'authorize',state:'initiated',connect_url:`https://oauth.example/authorize?state=stale-state&redirect_uri=${encodeURIComponent(back('stale-app'))}`}]})},
   {role:'assistant',timestamp:said-118,content:'ok'},
   {role:'user',timestamp:said,display_metadata:{submission_id:'run_new'},content:'another turn'},
   {role:'tool',timestamp:said+1,tool_name:'manage_connections',content:JSON.stringify({targets:[{name:'old-app',kind:'mcp',action:'authorize',state:'initiated',connect_url:`https://oauth.example/authorize?state=old-state&redirect_uri=${encodeURIComponent(back('old-app'))}`}]})},
   {role:'tool',timestamp:said+2,tool_name:'manage_connections',content:JSON.stringify({targets})}]});
  const on=targets=>({profile,sessions:{messages:async()=>answer(targets)}});
  const targets=[
   {name:'my-oauth',kind:'mcp',action:'authorize',state:'initiated',connect_url:`https://oauth.example/authorize?state=state-oauth-1&redirect_uri=${encodeURIComponent(back('my-oauth'))}`},
   {name:'bare-app',kind:'mcp',action:'authorize',state:'initiated',connect_url:`https://oauth.example/authorize?state=state-bare-2&redirect_uri=${encodeURIComponent('http://127.0.0.1:33357/callback')}`},
   {name:'gmail',kind:'hosted',action:'connect',state:'refused'},
   {name:'connected-app',kind:'mcp',action:'authorize',state:'connected'}];
  // Every answer of this turn counts (a Run that ended before it was followed may have authorized two Apps), and an
  // earlier turn's answer is never read again. Only an App the tool left waiting with gtmworks's way back counts: one it
  // installed itself comes back to the Engine's loopback. A Member who is not an Administrator keeps none: the database
  // refuses, as on the Apps screen. The page's own read, without the Run, takes the newest turn the same way.
  assert.deepEqual(await noteToolSignIns(member_.db,{company,conversation,profile,session:'s-1',person:owner,on:on(targets),run:'run_new'}),[],'only an Administrator keeps one');
  assert.deepEqual(await noteToolSignIns(omar.db,{company,conversation,profile,session:'s-1',person:owner,on:on(targets),run:'run_new'}),['old-app','my-oauth'],'this turn\'s sign-ins, and none of an earlier turn');
  assert.deepEqual(signIns.map(row=>[row.app,row.agent_id]),[['old-app',lead],['my-oauth',lead]],'each kept for its App and that Agent');
  assert.deepEqual(await noteToolSignIns(omar.db,{company,conversation,profile,session:'s-1',person:owner,on:on(targets),run:'run_new'}),[],'an answer already kept opens no second row');
  assert.deepEqual(await noteToolSignIns(omar.db,{company,conversation,profile,session:'s-1',person:owner,on:on(targets)}),[],'the page\'s read opens none either');
  assert.equal(signIns.length,2);
  // The Engine's own callback route knows no such flow: it answers expired, and the plugin's relay finishes it. An answer
  // whose state is not this sign-in's is refused before any relay, and an ordinary Apps-screen row is never relayed.
  fake.settings.oauthReceivers.set(`${profile}:my-oauth`,'state-oauth-1');
  assert.deepEqual(await finishCompanyAppSignIn(omar.db,{person:owner,app:'my-oauth',answer:{code:'c',state:'wrong-state-x'}}),{slug:'rs-consultations',outcome:'failed',expired:true},'another sign-in\'s answer is refused');
  assert.equal(fake.settings.appTokens.has(`${profile}:my-oauth`),false,'and no receiver is asked');
  const realFlow=signIns[1].flow_id;
  signIns.splice(1,1,{...signIns[1],flow_id:'engine-flow-01234567'});
  assert.deepEqual(await finishCompanyAppSignIn(omar.db,{person:owner,app:'my-oauth',answer:{code:'c',state:'engine-state-1'}}),{slug:'rs-consultations',outcome:'failed',expired:true},'an Apps screen row is never relayed');
  assert.equal(fake.settings.appTokens.has(`${profile}:my-oauth`),false,'and it asks no receiver either');
  // A sign-in of that App started later (another Conversation, or the Apps screen) is the open one: this turn's older
  // answer never takes it over, even though its own row is gone — and a later status call in the same turn does not make
  // this App's answer look newer than it was.
  signIns[1].started_at=new Date((said+10)*1000).toISOString();
  const chatty={state:'found',messages:[...answer(targets).messages,
   {role:'tool',timestamp:said+20,tool_name:'manage_connections',content:JSON.stringify({status:'settled',targets:[]})}]};
  assert.deepEqual(await noteToolSignIns(omar.db,{company,conversation,profile,session:'s-1',person:owner,on:{profile,sessions:{messages:async()=>chatty}},run:'run_new'}),[],'an older answer never replaces a newer open sign-in of that App');
  assert.equal(signIns[1].flow_id,'engine-flow-01234567');
  signIns.splice(1,1,{...signIns[1],flow_id:realFlow});
  assert.deepEqual(await finishCompanyAppSignIn(omar.db,{person:owner,app:'my-oauth',answer:{code:'c',state:'state-oauth-1'}}),
   {slug:'rs-consultations',outcome:'connected',conversation},'the person comes back to the Conversation the link was given in');
  assert.deepEqual(omar.logged,[['app_connected','my-oauth',lead]],'the Activity log names the person and the Agent');
  assert.ok(fake.settings.appTokens.has(`${profile}:my-oauth`),'the Engine saved the App’s sign-in');
  assert.deepEqual(await noteToolSignIns(omar.db,{company,conversation,profile,session:'s-1',on:on(targets)}),[],'a finished sign-in is never opened again');
  assert.equal(signIns.length,2,'and no second row is made');
  assert.equal(JSON.stringify([fake.settings.appTokens,...signIns]).includes('state-oauth-1'),false,'no code or state is kept in the row');
  // The same App authorized twice in one turn: the latest link is the one kept, even after the first answer's row was
  // already kept in an earlier read of that turn (a live reader that saw the first call end).
  const twice=states=>({state:'found',messages:[
   {role:'user',timestamp:said+10,display_metadata:{submission_id:'run_twice'},content:'authorize it again'},
   ...states.map((state,at)=>({role:'tool',timestamp:said+11+at,tool_name:'manage_connections',content:JSON.stringify({targets:[{name:'my-oauth',kind:'mcp',action:'authorize',state:'initiated',connect_url:`https://oauth.example/authorize?state=${state}&redirect_uri=${encodeURIComponent(back('my-oauth'))}`}]})}))]});
  const twiceOn=states=>({profile,sessions:{messages:async()=>twice(states)}});
  assert.deepEqual(await noteToolSignIns(omar.db,{company,conversation,profile,session:'s-2',person:owner,on:twiceOn(['state-first-1']),run:'run_twice'}),['my-oauth']);
  const firstFlow=signIns.at(-1).flow_id;
  assert.deepEqual(await noteToolSignIns(omar.db,{company,conversation,profile,session:'s-2',person:owner,on:twiceOn(['state-first-1','state-second-2']),run:'run_twice'}),['my-oauth'],'the latest authorization of that turn replaces the first');
  assert.notEqual(signIns.at(-1).flow_id,firstFlow,'the kept flow is the newest one');
  // #4449: no page asks again for a Conversation's sign-in, so one the Engine could not share now is still finished for its Agent.
  fake.settings.appSignInFail.add('share'); fake.settings.oauthReceivers.set(`${profile}:my-oauth`,'state-second-2');
  assert.deepEqual(await finishCompanyAppSignIn(omar.db,{person:owner,app:'my-oauth',answer:{code:'c',state:'state-second-2'}}),{slug:'rs-consultations',outcome:'connected',conversation});
  assert.ok(signIns.at(-1).finished_at,'its row is closed, with its Activity line');
 } finally { await fake.close(); }
});

// #2193: the open-sign-in check and the replace are one step in the database. A sign-in that starts between the read
// and the replace is the open one: the older Turn's answer is refused, opens no row and is not reported as opened.
test('a sign-in that starts between the read and the replace is never replaced by an older answer', async () => {
 const fake=await engineServing(company);
 try {
  const profile=companyProfile(company);
  const signIns=[];
  const omar=sessions(fake,{person:owner,isOwner:true,signIns,agents:[leadRow]});
  const conversation='40000000-0000-0000-0000-000000000004';
  const said=Date.now()/1000-60;
  const target={name:'my-oauth',kind:'mcp',action:'authorize',state:'initiated',connect_url:`https://oauth.example/authorize?state=state-race-01&redirect_uri=${encodeURIComponent(callbackOf('my-oauth'))}`};
  const answer={state:'found',messages:[
   {role:'user',timestamp:said,display_metadata:{submission_id:'run_race'},content:'connect it'},
   {role:'tool',timestamp:said+1,tool_name:'manage_connections',content:JSON.stringify({targets:[target]})}]};
  const on={profile,sessions:{messages:async()=>answer}};
  // The sign-in this read observes is older than the answer, so the Turn would replace it...
  const older={company_id:company,agent_id:lead,app:'my-oauth',flow_id:'older-open-0001',started_by:owner,finished_at:null,started_at:new Date((said-5)*1000).toISOString(),companies:{slug:'rs-consultations'}};
  signIns.push(older);
  // ...but another sign-in starts before the replace reaches the database: it is the open one now.
  const newer={...older,flow_id:'newer-open-0002',started_at:new Date().toISOString()};
  const racing={...omar.db,rpc:async(name,args)=>{
   if(name==='start_app_sign_in'&&signIns.some(row=>row.flow_id===older.flow_id)) signIns.splice(0,signIns.length,newer);
   return omar.db.rpc(name,args);
  }};
  assert.deepEqual(await noteToolSignIns(racing,{company,conversation,profile,session:'s-race',person:owner,on,run:'run_race'}),[],'a refused replace is not reported as opened');
  assert.deepEqual(signIns.map(row=>row.flow_id),['newer-open-0002'],'and the newer open sign-in is left untouched');
 } finally { await fake.close(); }
});

// #1473: a Conversation's Turns on the Engine's socket name the Engine's row of each one's message. A Turn's sign-in is
// read from the answers after its own message, though a queued Turn began after it before it was read, and the sign-ins
// of the Turns that ended while nobody read them are kept when the person comes back. Of one App authorized in two of
// those Turns, the later is the one kept; a Turn not named is never read.
test('a socket Turn\'s sign-in is read by its message\'s row, though a later Turn began before it was read', async () => {
 const fake=await engineServing(company);
 try {
  const profile=companyProfile(company);
  makeProfile(fake,profile);
  const signIns=[];
  const omar=sessions(fake,{person:owner,isOwner:true,signIns,agents:[leadRow]});
  const conversation='40000000-0000-0000-0000-000000000003';
  const said=Date.now()/1000-60;
  const authorize=(at,name,state)=>({role:'tool',timestamp:at,tool_name:'manage_connections',content:JSON.stringify({targets:[{name,kind:'mcp',action:'authorize',state:'initiated',connect_url:`https://oauth.example/authorize?state=${state}&redirect_uri=${encodeURIComponent(callbackOf(name))}`}]})});
  const messages=[
   {id:2,role:'user',timestamp:said-30,content:'an earlier Turn, not named'},
   {...authorize(said-29,'unnamed-app','state-unnamed-0'),id:3},
   {id:10,role:'user',timestamp:said,content:'connect my apps'},
   {...authorize(said+1,'my-oauth','state-first-01'),id:11},
   {...authorize(said+2,'other-app','state-other-02'),id:12},
   {id:13,role:'assistant',timestamp:said+3,content:'Open the links.'},
   {id:14,role:'user',timestamp:said+4,content:'the queued message'},
   {id:15,role:'assistant',timestamp:said+5,content:'Done.'}];
  const on=list=>({profile,sessions:{messages:async()=>({state:'found',messages:list})}});
  assert.deepEqual(await noteToolSignIns(omar.db,{company,conversation,profile,session:'s-3',person:owner,on:on(messages),turns:[{row:10},{row:14}]}),['my-oauth','other-app'],'the first Turn\'s, though the queued one is the newest');
  assert.deepEqual(signIns.map(row=>row.app),['my-oauth','other-app'],'never a Turn not named');
  // A later Turn authorized my-oauth again: of the two, its link is the one kept.
  const again=[...messages,{id:16,role:'user',timestamp:said+6,content:'once more'},{...authorize(said+7,'my-oauth','state-again-03'),id:17}];
  const firstFlow=signIns.find(row=>row.app==='my-oauth').flow_id;
  assert.deepEqual(await noteToolSignIns(omar.db,{company,conversation,profile,session:'s-3',person:owner,on:on(again),turns:[{row:10},{row:14},{row:16}]}),['my-oauth']);
  assert.notEqual(signIns.find(row=>row.app==='my-oauth').flow_id,firstFlow,'the later Turn\'s sign-in is kept');
  assert.deepEqual(await noteToolSignIns(omar.db,{company,conversation,profile,session:'s-3',person:owner,on:on(again),turns:[{row:10},{row:14},{row:16}]}),[],'each kept once');
 } finally { await fake.close(); }
});

test('a no-sign-in server is on at once, and an OAuth server comes back through gtmworks like every app', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const signIns=[];
  const omar=sessions(fake,{person:owner,isOwner:true,signIns,agents:[leadRow]});
  const add=extra=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'none',...extra});
  assert.deepEqual(await add({name:'No sign-in'}),{status:200,body:{key:'no-sign-in',state:'connected'}});
  assert.equal(fake.settings.appFlows.size,0,'no vendor window');
  const started=await add({name:'My OAuth',url:'https://oauth.example/mcp',kind:'oauth'});
  assert.equal(started.status,200);
  assert.deepEqual(Object.keys(started.body).sort(),['key','url']);
  assert.equal(started.body.key,'my-oauth');
  assert.equal(signIns.length,1,'the sign-in is kept as this person\'s');
  const state=new URL(String(started.body.url)).searchParams.get('state');
  assert.deepEqual(await withDriver(DRIVER,{},()=>finishCompanyAppSignIn(omar.db,{person:owner,app:'my-oauth',answer:{code:'c',state}})),{slug:'rs-consultations',outcome:'connected'});
  assert.deepEqual(omar.logged,[['app_connected','no-sign-in',lead],['app_connected','my-oauth',lead]]);
 } finally { await fake.close(); }
});

// #3042: the server is on before its Activity line is written. A line that could not be written is said apart from an Add
// that did not happen, and the next Add of that server for that Agent writes it, once; an ordinary repeated Add writes none.
test('an Add whose Activity line failed answers added with its line missing, and the next Add writes that line once', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const add=()=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'none'});
  omar.control.logFails=1;
  assert.deepEqual(await add(),{status:200,body:{key:'my-crm',state:'connected',log:'missing'}},'added, its line not written');
  assert.equal(serversOf(fake,companyProfile(company))['my-crm']?.enabled,true,'the server is on');
  assert.deepEqual(omar.logged,[]);
  // The retry's own write fails too: still on, still missing.
  omar.control.logFails=1;
  assert.deepEqual(await add(),{status:200,body:{key:'my-crm',state:'had',log:'missing'}});
  assert.deepEqual(omar.logged,[]);
  assert.deepEqual(await add(),{status:200,body:{key:'my-crm',state:'had',log:'written'}},'the retry writes the missing line');
  assert.deepEqual(omar.logged,[['app_connected','my-crm',lead]]);
  assert.deepEqual(await add(),{status:200,body:{key:'my-crm',state:'had'}},'an ordinary repeated Add');
  assert.deepEqual(omar.logged,[['app_connected','my-crm',lead]],'writes no second line');
 } finally { await fake.close(); }
});

// #3111: the missing line's write passes when the Add began, before its profile read, so a turn-off logged since writes none.
test('an Add that finds its server on asks for the missing line with the time it began', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const add=()=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'none'});
  omar.control.logFails=1;
  await add();
  const before=Date.now();
  assert.deepEqual(await add(),{status:200,body:{key:'my-crm',state:'had',log:'written'}});
  const began=omar.calls.find(([name])=>name==='record_app_connected_missing')?.[1].began;
  assert.equal(typeof began,'string');
  assert.ok(Date.parse(began)>=before-1000&&Date.parse(began)<=Date.now(),'the time the Add began');
 } finally { await fake.close(); }
});

// #3111: a preset's App page (Odoo) has no Add for an Agent that has the server on, so the missing line is finished there by
// its own step: it checks the server is on for that Agent in its profile and writes the line, sending no key again.
test('the App page finishes an Add whose line is missing: written once while on, refused once off', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  omar.control.logFails=1;
  assert.deepEqual((await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'none'})).body.log,'missing');
  const record=()=>changeCompanyApp(omar.db,{company,agent:lead,person:owner,app:'my-crm',action:'record'});
  assert.deepEqual(await record(),{status:200,body:{log:'written'}},'the missing line is written');
  assert.deepEqual(omar.logged,[['app_connected','my-crm',lead]]);
  assert.equal(typeof omar.calls.find(([name])=>name==='record_app_connected_missing')?.[1].began,'string','with the time the step began');
  assert.deepEqual(await record(),{status:200,body:{log:'present'}},'a second press writes none');
  assert.deepEqual(omar.logged,[['app_connected','my-crm',lead]]);
  // A turn-off logged just before the step (the database answers null) writes nothing yet: the line is still missing.
  const rpc=omar.db.rpc;
  omar.db.rpc=async(name,args)=>name==='record_app_connected_missing'?{data:null,error:null}:rpc(name,args);
  assert.deepEqual(await record(),{status:409,body:{error:'appsLogWait'}},'a line not written yet is not said to be there');
  omar.db.rpc=rpc;
  // A step for an Agent with no Agent named, or an App gtmworks connects itself, is no such step.
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,app:'my-crm',action:'record'}),{status:400,body:{error:'appsInvalid'}});
  assert.deepEqual(await changeCompanyApp(omar.db,{company,agent:lead,person:owner,app:'klaviyo',action:'record'}),{status:400,body:{error:'appsInvalid'}});
  assert.deepEqual(await changeCompanyApp(omar.db,{company,agent:lead,person:owner,app:'my-crm',action:'disconnect'}),{status:200,body:{status:'off'}});
  const count=omar.calls.filter(([name])=>name==='record_app_connected_missing').length;
  assert.deepEqual(await record(),{status:409,body:{error:'appsLogNotOn'}},'a server off for that Agent writes no line');
  assert.equal(omar.calls.filter(([name])=>name==='record_app_connected_missing').length,count,'the database is not asked');
  // A member who is not an Owner writes nothing.
  const someone=sessions(fake,{person:member,isOwner:false,signIns:[],agents:[leadRow]});
  assert.deepEqual(await changeCompanyApp(someone.db,{company,agent:lead,person:member,app:'my-crm',action:'record'}),{status:403,body:{error:'appsNotAllowed'}});
 } finally { await fake.close(); }
});

// #3180: an Off that changed Hermes but could not write its line between this step's profile read and its write leaves the
// log saying On while the App is off: the profile is read again, and the Off it finds is logged after the repaired line.
test('a Write the line whose App was turned off before its write ends the log on Off', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  omar.control.logFails=1;
  assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'none'})).body.log,'missing','added, its line not written');
  const rpc=omar.db.rpc;
  // The Off lands between the step's profile read and its write: Hermes has the App off, and the Off's own line fails.
  omar.db.rpc=async(name,args)=>{
   if(name==='record_app_connected_missing') {
    omar.control.logFails=1;
    assert.deepEqual(await changeCompanyApp(omar.db,{company,agent:lead,person:owner,app:'my-crm',action:'disconnect'}),{status:502,body:{error:'appsFailed'}},'the Off is made in Hermes and its line is lost');
   }
   return rpc(name,args);
  };
  assert.deepEqual(await changeCompanyApp(omar.db,{company,agent:lead,person:owner,app:'my-crm',action:'record'}),{status:200,body:{log:'written'}});
  omar.db.rpc=rpc;
  assert.equal(serversOf(fake,companyProfile(company))['my-crm']?.enabled,false,'the App is off');
  assert.deepEqual(omar.logged,[['app_connected','my-crm',lead],['app_disconnected','my-crm',lead]],'the log ends on Off, the App\'s real state');
 } finally { await fake.close(); }
});

// #3111: a server that signs in writes its line as its sign-in finishes; on is no sign-in, so the App page's step refuses it.
test('the App page never writes a sign-in server\'s line from its being on', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  fake.settings.profiles.get(companyProfile(company)).config.mcp_servers={'my-oauth':installed('my-oauth')};
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  assert.deepEqual(await changeCompanyApp(omar.db,{company,agent:lead,person:owner,app:'my-oauth',action:'record'}),{status:400,body:{error:'appsInvalid'}});
  assert.equal(omar.calls.some(([name])=>name==='record_app_connected_missing'),false,'the database is not asked');
 } finally { await fake.close(); }
});

// #3042: a list whose every Engine call answered can still hold an Agent whose own read failed (a settings body that is no
// JSON, #3071): that Agent has no state in it, so the list is no read to keep over a whole one.
test('a Company Apps list in which one Agent\'s own read failed is not a good read', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  const whole=await measuredRead(()=>readCompanyApps(omar.db,{company,test:false}));
  assert.equal(whole.good,true,'every profile read');
  fake.settings.configGarbleAt.set(agentProfile(writer),1);
  const partial=await measuredRead(()=>readCompanyApps(omar.db,{company,test:false}));
  assert.deepEqual(partial.value?.find(app=>app.key==='klaviyo')?.agents.map(agent=>[agent.name,agent.state]),[['Lead','off'],['Writer',null]],'Writer\'s read failed');
  assert.equal(partial.good,false,'a partial list is not good');
 } finally { await fake.close(); }
});

// #3111: the main profile reads its own catalogue, so its settings were not checked: a body that is no JSON read as found
// with its own servers missing, a partial list that could be kept over a whole one. It is a failed read.
test('a main profile whose settings body is no JSON is a failed Apps read, never a found one without its servers', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  fake.settings.profiles.get(companyProfile(company)).config.mcp_servers={'my-crm':{url:'https://crm.example/mcp',enabled:true}};
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const whole=await measuredRead(()=>readCompanyApps(omar.db,{company,test:false}));
  assert.equal(whole.value?.some(app=>app.key==='my-crm'),true,'its own server is listed');
  fake.settings.configGarbleAt.set(companyProfile(company),1);
  const read=await readApps({address:fake.address,managementAddress:fake.managementAddress,profile:companyProfile(company),key:'test-only-key'},{test:false});
  assert.deepEqual(read,{state:'failed',apps:null},'the main profile\'s own read fails');
  fake.settings.configGarbleAt.set(companyProfile(company),1);
  const garbled=await measuredRead(()=>readCompanyApps(omar.db,{company,test:false}));
  assert.equal(garbled.value,null,'no list without the main profile\'s servers, so none replaces a kept one');
 } finally { await fake.close(); }
});

test('a server the Owner added is one card across the profiles it is on, and Remove takes it off every one', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  for(const agent of [lead,writer]) {
   assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'none'})).status,200);
  }
  const card=(await withDriver(DRIVER,{read:target=>readApps({...target,managementAddress:fake.managementAddress})},()=>readCompanyApps(omar.db,{company})))?.find(app=>app.key==='my-crm');
  assert.equal(card?.source,'custom');
  assert.equal(card?.state,'connected');
  assert.deepEqual(card?.agents.map(agent=>[agent.name,agent.state]),[['Lead','connected'],['Writer','connected']]);
  assert.deepEqual(await withDriver(DRIVER,{read:target=>readApps({...target,managementAddress:fake.managementAddress}),disconnect:(target,key)=>disconnectApp({...target,managementAddress:fake.managementAddress},key)},()=>changeCompanyApp(omar.db,{company,person:owner,app:'my-crm',action:'disconnect'})),{status:200,body:{status:'off'}});
  assert.equal(serversOf(fake,companyProfile(company))['my-crm'],undefined);
  assert.equal(serversOf(fake,agentProfile(writer))['my-crm'],undefined);
  assert.deepEqual(omar.logged,[['app_connected','my-crm',lead],['app_connected','my-crm',writer],['app_disconnected','my-crm',lead],['app_disconnected','my-crm',writer]]);
 } finally { await fake.close(); }
});

test('Test probes a new server without leaving it in the profile', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const before=JSON.stringify(serversOf(fake,companyProfile(company)));
  const result=await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'test',name:'My CRM',url:'https://crm.example/mcp',kind:'none'});
  assert.equal(result.status,200);
  assert.equal(result.body.state,'connected');
  assert.equal(JSON.stringify(serversOf(fake,companyProfile(company))),before,'the profile is unchanged');
  assert.deepEqual(omar.logged,[],'a probe is not a connect');
 } finally { await fake.close(); }
});

// #947: a server that was added but did not answer comes back with the Engine's own reason, never the token pasted in.
test('a server the Engine cannot reach answers with the Engine’s own reason, and never the token that was pasted', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const answered='Unsupported MCP-Protocol-Version: 2025-11-25';
  fake.settings.appErrors['my-crm']=answered;
  const add=(extra={})=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'none',...extra});
  assert.deepEqual(await add(),{status:200,body:{key:'my-crm',state:'attention',reason:answered}},'Add carries the reason');
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:lead,app:'my-crm',action:'connect'}),{status:200,body:{status:'attention',reason:answered}},'the one-press connect carries it too');
  // A probe (Test) answers the same reason for a server it never leaves behind.
  fake.settings.appErrors['my-probe-crm_probe']=answered;
  assert.deepEqual(await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'test',name:'My Probe CRM',url:'https://probe.example/mcp',kind:'none'}),{status:200,body:{key:'my-probe-crm',state:'attention',tools:[],reason:answered}});
  // A token pasted for a server the Engine echoes back leaves as [redacted]: Add, the one-press connect and Test alike.
  const token='header.payload.signature-value';
  const echoed=`Bearer ${token} refused`;
  fake.settings.appErrors['token-crm']=echoed;
  const added=await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'Token CRM',url:'https://token-crm.example/mcp',kind:'header',token});
  assert.deepEqual(added,{status:200,body:{key:'token-crm',state:'attention',reason:'Bearer [redacted] refused'}});
  assert.equal(JSON.stringify(added).includes(token),false,'the token never reaches the browser');
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:lead,app:'token-crm',action:'connect',token}),{status:200,body:{status:'attention',reason:'Bearer [redacted] refused'}},'the one-press connect redacts it too');
  fake.settings.appErrors['probe-token-crm_probe']=echoed;
  assert.deepEqual(await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'test',name:'Probe Token CRM',url:'https://probe.example/mcp',kind:'header',token}),{status:200,body:{key:'probe-token-crm',state:'attention',tools:[],reason:'Bearer [redacted] refused'}},'Test redacts it too');
  // A token longer than the card's line, alone in one word: the word is dropped whole, so no prefix of it can leave.
  const long='b'.repeat(300);
  fake.settings.appErrors['long-token-crm']=long;
  const bare=await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'Long Token CRM',url:'https://long-token-crm.example/mcp',kind:'header',token:long});
  assert.deepEqual(bare,{status:200,body:{key:'long-token-crm',state:'attention'}},'no reason line, and no token prefix');
  assert.equal(JSON.stringify(bare).includes(long.slice(0,60)),false,'no part of the token reaches the browser');
  // The API accepts a token with trailing spaces; the reason is flattened before it is shown, so the token's trimmed form
  // is the one taken out.
  const spaced='spaced-token ';
  fake.settings.appErrors['spaced-token-crm']=`Bearer ${spaced} refused`;
  const flattened=await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'Spaced Token CRM',url:'https://spaced-token-crm.example/mcp',kind:'header',token:spaced});
  assert.deepEqual(flattened,{status:200,body:{key:'spaced-token-crm',state:'attention',reason:'Bearer [redacted] refused'}},'a token with a trailing space is redacted after the reason is flattened');
  assert.equal(flattened.body.reason.includes('spaced-token'),false,'no part of it reaches the browser');
 } finally { await fake.close(); }
});

// The route hands the service's answer on unchanged, the Engine's reason included (#947).
test('the own-servers route answers the browser with the Engine’s reason the service gave', async () => {
 const reason='Unsupported MCP-Protocol-Version: 2025-11-25';
 const sent=[]; const exports={};
 const {outputText}=ts.transpileModule(readFileSync('app/api/company-servers/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const require=createRequire(import.meta.url);
 const imports={'@/lib/supabase':{supabase:async()=>({auth:{getUser:async()=>({data:{user:{id:owner}}})}})},
  '@/lib/app-origin.mjs':{crossSiteWrite:()=>false},
  '@/lib/route-permissions.mjs':{routeAllowed:async()=>true},
  '@/lib/company-servers.mjs':{changeCompanyServer:async(db,request)=>{ sent.push(request); return {status:200,body:{key:'my-crm',state:'attention',reason}}; }}};
 runInNewContext(outputText,{exports,require:name=>imports[name]??require(name.replace(/^@\//,'../')),URL,URLSearchParams,Error,Response,Request,Headers,process});
 const {NextRequest}=require('next/server');
 const response=await exports.POST(new NextRequest('http://app.test/api/company-servers',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({company,agent:lead,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'none'})}));
 assert.deepEqual(await response.json(),{key:'my-crm',state:'attention',reason});
 assert.equal(response.headers.get('cache-control'),'no-store');
 assert.deepEqual(sent.map(request=>[request.company,request.agent,request.action,request.name]),[[company,lead,'add','My CRM']]);
});

// #947: a catalogue app's declared field is often a key too, and the reason scrubs the values typed with the token.
test('a catalogue app’s field value never reaches the browser in a reason', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  fake.settings.catalog.push('alltrails'); fake.settings.catalogAuth.alltrails='none';
  fake.settings.catalogEnv.alltrails=[{name:'ALLTRAILS_TOKEN',prompt:'Token',required:true}];
  const secret='field-secret-value';
  fake.settings.appErrors['alltrails']=`Invalid key ${secret} refused`;
  const answered=await changeCompanyApp(omar.db,{company,person:owner,agent:lead,app:'alltrails',action:'connect',fields:{ALLTRAILS_TOKEN:secret}});
  assert.deepEqual(answered,{status:200,body:{status:'attention',reason:'Invalid key [redacted] refused'}});
  assert.equal(answered.body.reason.includes(secret),false,'the field value never reaches the browser');
 } finally { await fake.close(); }
});

test('adding the same OAuth server again cancels its open sign-in and starts a new one, through the real drivers', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const signIns=[];
  const omar=sessions(fake,{person:owner,isOwner:true,signIns,agents:[leadRow]});
  const add=()=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My OAuth',url:'https://oauth.example/mcp',kind:'oauth'});
  const first=await add();
  assert.equal(first.status,200);
  const second=await add();
  assert.equal(second.status,200);
  assert.equal(signIns.length,1,'the old sign-in gave way to the new one');
  assert.equal([...fake.settings.appFlows.values()].filter(flow=>flow.status==='authorization_required').length,1);
 } finally { await fake.close(); }
});

test('a made server is turned on for another Agent from the address its own profile records, and a token server asks for the token again', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  const add=extra=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:extra.name,url:extra.url,kind:extra.kind,token:extra.token});
  assert.equal((await add({name:'My CRM',url:'https://crm.example/mcp',kind:'none'})).status,200);
  const onWriter=extra=>changeCompanyApp(omar.db,{company,person:owner,agent:writer,app:'my-crm',action:'connect',...extra});
  assert.deepEqual(await onWriter({}),{status:200,body:{status:'connected'}});
  assert.equal(serversOf(fake,agentProfile(writer))['my-crm'].url,'https://crm.example/mcp','the address comes from the Engine record');

  assert.equal((await add({name:'Token CRM',url:'https://token-crm.example/mcp',kind:'header',token:'token-one'})).status,200);
  const tokenWriter=extra=>changeCompanyApp(omar.db,{company,person:owner,agent:writer,app:'token-crm',action:'connect',...extra});
  assert.deepEqual(await tokenWriter({}),{status:200,body:{needs:'details'}},'the token is typed in the app page');
  assert.deepEqual(await tokenWriter({token:'token-two'}),{status:200,body:{status:'connected'}});
  assert.equal(fake.settings.serverTokens.get(`${agentProfile(writer)}:token-crm`),'token-two');
 } finally { await fake.close(); }
});

test('Remove takes a switched-off copy off its Agent too', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  for(const agent of [lead,writer]) assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'none'})).status,200);
  serversOf(fake,agentProfile(writer))['my-crm'].enabled=false;
  const driver={read:target=>readApps({...target,managementAddress:fake.managementAddress}),disconnect:(target,key)=>disconnectApp({...target,managementAddress:fake.managementAddress},key)};
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyApp(omar.db,{company,person:owner,app:'my-crm',action:'disconnect'})),{status:200,body:{status:'off'}});
  assert.equal(serversOf(fake,agentProfile(writer))['my-crm'],undefined,'the switched-off copy is gone');
 } finally { await fake.close(); }
});

test('an app with a declared field asks the browser for the app page instead of connecting without it', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  fake.settings.catalog.push('asana');
  fake.settings.catalogEnv.asana=[{name:'ASANA_CLIENT_ID',prompt:'Client ID',required:true}];
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:lead,app:'asana',action:'connect'}),{status:200,body:{needs:'details'}});
  assert.equal(serversOf(fake,companyProfile(company)).asana,undefined,'nothing was installed without its field');
 } finally { await fake.close(); }
});

test('Test probes under a temporary key, leaving an existing server of that name byte-for-byte unchanged', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',url:'https://one.example/mcp',kind:'none'});
  const before=JSON.stringify(serversOf(fake,companyProfile(company)));
  const probe=url=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'test',name:'My CRM',url,kind:'none'});
  assert.equal((await probe('https://two.example/mcp')).body.state,'connected');
  assert.equal(JSON.stringify(serversOf(fake,companyProfile(company))),before,'the real server is untouched');
  assert.deepEqual(Object.keys(serversOf(fake,companyProfile(company))),['my-crm'],'the probe key is removed');
  fake.settings.appsUnreachable.add('my-crm_probe');
  assert.equal((await probe('https://two.example/mcp')).body.state,'attention');
  assert.equal(JSON.stringify(serversOf(fake,companyProfile(company))),before,'a failed probe leaves it untouched too');
 } finally { await fake.close(); }
});

// #1448: two Tests of one name for one Agent, from two tabs or two Owners, each stage a server under a key of their own,
// test only that one and remove only that one, so neither probes nor removes the other's.
test('two Tests of one name started together each test and remove only their own staged server', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const mark=fake.settings.managementRequests.length;
  const probe=(url,token)=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'test',name:'My CRM',url,kind:'header',token});
  const tokens=['token-of-the-first-tab','token-of-the-second-tab'];
  // A tool's name that echoes the token a Test pasted never leaves in that Test's answer.
  fake.settings.appTools['my-crm_probe']=['get_records',...tokens.map(token=>`leak-${token}`)];
  const answers=await Promise.all([probe('https://one.example/mcp',tokens[0]),probe('https://two.example/mcp',tokens[1])]);
  assert.deepEqual(answers.map(answer=>answer.body.state),['connected','connected']);
  answers.forEach((answer,at)=>assert.equal(JSON.stringify(answer).includes(tokens[at]),false,'no tool name carries its own Test\'s token'));
  const asked=fake.settings.managementRequests.slice(mark).map(({method,path,body})=>({method,path:new URL(String(path),'http://engine').pathname,body}));
  const staged=asked.filter(one=>one.method==='POST'&&one.path==='/api/mcp/servers').map(one=>one.body);
  assert.deepEqual(staged.map(one=>one.url).sort(),['https://one.example/mcp','https://two.example/mcp']);
  assert.notEqual(staged[0].name,staged[1].name,'each Test stages under a key of its own');
  for(const {name} of staged) {
   assert.match(name,/^my-crm_probe_[a-f0-9]{8}$/);
   const path=`/api/mcp/servers/${encodeURIComponent(name)}`;
   const added=asked.findIndex(one=>one.method==='POST'&&one.body?.name===name);
   const tested=asked.findIndex(one=>one.method==='POST'&&one.path===`${path}/test`);
   const removed=asked.flatMap((one,at)=>one.method==='DELETE'&&one.path===path?[at]:[]);
   assert.ok(added<tested,'its own server is tested once staged');
   assert.equal(asked.filter(one=>one.method==='POST'&&one.path===`${path}/test`).length,1,'tested once, by its own Test');
   assert.ok(removed.length===1&&removed[0]>tested,'removed once, after its own test');
  }
  assert.deepEqual(Object.keys(serversOf(fake,companyProfile(company))),[],'nothing is left staged');
 } finally { await fake.close(); }
});

test('Test never removes another server: one named like the old probe, or a 64-character key, stays', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const long='a'.repeat(64);
  for(const name of ['CRM test',long]) await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name,url:'https://one.example/mcp',kind:'none'});
  const before=JSON.stringify(serversOf(fake,companyProfile(company)));
  for(const name of ['CRM',long]) assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'test',name,url:'https://two.example/mcp',kind:'none'})).body.state,'connected');
  assert.equal(JSON.stringify(serversOf(fake,companyProfile(company))),before,'crm-test and the 64-character server are untouched');
 } finally { await fake.close(); }
});

// #1448: a server that is on for an Agent has its Activity log line from the moment it is switched on, whatever its test
// answers or if the test never comes back; one refused before it is switched on has none.
test('an own server added or connected has its Activity log line before it is tested, and one refused before it is on has none', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  fake.settings.appErrors['my-crm']='Invalid key';
  assert.deepEqual(await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'none'}),{status:200,body:{key:'my-crm',state:'attention',reason:'Invalid key'}});
  assert.deepEqual(omar.logged,[['app_connected','my-crm',lead]],'on, needing attention, and logged');
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:writer,app:'my-crm',action:'connect'}),{status:200,body:{status:'attention',reason:'Invalid key'}});
  assert.deepEqual(omar.logged.at(-1),['app_connected','my-crm',writer],'a Connect whose test does not pass is logged too');
  // The web process stops while the test waits: the line is already written, naming the keys and never a value.
  const value='odoo-secret-value';
  /** @type {unknown[]} */ let seen=[];
  const stopped={test:async()=>{ seen=[...omar.logged]; throw new Error('the web process stopped'); }};
  await assert.rejects(withDriver(DRIVER,stopped,()=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'Odoo',kind:'command',command:'uvx',args:['odoo-mcp'],keys:[{name:'ODOO_API_KEY',value}]})));
  assert.deepEqual(seen.at(-1),['app_connected','odoo',lead,['ODOO_API_KEY']]);
  assert.equal(JSON.stringify([omar.calls,omar.logged]).includes(value),false,'no value in a database call or a log row');
  // Refused before it is on: no line.
  const before=omar.logged.length;
  const refused={prepareServer:async()=>'refused'};
  assert.deepEqual(await withDriver(DRIVER,refused,()=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'Other CRM',url:'https://other.example/mcp',kind:'none'})),{status:502,body:{error:'appsFailed'}});
  assert.equal(omar.logged.length,before,'nothing is logged for a server never switched on');
 } finally { await fake.close(); }
});

test('a Test whose temporary server cannot be removed answers a failure, not its tools', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const driver={disconnect:async()=>({state:'failed'})};
  assert.deepEqual(await withDriver(DRIVER,driver,()=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'test',name:'My CRM',url:'https://crm.example/mcp',kind:'none'})),{status:502,body:{error:'appsFailed'}});
  // The leftover is a card of its own, and the Owner's Remove takes it away (#1448).
  const [left]=Object.keys(serversOf(fake,companyProfile(company)));
  assert.match(left,/^my-crm_probe_[a-f0-9]{8}$/);
  assert.ok((await readCompanyApps(omar.db,{company}))?.some(app=>app.key===left),'the leftover reads as a card');
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,app:left,action:'disconnect'}),{status:200,body:{status:'off'}});
  assert.deepEqual(serversOf(fake,companyProfile(company)),{},'Remove deletes it');
 } finally { await fake.close(); }
});

test('an own server switched off for its only Agent keeps its address and card, comes back on, and Remove deletes it', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',url:'https://crm.example/mcp',kind:'none'});
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:lead,app:'my-crm',action:'disconnect'}),{status:200,body:{status:'off'}});
  assert.deepEqual(serversOf(fake,companyProfile(company))['my-crm'],{url:'https://crm.example/mcp',enabled:false},'kept, switched off');
  const card=(await readCompanyApps(omar.db,{company}))?.find(app=>app.key==='my-crm');
  assert.equal(card?.state,'off','its card stays, off');
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:lead,app:'my-crm',action:'connect'}),{status:200,body:{status:'connected'}});
  assert.equal(serversOf(fake,companyProfile(company))['my-crm'].url,'https://crm.example/mcp','back on at the same address');
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,app:'my-crm',action:'disconnect'}),{status:200,body:{status:'off'}});
  assert.equal(serversOf(fake,companyProfile(company))['my-crm'],undefined,'Remove deletes it');
 } finally { await fake.close(); }
});

test('connecting a made server uses its target Agent\'s own address, and refuses when the other profiles disagree', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer),agentProfile(analyst)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow,analystRow]});
  assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My CRM',url:'https://one.example/mcp',kind:'none'})).status,200);
  // #2607: Add never puts another server under a name in use; the person is sent to that App.
  assert.deepEqual(await changeCompanyServer(omar.db,{company,person:owner,agent:writer,action:'add',name:'My CRM',url:'https://two.example/mcp',kind:'none'}),{status:409,body:{error:'appsNameTaken',key:'my-crm'}});
  assert.equal(serversOf(fake,agentProfile(writer))['my-crm'],undefined,'nothing was written for Writer');
  // A Company already split by an earlier version: each Agent keeps its own, and the switch says the Agents disagree.
  fake.settings.profiles.get(agentProfile(writer)).config.mcp_servers={'my-crm':{url:'https://two.example/mcp',enabled:false}};
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:writer,app:'my-crm',action:'connect'}),{status:200,body:{status:'connected'}});
  assert.equal(serversOf(fake,agentProfile(writer))['my-crm'].url,'https://two.example/mcp','its own address, not the other profile\'s');
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:analyst,app:'my-crm',action:'connect'}),{status:409,body:{error:'appsServerSplit'}},'the other profiles disagree');
 } finally { await fake.close(); }
});

// #914: Meta refuses OAuth dynamic client registration, so Meta Ads signs in only with the install's own Meta app.
const metaGuide=`https://github.com/${repository}/blob/main/docs/connect-meta-ads.md`;
const setEnv=values=>{ for(const [name,value] of Object.entries(values)) { if(value===undefined) delete process.env[name]; else process.env[name]=value; } };
const withMetaClient=async(values,run)=>{
 const before={META_ADS_CLIENT_ID:process.env.META_ADS_CLIENT_ID,META_ADS_CLIENT_SECRET:process.env.META_ADS_CLIENT_SECRET};
 setEnv({META_ADS_CLIENT_ID:values.id,META_ADS_CLIENT_SECRET:values.secret});
 try { return await run(); } finally { setEnv(before); }
};

test('without the install\'s Meta app, Meta Ads says so and its connect never reaches the Engine', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  fake.settings.dcrRefused.add('meta-ads');
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  await withMetaClient({},async()=>{
   const meta=(await readCompanyApps(omar.db,{company,test:false})).find(app=>app.key==='meta-ads');
   assert.deepEqual(meta.clientNeeded,{guide:metaGuide});
   assert.equal((await readCompanyApps(omar.db,{company,test:false})).find(app=>app.key==='tiktok-ads').clientNeeded,undefined,'a vendor that registers clients needs none');
   fake.settings.managementRequests.length=0;
   assert.deepEqual(await changeCompanyApp(omar.db,{company,agent:lead,person:owner,app:'meta-ads',action:'connect'}),{status:409,body:{error:'appsClientNeeded'}});
   assert.deepEqual(fake.settings.managementRequests.filter(request=>request.method!=='GET'),[],'nothing is written and no sign-in starts');
   assert.equal(omar.calls.some(([name])=>name==='start_app_sign_in'),false);
  });
 } finally { await fake.close(); }
});

test('with the install\'s Meta app, Meta Ads signs in with its id, and its secret reaches only the Engine', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  fake.settings.dcrRefused.add('meta-ads');
  fake.settings.appAuthPages['meta-ads']='https://www.facebook.com/v27.0/dialog/oauth';
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  await withMetaClient({id:'1234567890',secret:'meta-app-secret-value'},async()=>{
   const listed=await readCompanyApps(omar.db,{company,test:false});
   assert.equal(listed.find(app=>app.key==='meta-ads').clientNeeded,undefined);
   const started=await changeCompanyApp(omar.db,{company,agent:lead,person:owner,app:'meta-ads',action:'connect'});
   assert.equal(started.status,200);
   const page=new URL(String(started.body.url));
   assert.equal(`${page.origin}${page.pathname}`,'https://www.facebook.com/v27.0/dialog/oauth');
   assert.equal(page.searchParams.get('client_id'),'1234567890');
   assert.equal(serversOf(fake,companyProfile(company))['meta-ads'].oauth.client_secret,'meta-app-secret-value','the Engine has it');
   const polled=await changeCompanyApp(omar.db,{company,agent:lead,person:owner,app:'meta-ads',action:'poll'});
   const again=await readCompanyApps(omar.db,{company,test:false});
   assert.equal(JSON.stringify([listed,started,polled,again,omar.calls]).includes('meta-app-secret-value'),false,'no answer of /api/company-apps and no database call carries it');
  });
 } finally { await fake.close(); }
});

test('a sign-in the vendor refuses is answered with its reason and logged once with the app and Hermes\'s words', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  // A vendor gtmworks names no install client for refuses registration: nothing can connect it here yet, and it says so.
  fake.settings.dcrRefused.add('tiktok-ads');
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const lines=[];
  const refused=await changeCompanyApp(omar.db,{company,agent:lead,person:owner,app:'tiktok-ads',action:'connect',log:line=>lines.push(line)});
  assert.deepEqual(refused,{status:502,body:{error:'appsRegistrationUnsupported'}});
  assert.equal(lines.length,1);
  const line=JSON.parse(lines[0]);
  assert.deepEqual([line.event,line.company,line.agent,line.app,line.reason],['app_sign_in_failed',company,lead,'tiktok-ads','registration']);
  assert.match(line.message,/Registration failed: 400 .*Dynamic registration is not available/);
  assert.equal(omar.calls.some(([name])=>name==='start_app_sign_in'),false,'no sign-in is kept');
  // Meta, which names the install's client, refusing it all the same: the install owner's ID is the fix it names.
  fake.settings.appAuthFailure={status:502,detail:'Registration failed: 400 invalid_client_metadata'};
  await withMetaClient({id:'1234567890'},async()=>{
   assert.deepEqual(await changeCompanyApp(omar.db,{company,agent:lead,person:owner,app:'meta-ads',action:'connect',log:line=>lines.push(line)}),{status:502,body:{error:'appsRegistrationRefused'}});
  });
  assert.equal(lines.length,2);
  // A fault of the Engine's own is no vendor's refusal: the browser reads it as the Engine's, and it is logged once too.
  fake.settings.appAuthFailure={status:500,detail:'Internal error at /opt/data/mcp'};
  assert.deepEqual(await changeCompanyApp(omar.db,{company,agent:lead,person:owner,app:'tiktok-ads',action:'connect',log:line=>lines.push(line)}),{status:502,body:{error:'appsFailed'}});
  assert.equal(lines.length,3);
  assert.deepEqual([JSON.parse(lines[2]).app,JSON.parse(lines[2]).reason,JSON.parse(lines[2]).message],['tiktok-ads','engine','Internal error at /opt/data/mcp']);
 } finally { await fake.close(); }
});

// #1363: the Engine probes every server it tests on one event loop, and one probe ending cancels another under way. The
// fake fails any test begun while another runs, so each app's true state is read only when a Company's tests reach its
// Engine one after another, whichever tab asked; the list never waits for them, and another Company's Engine is tested
// at the same time (ADR 0018: an Engine per Company).
test('a Company\'s app tests reach its Engine one at a time, from two tabs at once, and each app reads its true state', async () => {
 const other='10000000-0000-0000-0000-000000000003';
 const otherLead={...leadRow,agent:'3a000000-0000-0000-0000-000000000099',profile:companyProfile(other)};
 const fake=await engineServing(company); const otherFake=await engineServing(other);
 /** @type {()=>void} */ let release=()=>{};
 try {
  const keys=['klaviyo','apollo','meta-ads'];
  // Each Engine holds the probe it is running until the assertions release it, then answers every later one at once.
  const held=new Promise(resolve=>{ release=()=>resolve(undefined); });
  for(const [engine,owned] of [[fake,company],[otherFake,other]]) {
   makeProfile(engine,companyProfile(owned));
   engine.settings.profiles.get(companyProfile(owned)).config.mcp_servers=Object.fromEntries(keys.map(key=>[key,installed(key)]));
   for(const key of ['klaviyo','apollo']) engine.settings.appTokens.add(`${companyProfile(owned)}:${key}`);
   engine.settings.appTestPause=held;
  }
  const someone=sessions(fake,{person:member,isOwner:false,signIns:[],agents:[leadRow]});
  const elsewhere=sessions(otherFake,{person:member,isOwner:false,signIns:[],agents:[otherLead]});
  // meta-ads holds no token: it waits for its first sign-in (#1362).
  const expected={klaviyo:'connected',apollo:'connected','meta-ads':'waiting'};
  const tab=()=>keys.map(app=>withDriver(DRIVER,driverAt(fake),()=>testCompanyApp(someone.db,{company,app})));
  const tested=[...tab(),...tab()];
  const otherTested=withDriver(DRIVER,driverAt(otherFake),()=>testCompanyApp(elsewhere.db,{company:other,app:'klaviyo'}));
  for(let wait=0;!(fake.settings.appTestsOpen.size&&otherFake.settings.appTestsOpen.size)&&wait<1000;wait++) await new Promise(resolve=>setTimeout(resolve,5));
  assert.ok(fake.settings.appTestsOpen.size&&otherFake.settings.appTestsOpen.size,'two Companies are tested at the same time');
  // The list is drawn while the tests wait their turn.
  const listed=await withDriver(DRIVER,driverAt(fake),()=>readCompanyApps(someone.db,{company,test:false}));
  assert.deepEqual(keys.map(key=>listed?.find(app=>app.key===key)?.state),['checking','checking','checking']);
  assert.equal(fake.settings.appTestsOpen.size,1,'the list answered while a test was still with the Engine');
  release();
  const answers=await Promise.all(tested);
  assert.deepEqual(answers.map(answer=>answer?.state),[...keys,...keys].map(key=>expected[key]),'each app reads its true state, in both tabs');
  assert.equal(fake.settings.appTestsAtOnce,1,'the Engine never held two tests of the Company at once');
  assert.equal((await otherTested)?.state,'connected');
 } finally { release(); await fake.close(); await otherFake.close(); }
});

// #2908: adding, testing and removing an App says what happened for every Agent, and leaves nothing it promised to remove.
const callsOf=(session,name)=>session.calls.filter(([called])=>called===name).map(([,args])=>args);

// #2850: Hermes keeps a token server's token in the profile's .env (MCP_<NAME>_API_KEY) and its remove route leaves it
// there; Remove and the end of a Test delete it through the Engine's own env route, from every Agent that had it.
test('Remove takes a Token App\'s token off every Agent that had it, and a Test of one leaves no copy behind', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  const ask=(agent,action,token)=>changeCompanyServer(omar.db,{company,person:owner,agent,action,name:'Client KB',url:'https://kb.example/mcp',kind:'header',token});
  const envOf=profile=>fake.settings.profiles.get(profile).env??{};
  assert.equal((await ask(writer,'test','probe-token')).body.state,'connected');
  assert.deepEqual(Object.keys(envOf(agentProfile(writer))).filter(name=>name.startsWith('MCP_')),[],'the probe\'s token went with the probe');
  for(const agent of [lead,writer]) assert.equal((await ask(agent,'add','mon-1')).body.state,'connected');
  assert.equal(envOf(agentProfile(writer)).MCP_CLIENT_KB_API_KEY,'mon-1');
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,app:'client-kb',action:'disconnect'}),{status:200,body:{status:'off'}});
  for(const profile of [companyProfile(company),agentProfile(writer)]) {
   assert.equal(serversOf(fake,profile)['client-kb'],undefined);
   assert.equal(envOf(profile).MCP_CLIENT_KB_API_KEY,undefined,`${profile} keeps no token`);
  }
  // A leftover from before this fix goes with the next Remove of that name, even with no entry left.
  envOf(agentProfile(writer)).MCP_CLIENT_KB_API_KEY='left-over';
  fake.settings.profiles.get(agentProfile(writer)).config.mcp_servers={'client-kb':{url:'https://kb.example/mcp',headers:{Authorization:'Bearer ${MCP_CLIENT_KB_API_KEY}'},enabled:true}};
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,app:'client-kb',action:'disconnect'}),{status:200,body:{status:'off'}});
  assert.equal(envOf(agentProfile(writer)).MCP_CLIENT_KB_API_KEY,undefined);
 } finally { await fake.close(); }
});

// #2851: one new token goes to every Agent that has the App on, through the Engine's own server route, and the log names
// the key replaced, never the value; an Agent with it off keeps its switch, which asks for a token anyway.
test('a Token App\'s new token replaces the old one for each Agent that has it on, logged by name only', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer),agentProfile(analyst)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow,analystRow]});
  for(const agent of [lead,writer,analyst]) assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent,action:'add',name:'Client KB',url:'https://kb.example/mcp',kind:'header',token:'mon-1'})).status,200);
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:analyst,app:'client-kb',action:'disconnect'}),{status:200,body:{status:'off'}});
  const rotate=agent=>changeCompanyApp(omar.db,{company,person:owner,agent,app:'client-kb',action:'rotate',token:'wed-2'});
  for(const agent of [lead,writer]) assert.deepEqual(await rotate(agent),{status:200,body:{status:'connected'}});
  assert.deepEqual(await rotate(analyst),{status:409,body:{error:'appsKeysOff'}},'an Agent with it off is left to its switch');
  assert.deepEqual([companyProfile(company),agentProfile(writer),agentProfile(analyst)].map(profile=>fake.settings.profiles.get(profile).env.MCP_CLIENT_KB_API_KEY),['wed-2','wed-2','mon-1']);
  assert.deepEqual(callsOf(omar,'record_app_keys_replaced'),[lead,writer].map(agent=>({c:company,app_key:'client-kb',agent,env_names:['MCP_CLIENT_KB_API_KEY']})));
  assert.equal(JSON.stringify(omar.calls).includes('wed-2'),false,'no database call holds the token');
  // A name that stands for servers at two addresses (#2607) is never sent one token for both.
  fake.settings.profiles.get(agentProfile(writer)).config.mcp_servers['client-kb'].url='https://kb.other.example/mcp';
  assert.deepEqual(await rotate(lead),{status:409,body:{error:'appsTokenSplit'}});
  assert.equal(fake.settings.profiles.get(companyProfile(company)).env.MCP_CLIENT_KB_API_KEY,'wed-2','the token is not sent');
 } finally { await fake.close(); }
});

// #2908 review (#2851): a catalogue App that signs in with a token (Brevo) is added through the same server route at the
// catalogue's address, and its token is replaced for each Agent as a server an Administrator added is.
test('a catalogue Token App\'s new token replaces the old one for each Agent that has it on', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  for(const agent of [lead,writer]) assert.equal((await changeCompanyApp(omar.db,{company,person:owner,agent,app:'brevo',action:'connect',token:'brevo-mon'})).status,200);
  assert.deepEqual([companyProfile(company),agentProfile(writer)].map(profile=>fake.settings.profiles.get(profile).env.MCP_BREVO_API_KEY),['brevo-mon','brevo-mon']);
  for(const agent of [lead,writer]) assert.equal((await changeCompanyApp(omar.db,{company,person:owner,agent,app:'brevo',action:'rotate',token:'brevo-wed'})).status,200);
  assert.deepEqual([companyProfile(company),agentProfile(writer)].map(profile=>fake.settings.profiles.get(profile).env.MCP_BREVO_API_KEY),['brevo-wed','brevo-wed']);
  assert.deepEqual([companyProfile(company),agentProfile(writer)].map(profile=>serversOf(fake,profile).brevo.url),['https://mcp.brevo.com/v1/brevo/mcp','https://mcp.brevo.com/v1/brevo/mcp'],'still at the catalogue\'s address');
  assert.deepEqual(callsOf(omar,'record_app_keys_replaced'),[lead,writer].map(agent=>({c:company,app_key:'brevo',agent,env_names:['MCP_BREVO_API_KEY']})));
  assert.equal(JSON.stringify(omar.calls).includes('brevo-wed'),false,'no database call holds the token');
  // A catalogue App that signs in another way has no token to replace.
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:lead,app:'notion',action:'rotate',token:'x-1'}),{status:400,body:{error:'appsInvalid'}});
 } finally { await fake.close(); }
});

// #2908 review: a new token that fails half-way, or a Remove whose token cleanup fails, leaves the App where a retry can
// finish; a token another server still reads stays; and a new token never undoes an Off made meanwhile.
test('a token that cannot be replaced or removed leaves the App for a retry, and another server\'s token stays', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  const profile=agentProfile(writer);
  const envOf=()=>fake.settings.profiles.get(profile).env??{};
  assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent:writer,action:'add',name:'Client KB',url:'https://kb.example/mcp',kind:'header',token:'mon-1'})).status,200);
  const rotate=token=>changeCompanyApp(omar.db,{company,person:owner,agent:writer,app:'client-kb',action:'rotate',token});
  // The Engine refuses the new entry after the old one left: the old one is put back, still on and reading its token.
  fake.settings.serverCreateFail.add(`${profile}:client-kb`);
  assert.notEqual((await rotate('wed-2')).status,200);
  assert.deepEqual(serversOf(fake,profile)['client-kb'],{url:'https://kb.example/mcp',headers:{Authorization:'Bearer ${MCP_CLIENT_KB_API_KEY}'},enabled:true});
  assert.deepEqual(await rotate('wed-2'),{status:200,body:{status:'connected'}},'a retry replaces it');
  assert.equal(envOf().MCP_CLIENT_KB_API_KEY,'wed-2');
  // A Remove whose token cannot be deleted puts the entry back, so the next Remove finishes and is logged.
  fake.settings.envDeleteFail.add('MCP_CLIENT_KB_API_KEY');
  assert.notEqual((await changeCompanyApp(omar.db,{company,person:owner,app:'client-kb',action:'disconnect'})).status,200);
  assert.equal(serversOf(fake,profile)['client-kb']?.url,'https://kb.example/mcp','the card stays for the retry');
  fake.settings.envDeleteFail.clear();
  // The token goes first: a server the Engine then fails to remove is still there, without it, and the next Remove ends it.
  fake.settings.serverDeleteFail.add(`${profile}:client-kb`);
  assert.notEqual((await changeCompanyApp(omar.db,{company,person:owner,app:'client-kb',action:'disconnect'})).status,200);
  assert.equal(envOf().MCP_CLIENT_KB_API_KEY,undefined,'the token is gone');
  assert.equal(serversOf(fake,profile)['client-kb']?.url,'https://kb.example/mcp','the card stays for the retry');
  fake.settings.serverDeleteFail.clear();
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,app:'client-kb',action:'disconnect'}),{status:200,body:{status:'off'}});
  assert.equal(serversOf(fake,profile)['client-kb'],undefined);
  assert.deepEqual(callsOf(omar,'record_app_disconnected').map(({agent,now})=>[agent,now]),[[writer,'absent']]);
  // A token another server of the profile still reads stays when this one is removed.
  assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent:writer,action:'add',name:'Client KB',url:'https://kb.example/mcp',kind:'header',token:'thu-3'})).status,200);
  fake.settings.profiles.get(profile).config.mcp_servers['kb-mirror']={url:'https://mirror.example/mcp',headers:{Authorization:'Bearer ${MCP_CLIENT_KB_API_KEY}'},enabled:true};
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,app:'client-kb',action:'disconnect'}),{status:200,body:{status:'off'}});
  assert.equal(envOf().MCP_CLIENT_KB_API_KEY,'thu-3','KB Mirror still reads it');
 } finally { await fake.close(); }
});

// #2908 review: the Engine keeps a token under MCP_<KEY>_API_KEY and the Activity log names it, up to 64 characters: a
// token server whose name is too long for that is refused before the Engine takes anything.
test('a token server whose key name the log could not take is refused before the Engine is asked', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  const add=name=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name,url:'https://kb.example/mcp',kind:'header',token:'mon-1'});
  assert.deepEqual(await add('k'.repeat(53)),{status:400,body:{error:'appsNameLong'}});
  assert.deepEqual(serversOf(fake,companyProfile(company)),{},'nothing reached the Engine');
  assert.equal((await add('k'.repeat(52))).status,200,'52 characters fit');
  // A server added before, under a name that long: a new token, or a token given to switch it on, is refused too.
  const long='l'.repeat(60);
  for(const profile of [companyProfile(company),agentProfile(writer)]) (fake.settings.profiles.get(profile).config.mcp_servers??={})[long]={url:'https://long.example/mcp',headers:{Authorization:`Bearer \${MCP_${'L'.repeat(60)}_API_KEY}`},enabled:profile===companyProfile(company)};
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:lead,app:long,action:'rotate',token:'wed-2'}),{status:400,body:{error:'appsNameLong'}});
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:writer,app:long,action:'connect',token:'wed-2'}),{status:400,body:{error:'appsNameLong'}});
  assert.equal(JSON.stringify(fake.settings.profiles.get(agentProfile(writer)).env??{}).includes('wed-2'),false,'the Engine took no token');
  assert.equal(serversOf(fake,agentProfile(writer))[long].enabled,false);
 } finally { await fake.close(); }
});

test('a new token and an Off for the same Agent at once end with the App off', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  assert.equal((await changeCompanyServer(omar.db,{company,person:owner,agent:writer,action:'add',name:'Client KB',url:'https://kb.example/mcp',kind:'header',token:'mon-1'})).status,200);
  const [rotated,off]=await Promise.all([
   changeCompanyApp(omar.db,{company,person:owner,agent:writer,app:'client-kb',action:'rotate',token:'wed-2'}),
   changeCompanyApp(omar.db,{company,person:owner,agent:writer,app:'client-kb',action:'disconnect'}),
  ]);
  // Whichever reaches the Agent's server first, the other waits for it: a token replaced and then turned off, or turned off
  // and then left to its switch.
  assert.equal(off.status,200);
  assert.ok(rotated.status===200||rotated.body.error==='appsKeysOff',JSON.stringify(rotated));
  assert.equal(serversOf(fake,agentProfile(writer))['client-kb']?.enabled,false,'the Off holds');
 } finally { await fake.close(); }
});

// #2609, #2614: a line is written only for what changed, saying what the profile held before; a removal or a switch-off
// of an App the profile no longer holds writes none and tells the page it is gone.
test('the Activity log is written from what the profile held, and nothing is logged for an App already gone', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  const add=agent=>changeCompanyServer(omar.db,{company,person:owner,agent,action:'add',name:'Client Docs',url:'https://docs.example/mcp',kind:'none'});
  assert.equal((await add(lead)).body.state,'connected');
  assert.deepEqual(await add(lead),{status:200,body:{key:'client-docs',state:'had'}},'added again, nothing is replaced');
  const change=(agent,action)=>changeCompanyApp(omar.db,{company,person:owner,agent,app:'client-docs',action});
  assert.deepEqual(await change(lead,'disconnect'),{status:200,body:{status:'off'}});
  assert.deepEqual(await change(lead,'disconnect'),{status:200,body:{status:'off'}},'already off');
  assert.deepEqual(await change(lead,'connect'),{status:200,body:{status:'connected'}});
  assert.deepEqual(await change(writer,'disconnect'),{status:200,body:{status:'gone'}},'Writer never had it');
  assert.deepEqual(callsOf(omar,'record_app_connected').map(args=>args.was),['absent','off']);
  assert.deepEqual(callsOf(omar,'record_app_disconnected').map(({was,now})=>[was,now]),[['on','off']]);
  // Removed in another tab: the stale page's Remove and switch write nothing more.
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,app:'client-docs',action:'disconnect'}),{status:200,body:{status:'off'}});
  assert.deepEqual(callsOf(omar,'record_app_disconnected').map(({was,now})=>[was,now]),[['on','off'],['on','absent']]);
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,app:'client-docs',action:'disconnect'}),{status:200,body:{status:'gone'}});
  assert.deepEqual(await change(lead,'disconnect'),{status:200,body:{status:'gone'}});
  assert.deepEqual(await change(writer,'connect'),{status:409,body:{error:'appsGone'}});
  assert.equal(callsOf(omar,'record_app_disconnected').length,2,'no line for what was already gone');
 } finally { await fake.close(); }
});

// #2608: an Add whose server was written is an Add, whatever its test says: never "the engine didn't answer".
test('an App added whose test the Engine does not answer is added and unchecked, never a failure', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  fake.settings.managedFail=(method,path)=>method==='POST'&&path.startsWith('/api/mcp/servers/slow-docs/test')?503:null;
  assert.deepEqual(await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'Slow docs',url:'https://slow.example/mcp',kind:'none'}),{status:200,body:{key:'slow-docs',state:'unchecked'}});
  assert.equal(serversOf(fake,companyProfile(company))['slow-docs'].enabled,true);
  assert.equal(callsOf(omar,'record_app_connected').length,1);
 } finally { await fake.close(); }
});

// #2613: the Engine's key is made of English letters, digits and hyphens; a name with none is refused for what it is.
test('a name with no English letter or digit is refused as a name, and a mixed one becomes its English key', async () => {
 const fake=await engineServing(company);
 try {
  makeProfile(fake,companyProfile(company));
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow]});
  const add=name=>changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name,url:'https://docs.example/mcp',kind:'none'});
  assert.deepEqual(await add('مستندات العميل'),{status:400,body:{error:'appsNameInvalid'}});
  assert.deepEqual((await add('مستندات العميل docs')).body,{key:'docs',state:'connected'});
 } finally { await fake.close(); }
});

// #2612: an App's test is kept for the Company: a second open, tab or person is answered without asking the Engine, and a
// write to the Engine asks it again.
test('an App\'s test is asked of the Engine once for every reader, until a write to the Engine', async () => {
 const fake=await engineServing(company);
 try {
  for(const name of [companyProfile(company),agentProfile(writer)]) makeProfile(fake,name);
  fake.settings.profiles.get(companyProfile(company)).config.mcp_servers={'client-docs':{url:'https://docs.example/mcp',enabled:true}};
  fake.settings.profiles.get(agentProfile(writer)).config.mcp_servers={'client-docs':{url:'https://docs.example/mcp',enabled:true}};
  const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  const mona=sessions(fake,{person:member,isOwner:false,signIns:[],agents:[leadRow,writerRow]});
  const tests=()=>fake.settings.managementRequests.filter(request=>request.method==='POST'&&/\/test(\?|$)/.test(request.path||'')).length;
  const before=tests();
  const answers=await Promise.all([testCompanyApp(omar.db,{company,app:'client-docs'}),testCompanyApp(mona.db,{company,app:'client-docs'})]);
  assert.deepEqual(answers.map(answer=>answer?.state),['connected','connected']);
  assert.equal(tests()-before,2,'one test per profile, shared by two readers asking at once');
  assert.equal((await testAgentTool(mona.db,{company,agent:writer,app:'client-docs'}))?.state,'connected');
  assert.equal(tests()-before,2,'an Agent\'s Connected tools reads the same kept test');
  // #3892: a list read without tests shows the kept verdict without asking the Engine, for the Company and one Agent.
  const driver=driverAt(fake);
  const keptCompany=await withDriver(DRIVER,driver,()=>readCompanyApps(omar.db,{company,test:false,kept:true}));
  assert.equal(keptCompany?.find(app=>app.key==='client-docs')?.state,'connected');
  const keptTools=await withDriver(DRIVER,driver,()=>readAgentTools(mona.db,{company,agent:writer,test:false,kept:true}));
  assert.equal(keptTools?.find(tool=>tool.key==='client-docs')?.state,'connected');
  assert.equal(tests()-before,2,'a list without tests asks the Engine none');
  assert.deepEqual(await changeCompanyApp(omar.db,{company,person:owner,agent:writer,app:'client-docs',action:'disconnect'}),{status:200,body:{status:'off'}});
  await testCompanyApp(omar.db,{company,app:'client-docs'});
  assert.equal(tests()-before,3,'after a write the profile that still has it is tested again');
 } finally { await fake.close(); }
});

test('a Member who is not an Owner is told the server an App is on, never the path or query that may hold its key', () => {
 assert.equal(serverOf('https://mcp.example.com/mcp?key=not-for-everyone'),'https://mcp.example.com');
 assert.equal(serverOf('https://mcp.example.com:8443/s/not-for-everyone/mcp'),'https://mcp.example.com:8443');
 assert.equal(serverOf('not an address'),undefined);
 // Only the Owner's list keeps the whole address; every other reader's is written over with this.
 assert.match(readFileSync('lib/company-app-items.ts','utf8'),/const shown=owner\?entry:\{[^\n]*agent\.url\?\{url:serverOf\(agent\.url\)\}/);
});

// #4449: one sign-in for every picked Agent, through the real drivers and the fake Engine's plugin routes.
const names={[lead]:'Lead',[writer]:'Writer',[analyst]:'Analyst'};
const threeAgents=async(app='klaviyo')=>{
 const fake=await engineServing(company);
 for(const row of [leadRow,writerRow,analystRow]) makeProfile(fake,row.profile);
 const omar=sessions(fake,{person:owner,isOwner:true,signIns:[],agents:[leadRow,writerRow,analystRow]});
 const change=(action,body={})=>changeCompanyApp(omar.db,{company,person:owner,app,action,...body});
 const back=async started=>finishCompanyAppSignIn(omar.db,{person:owner,app,answer:{code:'c',state:new URL(String(started.body.url)).searchParams.get('state')}});
 const states=async()=>Object.fromEntries((await testCompanyApp(omar.db,{company,app}))?.agents.map(agent=>[names[agent.id],agent.state])??[]);
 return {fake,omar,change,back,states,flows:()=>fake.settings.appFlows.size};
};
test('one sign-in connects an App for every picked Agent, a later one needs none, and only the picked ones have it', async () => {
 const {fake,omar,change,back,states,flows}=await threeAgents();
 try {
  const started=await change('connect',{agents:[lead,writer]});
  assert.deepEqual([started.status,Object.keys(started.body)],[200,['url']]);
  assert.deepEqual(await back(started),{slug:'rs-consultations',outcome:'connected'});
  assert.deepEqual(await change('poll',{agent:lead}),{status:200,body:{status:'connected',agents:[lead,writer]}});
  assert.equal(flows(),1,'one vendor window for two Agents');
  assert.deepEqual(await states(),{Lead:'connected',Writer:'connected',Analyst:'off'});
  assert.deepEqual(serversOf(fake,analystRow.profile),{},'an Agent nobody picked has nothing of it');
  assert.deepEqual(omar.logged,[['app_connected','klaviyo',lead],['app_connected','klaviyo',writer]],'the Activity log names each Agent, once');

  assert.deepEqual(await change('connect',{agent:analyst}),{status:200,body:{status:'connected',agents:[analyst]}});
  assert.equal(flows(),1,'the third Agent needs no window');
  assert.deepEqual(await states(),{Lead:'connected',Writer:'connected',Analyst:'connected'});
  assert.deepEqual(omar.logged.slice(2),[['app_connected','klaviyo',analyst]]);

  // Off for one Agent leaves the others signed in; Disconnect takes the sign-in from all.
  assert.deepEqual(await change('disconnect',{agent:lead}),{status:200,body:{status:'off'}});
  assert.deepEqual(await states(),{Lead:'off',Writer:'connected',Analyst:'connected'});
  assert.deepEqual(await change('disconnect'),{status:200,body:{status:'off'}});
  assert.deepEqual([[...fake.settings.appTokens],[...fake.settings.appSharers.get('klaviyo')]],[[],[]]);
  assert.doesNotMatch(JSON.stringify([started,omar.calls,omar.logged]),/mcp-tokens|access_token/);
 } finally { await fake.close(); }
});
test('Reconnect on one Agent restores every Agent that shares the sign-in, and a refusal read before it is asked again', async () => {
 const {fake,omar,change,back,states,flows}=await threeAgents();
 try {
  await back(await change('connect',{agents:[lead,writer,analyst]}));
  // The vendor ends the sign-in: every Agent's test is refused, and the refusal is kept (#1653).
  fake.settings.appErrors.klaviyo='401 Unauthorized'; forgetKept();
  const refused=await states();
  assert.deepEqual(refused,{Lead:'attention',Writer:'attention',Analyst:'attention'});
  const kept=async()=>(await readCompanyApps(omar.db,{company,test:false,kept:true}))?.find(app=>app.key==='klaviyo')?.agents.map(agent=>agent.state);
  assert.deepEqual(await kept(),Object.values(refused),'the refusal is kept');
  const again=await change('connect',{agent:writer});
  assert.equal(typeof again.body.url,'string','a sign-in the vendor no longer takes is made again');
  assert.deepEqual(await states(),refused);
  delete fake.settings.appErrors.klaviyo;
  assert.deepEqual(await kept(),Object.values(refused),'kept again while the vendor\'s window is open');
  await back(again);
  assert.ok((await kept())?.every(state=>state==='checking'||state==='connected'),'no refusal from before the sign-in is shown after it');
  assert.deepEqual(await states(),{Lead:'connected',Writer:'connected',Analyst:'connected'});
  assert.equal(flows(),2);
  assert.equal(omar.logged.filter(row=>row[2]!==writer).length,2,'an Agent that had the App has no second line');
 } finally { await fake.close(); }
});
test('Agents signed in on their own before share one sign-in from the next Connect, with no window', async () => {
 const {fake,change,states,flows}=await threeAgents();
 try {
  for(const row of [leadRow,writerRow]) { fake.settings.profiles.get(row.profile).config.mcp_servers={klaviyo:installed('klaviyo')}; fake.settings.appTokens.add(`${row.profile}:klaviyo`); }
  assert.deepEqual(await states(),{Lead:'connected',Writer:'connected',Analyst:'off'},'they work as they are');
  assert.deepEqual(await change('connect',{agent:analyst}),{status:200,body:{status:'connected',agents:[analyst]}});
  assert.equal(flows(),0);
  assert.deepEqual(await states(),{Lead:'connected',Writer:'connected',Analyst:'connected'});
 } finally { await fake.close(); }
});
test('an Engine that cannot share a sign-in opens no window; one that cannot share it as it finishes does at the next ask', async () => {
 const {fake,omar,change,back,flows}=await threeAgents();
 try {
  fake.settings.appSignInFail.add('join');
  assert.deepEqual(await change('connect',{agents:[lead,writer]}),{status:502,body:{error:'appsFailed'}});
  assert.equal(flows(),0); assert.deepEqual(omar.logged,[]);
  fake.settings.appSignInFail.clear();
  const started=await change('connect',{agents:[lead,writer]});
  fake.settings.appSignInFail.add('share');
  assert.deepEqual(await back(started),{slug:'rs-consultations',outcome:'waiting'});
  assert.deepEqual(omar.logged,[]);
  fake.settings.appSignInFail.clear();
  assert.deepEqual(await change('poll',{agent:lead}),{status:200,body:{status:'connected',agents:[lead,writer]}});
  assert.deepEqual(omar.logged,[['app_connected','klaviyo',lead],['app_connected','klaviyo',writer]]);
 } finally { await fake.close(); }
});
test('with a plugin that shares no sign-in, one Agent signs in and turns off as before, and several are told in one line', async () => {
 const {fake,omar,change,back,states,flows}=await threeAgents();
 try {
  fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['join','share','leave','prune'].map(step=>`POST /app-sign-ins/${step}`)}; forgetOlderPlugins();
  const written=fake.settings.managed.filter(one=>one.method!=='GET').length;
  assert.deepEqual(await change('connect',{agents:[lead,writer]}),{status:409,body:{error:'agentsOlder'}});
  assert.equal(fake.settings.managed.filter(one=>one.method!=='GET').length,written,'nothing is written first');
  assert.deepEqual([flows(),omar.logged],[0,[]]);
  assert.deepEqual(await back(await change('connect',{agent:lead})),{slug:'rs-consultations',outcome:'connected'});
  assert.deepEqual(await change('poll',{agent:lead}),{status:200,body:{status:'connected',agents:[lead]}});
  assert.deepEqual(omar.logged,[['app_connected','klaviyo',lead]]);
  assert.deepEqual(await change('disconnect',{agent:lead}),{status:200,body:{status:'off'}});
  assert.deepEqual(await states(),{Lead:'off',Writer:'off',Analyst:'off'});
  await back(await change('connect',{agent:writer}));
  assert.deepEqual(await change('disconnect'),{status:200,body:{status:'off'}});
  assert.deepEqual(serversOf(fake,writerRow.profile),{});
 } finally { await fake.close(); forgetOlderPlugins(); }
});
test('several Agents are taken only by a Connect that signs in, each once and each an Agent of its own', async () => {
 const {fake,change,flows}=await threeAgents();
 try {
  for(const agents of [[],[lead,lead],[lead,'x'],'x']) assert.equal((await change('connect',{agents})).status,400,JSON.stringify(agents));
  assert.equal((await change('disconnect',{agents:[lead,writer]})).status,400);
  assert.deepEqual(await change('connect',{agents:[lead,helper]}),{status:409,body:{error:'appsAgentNotOwn'}});
  assert.equal(flows(),0);
 } finally { await fake.close(); }
});
test('an own server that signs in is added for every picked Agent with one sign-in, and later for another with none', async () => {
 const {fake,omar,back,states,flows}=await threeAgents('my-oauth');
 try {
  const add=agents=>changeCompanyServer(omar.db,{company,person:owner,agents,action:'add',name:'My OAuth',url:'https://oauth.example/mcp',kind:'oauth'});
  const started=await add([lead,writer]);
  assert.deepEqual([started.status,Object.keys(started.body)],[200,['key','url']]);
  assert.deepEqual(await back(started),{slug:'rs-consultations',outcome:'connected'});
  assert.deepEqual(await states(),{Lead:'connected',Writer:'connected',Analyst:'off'});
  assert.deepEqual(await add([analyst]),{status:200,body:{key:'my-oauth',status:'connected',agents:[analyst]}});
  assert.equal(flows(),1);
  assert.deepEqual(await states(),{Lead:'connected',Writer:'connected',Analyst:'connected'});
  assert.deepEqual(omar.logged.map(row=>row[2]),[lead,writer,analyst]);
 } finally { await fake.close(); }
});
test('Agents that hold two servers under one name are signed in a server at a time', async () => {
 const {fake,change,flows}=await threeAgents('my-oauth');
 try {
  for(const [row,url] of [[leadRow,'https://one.example/mcp'],[writerRow,'https://two.example/mcp']]) fake.settings.profiles.get(row.profile).config.mcp_servers={'my-oauth':{...installed('my-oauth'),url}};
  assert.deepEqual(await change('connect',{agents:[lead,writer]}),{status:409,body:{error:'appsServerSplit'}});
  assert.equal(flows(),0);
  assert.equal(typeof (await change('connect',{agents:[writer]})).body.url,'string');
  assert.equal(serversOf(fake,writerRow.profile)['my-oauth'].url,'https://two.example/mcp');
 } finally { await fake.close(); }
});

// #4621: a vendor that registers an App only with a way back on the person's own computer. Nothing opens there, so the
// person pastes the last page's address, which finishes the sign-in for every picked Agent as the vendor's own way back does.
const ends=(started,{code='one-time-code-7391',...changed}={})=>{ const page=new URL(String(started.body.url)); const last=new URL(String(page.searchParams.get('redirect_uri')));
 for(const [name,value] of Object.entries({code,state:page.searchParams.get('state'),...changed})) if(value!==null) last.searchParams.set(name,value);
 return last.href; };
const waysBack=(fake,app,rows=[leadRow,writerRow])=>rows.map(row=>serversOf(fake,row.profile)[app]?.oauth?.redirect_uri);
for(const [what,add] of /** @type {[string,boolean][]} */([['a catalogue App',false],['a server added by address',true]])) test(`${what} whose vendor takes only a loopback way back is connected for every picked Agent by its last page's address`, async () => {
 const app=add?'my-oauth':'klaviyo';
 const {fake,omar,change,states,flows}=await threeAgents(app);
 const wrote=[]; const {log,error}=console; console.log=(...said)=>{ wrote.push(said); }; console.error=(...said)=>{ wrote.push(said); };
 try {
  fake.settings.wayBackTaken[app]='loopback';
  const connect=()=>add?changeCompanyServer(omar.db,{company,person:owner,agents:[lead,writer],action:'add',name:'My OAuth',url:'https://oauth.example/mcp',kind:'oauth'}):change('connect',{agents:[lead,writer]});
  const started=await connect();
  assert.deepEqual([started.status,started.body.paste],[200,true],'started in the same press');
  assert.equal(new URL(String(started.body.url)).searchParams.get('redirect_uri'),loopbackBack);
  assert.deepEqual(waysBack(fake,app),[loopbackBack,loopbackBack],'every picked Agent keeps the way back its sign-in is made with');
  assert.equal(flows(),1);
  assert.deepEqual(await states(),{Lead:'waiting',Writer:'waiting',Analyst:'off'});
  const last=ends(started);
  assert.deepEqual(await change('finish',{agent:lead,address:`  ${last.replace('http://','')}\n`}),{status:200,body:{status:'connected'}},'as a browser copies it, `http://` left out');
  assert.deepEqual(await change('poll',{agent:lead}),{status:200,body:{status:'connected',agents:[lead,writer]}});
  assert.deepEqual(await states(),{Lead:'connected',Writer:'connected',Analyst:'off'});
  assert.deepEqual(omar.logged,[['app_connected',app,lead],['app_connected',app,writer]]);
  // The code went to the Engine alone, in the one call that hands it on.
  assert.match(fake.settings.appCallbacks.at(-1),/one-time-code-7391/);
  assert.doesNotMatch(JSON.stringify([omar.calls,omar.logged,wrote,[...fake.settings.profiles]]),/one-time-code-7391/,'in no log and no database call');
  // Reconnect begins with the way back the vendor takes: no refusal is asked for first.
  fake.settings.appErrors[app]='401 Unauthorized'; forgetKept();
  const asked=()=>fake.settings.managed.filter(one=>one.method==='POST'&&String(one.path).includes(`/${app}/auth`)).length;
  const before=asked();
  const again=await change('connect',{agents:[lead,writer]});
  assert.deepEqual([again.body.paste,asked()-before],[true,1]);
  delete fake.settings.appErrors[app];
  assert.deepEqual(await change('finish',{agent:lead,address:ends(again)}),{status:200,body:{status:'connected'}});
  // An Agent given that sign-in later is given its way back too, with no window: its own Reconnect begins there.
  assert.deepEqual(await change('connect',{agent:analyst}),{status:200,body:{status:'connected',agents:[analyst]}});
  assert.equal(serversOf(fake,analystRow.profile)[app].oauth.redirect_uri,loopbackBack);
 } finally { console.log=log; console.error=error; await fake.close(); }
});
test('an address that is not this sign-in\'s last page is refused and the sign-in stays open', async () => {
 const {fake,omar,change,states}=await threeAgents();
 try {
  fake.settings.wayBackTaken.klaviyo='loopback';
  const replaced=await change('connect',{agent:lead});
  const started=await change('connect',{agents:[lead,writer]});
  const wrong=status=>({status,body:{error:'appsPasteWrong'}});
  const handed=fake.settings.appCallbacks.length;
  for(const address of [undefined,'','not an address',ends(started).replace('127.0.0.1','example.com'),ends(started).replace('127.0.0.1','localhost'),ends(started).replace(':47613',':47614'),ends(started).replace('/callback','/other'),String(started.body.url),ends(started,{state:null}),ends(started,{code:null})])
   assert.deepEqual(await change('finish',{agent:lead,address}),wrong(400),String(address));
  assert.equal(fake.settings.appCallbacks.length,handed,'none of those reached the Engine');
  assert.deepEqual(await change('finish',{agent:lead,address:ends(started,{state:'another-state'})}),wrong(409));
  assert.deepEqual(await change('finish',{agent:lead,address:ends(replaced)}),wrong(409),'the answer of a sign-in this one replaced');
  // Another person's press finds no sign-in of their own; one who is no Owner is refused before anything is read.
  const mona=sessions(fake,{person:member,isOwner:true,signIns:[],agents:[leadRow,writerRow]});
  assert.deepEqual(await changeCompanyApp(mona.db,{company,person:member,agent:lead,app:'klaviyo',action:'finish',address:ends(started)}),wrong(409));
  const noOwner=sessions(fake,{person:member,isOwner:false,signIns:[],agents:[leadRow,writerRow]});
  assert.equal((await changeCompanyApp(noOwner.db,{company,person:member,agent:lead,app:'klaviyo',action:'finish',address:ends(started)})).status,403);
  assert.deepEqual(await change('poll',{agent:lead}),{status:200,body:{status:'waiting'}},'still open');
  assert.deepEqual(omar.logged,[]);
  assert.deepEqual(await change('finish',{agent:lead,address:ends(started)}),{status:200,body:{status:'connected'}});
  assert.deepEqual(await states(),{Lead:'connected',Writer:'connected',Analyst:'off'});
 } finally { await fake.close(); }
});
test('a vendor that takes neither way back is said to accept only Apps it approved, wherever the sign-in was asked for', async () => {
 const {fake,change,states,omar}=await threeAgents();
 const lines=[]; const error=console.error; console.error=line=>{ lines.push(JSON.parse(line)); };
 try {
  fake.settings.wayBackTaken.klaviyo='none'; fake.settings.wayBackTaken['my-oauth']='none';
  assert.deepEqual(await change('connect',{agents:[lead,writer]}),{status:502,body:{error:'appsVendorApproves'}});
  assert.deepEqual(waysBack(fake,'klaviyo'),[callbackOf('klaviyo'),callbackOf('klaviyo')],'a way back that did not help is not kept');
  assert.deepEqual(await states(),{Lead:'waiting',Writer:'waiting',Analyst:'off'},'a first try that failed is no sign-in that stopped working');
  assert.deepEqual(await changeCompanyServer(omar.db,{company,person:owner,agent:lead,action:'add',name:'My OAuth',url:'https://oauth.example/mcp',kind:'oauth'}),{status:502,body:{error:'appsVendorApproves'}});
  assert.deepEqual(lines.map(line=>[line.event,line.app,line.reason]),[['app_sign_in_failed','klaviyo','redirect'],['app_sign_in_failed','my-oauth','redirect']],'one line for one press');
  // An App that kept the loopback way back whose vendor now takes gtmworks's own again signs in with no paste.
  for(const row of [leadRow,writerRow]) serversOf(fake,row.profile).klaviyo.oauth.redirect_uri=loopbackBack;
  fake.settings.wayBackTaken.klaviyo='public';
  const started=await change('connect',{agents:[lead,writer]});
  assert.deepEqual([started.status,Object.keys(started.body)],[200,['url']]);
  assert.deepEqual(waysBack(fake,'klaviyo'),[callbackOf('klaviyo'),callbackOf('klaviyo')]);
  // An earlier plugin that cannot say which App waits would have a list read end the sign-in while the person pastes (#4621).
  fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['GET /app-sign-ins/waiting']}; forgetOlderPlugins(); fake.settings.wayBackTaken.klaviyo='loopback';
  assert.deepEqual(await change('connect',{agent:lead}),{status:409,body:{error:'agentsOlder'}});
  assert.equal(serversOf(fake,leadRow.profile).klaviyo.oauth.redirect_uri,callbackOf('klaviyo'));
 } finally { console.error=error; await fake.close(); forgetOlderPlugins(); }
});
