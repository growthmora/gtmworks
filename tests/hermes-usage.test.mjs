import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { startRun, readRun, usageOf } from '../lib/engine/runs.mjs';
import { readUsage, usageKindOf } from '../lib/engine/sessions.mjs';

const connection=fake=>({address:fake.address,profile:'writer',key:'test-only-key'});
const started=async fake=>({...connection(fake),run:await startRun({...connection(fake),input:'Hello',sessionKey:'s',idempotencyKey:'k'})});

test('a stopped run keeps what Hermes reported, and a run with no report has unknown usage, not zero',async()=>{
 const fake=await fakeHermes(); fake.settings.ending='cancelled'; fake.settings.usage={input_tokens:900,output_tokens:7};
 try {
  const run=await started(fake);
  assert.deepEqual(await readRun(run),{status:'cancelled',output:null,session:'s',usage:{input:900,output:7}});
  fake.settings.usage=undefined;
  assert.deepEqual(await readRun(run),{status:'cancelled',output:null,session:'s',usage:null});
  fake.settings.usage={input_tokens:'many',output_tokens:-1};
  assert.equal((await readRun(run)).usage,null);
 } finally { await fake.close(); }
});


// #2143: what the provider served from its cache and wrote to it is input the Agent read, and the part read from the
// cache is named beside it; a report without the cache fields counts as it did.
test('a usage report with cache tokens counts them as input and names the cache read, and one without them counts as before',()=>{
 assert.deepEqual(usageOf({input_tokens:29000,output_tokens:32}),{input:29000,output:32});
 assert.deepEqual(usageOf({input_tokens:286,cache_read_tokens:30514502,cache_write_tokens:3364187,output_tokens:626363}),{input:33878975,output:626363,cached:30514502});
});

// #347: an Agent's token use is its Hermes profile's own (the management listener's usage analytics over the last days,
// hermes_cli/web_routers/analytics.py get_usage_analytics); gtmworks keeps no count. Another profile's sessions and a
// session older than the period are not counted. #3369: the Engine's estimated and actual cost are kept, in total, per
// day and per model; its by_model rows merge auxiliary usage, so they are each model's own count, never a second total.
test('a profile\'s token use and cost over the last days are read from Hermes with its per-day and per-model rows, and are unknown when Hermes cannot be asked',async()=>{
 const fake=await fakeHermes();
 try {
  const now=Date.now()/1000; const management={address:fake.address,managementAddress:fake.managementAddress,profile:'co-usage',key:fake.settings.key};
  const day=(at)=>new Date(at*1000).toISOString().slice(0,10);
  fake.settings.sessions.set('a',{profile:'co-usage',messages:[],input_tokens:1200,output_tokens:34,model:'anthropic/claude-opus-4.6',started_at:now-3600,actual_cost:0.6});
  fake.settings.sessions.set('b',{profile:'co-usage',messages:[],input_tokens:800,output_tokens:6,model:'anthropic/claude-opus-4.6',started_at:now-5*86400});
  fake.settings.sessions.set('c',{profile:'co-usage',messages:[],input_tokens:70,output_tokens:3,model:'openai/gpt-5.5',started_at:now-3600,actual_cost:0.1});
  fake.settings.sessions.set('d',{profile:'co-other',messages:[],input_tokens:5000,output_tokens:60,model:'openai/gpt-5.5',started_at:now-3600});
  const none={conversations:0,teamChat:0,tasks:0,routines:0,other:0};
  const week=await readUsage(management,7);
  assert.deepEqual(week,{state:'found',input:2070,output:43,sessions:3,cost:1.32,actual:0.7,apiCalls:0,daily:[
   {day:day(now-3600),sessions:2,cost:0.82,input:1270,output:37,apiCalls:0},
   {day:day(now-5*86400),sessions:1,cost:0.5,input:800,output:6,apiCalls:0}],models:[
   {model:'anthropic/claude-opus-4.6',input:2000,output:40,sessions:2,cost:1.27},
   {model:'openai/gpt-5.5',input:70,output:3,sessions:1,cost:0.05}],skills:[],tools:[],byKind:{...none,conversations:2113}});
  assert.deepEqual(await readUsage(management,1),{state:'found',input:1270,output:37,sessions:2,cost:0.82,actual:0.7,apiCalls:0,daily:[
   {day:day(now-3600),sessions:2,cost:0.82,input:1270,output:37,apiCalls:0}],models:[
   {model:'anthropic/claude-opus-4.6',input:1200,output:34,sessions:1,cost:0.77},
   {model:'openai/gpt-5.5',input:70,output:3,sessions:1,cost:0.05}],skills:[],tools:[],byKind:{...none,conversations:1307}});
  assert.deepEqual(await readUsage({...management,profile:'co-none'},7),{state:'found',input:0,output:0,sessions:0,cost:0,actual:0,apiCalls:0,daily:[],models:[],skills:[],tools:[],byKind:none});
  assert.ok(fake.settings.managementRequests.some(request=>request.path==='/api/analytics/usage?profile=co-usage&days=7'));
  const nothing={state:'refused',input:null,output:null,sessions:null,cost:null,actual:null,apiCalls:null,daily:null,models:null,skills:null,tools:null,byKind:null};
  assert.deepEqual(await readUsage({...management,key:'wrong'},7),nothing);
  assert.deepEqual(await readUsage({...management,address:'http://8.8.8.8:1',managementAddress:'http://8.8.8.8:2'},7),{...nothing,state:'unreachable'});
 } finally { await fake.close(); }
});

