// CI runs this on stdin inside /app in the installed web container (scripts/ci-install-lib.sh engine_node), after the
// update of an install whose main Agent held a Good morning job the release before made (#1030, spec #1017). It checks
// the update's first start: the job keeps its time and zone and its "send the result to the team chat" switch is on,
// recorded once; then a run of it, answered by a fake model, lands in the main Agent's team chat (its profile's Bot Chat)
// and opens no Conversation. Each is waited for, since the worker's first start runs beside these checks. It prints
// names and states only, never a key.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createClient } from '@supabase/supabase-js';
const {companyEngine}=await import(`${process.cwd()}/lib/engine/handle.mjs`);

const marker='[gtmworks: good morning]';
const service=createClient('http://gateway:8080',process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const checked=async query=>{ const {data,error}=await query; assert.equal(error,null,JSON.stringify(error)); return data; };
const until=async(what,read,seconds=240)=>{ for(let left=seconds;left>0;left--){ const found=await read(); if(found) return found; await new Promise(resolve=>setTimeout(resolve,1000)); } assert.fail(`${what} within ${seconds} s`); };

const [main]=await checked(service.from('hermes_agents').select('id,company_id,profile').eq('is_default',true));
assert.ok(main?.profile,'the Company has its main Agent');
const at=await until('the main Agent\'s Engine',async()=>(await companyEngine(main.company_id))?.on(main.profile)??null,60);
const job=await until('the Good morning job sent to the team chat',async()=>{
 const listed=await at.routines.read();
 const found=listed.state==='found'?listed.routines.find(routine=>routine.prompt.startsWith(marker)):null;
 return found?.toTeamChat?found:null;
});
assert.deepEqual([job.schedule.expr,job.timezone,job.on],['30 8 * * *','Africa/Cairo',true],'the job keeps its time, its zone and its state');
// The table is the worker's alone (no role reads it directly): the Company recorded is no longer listed to switch. The
// install proof reads the row itself with the database's own connection.
const left=await until('the Company\'s switch recorded',async()=>{ const {data,error}=await service.rpc('good_morning_switch_work'); return !error&&!(data||[]).some(row=>row.company_id===main.company_id)?true:null; },60);
assert.ok(left,'the Company\'s switch is recorded');
console.log('first start after the update: Good morning keeps its time and is sent to the team chat');

// The fake model answers the job's run and the Agent's answer to its result in the chat.
const words='Good morning from the install check.';
const model=createServer((request,response)=>{
 let raw=''; request.on('data',chunk=>{ raw+=chunk; }); request.on('end',()=>{
  if(request.method!=='POST'||!request.url.endsWith('/chat/completions')) { response.writeHead(404); return response.end(); }
  const body=JSON.parse(raw||'{}');
  const usage={prompt_tokens:20,completion_tokens:8,total_tokens:28};
  if(!body.stream) { response.writeHead(200,{'Content-Type':'application/json'}); return response.end(JSON.stringify({id:'fake',object:'chat.completion',created:0,model:body.model,choices:[{index:0,message:{role:'assistant',content:words},finish_reason:'stop'}],usage})); }
  response.writeHead(200,{'Content-Type':'text/event-stream'});
  const chunk=(choices,extra={})=>response.write(`data: ${JSON.stringify({id:'fake',object:'chat.completion.chunk',created:0,model:body.model,choices,...extra})}\n\n`);
  chunk([{index:0,delta:{role:'assistant',content:words},finish_reason:null}]);
  chunk([{index:0,delta:{},finish_reason:'stop'}]);
  chunk([],{usage});
  response.end('data: [DONE]\n\n');
 });
});
await new Promise(resolve=>model.listen(8080,'0.0.0.0',resolve));
try {
 const management=process.env.HERMES_MANAGEMENT_ADDRESS;
 const pointed=await fetch(`${management}/api/config?profile=${encodeURIComponent(main.profile)}`,{method:'PUT',
  headers:{Authorization:`Bearer ${process.env.ENGINE_KEY}`,'Content-Type':'application/json'},
  body:JSON.stringify({config:{model:{provider:'custom',default:'fake-model',base_url:'http://web:8080/v1',api_key:'fake-model-key',context_length:128000}}})});
 assert.equal(pointed.status,200,'the main Agent\'s profile points at the fake model');
 const conversations=async()=>(await checked(service.from('conversations').select('id').eq('company_id',main.company_id))).length;
 const before=await conversations();
 assert.equal((await at.routines.trigger({id:job.id})).state,'done','the job runs now');
 const result=await until('the run\'s result in the main Agent\'s team chat',async()=>{
  const chat=await at.botChat.find();
  const read=chat.state==='found'?await at.botChat.read(chat.session):null;
  const text=message=>typeof message?.content==='string'?message.content:JSON.stringify(message?.content??'');
  return read?.state==='found'?read.messages.find(message=>message.role==='user'&&text(message).startsWith('[Cronjob "Good morning"')&&text(message).includes(words))??null:null;
 });
 assert.ok(result,'the result is in the team chat');
 assert.equal(await conversations(),before,'the run opens no Conversation');
 console.log('a run of Good morning lands in the main Agent\'s team chat and opens no Conversation');
} finally { model.close(); model.closeAllConnections(); }
