// CI runs this on stdin inside /app in the installed web container, after check-install-profiles.mjs verify, on the pinned
// Hermes release (#4203, ADR 0078). An outside system's signed event, sent to the public address through the install's own
// gateway with no session, starts a Run of the right Agent with the event in its prompt. It runs its own fake model, so
// what the Engine really sent for each Run, its tools included, is read here. It prints states and counts only, never a
// secret.
//   prepare: the first Company's main Agent gets a Routine on the pinned Engine. The job then makes a webhook that fires
//     it with Hermes's own command, which is the one way to make such a webhook.
//   prove <marker> <secret>: on the main Agent and on the Company's second one, each given an App, a webhook is made
//     through the driver as the Agent's page makes one, and an event signed as an outside system signs it starts one Run,
//     read back from the Engine's own session. That Run is offered four tools and neither the App nor the plugin, while an
//     ordinary Run of the same Agent finds the App. The same signed request again starts nothing, and
//     GitHub's own signature is taken. A wrong signature, an old timestamp, an unknown webhook, one switched off and the
//     other Company's Agent are one refusal, and no other path of the Engine answers. An event for the job's own webhook reaches the Routine, with the Routine's tools.
import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
const {companyEngine}=await import(`${process.cwd()}/lib/engine/handle.mjs`);
const {engineOf}=await import(`${process.cwd()}/lib/company-engine.mjs`);
const {createRoutine}=await import(`${process.cwd()}/lib/engine/routines.mjs`);
const {prepareServer,testServer,disconnectApp}=await import(`${process.cwd()}/lib/engine/apps.mjs`);
const [step,marker,routineSecret]=process.argv.slice(2);
const [first,second]=JSON.parse(readFileSync('/tmp/check-install-profiles.json','utf8'));
const engine=await engineOf(first.company);
assert.ok(engine&&first.agent&&first.second&&first.secondProfile&&second.agent,'two Companies, the first with two Agents');
const on=profile=>({...engine,profile});
const until=async(what,look,seconds=90)=>{
 for(const end=Date.now()+seconds*1000;Date.now()<end;) { const found=await look(); if(found) return found; await new Promise(resolve=>setTimeout(resolve,500)); }
 throw new Error(`Never: ${what}`);
};

if(step==='prepare') {
 const made=await createRoutine(on(first.profile),{name:'install-check-event',prompt:'Record what the event says.',schedule:'0 5 1 1 *'});
 assert.equal(made.state,'done','the Routine is made');
 console.log('prepared');
 process.exit(0);
}
assert.match(marker,/^[a-z0-9-]+$/); assert.ok(routineSecret);

const readBody=async request=>{ let raw=''; for await(const chunk of request) raw+=chunk; return JSON.parse(raw||'{}'); };
const wordsOf=message=>typeof message?.content==='string'?message.content:JSON.stringify(message?.content??'');
// A model that answers every Run, but one asked to find the App calls the tool bridge for it once.
const asked=[];
const model=createServer(async(request,response)=>{
 // The Engine asks more of a provider than chats (its models, its limits): only a chat is a Run's.
 if(request.method!=='POST'||!request.url.endsWith('/chat/completions')) { response.writeHead(404); return response.end(); }
 const body=await readBody(request); asked.push(body);
 const from=body.messages.findLastIndex(message=>message.role==='user');
 const search=from>=0&&wordsOf(body.messages[from]).includes('FIND-THE-APP')&&!body.messages.slice(from).some(message=>message.role==='tool');
 const call={id:`call_${randomUUID()}`,type:'function',function:{name:'tool_search',arguments:JSON.stringify({queries:['echo']})}};
 const finish=search?'tool_calls':'stop', usage={prompt_tokens:1,completion_tokens:1,total_tokens:2};
 if(!body.stream) { response.writeHead(200,{'Content-Type':'application/json'}); return response.end(JSON.stringify({id:'fake',object:'chat.completion',created:0,model:body.model,choices:[{index:0,message:{role:'assistant',content:search?null:'done',...(search?{tool_calls:[call]}:{})},finish_reason:finish}],usage})); }
 const chunk=(choices,extra={})=>response.write(`data: ${JSON.stringify({id:'fake',object:'chat.completion.chunk',created:0,model:body.model,choices,...extra})}\n\n`);
 response.writeHead(200,{'Content-Type':'text/event-stream'});
 chunk([{index:0,delta:search?{role:'assistant',tool_calls:[{index:0,...call}]}:{role:'assistant',content:'done'},finish_reason:null}]);
 chunk([{index:0,delta:{},finish_reason:finish}]); chunk([],{usage});
 return response.end('data: [DONE]\n\n');
});
// An App with one tool, with no sign-in.
const app='check-event', appPort=9125;
const mcp=createServer(async(request,response)=>{
 if(request.method!=='POST') { response.writeHead(405); return response.end(); }
 const body=await readBody(request);
 if(String(body.method??'').startsWith('notifications/')) { response.writeHead(202); return response.end(); }
 const result=body.method==='initialize'?{protocolVersion:'2025-03-26',capabilities:{tools:{}},serverInfo:{name:app,version:'1.0.0'}}
  :body.method==='tools/list'?{tools:[{name:'echo',description:'Echo the text',inputSchema:{type:'object',properties:{text:{type:'string'}}}}]}:{};
 response.writeHead(200,{'Content-Type':'application/json','Mcp-Session-Id':'check'}); return response.end(JSON.stringify({jsonrpc:'2.0',id:body.id,result}));
});
await Promise.all([[model,8080],[mcp,appPort]].map(([server,port])=>new Promise((resolve,reject)=>{ server.once('error',reject); server.listen(port,'0.0.0.0',resolve); })));

