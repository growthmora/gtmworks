// CI runs this on stdin inside /app in the installed web container (scripts/ci-install-lib.sh engine_node), in the proxy
// area, once the Plan board Add-on is on for the first Company and its Engine is pointed at the fake model
// (point_engine_at_fake_model). It proves #1384 on the pinned Engine with gtmworks's plugin as the install mounts it: the
// Administrator mentions the main Agent in a Plan card's comment through the gate; the worker starts its Run with the
// grant of its three tools; the Agent, scripted by the fake model served here, reads the card with gtmworks_plan_card
// and answers with gtmworks_plan_comment through the Engine's own tool search; its comment is on the card under its name,
// for the Administrator; the mention is closed as completed, and the grant then reaches nothing. It prints names and
// states only, never a key.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

const service=createClient('http://gateway:8080',process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
// The web app as this container reaches it. A write names it as its origin, as the page's own does: the gate refuses one
// whose origin is another host than the one it was sent to (lib/app-origin.mjs crossSiteWrite).
const app='http://localhost:3000';
const engineManagement=process.env.HERMES_MANAGEMENT_ADDRESS||'http://gtmworks-engine-first:9119';
const {companyProfile}=await import(`${process.cwd()}/lib/agent-toolsets.mjs`);
const answerText=`Install proof answer ${randomUUID().slice(0,8)}`;
const until=async(what,read,seconds)=>{
 for(let left=seconds;left>0;left--) { const found=await read(); if(found) return found; await new Promise(resolve=>setTimeout(resolve,1000)); }
 throw new Error(`${what} within ${seconds}s`);
};

// The fake model: a turn whose message says a Member mentioned the Agent on a Plan card calls gtmworks_plan_card, then,
// after its answer, gtmworks_plan_comment, each through the Engine's tool search bridge (the plugin's tools are deferred,
// docs/engine-probes/plugin-tool.md section 3), then says it is done. Every other turn is answered plainly.
const calls=[], asks=[];
const textOf=message=>{ const said=message?.content; return typeof said==='string'?said:Array.isArray(said)?said.map(part=>typeof part?.text==='string'?part.text:'').join(''):''; };
const server=createServer((request,response)=>{
 let raw=''; request.on('data',chunk=>{raw+=chunk;}); request.on('end',()=>{
  if(request.method!=='POST'||!request.url.endsWith('/chat/completions')) { response.writeHead(404); return response.end(); }
  const body=JSON.parse(raw||'{}');
  const turn=[...(body.messages??[])].reverse();
  const userAt=turn.findIndex(message=>message?.role==='user');
  const asked=/mentioned you in a comment on a Plan card/.test(textOf(turn[userAt]));
  asks.push(`${asked?'mention':'other'} turn, last ${turn[0]?.role}, ${userAt<0?0:turn.slice(0,userAt).filter(message=>message?.role==='tool').length} tool answers`);
  const answered=userAt<0?0:turn.slice(0,userAt).filter(message=>message?.role==='tool').length;
  if(asked&&answered>0) calls.push(textOf(turn[0]).slice(0,400));
  const bridged=(name,args)=>({id:`call_${calls.length}_${answered}`,type:'function',function:{name:'tool_call',arguments:JSON.stringify({name,arguments:args})}});
  const call=!asked?null:answered===0?bridged('gtmworks_plan_card',{}):answered===1?bridged('gtmworks_plan_comment',{text:answerText}):null;
  const reply=call?null:'done';
  const finish=call?'tool_calls':'stop', usage={prompt_tokens:20,completion_tokens:8,total_tokens:28};
  if(!body.stream) { response.writeHead(200,{'Content-Type':'application/json'}); return response.end(JSON.stringify({id:'fake',object:'chat.completion',created:0,model:body.model,choices:[{index:0,message:call?{role:'assistant',content:null,tool_calls:[call]}:{role:'assistant',content:reply},finish_reason:finish}],usage})); }
  response.writeHead(200,{'Content-Type':'text/event-stream'});
  const chunk=(choices,extra={})=>response.write(`data: ${JSON.stringify({id:'fake',object:'chat.completion.chunk',created:0,model:body.model,choices,...extra})}\n\n`);
  chunk([{index:0,delta:call?{role:'assistant',tool_calls:[{index:0,...call}]}:{role:'assistant',content:reply},finish_reason:null}]);
  chunk([{index:0,delta:{},finish_reason:finish}]);
  chunk([],{usage});
  response.end('data: [DONE]\n\n');
 });
});
await new Promise(resolve=>server.listen(8080,'0.0.0.0',resolve));
try {
 // The Administrator, signed in as the browser is, on the first Company, whose main Agent is everyone's.
 const signed=await fetch('http://gateway:8080/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:anon,'content-type':'application/json'},
  body:JSON.stringify({email:'proxy-owner@example.com',password:'proxy-owner-password'})}).then(answer=>answer.json());
 assert.ok(signed.access_token,'the Administrator signs in');
 const cookie=`sb-gtmworks-auth-token=base64-${Buffer.from(JSON.stringify(signed)).toString('base64url')}`;
 // The Company of the Administrator's with the Plan board on and a main Agent: the one the Plan board check used.
 const {data:owned}=await service.from('members').select('company_id,companies(slug)').eq('person_id',signed.user.id).eq('role','owner').is('removed_at',null);
 // Whether the Plan board is on is the Administrator's own read, as the Add-ons page asks it (public.company_addons).
 const turnedOn=await Promise.all(owned.map(async row=>{
  const answer=await fetch('http://gateway:8080/rest/v1/rpc/company_addons',{method:'POST',headers:{apikey:anon,Authorization:`Bearer ${signed.access_token}`,'content-type':'application/json'},
   body:JSON.stringify({c:row.company_id})}).then(read=>read.json()).catch(()=>null);
  return Array.isArray(answer)&&answer.some(one=>one.addon==='plan-board'&&one.on)?row.company_id:null;
 }));
 const on=turnedOn.filter(Boolean).map(company_id=>({company_id}));
 // The main Agent, read as the Administrator reads it: the server's role reads no Agent's name.
 const leads=on.length?await fetch(`http://gateway:8080/rest/v1/hermes_agents?select=id,name,company_id&is_default=eq.true&company_id=in.(${on.map(row=>row.company_id).join(',')})`,
  {headers:{apikey:anon,Authorization:`Bearer ${signed.access_token}`}}).then(read=>read.json()).catch(()=>null):[];
 const lead=Array.isArray(leads)?leads[0]:undefined;
 assert.ok(lead,`a Company of the Administrator's has the Plan board on and a main Agent (${owned.length} owned, ${on.length} with the Plan board on)`);
 const first=owned.find(row=>row.company_id===lead.company_id);
 // The main Agent's own profile answers on the fake model served here: the Engine's root config is not a profile's, and
 // a Run on a profile with no model fails before the model is asked (noModel).
 const pointed=await fetch(`${engineManagement}/api/config?profile=${companyProfile(lead.company_id)}`,{method:'PUT',headers:{Authorization:`Bearer ${process.env.ENGINE_KEY}`,'Content-Type':'application/json'},
  body:JSON.stringify({config:{model:{provider:'custom',default:'fake-model',base_url:'http://web:8080/v1',api_key:'fake-model-key',context_length:128000}}})});
 assert.equal(pointed.status,200,'the main Agent\'s profile points at the fake model');
 const prefix=`/c/${first.companies.slug}/plan/addon/api`;
 const send=async(method,path,body)=>{
  const answer=await fetch(`${app}${prefix}/${path}`,{method,headers:{cookie,origin:app,'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
  const text=await answer.text();
  try { return {status:answer.status,body:text?JSON.parse(text):null}; } catch { throw new Error(`${method} ${path} answered HTTP ${answer.status}: ${text.slice(0,80)}`); }
 };
 const offered=await send('GET','me/agents');
 assert.ok(offered.body?.some(one=>one.id===lead.id),`the mention list offers the main Agent (HTTP ${offered.status})`);
 const board=(await send('POST','boards',{name:'Mention proof'})).body.id;
 const list=(await send('POST',`boards/${board}/lists`,{name:'Ideas'})).body.id;
 const card=(await send('POST',`lists/${list}/cards`,{name:'Launch post'})).body.id;
 const asked=await send('POST',`cards/${card}/comments`,{body:`Please read this card, [@${lead.name}](agent:${lead.id})`});
 assert.equal(asked.status,201,`the comment that mentions the main Agent is written (HTTP ${asked.status})`);
 // One mention, one Run, ended as completed once the Agent commented.
 const ended=await until('the mention\'s Run ends',async()=>{
  const {data}=await service.from('plan_board_mentions').select('id,run,session,outcome').eq('comment_id',asked.body.id);
  return data?.length===1&&data[0].outcome?data[0]:null;
 },240);
 if(ended.outcome!=='completed') console.error('the fake model was asked:',JSON.stringify(asks),'tool answers seen:',JSON.stringify(calls));
 assert.equal(ended.outcome,'completed',`the Run ended ${ended.outcome}`);
 assert.ok(calls.length>=2,'the Agent called both of its tools through the Engine\'s tool search');
 const history=(await send('GET',`cards/${card}/history`)).body;
 const answer=history.comments.find(one=>one.agent?.id===lead.id);
 assert.ok(answer,'the Agent\'s comment is on the card');
 assert.equal(answer.body,answerText,'under the Agent\'s name, with the words it wrote');
 assert.equal(answer.person.id,signed.user.id,'for the Administrator who mentioned it');
 assert.equal(answer.mention,ended.id,'and it opens the Run behind it');
 // Its grant reaches nothing once the Run ended, and no grant reaches anything.
 const refused=await fetch(`${app}/api/plan-board/agent/card?board=${board}`);
 assert.equal(refused.status,401,'the tools\' route answers no request without a grant');
 console.log(`Plan card mention: the main Agent read its card and commented through its tools in Run ${ended.run}; the mention closed completed`);
} finally { server.close(); }
