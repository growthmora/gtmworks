import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { engineServing } from './engine-records.mjs';
import { readCompanyOrchestration, changeCompanyOrchestration, changeOrchestrationDescription, describeOrchestrationAgent } from '../lib/company-orchestration.mjs';

// Spec #2118 (#2163): the Kanban board's orchestration is the Engine's own, read and written on its Kanban plugin's routes,
// and only an Administrator reaches it. The settings, the roster and the descriptions are the Engine's; gtmworks keeps
// only the Activity log row of who changed one, and no answer names a profile. The row is the server's own write (#3365).
// Every write is refused for a Manager, a Contributor, a Viewer and a person who is no Member, before the Engine is asked,
// and the routes say so themselves.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads,seo]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011','3b000000-0000-0000-0000-000000000021'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const people={owner:'20000000-0000-0000-0000-000000000001',manager:'20000000-0000-0000-0000-000000000002',contributor:'20000000-0000-0000-0000-000000000003',viewer:'20000000-0000-0000-0000-000000000004',outsider:'20000000-0000-0000-0000-000000000009'};
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true,own:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false,own:true}];
const require=createRequire(import.meta.url);

/** The Engine's profiles as the test sets them: the main Agent's own and Ads's, each with a description a person wrote. */
function profilesOf(fake) {
 for(const [name,description] of [[companyProfile,'General'],[profileOf(ads),'Runs the Meta ads.'],[profileOf(seo),'Writes for search.']])
  fake.settings.profiles.set(name,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{},description,description_auto:false});
}

/** The reader's own session: their Role, the Agents they see, the Engine's profiles and what the database logged. */
function session({role='owner',seen=agents,logs=[],failLog=false}={}) {
 const person=role?people[role]:people.outsider;
 const auth={getUser:async()=>({data:{user:{id:person}}})};
 const rpc=async(name,args)=>{
  if(name==='is_company_owner') return {data:role==='owner',error:null};
  if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads),profileOf(seo)]}],error:null};
  if(name==='company_app_agents') return {data:seen,error:null};
  if(name==='check_agent_setting'||name==='check_agent_owner_setting') return role==='owner'||name==='check_agent_setting'&&role==='manager'?{data:null,error:null}:{data:null,error:{message:'agentSettingNotAllowed'}};
  if(name==='log_board_orchestration') return {data:null,error:{message:'permission denied for function log_board_orchestration'}};
  if(name==='log_agent_setting'&&failLog) { logs.push({name,args}); return {data:null,error:{message:'log down'}}; }
  if(name==='mark_agent_setting_row'||name==='log_agent_setting') { logs.push({name,args}); return {data:null,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 };
 const from=table=>{
  if(table!=='members') return {select:()=>{throw new Error(`unexpected ${table}`);}};
  const member={select:()=>member,eq:()=>member,is:()=>member,maybeSingle:async()=>({data:role?{role}:null,error:null})};
  return member;
 };
 return {rpc,from,logs,auth};
}

/** The server's own client, which writes the Activity row (#3365): a session's device cannot call the log at all. */
function server() {
 const logs=[];
 const rpc=async(name,args)=>{
  if(name==='log_board_orchestration') { logs.push({name,args}); return {data:null,error:null}; }
  return {data:null,error:{message:`unexpected ${name}`}};
 };
 return {rpc,logs};
}