// #3369 (the played-user round of 2026-12-15): the Engine sums a session it could not price as $0
// (COALESCE(SUM(estimated_cost_usd), 0)) and drops its `cost_status`, so a period holding one has no known cost: the
// total, the actual cost and each day's cost are unknown, and so is the model it ran on, never "$0.00" for paid tokens.
// A model whose sessions were all priced keeps its estimate, and a session list that cannot be read leaves the money
// unknown too.
test('a period holding a session the Engine could not price has an unknown cost, never zero',async()=>{
 const fake=await fakeHermes();
 try {
  const now=Date.now()/1000; const management={address:fake.address,managementAddress:fake.managementAddress,profile:'co-unpriced',key:fake.settings.key};
  const day=(at)=>new Date(at*1000).toISOString().slice(0,10);
  fake.settings.sessions.set('u',{profile:'co-unpriced',messages:[],input_tokens:7000000,output_tokens:637502,model:'opencode-go/deepseek-v4.1-flash',started_at:now-3600,cost_status:'unknown'});
  fake.settings.sessions.set('p',{profile:'co-unpriced',messages:[],input_tokens:70,output_tokens:3,model:'openai/gpt-5.5',started_at:now-3600});
  fake.settings.sessions.set('old',{profile:'co-unpriced',messages:[],input_tokens:10,output_tokens:1,model:'openai/gpt-5.5',started_at:now-40*86400,cost_status:'unknown'});
  assert.deepEqual(await readUsage(management,7),{state:'found',input:7000070,output:637505,sessions:2,cost:null,actual:null,apiCalls:0,
   daily:[{day:day(now-3600),sessions:2,cost:null,input:7000070,output:637505,apiCalls:0}],models:[
   {model:'opencode-go/deepseek-v4.1-flash',input:7000000,output:637502,sessions:1,cost:null},
   {model:'openai/gpt-5.5',input:70,output:3,sessions:1,cost:0.05}],skills:[],tools:[],
   byKind:{conversations:7637575,teamChat:0,tasks:0,routines:0,other:0}});
  fake.settings.sessions.delete('u');
  assert.equal((await readUsage(management,7)).cost,0.05,'the session older than the period is not counted');
  fake.settings.sessions.set('u',{profile:'co-unpriced',messages:[],input_tokens:9,output_tokens:1,started_at:now-3600,cost_status:'unknown'});
  assert.deepEqual((await readUsage(management,7)).models.map(model=>model.cost),[null],'an unpriced session naming no model leaves every model unknown');
  fake.settings.sessions.delete('u');
  fake.settings.sessionListStatus=503;
  const unlisted=await readUsage(management,7);
  assert.equal(unlisted.cost,null); assert.equal(unlisted.input,70); assert.equal(unlisted.byKind,null,'an unread session list leaves the split unknown, never guessed');
 } finally { await fake.close(); }
});