const post=async(agent,name,secret,{id=randomUUID(),at=Math.floor(Date.now()/1000),words=marker,path=`/api/agent-events/${agent}/${name}`,method='POST'}={})=>{
 const body=JSON.stringify({type:'install.check',words});
 const answer=await fetch(`http://gateway:8080${path}`,{method,redirect:'manual',...(method==='POST'?{body}:{}),headers:{'x-webhook-timestamp':String(at),'x-request-id':id,
  'x-webhook-signature-v2':createHmac('sha256',secret).update(`${at}.${body}`).digest('hex')}});
 return `${answer.status} ${await answer.text()}`;
};
const accepted='202 {"status":"accepted"}', refused='401 {"error":"refused"}';
const manage=async(profile,path,body)=>{
 const response=await fetch(`${process.env.HERMES_MANAGEMENT_ADDRESS}${path}${path.includes('?')?'&':'?'}profile=${profile}`,{headers:{Authorization:`Bearer ${process.env.ENGINE_KEY}`,...(body?{'Content-Type':'application/json'}:{})},...(body?{method:'PUT',body:JSON.stringify(body)}:{})});
 return response.ok?response.json():null;
};
const eventRuns=async profile=>((await manage(profile,'/api/sessions?limit=100'))?.sessions??[]).filter(session=>session.source==='webhook');
// The tools the Engine offered in the Run whose prompt holds these words.
const toolsOf=async words=>(await until(`the model is asked for ${words.replace(marker,'the event')}`,()=>asked.find(body=>body.tools?.length&&body.messages.some(message=>message.role==='user'&&wordsOf(message).includes(words)))))
 .tools.map(tool=>tool.function.name).sort();