test('the settings, the roster and the descriptions come from the Engine, and the answer names no profile', async () => {
 const fake=await engineServing(company);
 try {
  profilesOf(fake);
  fake.settings.kanban.orchestration={orchestrator_profile:'',default_assignee:'',auto_decompose:true,auto_promote_children:true,active_profile:companyProfile};
  const db=session();
  const read=await readCompanyOrchestration(db,{company});
  assert.deepEqual(read,{state:'found',settings:{orchestrator:'',defaultAssignee:'',autoDecompose:true,autoPromoteChildren:true,orchestratorUses:lead,defaultAssigneeUses:lead},
   agents:[{id:lead,name:'Lead',main:true,description:'General',descriptionAuto:false},{id:ads,name:'Ads',main:false,description:'Runs the Meta ads.',descriptionAuto:false}]});
  // The two routes of the pinned Engine, and nothing else of the board.
  assert.deepEqual(fake.settings.managementRequests.map(request=>`${request.method} ${String(request.path).split('?')[0]}`).sort(),
   ['GET /api/plugins/kanban/orchestration','GET /api/plugins/kanban/profiles']);
  const answer=JSON.stringify(read);
  for(const secret of [companyProfile,profileOf(ads),profileOf(seo),fake.settings.key,fake.address,fake.managementAddress]) assert.ok(!answer.includes(secret),secret);
 } finally { await fake.close(); }
});

test('each setting is written to the Engine with only its own field, from an Agent or no Agent, and one Activity row names it', async () => {
 const fake=await engineServing(company);
 try {
  profilesOf(fake);
  const db=session();
  const store=server();
  // The Activity row is the server's own write (#3365): the session's client refuses it, as the database does, and only
  // the server's client logs it.
  const change=change=>changeCompanyOrchestration(db,{company,person:people.owner,change},{store});
  assert.deepEqual(await change({orchestrator:ads}),{state:'changed',logged:true});
  assert.deepEqual(await change({defaultAssignee:ads}),{state:'changed',logged:true});
  assert.deepEqual(await change({autoDecompose:false}),{state:'changed',logged:true});
  assert.deepEqual(await change({autoPromoteChildren:false}),{state:'changed',logged:true});
  assert.deepEqual(await change({orchestrator:''}),{state:'changed',logged:true});
  assert.deepEqual(fake.settings.kanban.orchestrationWrites,[{orchestrator_profile:profileOf(ads)},{default_assignee:profileOf(ads)},{auto_decompose:false},{auto_promote_children:false},{orchestrator_profile:''}]);
  const logged=store.logs.filter(entry=>entry.name==='log_board_orchestration').map(entry=>entry.args);
  assert.equal(db.logs.length,0,'the session\'s client wrote nothing');
  const changes=logged.map(entry=>entry.change);
  assert.deepEqual(logged.map(entry=>Object.fromEntries(Object.entries(entry).filter(([key])=>key!=='change'))),[
   {c:company,person:people.owner,act:'orchestration_changed',agent:ads,setting:'orchestrator_profile',value:'agent'},
   {c:company,person:people.owner,act:'orchestration_changed',agent:ads,setting:'default_assignee',value:'agent'},
   {c:company,person:people.owner,act:'orchestration_changed',agent:null,setting:'auto_decompose',value:'off'},
   {c:company,person:people.owner,act:'orchestration_changed',agent:null,setting:'auto_promote_children',value:'off'},
   {c:company,person:people.owner,act:'orchestration_changed',agent:null,setting:'orchestrator_profile',value:'none'}]);
  // Each change has one id, and a change has its own: a retried write of one row is the same change.
  assert.equal(new Set(changes).size,changes.length);
  for(const change of changes) assert.match(change,/^[0-9a-f-]{36}$/);
  // The Engine resolved neither override: each is empty until a person chooses one.
  assert.equal(fake.settings.kanban.orchestration.orchestrator_profile,'');
  assert.equal(fake.settings.kanban.orchestration.default_assignee,profileOf(ads));
 } finally { await fake.close(); }
});

