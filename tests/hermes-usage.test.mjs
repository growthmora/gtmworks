import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { startRun, readRun, usageOf } from '../lib/engine/runs.mjs';
import { readUsage } from '../lib/engine/sessions.mjs';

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
  const week=await readUsage(management,7);
  assert.deepEqual(week,{state:'found',input:2070,output:43,sessions:3,cost:1.32,actual:0.7,daily:[
   {day:day(now-3600),sessions:2,cost:0.82},
   {day:day(now-5*86400),sessions:1,cost:0.5}],models:[
   {model:'anthropic/claude-opus-4.6',input:2000,output:40,sessions:2,cost:1.27},
   {model:'openai/gpt-5.5',input:70,output:3,sessions:1,cost:0.05}],tools:[],skills:[]});
  assert.deepEqual(await readUsage(management,1),{state:'found',input:1270,output:37,sessions:2,cost:0.82,actual:0.7,daily:[
   {day:day(now-3600),sessions:2,cost:0.82}],models:[
   {model:'anthropic/claude-opus-4.6',input:1200,output:34,sessions:1,cost:0.77},
   {model:'openai/gpt-5.5',input:70,output:3,sessions:1,cost:0.05}],tools:[],skills:[]});
  assert.deepEqual(await readUsage({...management,profile:'co-none'},7),{state:'found',input:0,output:0,sessions:0,cost:0,actual:0,daily:[],models:[],tools:[],skills:[]});
  assert.ok(fake.settings.managementRequests.some(request=>request.path==='/api/analytics/usage?profile=co-usage&days=7'));
  assert.deepEqual(await readUsage({...management,key:'wrong'},7),{state:'refused',input:null,output:null,sessions:null,cost:null,actual:null,daily:null,models:null,tools:null,skills:null});
  assert.deepEqual(await readUsage({...management,address:'http://8.8.8.8:1',managementAddress:'http://8.8.8.8:2'},7),{state:'unreachable',input:null,output:null,sessions:null,cost:null,actual:null,daily:null,models:null,tools:null,skills:null});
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
  assert.deepEqual(await readUsage(management,7),{state:'found',input:7000070,output:637505,sessions:2,cost:null,actual:null,
   daily:[{day:day(now-3600),sessions:2,cost:null}],models:[
   {model:'opencode-go/deepseek-v4.1-flash',input:7000000,output:637502,sessions:1,cost:null},
   {model:'openai/gpt-5.5',input:70,output:3,sessions:1,cost:0.05}],tools:[],skills:[]});
  fake.settings.sessions.delete('u');
  assert.equal((await readUsage(management,7)).cost,0.05,'the session older than the period is not counted');
  fake.settings.sessions.set('u',{profile:'co-unpriced',messages:[],input_tokens:9,output_tokens:1,started_at:now-3600,cost_status:'unknown'});
  assert.deepEqual((await readUsage(management,7)).models.map(model=>model.cost),[null],'an unpriced session naming no model leaves every model unknown');
  fake.settings.sessions.delete('u');
  fake.settings.sessionListStatus=503;
  const unlisted=await readUsage(management,7);
  assert.equal(unlisted.cost,null); assert.equal(unlisted.input,70);
 } finally { await fake.close(); }
});

// #3707 closing slice: usage insights beside tokens and cost (docs/engine-probes/models.md; agent/insights.py
// get_usage_breakdown): the Engine's own ranked tools and top skills for the period, read from its analytics payload.
test('a profile\'s usage carries the Engine\'s ranked tool and skill use beside its tokens',async()=>{
 const fake=await fakeHermes();
 try {
  const management={address:fake.address,managementAddress:fake.managementAddress,profile:'co-insight',key:fake.settings.key};
  fake.settings.analyticsTools=[{tool:'web_search',count:12},{tool:'kanban',count:4}];
  fake.settings.analyticsSkills=[{skill:'weekly-report',view_count:3,manage_count:1},{skill:'brand-voice',view_count:2,manage_count:0}];
  const read=await readUsage(management,7);
  assert.equal(read.state,'found');
  assert.deepEqual(read.tools,[{tool:'web_search',count:12},{tool:'kanban',count:4}]);
  assert.deepEqual(read.skills,[{skill:'weekly-report',views:3,manages:1},{skill:'brand-voice',views:2,manages:0}]);
 } finally { await fake.close(); }
});
