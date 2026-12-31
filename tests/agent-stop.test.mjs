import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { routePermissions } from '../lib/route-permissions.mjs';

// #3997: an Agent's page Stop stops every open Turn of that Agent, private Conversations included, without naming any
// Conversation to the browser; a Manager is the least Role the route lets in.
const require=createRequire(import.meta.url);
const server=require('next/server');
const [company,agent,person]=['10000000-0000-0000-0000-000000000001','30000000-0000-0000-0000-000000000001','9a000000-0000-0000-0000-000000000001'];

function loadStopAgent({turns,works=[],state='found',running=[],runningState='found',tasks=[],tasksState='found',taskStop='stopped'}) {
 const stopped=[]; const teamStopped=[]; const watched=[]; const cancelled=[]; const held=[]; let engineReads=0;
 const imports={
  'server-only':{},
  './engine/handle.mjs':{
   agentEngine:async()=>{ engineReads++; return state==='found'?{state:'found',agent:{profile:'ag-mine'},engine:{routines:{running:async()=>({state:runningState,running:runningState==='found'?running.map(id=>({id})):null}),cancel:async({id})=>{ cancelled.push(id); return {state:'stopped'}; }},turns:{stop:async({conversation,turn})=>{ stopped.push({conversation,turn}); return 'stopped'; }},teamChat:{stop:async()=>assert.fail('the Team chat\'s own stop keeps who pressed it'),watch:of=>{ watched.push({...of}); return {leave:()=>watched.push('left')}; }}}}:{state}; },
   stoppableTurn:conversation=>`turn-${conversation}`,
   companyEngine:async()=>({boards:{running:async()=>({state:tasksState,running:tasksState==='found'?tasks:null})}}),
  },
  './open-turns-read.mjs':{openWorkRead:async()=>({turns,waits:[],works})},
  './team-chat':{stopTeamChat:async(db,who)=>{ teamStopped.push({...who}); watched.push('stopped'); return {state:'stopped'}; }},
  './company-card-talk.mjs':{stopCard:async(db,stop)=>{ held.push({...stop}); return {state:taskStop}; }},
 };
 const {outputText}=ts.transpileModule(readFileSync('lib/agent-stop.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
 const exports={};
 runInNewContext(outputText,{exports,require:name=>imports[name]??require(name),Promise,Object,Error});
 return {stopAgent:exports.stopAgent,stopped,teamStopped,watched,cancelled,held,reads:()=>engineReads};
}

test('Stop stops the Agent\'s own open Turns, private and Team, leaves another Agent\'s alone, and answers no Conversation id', async () => {
 const turns=[
  {conversation:'private-1',agent,team:false,since:1},
  {conversation:'team-chat:agent',agent,team:true,since:2},
  {conversation:'someone-elses',agent:'another-agent',team:false,since:3},
 ];
 const {stopAgent,stopped,teamStopped,reads}=loadStopAgent({turns});
 const result=await stopAgent({}, {company,agent,person});
 assert.deepEqual(stopped,[{conversation:'private-1',turn:'turn-private-1'}]);
 assert.deepEqual(teamStopped,[{company,agent,person}],'the Member who pressed Stop is named on the Team chat');
 assert.deepEqual(JSON.parse(JSON.stringify(result)),{stopped:true,state:'stopped'});
 assert.deepEqual(Object.keys(result).sort(),['state','stopped']);
 assert.equal(reads(),1);
 assert.equal(JSON.stringify(result).includes('private-1'),false,'no Conversation id leaves the server');
});

test('Stop with no open Turn and no Routine running says nothing ran', async () => {
 const {stopAgent,stopped,cancelled}=loadStopAgent({turns:[{conversation:'other',agent:'another-agent',team:false,since:1}]});
 assert.deepEqual(JSON.parse(JSON.stringify(await stopAgent({}, {company,agent}))),{stopped:false,state:'none'});
 assert.deepEqual([stopped,cancelled],[[],[]]);
});

test('Stop cancels the runs of the Agent\'s Routines, which hold no Turn', async () => {
 const {stopAgent,cancelled}=loadStopAgent({turns:[],running:['aaaaaaaaaaaa','bbbbbbbbbbbb']});
 assert.deepEqual(JSON.parse(JSON.stringify(await stopAgent({}, {company,agent,person}))),{stopped:true,state:'stopped'});
 assert.deepEqual(cancelled,['aaaaaaaaaaaa','bbbbbbbbbbbb']);
});

test('Stop stops each Task the Agent works on as the Task\'s own Stop does, leaves another Agent\'s, and says one is held', async () => {
 const tasks=[{board:'default',id:'t_1',profile:'ag-mine'},{board:'ads',id:'t_2',profile:'ag-mine'},{board:'default',id:'t_3',profile:'ag-another'}];
 const {stopAgent,held}=loadStopAgent({turns:[],tasks});
 assert.deepEqual(JSON.parse(JSON.stringify(await stopAgent({}, {company,agent,person}))),{stopped:true,state:'stopped',held:true});
 assert.deepEqual(held,[{company,person,card:'t_1',board:'default'},{company,person,card:'t_2',board:'ads'}]);
});

test('Stop that cannot read or stop the Agent\'s Tasks never says that nothing runs', async () => {
 for(const how of [{tasksState:'unreachable'},{tasks:[{board:'default',id:'t_1',profile:'ag-mine'}],taskStop:'refused'}]) {
  const {stopAgent}=loadStopAgent({turns:[],...how});
  assert.deepEqual(JSON.parse(JSON.stringify(await stopAgent({}, {company,agent,person}))),{stopped:false,state:'failed'});
 }
});

test('Stop that cannot ask which Routines run never says that nothing runs', async () => {
 const {stopAgent}=loadStopAgent({turns:[],runningState:'unreachable'});
 assert.deepEqual(JSON.parse(JSON.stringify(await stopAgent({}, {company,agent,person}))),{stopped:false,state:'failed'});
});

test('Stop reaches a Team chat that runs with no page on it: it is watched for the Stop alone, then let go', async () => {
 const {stopAgent,teamStopped,watched}=loadStopAgent({turns:[],works:[agent]});
 assert.deepEqual(JSON.parse(JSON.stringify(await stopAgent({}, {company,agent,person}))),{stopped:true,state:'stopped'});
 assert.deepEqual(teamStopped,[{company,agent,person}]);
 assert.deepEqual(watched,[{agent,company},'stopped','left']);
});

test('the Stop route is a Manager\'s or Owner\'s and answers only whether an Agent stopped', async () => {
 assert.equal(routePermissions['app/api/agent-stop/route.ts'].POST,'manager');
 let stopped=true;
 const load=permitted=>{
  const db={auth:{getUser:async()=>({data:{user:{id:person}}})}};
  const imports={
   'next/server':server,
   '@/lib/supabase':{supabase:async()=>db},
   '@/lib/route-permissions.mjs':{routeAllowed:async()=>permitted},
   '@/lib/agent-stop':{stopAgent:async(db,stop)=>{ assert.equal(stop.person,person); return stopped?{stopped:true,state:'stopped'}:{stopped:false,state:'none'}; }},
   '@/lib/open-turns-read.mjs':{renderOf:()=>null},
   '@/lib/uuid.mjs':{isUuid:value=>typeof value==='string'&&/^[0-9a-f-]{36}$/.test(value)},
   '@/lib/app-origin.mjs':{crossSiteWrite:()=>false},
  };
  const {outputText}=ts.transpileModule(readFileSync('app/api/agent-stop/route.ts','utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ESNext,esModuleInterop:true}});
  const exports={};
  runInNewContext(outputText,{exports,require:name=>imports[name]??require(name),URL,URLSearchParams,Error,Response,Request,Headers,process});
  return exports;
 };
 const post=(route,body)=>route.POST(new server.NextRequest('http://app.test/api/agent-stop',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)}));
 const refused=await post(load(false),{company,agent});
 assert.equal(refused.status,403);
 assert.deepEqual(await refused.json(),{error:'agentStopNotAllowed'});
 const invalid=await post(load(true),{company,agent:'nope'});
 assert.equal(invalid.status,400);
 const ok=await post(load(true),{company,agent});
 assert.equal(ok.status,200);
 assert.deepEqual(await ok.json(),{stopped:true});
 stopped=false;
 assert.deepEqual(await (await post(load(true),{company,agent})).json(),{stopped:false});
});