test('a change with an Agent that is not the Company\'s, owns no profile, or a malformed change, writes nothing and logs nothing', async () => {
 const fake=await engineServing(company);
 try {
  profilesOf(fake);
  const db=session();
  const store=server();
  for(const bad of [{orchestrator:seo},{orchestrator:'not-a-uuid'},{autoDecompose:'yes'},{orchestrator:ads,autoDecompose:true},{nonsense:ads},null])
   assert.deepEqual(await changeCompanyOrchestration(db,{company,person:people.owner,change:bad},{store}),{state:'invalid'},JSON.stringify(bad));
  // An Agent sharing another's profile is no choice of its own, as the roster's read leaves it out.
  const shared={agent:'3b000000-0000-0000-0000-000000000031',name:'Shared',profile:profileOf(seo),main:false,own:false};
  const sharedDb=session({seen:[...agents,shared]});
  assert.deepEqual(await changeCompanyOrchestration(sharedDb,{company,person:people.owner,change:{orchestrator:shared.agent}},{store}),{state:'invalid'});
  assert.equal((await readCompanyOrchestration(sharedDb,{company})).agents.some(agent=>agent.id===shared.agent),false);
  assert.deepEqual(fake.settings.kanban.orchestrationWrites,[]);
  assert.deepEqual(db.logs,[]);
  assert.deepEqual(fake.settings.managementRequests.filter(request=>request.method!=='GET'),[]);
 } finally { await fake.close(); }
});

test('a Manager, a Contributor and a Viewer change no setting, write no description and ask no describer', async () => {
 const fake=await engineServing(company);
 try {
  profilesOf(fake);
  for(const role of ['manager','contributor','viewer']) {
   const db=session({role});
   assert.deepEqual(await changeCompanyOrchestration(db,{company,person:people[role],change:{orchestrator:ads}},{store:server()}),{state:'notAllowed'},role);
   assert.deepEqual(await changeOrchestrationDescription(db,{company,person:people[role],agent:ads,description:'Runs ads.'}),{state:'notAllowed'},role);
   assert.deepEqual(await describeOrchestrationAgent(db,{company,person:people[role],agent:ads,overwrite:true}),{state:'notAllowed'},role);
   assert.deepEqual(await readCompanyOrchestration(db,{company}),{state:'notAllowed'},role);
  }
  assert.deepEqual(fake.settings.managementRequests,[]);
  assert.deepEqual(fake.settings.profiles.get(profileOf(ads)).description,'Runs the Meta ads.');
 } finally { await fake.close(); }
});

test('a description written by hand is the Agent\'s About on its own profile, with one Activity row under the Administrator', async () => {
 const fake=await engineServing(company);
 try {
  profilesOf(fake);
  const db=session();
  assert.deepEqual(await changeOrchestrationDescription(db,{company,person:people.owner,agent:ads,description:'  Runs the Meta and Google ads.  '}),{state:'written',description:'Runs the Meta and Google ads.',logged:true});
  assert.equal(fake.settings.profiles.get(profileOf(ads)).description,'Runs the Meta and Google ads.');
  assert.equal(fake.settings.profiles.get(profileOf(ads)).description_auto,false);
  // The pinned Engine's own Kanban settings route wrote it, not the Agent page's.
  assert.ok(fake.settings.managementRequests.some(request=>request.method==='PATCH'&&request.path===`/api/plugins/kanban/profiles/${profileOf(ads)}`));
  const marked=db.logs.find(entry=>entry.name==='mark_agent_setting_row');
  const logged=db.logs.find(entry=>entry.name==='log_agent_setting');
  assert.equal(marked.args.field,'about');
  assert.equal(marked.args.agent,ads);
  assert.match(logged.args.new_value,/^[0-9a-f]{64}$/);
  assert.equal(db.logs.filter(entry=>entry.name==='log_board_orchestration').length,0);
 } finally { await fake.close(); }
});

test('a description the Engine took is kept when only its Activity row failed, and answers logged:false', async () => {
 const fake=await engineServing(company);
 try {
  profilesOf(fake);
  const db=session({failLog:true});
  assert.deepEqual(await changeOrchestrationDescription(db,{company,person:people.owner,agent:ads,description:'Runs the ads.'}),{state:'written',description:'Runs the ads.',logged:false});
  assert.equal(fake.settings.profiles.get(profileOf(ads)).description,'Runs the ads.');
  assert.deepEqual(await describeOrchestrationAgent(db,{company,person:people.owner,agent:ads,overwrite:true}),
   {state:'described',description:`Auto-described ${profileOf(ads)}`,logged:false});
  assert.equal(fake.settings.profiles.get(profileOf(ads)).description,`Auto-described ${profileOf(ads)}`);
 } finally { await fake.close(); }
});