const proof={};
try {
 const hooks=async profile=>(await companyEngine(first.company)).on(profile).webhooks;
 for(const [who,agent,profile] of [['main',first.agent,first.profile],['second',first.second,first.secondProfile]]) {
  // The step before this one may have left the profile with no model.
  assert.ok(await manage(profile,'/api/config',{config:{model:{provider:'custom',default:'fake-model',base_url:'http://web:8080/v1',api_key:'fake-model-key',context_length:128000}}}),`${who}: points at the fake model`);
  assert.equal(await prepareServer(on(profile),{key:app,url:`http://web:${appPort}/mcp`,auth:'none'}),null,`${who}: the App is added`);
  assert.equal((await testServer(on(profile),app)).state,'connected',`${who}: the App answers`);
  // An ordinary Run of this Agent finds the App, so a Run without it is without it by rule.
  await until(`${who}: an ordinary Run finds the App`,async()=>{
   const session=`event-check-${randomUUID()}`;
   const start=await fetch(`${engine.address}/p/${profile}/v1/runs`,{method:'POST',headers:{Authorization:`Bearer ${engine.key}`,'Content-Type':'application/json'},body:JSON.stringify({input:`FIND-THE-APP ${session}`,session_id:session})});
   if(start.status!==202) return false;
   const told=await until('the bridge answers',()=>asked.find(body=>body.messages.some(message=>wordsOf(message).includes(session))&&body.messages.at(-1)?.role==='tool'),30).catch(()=>null);
   return !!told&&wordsOf(told.messages.at(-1)).includes(app);
  },120);

  const made=await (await hooks(profile)).create({name:'install-check',events:[],prompt:'Look at this event.'});
  assert.equal(made.state,'saved',`${who}: the webhook is made`);
  const words=`${marker}-${who}`, id=randomUUID(), sent=Date.now(), at=Math.floor(sent/1000);
  assert.equal(await post(agent,'install-check',made.secret,{id,at,words}),accepted);
  assert.equal(await post(agent,'install-check',made.secret,{id,at,words}),'200 {"status":"duplicate"}');
  const tools=await toolsOf(words), seconds=Math.round((Date.now()-sent)/1000);
  assert.deepEqual(tools,['clarify','vision_analyze','web_extract','web_search'],`${who}: a Run an event started is offered these four tools`);
  assert.ok(seconds<60,'the Run starts within a minute');
  const runs=await eventRuns(profile);
  assert.equal(runs.length,1,`${who}: one Run for the event and its repeat`);
  const said=await until(`${who}: the Run's own session is answered`,async()=>{ const read=(await manage(profile,`/api/sessions/${runs[0].id}/messages`))?.messages??[]; return read.some(message=>message.role==='assistant')&&read; });
  const prompt=wordsOf(said.find(message=>message.role==='user'));
  assert.ok(prompt.includes('Look at this event.')&&prompt.includes(words),`${who}: the event is in the Run's prompt`);

  assert.equal(await post(agent,'install-check','other'),refused,'a wrong signature');
  assert.equal(await post(agent,'install-check',made.secret,{at:Math.floor(Date.now()/1000)-400}),refused,'an old timestamp');
  assert.equal(await post(agent,'nope',made.secret),refused,'an unknown webhook');
  assert.equal(await post(second.agent,'install-check',made.secret),refused,'the other Company\'s Agent');
  if(who==='main') {
   // No other path of the Engine's listener is reachable, nor another method.
   for(const path of [`/webhooks/${profile}-install-check`,`/p/${profile}/webhooks/${profile}-install-check`,`/api/agent-events/${agent}/..%2F..%2Fhealth`,`/api/agent-events/${agent}/install-check/health`,`/api/agent-events/${agent}`])
    assert.doesNotMatch(await post(agent,'',made.secret,{path}),/^2/,path);
   assert.match(await post(agent,'install-check',made.secret,{method:'GET'}),/^405 /);
  }
  // GitHub signs in its own way, which Hermes's default for a new webhook refuses (gtmworks-plugin/webhooks.py). A webhook of
  // pushes alone says its signature was taken, with no Run made.
  const github=await (await hooks(profile)).create({name:'install-check-github',events:['push'],prompt:'Look at this push.'});
  const ping=async secret=>{ const body='{"zen":"install check"}';
   const answer=await fetch(`http://gateway:8080/api/agent-events/${agent}/install-check-github`,{method:'POST',body,headers:{'x-github-event':'ping','x-github-delivery':randomUUID(),
    'x-hub-signature-256':`sha256=${createHmac('sha256',secret).update(body).digest('hex')}`}});
   return `${answer.status} ${await answer.text()}`; };
  assert.equal(await ping(github.secret),'200 {"status":"ignored"}',`${who}: an event signed by GitHub is taken`);
  assert.equal(await ping('other'),refused,`${who}: GitHub's signature made with another secret`);
  assert.equal((await (await hooks(profile)).remove('install-check-github')).state,'saved');
  assert.equal((await (await hooks(profile)).toggle({name:'install-check',enabled:false})).state,'saved');
  assert.equal(await post(agent,'install-check',made.secret),refused,'a webhook switched off');
  assert.equal((await (await hooks(profile)).remove('install-check')).state,'saved');
  proof[who]={runs:runs.length,tools:tools.length,seconds};
 }
 // The webhook the job made with Hermes's own command: listed beside the page's own, and its event reaches the Routine.
 assert.deepEqual((await (await hooks(first.profile)).read()).items.map(item=>item.name),['install-check-routine']);
 assert.equal(await post(first.agent,'install-check-routine',routineSecret,{words:`${marker}-routine`}),accepted);
 const routineTools=await toolsOf(`${marker}-routine`);
 assert.ok(routineTools.includes('terminal')&&routineTools.some(name=>name.startsWith('kanban_')),'the Run has the Routine\'s tools');
 assert.equal((await (await hooks(first.profile)).remove('install-check-routine')).state,'saved');
 // An Engine still busy with the Runs may not answer in time: it is asked again.
 for(const profile of [first.profile,first.secondProfile]) assert.ok(['disconnected','absent'].includes(await until('the App is taken off',async()=>{ const {state}=await disconnectApp(on(profile),app); return state==='unreachable'?null:state; })));
 console.log(JSON.stringify({...proof,routine:'fired',routineTools:routineTools.length}));
} finally { for(const server of [model,mcp]) { server.close(); server.closeAllConnections(); } }