// #3996: the Engine's own session source tells what kind of work spent the tokens; its daily row carries tokens and API
// calls, and its analytics answer carries the Skills and tools used. A source it does not name as one of the four stays
// other, never guessed, and the imported conversations stay private Conversations.
test('usage splits tokens by kind of work from the session source and carries API calls, Skills and tools',async()=>{
 const fake=await fakeHermes();
 try {
  const now=Date.now()/1000; const management={address:fake.address,managementAddress:fake.managementAddress,profile:'co-kind',key:fake.settings.key};
  const at=now-3600;
  const toolCall=(name,args,timestamp)=>({role:'assistant',content:'',timestamp,tool_calls:[{function:{name,arguments:JSON.stringify(args)}}]});
  const put=(id,fields)=>fake.settings.sessions.set(id,{profile:'co-kind',started_at:at,messages:[],...fields});
  put('conv',{source:'tui',input_tokens:100,output_tokens:10,api_call_count:2,messages:[toolCall('skill_view',{name:'Research'},at),toolCall('web_search',{},at+1)]});
  put('conv2',{source:'local',created_source:'tui',input_tokens:20,output_tokens:2,api_call_count:1});
  put('task',{source:'kanban',input_tokens:30,output_tokens:3,api_call_count:4,messages:[toolCall('skill_manage',{name:'Brand'},at+2),toolCall('read_file',{},at+3)]});
  put('routine',{source:'cron',input_tokens:40,output_tokens:4,api_call_count:5});
  put('team',{source:'cli',title:'Bot Chat',input_tokens:50,output_tokens:5,api_call_count:6,messages:[toolCall('skill_view',{name:'Research'},at+4)]});
  put('room',{source:'bot_room',input_tokens:60,output_tokens:6,api_call_count:7});
  put('other',{source:'cli',input_tokens:70,output_tokens:7,api_call_count:8});
  put('claude',{source:'claude-code',input_tokens:80,output_tokens:8,api_call_count:9});
  put('codex',{source:'codex-cli',input_tokens:90,output_tokens:9,api_call_count:10});
  const read=await readUsage(management,7);
  assert.equal(read.state,'found');
  assert.equal(read.apiCalls,52);
  assert.deepEqual(read.byKind,{conversations:110+22+88+99,teamChat:55+66,tasks:33,routines:44,other:77});
  assert.equal(read.daily.length,1);
  assert.deepEqual({input:read.daily[0].input,output:read.daily[0].output,apiCalls:read.daily[0].apiCalls},{input:540,output:54,apiCalls:52});
  assert.deepEqual(read.skills,[
   {skill:'Brand',views:0,edits:1,total:1,lastUsed:new Date((at+2)*1000).toISOString()},
   {skill:'Research',views:2,edits:0,total:2,lastUsed:new Date((at+4)*1000).toISOString()}].sort((a,b)=>b.total-a.total||a.skill.localeCompare(b.skill)));
  assert.deepEqual(read.tools.map(tool=>[tool.tool,tool.count]),[['read_file',1],['skill_manage',1],['skill_view',2],['web_search',1]].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])));
  assert.deepEqual(read.tools.map(tool=>[tool.tool,tool.percentage]),[['skill_view',40],['read_file',20],['skill_manage',20],['web_search',20]],'each tool\'s share of the five tool calls');
  assert.equal(usageKindOf({source:'kanban'}),'tasks');
  assert.equal(usageKindOf({source:'cron'}),'routines');
  assert.equal(usageKindOf({source:'tui'}),'conversations');
  assert.equal(usageKindOf({source:'local',created_source:'tui'}),'conversations');
  assert.equal(usageKindOf({source:'claude-code'}),'conversations');
  assert.equal(usageKindOf({source:'bot_room'}),'teamChat');
  assert.equal(usageKindOf({source:'cli',title:'Bot Chat'}),'teamChat');
  assert.equal(usageKindOf({source:'cli'}),'other');
  assert.equal(usageKindOf({source:'telegram'}),'other');
 } finally { await fake.close(); }
});