test('the Engine\'s own describer writes the description and is logged once, and its refusal is said without a row', async () => {
 const fake=await engineServing(company);
 try {
  profilesOf(fake);
  const db=session();
  // A description a person wrote is not replaced without `overwrite`: the Engine says why, and no row is written.
  assert.deepEqual(await describeOrchestrationAgent(db,{company,person:people.owner,agent:ads,overwrite:false}),
   {state:'notDescribed',reason:'profile already has a user-authored description (use --overwrite to replace)'});
  assert.equal(db.logs.filter(entry=>entry.name==='log_agent_setting').length,0);
  assert.deepEqual(await describeOrchestrationAgent(db,{company,person:people.owner,agent:ads,overwrite:true}),{state:'described',description:`Auto-described ${profileOf(ads)}`,logged:true});
  assert.equal(fake.settings.profiles.get(profileOf(ads)).description_auto,true);
  assert.equal(db.logs.filter(entry=>entry.name==='log_agent_setting').length,1);
  // The call reached the Kanban plugin's describer route, not the Engine's own profile route.
  assert.ok(fake.settings.managementRequests.some(request=>request.path===`/api/plugins/kanban/profiles/${profileOf(ads)}/describe-auto`));
 } finally { await fake.close(); }
});

// The app's own routes, run with their database replaced and their Role check the real one: the route table's Owner entry
// read from the members table, as every server route reads it. The Engine is still the fake on the wire, shaped as the
// pinned Engine answers.
function loadRoute(file,db,store=db) {
 const server=require('next/server');
 const imports={
  'next/server':server,
  '@/lib/supabase':{supabase:async()=>db},
  '@/lib/route-permissions.mjs':require('../lib/route-permissions.mjs'),
  '@/lib/app-origin.mjs':require('../lib/app-origin.mjs'),
  '@/lib/card-comment-limit.mjs':require('../lib/card-comment-limit.mjs'),
  '@/lib/company-board.mjs':{readCompanyBoard:async()=>({state:'failed'})},
  '@/lib/uuid.mjs':require('../lib/uuid.mjs'),
  '@/lib/company-orchestration.mjs':require('../lib/company-orchestration.mjs'),
  '@/lib/company-engine.mjs':{serviceDb:()=>store},
 };
 const loadAt=url=>{
  const exports={};
  const {outputText}=ts.transpileModule(readFileSync(fileURLToPath(url),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
  const resolve=name=>{
   if(name in imports) return imports[name];
   if(name.startsWith('@/')) { const real=name.slice(2); return loadAt(new URL(`../${real}`,import.meta.url)); }
   if(name.startsWith('.')) {
    const target=new URL(name,url);
    const found=/\.(ts|tsx|mjs|js)$/.test(target.pathname)?target:new URL(`${target.href}.ts`);
    return found.pathname.endsWith('.mjs')?require(fileURLToPath(found)):loadAt(found);
   }
   return require(name);
  };
  runInNewContext(outputText,{exports,require:resolve,URL,URLSearchParams,Error,Response,Request,Headers,process});
  return exports;
 };
 return loadAt(new URL(`../${file}`,import.meta.url));
}
const call=(route,method,path,body)=>route[method](new (require('next/server').NextRequest)(`http://app.test${path}`,{method,headers:{'content-type':'application/json'},body:JSON.stringify(body)}));

test('the settings route reads and writes for an Administrator alone, and refuses every other Role before the Engine', async () => {
 const fake=await engineServing(company);
 try {
  profilesOf(fake);
  const db=session();
  const store=server();
  const settings=loadRoute('app/api/board/orchestration/route.ts',db,store);
  const read=await settings.GET(new (require('next/server').NextRequest)(`http://app.test/api/board/orchestration?company=${company}`));
  assert.equal(read.status,200);
  assert.ok((await read.json()).agents.some(agent=>agent.name==='Ads'));
  const written=await call(settings,'PUT','/api/board/orchestration',{company,change:{orchestrator:ads}});
  assert.deepEqual([written.status,await written.json()],[200,{changed:true,logged:true}]);
  assert.equal(fake.settings.kanban.orchestration.orchestrator_profile,profileOf(ads));
  // The row is written through the server's client, under the Administrator the route checked (#3365), never the session's.
  const logged=store.logs.filter(entry=>entry.name==='log_board_orchestration').map(entry=>entry.args);
  assert.deepEqual(logged.map(entry=>({person:entry.person,setting:entry.setting,value:entry.value,agent:entry.agent})),
   [{person:people.owner,setting:'orchestrator_profile',value:'agent',agent:ads}]);
  assert.equal(db.logs.length,0,'the session\'s client wrote nothing');
  for(const role of ['manager','contributor','viewer']) {
   const refused=loadRoute('app/api/board/orchestration/route.ts',session({role}));
   const get=await refused.GET(new (require('next/server').NextRequest)(`http://app.test/api/board/orchestration?company=${company}`));
   assert.equal(get.status,403,`${role} reads`);
   const put=await call(refused,'PUT','/api/board/orchestration',{company,change:{defaultAssignee:ads}});
   assert.deepEqual([put.status,await put.json()],[403,{error:'boardNotAllowed'}],`${role} writes`);
  }
  const outsider=loadRoute('app/api/board/orchestration/route.ts',session({role:null}));
  assert.equal((await outsider.GET(new (require('next/server').NextRequest)(`http://app.test/api/board/orchestration?company=${company}`))).status,404);
  assert.equal((await call(outsider,'PUT','/api/board/orchestration',{company,change:{defaultAssignee:ads}})).status,404);
  assert.equal(fake.settings.kanban.orchestration.default_assignee,'');
 } finally { await fake.close(); }
});

test('the description route writes by hand and asks the describer for an Administrator alone, and refuses every other Role', async () => {
 const fake=await engineServing(company);
 try {
  profilesOf(fake);
  const description=loadRoute('app/api/board/orchestration/description/route.ts',session());
  const written=await call(description,'PATCH','/api/board/orchestration/description',{company,agent:ads,description:'Runs the Meta ads and the courses.'});
  assert.deepEqual([written.status,await written.json()],[200,{saved:{description:'Runs the Meta ads and the courses.'},logged:true}]);
  const described=await call(description,'POST','/api/board/orchestration/description',{company,agent:ads,overwrite:true});
  assert.deepEqual([described.status,await described.json()],[200,{described:true,description:`Auto-described ${profileOf(ads)}`,logged:true}]);
  for(const role of ['manager','contributor','viewer']) {
   const refused=loadRoute('app/api/board/orchestration/description/route.ts',session({role}));
   const patch=await call(refused,'PATCH','/api/board/orchestration/description',{company,agent:ads,description:'Mine now.'});
   assert.deepEqual([patch.status,await patch.json()],[403,{error:'boardNotAllowed'}],`${role} writes`);
   const auto=await call(refused,'POST','/api/board/orchestration/description',{company,agent:ads,overwrite:true});
   assert.deepEqual([auto.status,await auto.json()],[403,{error:'boardNotAllowed'}],`${role} describes`);
  }
  const outsider=loadRoute('app/api/board/orchestration/description/route.ts',session({role:null}));
  assert.equal((await call(outsider,'PATCH','/api/board/orchestration/description',{company,agent:ads,description:'Mine now.'})).status,404);
  assert.equal((await call(outsider,'POST','/api/board/orchestration/description',{company,agent:ads,overwrite:true})).status,404);
  assert.equal(fake.settings.profiles.get(profileOf(ads)).description,`Auto-described ${profileOf(ads)}`);
 } finally { await fake.close(); }
});
