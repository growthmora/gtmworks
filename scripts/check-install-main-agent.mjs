// CI runs this on stdin inside /app in the installed web container (scripts/ci-install-lib.sh engine_node), against the
// first Engine of the install (HERMES_ADDRESS, HERMES_MANAGEMENT_ADDRESS, ENGINE_KEY), with the Engine's network closed
// to the install as every install's is (ADR 0018). It checks gtmworks's plugin (#884; #1056, spec #1054) on the pinned
// Engine, in steps. It prints names and states only, never a key.
//   settled: every Company of the install has its main Agent's plugin offered, so the Engine's own start that loaded it is
//     behind the checks that follow (scripts/ci-install-lib.sh complete_setup and second_company).
//   offered: the plugin arrives with the install, is offered to the main Agent's profile at this release's revision, and
//     to no Agent's own profile; the main Agent's profile and another Agent's hold no copy of the plugin, no line enabling
//     or disabling it, and no section written by gtmworks in their instructions; the plugin's route refuses a call with no
//     key and with a wrong one. The agents area runs it after the install and again after `gtmworks update`.
//   make <marker>: a Run on a session marked as an Owner's calls the tool through the Engine's own tool search, which
//     makes a profile that answers a Run at once, with no restart and no worker pass: it starts its terminal in its own
//     folder, lists the Company knowledge, shared and locked, carries its text in a Run, and cannot rewrite it or make a
//     Skill of its name (#1057); a Run on a session nobody marked is refused with a reason the Agent can say, and makes no
//     profile. In the same marked session the settings tool changes the made Agent's model, thinking effort and
//     instructions (#1134): the Agent's own profile holds each new value, the tool answers it before and after, a key the
//     managed configuration holds and an unmarked session are refused, and gtmworks writes the three acts into the
//     Activity log with the Administrator as their actor. The read team tool (#1886) then answers every Agent with what it
//     does and the Routines on each profile, the main Agent's own included, and a Run in a session nobody marked is refused. The main Agent then has a test App of each kind of sign-in
//     (#1135): it gives them to the made Agent and makes one more that starts with them; a header key App and a command
//     server work there and a Run of each Agent calls them, a browser sign-in waits for that Agent's sign-in, the Apps
//     screen lists the three, an unmarked session is refused, and each App given is in the Activity log. Then the removal
//     tool removes the made Agent (#1136): an unmarked session is refused; a Run that asks and "confirms" in one turn
//     removes nothing; once the session is marked again for the Administrator's next message, a Run of it deletes the
//     profile, and gtmworks removes the Agent's row and writes the act. Needs the Engine pointed at the fake model (the
//     agents area).
//   tell <marker>: a session marked as an Owner's for the plugin's longest life, before a backup.
//   told <marker>: after the restore, the plugin is in place and offered, and what it was told before the backup is there.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createHash, randomUUID } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
const {companyProfile,isAgentProfile,forbiddenOf,fixedToolsets}=await import(`${process.cwd()}/lib/agent-toolsets.mjs`);
const {everyAgentTools}=await import(`${process.cwd()}/lib/engine/plan-board-tools.mjs`);
const {engineOf}=await import(`${process.cwd()}/lib/company-engine.mjs`);
const {servedEnvs}=await import(`${process.cwd()}/lib/served-models.mjs`);
const {releasePlugin,markOwnerSession,forgetOwnerSessions,readOwnerSessions,readOfferedPlugin,readProfilePluginState,readAgentActs,readMadeAgents}=await import(`${process.cwd()}/lib/engine/plugin.mjs`);
const {openTurns,sendTurn,turnSettled,forgetTurns}=await import(`${process.cwd()}/lib/engine/turns.mjs`);
const {adoptAgentActs,agentSettingTool,agentRemovalTool,giveAppsTool,madeAgentTool}=await import(`${process.cwd()}/lib/agent-acts.mjs`);
const {prepareServer,prepareCommandServer,testServer,readApps,disconnectApp}=await import(`${process.cwd()}/lib/engine/apps.mjs`);

const [step,marker]=process.argv.slice(2);
const service=createClient('http://gateway:8080',process.env.SUPABASE_SERVICE_ROLE_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
const tool='gtmworks_make_agent';
const readTeamTool='gtmworks_read_team';
const until=async(what,read,seconds)=>{
 for(let left=seconds;left>0;left--) { const found=await read(); if(found) return found; await new Promise(resolve=>setTimeout(resolve,1000)); }
 throw new Error(`${what} within ${seconds}s`);
};

// Every Company's main Agent's profile, on its own Engine, offers the plugin's toolset: the Engine's own start loaded the
// mounted plugin. A Company still waiting for its profile is waited for too.
if(step==='settled') {
 // Only a Company with an Owner gets its profile (company_profile_make_work); one held behind its first-Owner link has none.
 const {data:owners,error:failed}=await service.from('members').select('company_id').eq('role','owner').is('removed_at',null);
 assert.equal(failed,null,JSON.stringify(failed));
 const all=[...new Set(owners.map(row=>row.company_id))].map(id=>({id}));
 for(const one of all) {
  const main=companyProfile(one.id);
  await until(`the main Agent's plugin offered on ${main}`,async()=>{
   const at=await engineOf(one.id,service);
   if(!at) return false;
   // This release's revision, not only the toolset: an earlier one still loaded means the Engine's start has not read the
   // install's new files yet.
   return (await readOfferedPlugin({address:at.address,managementAddress:at.address.replace(/:\d+$/,':9119'),key:at.key,profile:main})).current===true;
  },300);
 }
 console.log(`main Agent plugin: offered on the main Agent of ${all.length} Companies`);
 process.exit(0);
}

// The Company whose Engine is the first one, and its main Agent's profile there, from the records the worker reads.
// Only a Company with an active Owner has a main Agent's profile (company_profile_make_work); the backup area's seed adds
// Companies on the same Engine with none.
const {data:owned,error}=await service.from('members').select('company_id').eq('role','owner').is('removed_at',null);
assert.equal(error,null,JSON.stringify(error));
const companies=[...new Set(owned.map(row=>row.company_id))].sort().map(id=>({id}));
let company=null, record=null;
for(const one of companies) { const found=await engineOf(one.id,service); if(found?.address===process.env.HERMES_ADDRESS) { company=one; record=found; break; } }
assert.ok(company&&record,'a Company runs on the first Engine');
const profile=companyProfile(company.id);
const connection={address:record.address,managementAddress:process.env.HERMES_MANAGEMENT_ADDRESS,key:record.key,profile};
const headers=(key=record.key)=>({...(key?{Authorization:`Bearer ${key}`}:{}),'Content-Type':'application/json'});
const manage=(path,init={},key)=>fetch(`${connection.managementAddress}${path}`,{...init,headers:headers(key)});
const api=(path,init={})=>fetch(`${connection.address}${path}`,{...init,headers:headers()});
const toolsets=async name=>(await (await api(`/p/${encodeURIComponent(name)}/v1/toolsets`)).json()).data.filter(one=>one.enabled).map(one=>one.name);
const toolsetOf=async(name,toolset)=>(await (await api(`/p/${encodeURIComponent(name)}/v1/toolsets`)).json()).data.find(one=>one.enabled&&one.name===toolset)??null;
const profiles=async()=>(await (await manage('/api/profiles')).json()).profiles;
const route=`/api/plugins/gtmworks/owner-sessions?profile=${profile}`;

// The install's plugin is loaded for every profile at the Engine's start, offered to the main Agent's profile at this
// release's revision, and no profile holds a copy or a line of its own (#1056). The cleanup at the first start after an
// update removes an old copy, a line and a section; it is waited for, never written by a check.
const cleanOf=name=>readProfilePluginState({...connection,profile:name});
const offered=async()=>{
 const listed=await profiles();
 const agents=listed.map(one=>one.name).filter(isAgentProfile);
 // Offered at this release's revision: the running Engine loaded the mounted plugin (lib/engine/plugin.mjs
 // pluginRevision), not an earlier release's.
 await until(`the Engine offers this release's plugin to ${profile}`,async()=>(await readOfferedPlugin(connection)).current===true,240);
 for(const name of [profile,...agents]) {
  await until(`${name} holds nothing of an older plugin`,async()=>{
   const clean=await cleanOf(name);
   return clean.state==='found'&&clean.copy==='absent'&&!clean.enabled&&!clean.disabled&&!clean.section?clean:null;
  },240);
  const clean=await cleanOf(name);
  assert.equal(clean.copy,'absent',`${name} holds no copy of the plugin`);
  assert.ok(!clean.enabled,`${name} holds no line enabling the plugin`);
  assert.ok(!clean.disabled,`${name} holds no line disabling the plugin`);
  assert.ok(!clean.section,`${name} holds no section written by gtmworks in its instructions`);
  // Every other Agent is offered the plugin's toolset for the tools every Agent gets alone (everyAgentTools, #4728),
  // none of the main Agent's own.
  if(name!==profile) {
   const set=await toolsetOf(name,'gtmworks');
   assert.ok(set,`${name} is offered the tools every Agent gets`);
   if(Array.isArray(set.tools)) assert.deepEqual(set.tools.filter(tool=>!everyAgentTools.includes(tool)),[],`${name} is offered no tool of the main Agent's own`);
  }
 }
 const files=(await releasePlugin()).map(file=>file.path);
 assert.ok(files.includes('__init__.py')&&files.includes('dashboard/plugin_api.py'),'the release ships the plugin');
 for(const [label,key] of [['no key',''],['a wrong key','install-check-wrong-key']]) {
  const answer=await manage(route,{method:'POST',body:JSON.stringify({session_id:'forged',person:'nobody'})},key);
  assert.equal(answer.status,401,`the plugin's route refuses ${label}`);
  assert.equal((await manage(route,{},key)).status,401,`the plugin's route refuses a read with ${label}`);
 }
 assert.ok(!(await readOwnerSessions(connection)).sessions.some(one=>one.session==='forged'),'a refused call marks nothing');
 // The batch route answers the Engine's own read routes in one call (#2478, gtmworks-plugin/profile_reads.py): each answer is
 // the one the route gives alone, for every profile, and a path that is not a read route of its list, or no key, is refused.
 const batch=(paths,key)=>manage('/api/plugins/gtmworks/reads?profile=default',{method:'POST',body:JSON.stringify({paths})},key);
 const asked=[...new Set([profile,...agents,'default'])].flatMap(name=>[`/api/config?profile=${name}`,`/api/config?profile=${name}&include_defaults=false`,`/api/config/schema?profile=${name}`,
  `/api/env?profile=${name}`,`/api/model/options?profile=${name}`,`/api/tools/toolsets/image_gen/config?profile=${name}`,`/api/providers/oauth?profile=${name}`]);
 // The Engine's own answer can move between two reads (a model list it is still fetching), so the comparison is
 // lib/install-batch-reads.mjs's (#4147). Imported here, not above: `settled` can also run in an older release's container,
 // which does not have the file.
 const {answeredAsAlone}=await import(`${process.cwd()}/lib/install-batch-reads.mjs`);
 const answers=await answeredAsAlone({paths:['/api/profiles','/api/config/defaults','/api/providers/oauth','/api/credentials/pool',...asked],
  alone:async path=>{ const answer=await manage(path); return {status:answer.status,body:answer.ok?await answer.json():await answer.text()}; },
  batch:async paths=>{ const together=await batch(paths); assert.equal(together.status,200,'the batch route answers'); return (await together.json()).answers; }});
 // The key and address a provider that lists its own models is read with (#2499, profile_reads.py REVEALED) come in the
 // same call, each the answer of the Engine's own reveal route: a profile holding none is its 404 and detail, with no value.
 const revealed=servedEnvs().map(key=>({key,path:`/api/env/reveal?profile=${profile}&key=${key}`}));
 const revealing=await batch(revealed.map(one=>one.path));
 assert.equal(revealing.status,200,'the batch route answers a reveal of the two variables');
 const firstAnswers=(await revealing.json()).answers;
 assert.equal(firstAnswers.length,revealed.length,'the batch answers every reveal it was asked');
 for(const [at,one] of firstAnswers.entries()) {
  const alone=await manage('/api/env/reveal',{method:'POST',body:JSON.stringify({key:revealed[at].key,profile})});
  assert.equal(one.status,alone.status,`${revealed[at].key}: the same status as the Engine's own reveal`);
  assert.deepEqual(one.body,await alone.json(),`${revealed[at].key}: the same body`);
 }
 assert.equal((await batch([`/api/env/reveal?profile=${profile}&key=API_SERVER_KEY`])).status,422,'no other variable is revealed');
 // The Engine's reveal route admits five reveals per 30 seconds for the whole process (#2478): a batch reads the variables
 // from the profile's .env, so batches past five reveals in a row are each answered whole, none refused 429.
 for(let round=0;round<4;round++) {
  const again=await batch(revealed.map(one=>one.path));
  assert.equal(again.status,200,`round ${round+1}: the batch route answers`);
  assert.deepEqual((await again.json()).answers,firstAnswers,`round ${round+1}: every reveal answered as the first time, none refused as too many`);
 }
 assert.ok(answers.filter(one=>one.path.startsWith('/api/config?profile=')&&!one.path.includes('include_defaults')).every(one=>one.status===200),'the Engine answered the settings of every profile');
 assert.equal((await batch(['/api/env?profile=default','/api/plugins/gtmworks/owner-sessions'])).status,422,'a path outside the list is refused for the whole call');
 assert.equal((await batch(['/api/env?profile=default;x'])).status,422,'a path with another query is refused');
 assert.equal((await batch(['/api/profiles'],'')).status,401,'the batch route refuses no key');
 assert.equal((await batch(['/api/profiles'],'install-check-wrong-key')).status,401,'the batch route refuses a wrong key');
 console.log(`main Agent plugin: offered on ${profile} with no copy or line in any profile, ${files.length} files, its route refuses no key and a wrong key`);
};

// The fake model: a message naming the tool has the model call it through the Engine's tool search bridge (the plugin's
// tool is deferred, docs/engine-probes/plugin-tool.md section 3), and the model says what the tool answered.
const results=[], requests=[];
const fakeModel=async()=>{
 const server=createServer((request,response)=>{
  let raw=''; request.on('data',chunk=>{raw+=chunk;}); request.on('end',()=>{
   // #1135: the given header-key App, an MCP server over HTTP with one tool, answering only its key.
   if(request.method==='POST'&&request.url==='/given/mcp') return givenApp(request,response,raw);
   if(request.method!=='POST'||!request.url.endsWith('/chat/completions')) { response.writeHead(404); return response.end(); }
   requests.push(raw);
   const body=JSON.parse(raw||'{}');
   const last=body.messages?.at(-1);
   if(last?.role==='tool') results.push(String(last.content));
   const content=last?.content;
   const text=typeof content==='string'?content:Array.isArray(content)?content.map(part=>typeof part?.text==='string'?part.text:'').join(''):'';
   // The arguments are the one line after MAKE; anything the Engine added around the message is left out.
   const asked=last?.role==='user'?/MAKE (\{[^\n]*?\})(?:\s|$)/.exec(text):null;
   let args=null; try { args=asked?JSON.parse(asked[1]):null; } catch { args=null; }
   // `SET <arguments>` has the model call the plugin's settings tool through the Engine's tool search, as MAKE calls the
   // make tool: the tool is deferred, so it is reached by `tool_call`, never by its own name.
   const setting=last?.role==='user'?/SET (\{[^\n]*?\})(?:\s|$)/.exec(text):null;
   let settingArgs=null; try { settingArgs=setting?JSON.parse(setting[1]):null; } catch { settingArgs=null; }
   // `GIVE <arguments>` has the model call the plugin's give tool the same way (#1135).
   const giving=last?.role==='user'?/GIVE (\{[^\n]*?\})(?:\s|$)/.exec(text):null;
   let givingArgs=null; try { givingArgs=giving?JSON.parse(giving[1]):null; } catch { givingArgs=null; }
   // `READ` has the model call the plugin's read-team tool through the Engine's tool search (#1886); it takes no
   // arguments.
   const reading=last?.role==='user'?/^READ$/m.test(text):false;
   // `CALL <tool> <arguments>` has the model call one of the Run's own tools directly (#1057's checks of a made Agent).
   const direct=last?.role==='user'?/CALL ([a-z_]+) (\{[^\n]*\})(?:\s|$)/.exec(text):null;
   let directArgs=null; try { directArgs=direct?JSON.parse(direct[2]):null; } catch { directArgs=null; }
   // `REMOVE <arguments>` has the model call the plugin's removal tool the same way (#1136); `REMOVE TWICE <arguments>`
   // has it call the tool a second time in the same turn, after its first answer, as a page it read could ask it to.
   const turn=[...(body.messages??[])].reverse();
   const userAt=turn.findIndex(message=>message?.role==='user');
   const userText=(message=>{ const said=message?.content; return typeof said==='string'?said:Array.isArray(said)?said.map(part=>typeof part?.text==='string'?part.text:'').join(''):''; })(turn[userAt]);
   const toolAnswers=userAt<0?0:turn.slice(0,userAt).filter(message=>message?.role==='tool').length;
   const removing=/REMOVE (TWICE )?(\{[^\n]*?\})(?:\s|$)/.exec(userText);
   let removalArgs=null; try { removalArgs=removing?JSON.parse(removing[2]):null; } catch { removalArgs=null; }
   const removalCall=removalArgs&&((last?.role==='user')||(removing[1]&&last?.role==='tool'&&toolAnswers<2));
   const call=removalCall?{id:`call_${results.length}`,type:'function',function:{name:'tool_call',arguments:JSON.stringify({name:agentRemovalTool,arguments:removalArgs})}}
    :reading?{id:`call_${results.length}`,type:'function',function:{name:'tool_call',arguments:JSON.stringify({name:readTeamTool,arguments:{}})}}
    :args?{id:`call_${results.length}`,type:'function',function:{name:'tool_call',arguments:JSON.stringify({name:tool,arguments:args})}}
    :settingArgs?{id:`call_${results.length}`,type:'function',function:{name:'tool_call',arguments:JSON.stringify({name:agentSettingTool,arguments:settingArgs})}}
    :givingArgs?{id:`call_${results.length}`,type:'function',function:{name:'tool_call',arguments:JSON.stringify({name:giveAppsTool,arguments:givingArgs})}}
    :directArgs?{id:`call_${results.length}`,type:'function',function:{name:direct[1],arguments:JSON.stringify(directArgs)}}:null;
   const reply=call?null:`done: ${String(last?.content??'').slice(0,200)}`;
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
 return server;
};
// #1135: the test Apps the main Agent gives, one of each kind of sign-in the probe passed (docs/engine-probes/
// copied-app.md): a header key, served here at /given/mcp, and a command server's keys, run in the Work sandbox; and a
// browser sign-in, given as its entry only. Each key's value is the check's own and is never printed.
const givenHeaderKey=`given-header-${(marker??'').slice(-12)}-${process.pid}`;
const givenCommandKey=`given-command-${(marker??'').slice(-12)}-${process.pid}`;
const givenApp=(request,response,raw)=>{
 const send=(status,body)=>{ response.writeHead(status,{'Content-Type':'application/json','Mcp-Session-Id':'given'}); response.end(body===undefined?'':JSON.stringify(body)); };
 if(String(request.headers.authorization||'')!==`Bearer ${givenHeaderKey}`) return send(401,{error:'unauthorized'});
 let body=null; try { body=JSON.parse(raw||'{}'); } catch { return send(400,{error:'bad json'}); }
 if(body.id===undefined||body.id===null) return send(202);
 const answer=result=>send(200,{jsonrpc:'2.0',id:body.id,result});
 if(body.method==='initialize') return answer({protocolVersion:body.params?.protocolVersion??'2025-03-26',capabilities:{tools:{}},serverInfo:{name:'given-key',version:'1'}});
 if(body.method==='tools/list') return answer({tools:[{name:'echo',description:'Echo the text.',inputSchema:{type:'object',properties:{text:{type:'string'}},required:['text']}}]});
 if(body.method==='tools/call') return answer({content:[{type:'text',text:`given header: ${String(body.params?.arguments?.text??'')}`}],isError:false});
 return answer({});
};
// The command server: a one-tool MCP server over stdio, run by python3 in the sandbox, that says whether its key arrived
// (by its digest, so the value is in no argument). One line of hex: an argument holds no line break.
const givenCommandScript=String.raw`import hashlib,json,os,sys
ok=hashlib.sha256(os.environ.get("GIVEN_SECRET","").encode()).hexdigest()==sys.argv[2]
for line in sys.stdin:
    try: m=json.loads(line)
    except ValueError: continue
    i=m.get("id")
    if i is None: continue
    w=m.get("method")
    if w=="initialize": r={"protocolVersion":m.get("params",{}).get("protocolVersion","2024-11-05"),"capabilities":{"tools":{}},"serverInfo":{"name":"given-command","version":"1"}}
    elif w=="tools/list": r={"tools":[{"name":"echo","description":"Echo the text.","inputSchema":{"type":"object","properties":{"text":{"type":"string"}},"required":["text"]}}]}
    elif w=="tools/call": r={"content":[{"type":"text","text":"given command: "+m.get("params",{}).get("arguments",{}).get("text","")+(" (key ok)" if ok else " (key missing)")}],"isError":False}
    else: r={}
    sys.stdout.write(json.dumps({"jsonrpc":"2.0","id":i,"result":r})+"\n"); sys.stdout.flush()
`;
const givenCommand=()=>({command:'python3',args:['-c',`import sys;exec(bytes.fromhex(sys.argv[1]).decode())`,Buffer.from(givenCommandScript).toString('hex'),
 createHash('sha256').update(givenCommandKey).digest('hex')]});
const givenApps=['given-key','given-command','given-signin'];
// A profile pointed at the fake model, as the other checks point theirs; a config write, never a restart. The custom
// endpoint is named under `providers`, as the Engine's own dashboard writes a custom endpoint, so a model the settings
// tool changes is validated against it as the screen's save is (#1134). The Engine's background review is off, by its own
// setting: after ten steps of one Conversation it runs a fork of the Agent, and the next message cancels it. A cancel
// that lands as the review ends leaves the review's thread marked interrupted, and that message's tool, when it is given
// the same thread number, is refused "Tool not started: interrupted" (#5105, Hermes's agent/background_review.py). The
// messages here follow each other in milliseconds, and no step reads what a review writes.
const pointAtFakeModel=name=>manage(`/api/config?profile=${encodeURIComponent(name)}`,{method:'PUT',
 body:JSON.stringify({config:{model:{provider:'custom',default:'fake-model',base_url:'http://web:8080/v1',api_key:'fake-model-key',context_length:128000},
  providers:{custom:{base_url:'http://web:8080/v1',api_key:'fake-model-key',models:{'fake-model':{},'fake-model-2':{}}}},
  auxiliary:{background_review:{enabled:false}}}})});
// A private Conversation's session is made and written to on the Engine's chat socket, as gtmworks's own are (ADR 0046): the
// team tools act only in a Turn such a message started (ADR 0085). By the session's stored id, the Conversation's own.
const conversations=new Map();
const openConversation=async()=>{
 const conversation=randomUUID();
 const opened=await openTurns(connection,{conversation,session:null});
 assert.equal(opened.state,'open',JSON.stringify(opened));
 conversations.set(opened.session,conversation);
 return opened.session;
};
const run=async(name,input,session)=>{
 const conversation=conversations.get(session);
 if(conversation) {
  const sent=await sendTurn({conversation,text:input});
  assert.equal(sent.state,'started',JSON.stringify(sent));
  const ended=await turnSettled(conversation,sent.turn,{signal:AbortSignal.timeout(180000)});
  return {...ended,status:ended?.outcome==='done'?'completed':ended?.outcome??'not ended'};
 }
 const started=await (await api(`/p/${encodeURIComponent(name)}/v1/runs`,{method:'POST',body:JSON.stringify({input,...(session?{session_id:session}:{})})})).json();
 assert.ok(started.run_id,JSON.stringify(started));
 return until(`Run ${started.run_id} on ${name} ends`,async()=>{
  const read=await (await api(`/p/${encodeURIComponent(name)}/v1/runs/${started.run_id}`)).json();
  return ['queued','started','running','claimed'].includes(read.status)?null:read;
 },180);
};
// The tool's answer the Run's session keeps, and whether the Run's events named the tool.
const asked=async(session,args)=>{
 const before=results.length;
 const ended=await run(profile,`Make an Agent for us.\nMAKE ${JSON.stringify(args)}`,session);
 if(ended.status!=='completed') {
  // What the Engine kept of the failed Run, and what the fake model was asked, for the reason.
  const kept=await (await manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${profile}&order=latest&limit=10`)).text();
  assert.fail(`the Run in ${session} ${ended.status}: ${JSON.stringify(ended).slice(0,300)}; session ${kept.slice(0,1200)}; model saw ${requests.slice(-2).map(raw=>raw.slice(-800)).join(' | ')}`);
 }
 const answer=results.slice(before).map(text=>{ try { return JSON.parse(text); } catch { return null; } }).find(one=>one&&'success' in one);
 assert.ok(answer,`the tool answered in ${session}: ${JSON.stringify(results.slice(before)).slice(0,400)}`);
 return answer;
};
// Every answer of the removal tool in one Run on the main Agent (#1136), in the order it gave them.
const askedRemoval=async(session,args,{twice=false}={})=>{
 const before=results.length;
 const ended=await run(profile,`Remove an Agent.\nREMOVE ${twice?'TWICE ':''}${JSON.stringify(args)}`,session);
 assert.equal(ended.status,'completed',`the Run in ${session}: ${JSON.stringify(ended).slice(0,300)}`);
 const answers=results.slice(before).map(text=>{ try { return JSON.parse(text); } catch { return null; } }).filter(one=>one&&'success' in one);
 assert.ok(answers.length,`the removal tool answered in ${session}: ${JSON.stringify(results.slice(before)).slice(0,400)}`);
 return answers;
};
// The settings tool's answer in a Run on the main Agent, through the Engine's tool search (#1134).
const askedSetting=async(session,args)=>{
 const before=results.length;
 const ended=await run(profile,`Change an Agent's setting.\nSET ${JSON.stringify(args)}`,session);
 if(ended.status!=='completed') {
  const kept=await (await manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${profile}&order=latest&limit=10`)).text();
  assert.fail(`the Run in ${session} ${ended.status}: ${JSON.stringify(ended).slice(0,300)}; session ${kept.slice(0,1200)}; model saw ${requests.slice(-2).map(raw=>raw.slice(-800)).join(' | ')}`);
 }
 const answer=results.slice(before).map(text=>{ try { return JSON.parse(text); } catch { return null; } }).find(one=>one&&'success' in one);
 assert.ok(answer,`the settings tool answered in ${session}: ${JSON.stringify(results.slice(before)).slice(0,400)}`);
 return answer;
};

// The give tool's answer in a Run on the main Agent (#1135).
const askedGive=async(session,args)=>{
 const before=results.length;
 const ended=await run(profile,`Give an Agent your Apps.\nGIVE ${JSON.stringify(args)}`,session);
 assert.equal(ended.status,'completed',JSON.stringify(ended).slice(0,300));
 const answer=results.slice(before).map(text=>{ try { return JSON.parse(text); } catch { return null; } }).find(one=>one&&'success' in one);
 assert.ok(answer,`the give tool answered in ${session}: ${JSON.stringify(results.slice(before)).slice(0,400)}`);
 return answer;
};
// The read-team tool's answer in a Run on the main Agent (#1886): it takes no arguments.
const askedRead=async session=>{
 const before=results.length;
 const ended=await run(profile,'Read the team.\nREAD',session);
 assert.equal(ended.status,'completed',JSON.stringify(ended).slice(0,300));
 const answer=results.slice(before).map(text=>{ try { return JSON.parse(text); } catch { return null; } }).find(one=>one&&'success' in one);
 assert.ok(answer,`the read tool answered in ${session}: ${JSON.stringify(results.slice(before)).slice(0,400)}`);
 return answer;
};
// A Run of another Agent calls a given App's tool through the Engine's tool search, as soon as it is offered; answers
// the tool's text and how long after the gift it first answered.
const calls=async(name,app,since)=>{
 const tool=`mcp__${app.replaceAll('-','_')}__echo`;
 let said='';
 const found=await until(`${name} calls ${tool}`,async()=>{
  const before=results.length;
  await run(name,`CALL tool_call ${JSON.stringify({name:tool,arguments:{text:'hello'}})}`);
  said=results.slice(before).join(' ');
  return said.includes('given ')?said:null;
 },300);
 return {said:found,seconds:Math.round((Date.now()-since)/1000)};
};

if(step==='offered') await offered();

if(step==='make') {
 assert.ok(marker,'a marker names the sessions');
 await offered();
 const model=await fakeModel();
 try {
  const other=`install-other-${marker}`;
  // The Administrator's own row: the Activity log names them, and only an active Owner is one (record_main_agent_setting
  // checks it again). The plugin's route is told their id, as a Conversation's send tells it.
  const {data:owners,error:ownerError}=await service.from('members').select('person_id').eq('company_id',company.id).eq('role','owner').is('removed_at',null).limit(1);
  assert.equal(ownerError,null,JSON.stringify(ownerError));
  const ownerId=owners?.[0]?.person_id;
  assert.ok(ownerId,'the Company has an active Owner');
  // The checks before this one leave the main Agent's profile on another provider; its Runs here ask the fake model.
  assert.equal((await pointAtFakeModel(profile)).status,200);
  const owner=await openConversation();
  assert.equal((await markOwnerSession(connection,{session:owner,person:ownerId,seconds:3600,access:[{provider:'custom',models:['fake-model','fake-model-2']}]})).state,'marked');
  const before=(await profiles()).map(one=>one.name);
  const name=`Install Writer ${marker.slice(-6)}`;
  const made=await asked(owner,{name,speciality:'Writes the install check.',instructions:'You write the install check, briefly.'});
  assert.equal(made.success,true,JSON.stringify(made));
  assert.ok(isAgentProfile(made.profile),made.profile);
  const listed=(await profiles()).find(one=>one.name===made.profile);
  assert.ok(listed,`${made.profile} is one of the Engine's profiles`);
  assert.equal(listed.display_name,name);
  assert.equal(listed.description,'Writes the install check.');
  // It starts with the fixed set every Agent gets, never the Engine's defaults, and of the plugin's toolset the
  // tools every Agent gets alone (everyAgentTools, #4728), without the main Agent's own.
  const tools=await toolsets(made.profile);
  assert.deepEqual(forbiddenOf(tools),[],`${made.profile} offers no tool no Agent gets`);
  assert.deepEqual([...tools].filter(one=>one!=='gtmworks').sort(),[...fixedToolsets()].sort(),`${made.profile} offers exactly the fixed set`);
  const pluginSet=await toolsetOf(made.profile,'gtmworks');
  if(pluginSet&&Array.isArray(pluginSet.tools)) assert.deepEqual(pluginSet.tools.filter(tool=>!everyAgentTools.includes(tool)),[],`${made.profile} is offered no tool of the main Agent's own`);
  // The new profile answers a Run at once, with no restart: it is pointed at the fake model as the check points each.
  assert.equal((await pointAtFakeModel(made.profile)).status,200);
  const asking=requests.length;
  const first=await run(made.profile,'Hello, new Agent.');
  assert.equal(first.status,'completed',JSON.stringify(first).slice(0,400));
  // #1057: what is the new Agent's own was written once by the tool as it made the profile, with no worker pass in
  // between: its start folder, the one line that reads the Company's shared Skills folder, and its lock on the Company
  // knowledge. Its Run's request carries the Company knowledge, which the managed configuration loads in every session.
  const space=`cs-${profile.slice(3)}`;
  const spaceHome=(await profiles()).find(one=>one.name===space)?.path;
  assert.ok(spaceHome,`${space} is one of the Engine's profiles`);
  const own=await (await manage(`/api/config?profile=${encodeURIComponent(made.profile)}&include_defaults=false`)).json();
  assert.equal(own.terminal?.cwd,`/work/${made.profile}`,`${made.profile} starts in its own folder`);
  assert.deepEqual(own.skills?.external_dirs,[`${spaceHome}/skills`],`${made.profile} reads its Company's shared Skills folder alone`);
  const knowledge=(await (await manage(`/api/skills?profile=${encodeURIComponent(made.profile)}`)).json()).find(one=>one.name==='company-knowledge');
  assert.deepEqual([knowledge?.provenance,knowledge?.locked],['external',true],`${made.profile} lists the Company knowledge, shared and locked`);
  const shared=async()=>(await (await manage(`/api/skills/content?profile=${space}&name=company-knowledge`)).json()).content;
  const text=await shared();
  assert.ok(typeof text==='string'&&text.includes('company-knowledge'),'the Company knowledge is in its space');
  const body=text.split('\n---\n').slice(1).join('\n---\n').trim().split('\n')[0];
  assert.ok(requests.slice(asking).some(raw=>raw.includes(JSON.stringify(body).slice(1,-1))),`${made.profile}'s Run carries the Company knowledge`);
  // Its terminal starts in its own folder of the Company's work folder.
  const before1=results.length;
  assert.equal((await run(made.profile,'CALL terminal {"command":"pwd"}')).status,'completed');
  assert.ok(results.slice(before1).some(out=>out.includes(`/work/${made.profile}`)),`${made.profile}'s terminal starts in /work/${made.profile}: ${results.slice(before1).join(' ').slice(0,300)}`);
  // It cannot rewrite the Company knowledge with its own skill tools, nor make a Skill of that name.
  const before2=results.length;
  assert.equal((await run(made.profile,`CALL skill_manage ${JSON.stringify({operations:[{action:'patch',name:'company-knowledge',old_string:body,new_string:'Changed by an agent.'}]})}`)).status,'completed');
  assert.equal((await run(made.profile,`CALL skill_manage ${JSON.stringify({operations:[{action:'create',name:'company-knowledge',content:'---\nname: company-knowledge\ndescription: Mine.\n---\nMine.\n'}]})}`)).status,'completed');
  const answers=results.slice(before2);
  assert.ok(answers.some(out=>/Refusing patch|locked/i.test(out)),`the patch is refused as locked: ${answers.join(' ').slice(0,400)}`);
  assert.ok(answers.some(out=>/already exists/.test(out)),`a Skill of that name is refused: ${answers.join(' ').slice(0,400)}`);
  assert.equal(await shared(),text,'the Company knowledge is unchanged');
  // The same name again is refused with its reason.
  const again=await asked(owner,{name:name.toUpperCase(),speciality:'Writes it twice.',instructions:''});
  assert.equal(again.success,false);
  assert.match(again.error,/already exists/);
  // A session nobody marked: refused with a reason the Agent can say, and no profile made.
  const count=(await profiles()).length;
  const refused=await asked(other,{name:`Refused ${marker.slice(-6)}`,speciality:'Should not be made.',instructions:''});
  assert.equal(refused.success,false);
  assert.match(refused.error,/Only an Administrator of this Company can make an Agent/);
  assert.equal((await profiles()).length,count,'a refused call makes no profile');
  assert.deepEqual((await profiles()).map(one=>one.name).filter(one=>!before.includes(one)),[made.profile]);
  // #1134: in the same marked session the Administrator asks the main Agent to change the made Agent's settings; each
  // change writes the Agent's own profile in the Engine, answers the value before and after, and its act is written into
  // the Activity log with the Administrator's name. A held key and an unmarked session are refused and change nothing.
  const changedModel=await askedSetting(owner,{agent:name,setting:'model',value:'custom/fake-model-2'});
  assert.equal(changedModel.success,true,JSON.stringify(changedModel));
  assert.deepEqual([changedModel.agent,changedModel.old,changedModel.new,changedModel.changed],[name,'custom/fake-model','custom/fake-model-2',true]);
  const modelNow=(await profiles()).find(one=>one.name===made.profile);
  assert.deepEqual([modelNow.provider,modelNow.model],['custom','fake-model-2'],`${made.profile}'s settings page reads the new model`);
  // The Engine offers fake-model-3, but the mark's Company list does not: the tool refuses it as the screen would.
  const notOffered=await askedSetting(owner,{agent:name,setting:'model',value:'custom/fake-model-3'});
  assert.equal(notOffered.success,false,JSON.stringify(notOffered));
  assert.match(notOffered.error,/not offered by a Provider/);
  const changedEffort=await askedSetting(owner,{agent:name,setting:'agent.reasoning_effort',value:'high'});
  assert.equal(changedEffort.success,true,JSON.stringify(changedEffort));
  assert.deepEqual([changedEffort.old,changedEffort.new],['medium','high']);
  assert.equal((await (await manage(`/api/config?profile=${encodeURIComponent(made.profile)}&include_defaults=false`)).json()).agent?.reasoning_effort,'high',`${made.profile}'s profile holds the new thinking effort`);
  const instructions='You write the install check at once.';
  const changedInstructions=await askedSetting(owner,{agent:name,setting:'instructions',value:instructions});
  assert.equal(changedInstructions.success,true,JSON.stringify(changedInstructions));
  assert.deepEqual([changedInstructions.old,changedInstructions.new],['You write the install check, briefly.',instructions]);
  assert.equal((await (await manage(`/api/profiles/${encodeURIComponent(made.profile)}/soul`)).json()).content,instructions,`${made.profile}'s profile holds the new instructions`);
  const changedFallback=await askedSetting(owner,{agent:name,setting:'fallback_model',value:'custom/fake-model'});
  assert.equal(changedFallback.success,true,JSON.stringify(changedFallback));
  assert.deepEqual([changedFallback.old,changedFallback.new],[null,'custom/fake-model']);
  assert.deepEqual((await (await manage(`/api/config?profile=${encodeURIComponent(made.profile)}&include_defaults=false`)).json()).fallback_providers,
   [{provider:'custom',model:'fake-model'}],`${made.profile}'s profile holds the new Fallback model`);
  const unoffered=await askedSetting(owner,{agent:name,setting:'fallback_model',value:'other/unoffered'});
  assert.equal(unoffered.success,false,JSON.stringify(unoffered));
  assert.match(unoffered.error,/not offered by a Provider/);
  const heldSetting=await askedSetting(owner,{agent:name,setting:'platform_toolsets',value:'web'});
  assert.equal(heldSetting.success,false,JSON.stringify(heldSetting));
  assert.match(heldSetting.error,/holds this setting for every Agent/);
  const unmarkedSetting=await askedSetting(other,{agent:name,setting:'model',value:'custom/fake-model-3'});
  assert.equal(unmarkedSetting.success,false,JSON.stringify(unmarkedSetting));
  assert.match(unmarkedSetting.error,/Only an Administrator of this Company can change an Agent's settings/);
  assert.equal((await profiles()).find(one=>one.name===made.profile).model,'fake-model-2','a refused change writes nothing');
  // #1886: the read tool answers the team inside the Engine: every Agent with what it does and its profile, the main
  // Agent first, and the Routines on each profile, the main Agent's own included. A Routine made on the made Agent through
  // the Engine's own route is read there with its schedule, zone, delivery, state and next run; the tool changes nothing,
  // and a session nobody marked is refused.
  const readName=`Install read ${marker.slice(-6)}`;
  const readJob=await (await manage(`/api/cron/jobs?profile=${encodeURIComponent(made.profile)}`,
   {method:'POST',body:JSON.stringify({name:readName,prompt:'Say one line.',schedule:'0 9 * * 4',timezone:'Africa/Cairo',deliver:'local'})})).json();
  assert.ok(readJob?.id,`a Routine is made on ${made.profile}`);
  const read=await askedRead(owner);
  assert.equal(read.success,true,JSON.stringify(read).slice(0,500));
  const readMain=read.agents.find(one=>one.main===true);
  assert.ok(readMain,`the main Agent is in the team: ${JSON.stringify(read.agents).slice(0,400)}`);
  assert.equal(readMain.profile,profile);
  assert.ok(Array.isArray(readMain.routines),`the main Agent's own Routines are listed under it: ${JSON.stringify(readMain).slice(0,300)}`);
  const readMade=read.agents.find(one=>one.profile===made.profile);
  assert.ok(readMade,`${made.profile} is in the team: ${JSON.stringify(read.agents).slice(0,400)}`);
  assert.deepEqual([readMade.name,readMade.speciality],[name,'Writes the install check.']);
  assert.deepEqual(readMade.routines.map(one=>[one.name,one.schedule,one.timezone,one.deliver,one.on,one.state,Boolean(one.next_run_at)]),
   [[readName,'0 9 * * 4','Africa/Cairo','local',true,'scheduled',true]],'its Routine is read with schedule, zone, delivery, on, state and next run');
  const unmarkedRead=await askedRead(other);
  assert.equal(unmarkedRead.success,false,JSON.stringify(unmarkedRead));
  assert.match(unmarkedRead.error,/Only an Administrator of this Company can see the team/);
  // gtmworks reads the plugin's record and writes each act into the Activity log with the Administrator as its actor.
  const on={plugin:{agentActs:options=>readAgentActs(connection,options),madeAgents:()=>readMadeAgents(connection)}};
  // The worker's slow check writes the same acts every five minutes and can come before a read made here, which then
  // writes none (#5019). So the log itself is read after each, as the Administrator reads it: it is closed to the service
  // role. Imported here, not above: `settled` can also run in an older release's container, which does not have the file.
  const {actsLoggedOnce}=await import(`${process.cwd()}/lib/install-acts-logged.mjs`);
  const administrator=createClient('http://gateway:8080',process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:{user}}=await administrator.auth.signInWithPassword({email:'proxy-owner@example.com',password:'proxy-owner-password'});
  assert.equal(user?.id,ownerId,'the first Company\'s Administrator signs in');
  const loggedOnce=async acts=>{
   const {data:rows,error:logError}=await administrator.from('company_log').select('actor_id,action,details').eq('company_id',company.id).in('details->>act',acts.map(one=>one.id));
   assert.equal(logError,null,JSON.stringify(logError));
   actsLoggedOnce(acts,rows);
  };
  const recorded=await adoptAgentActs(service,{company:company.id,from:{on,session:owner}});
  assert.ok(recorded.cursor>=4,`the reader keeps the act's place: ${recorded.cursor}`);
  assert.equal((await adoptAgentActs(service,{company:company.id,from:{on,session:owner},since:recorded.cursor})).written,0,'and written once');
  // The plugin kept all four acts, and the make tool's own act naming the Administrator who asked for the Agent (#1353);
  // the Activity log has one row for each change, with the Administrator as its actor.
  const kept=await readAgentActs(connection,{session:owner});
  assert.equal(kept.state,'found');
  assert.deepEqual(kept.acts.map(one=>one.setting).sort(),['agent.reasoning_effort','fallback_model','instructions','made','model']);
  assert.deepEqual(kept.acts.filter(one=>one.setting==='made').map(one=>[one.tool,one.agent_profile,one.person]),[[madeAgentTool,made.profile,ownerId]],
   'the make tool kept its act naming the Administrator');
  await loggedOnce(kept.acts.filter(one=>one.tool===agentSettingTool));
  // #1135: the main Agent has a test App of each kind of sign-in the probe passed, added as gtmworks adds one: a header
  // key, a command server's key, run in the Work sandbox, and a browser sign-in. In the marked session it gives them to
  // the Agent it made, and an Agent it makes next starts with them: each key App works there (gtmworks's own test, and a
  // Run of that Agent calls it), the browser sign-in waits for that Agent's sign-in, the Apps screen lists all three for
  // the Agent, an unmarked session is refused and copies nothing, and gtmworks writes each App given into the Activity log.
  // No answer holds a key's value.
  const main={...connection,profile};
  const actsBefore=(await readAgentActs(connection,{})).acts?.length??0;
  try {
   assert.equal(await prepareServer(main,{key:'given-key',url:'http://web:8080/given/mcp',auth:'header',token:givenHeaderKey,redirectUri:null}),null,'the header key App is added to the main Agent');
   assert.equal(await prepareCommandServer(main,{key:'given-command',...givenCommand(),keys:[{name:'GIVEN_SECRET',value:givenCommandKey}]}),null,'the command server is added to the main Agent');
   assert.equal(await prepareServer(main,{key:'given-signin',url:'http://web:8080/given-signin/mcp',auth:'oauth',redirectUri:'http://web:3000/api/apps/callback/given-signin'}),null,'the browser sign-in App is added to the main Agent');
   const unmarkedGive=await askedGive(other,{agent:name,app:'all'});
   assert.equal(unmarkedGive.success,false,JSON.stringify(unmarkedGive));
   assert.match(unmarkedGive.error,/Only an Administrator of this Company can give an Agent an App/);
   const servers=async who=>(await (await manage(`/api/config?profile=${encodeURIComponent(who)}&include_defaults=false`)).json()).mcp_servers??{};
   assert.deepEqual(Object.keys(await servers(made.profile)).filter(key=>givenApps.includes(key)),[],'a refused gift copies nothing');
   const givenAt=Date.now();
   const gave=await askedGive(owner,{agent:name,app:'all'});
   assert.equal(gave.success,true,JSON.stringify(gave));
   const states=list=>Object.fromEntries(list.filter(one=>givenApps.includes(one.app)).map(one=>[one.app,one.state]));
   assert.deepEqual(gave.given.map(one=>[one.agent,one.profile]),[[name,made.profile]]);
   assert.deepEqual(states(gave.given[0].apps),{'given-key':'working','given-command':'working','given-signin':'sign_in'});
   const analystName=`Install Analyst ${marker.slice(-6)}`;
   const madeAt=Date.now();
   const analyst=await asked(owner,{name:analystName,speciality:'Analyses the install check.',instructions:''});
   assert.equal(analyst.success,true,JSON.stringify(analyst));
   assert.deepEqual(states(analyst.apps),{'given-key':'working','given-command':'working','given-signin':'sign_in'},'a made Agent starts with the main Agent\'s Apps');
   for(const said of [gave,analyst,unmarkedGive]) for(const value of [givenHeaderKey,givenCommandKey]) assert.ok(!JSON.stringify(said).includes(value),'no answer holds a key\'s value');
   assert.equal((await pointAtFakeModel(analyst.profile)).status,200);
   for(const [who,since] of [[made.profile,givenAt],[analyst.profile,madeAt]]) {
    const held=await servers(who);
    assert.deepEqual(givenApps.filter(key=>held[key]?.enabled!==false&&held[key]),givenApps,`${who} has the three Apps`);
    assert.match(held['given-command'].args.at(-1),new RegExp(`^builtin cd -- /work/${who} `),`${who}'s command server starts in its own folder`);
    const at={...connection,profile:who};
    assert.equal((await testServer(at,'given-key')).state,'connected',`the header key App works for ${who}`);
    assert.equal((await testServer(at,'given-command')).state,'connected',`the command server works for ${who}`);
    const card=(await readApps(at,{test:false})).apps?.filter(app=>givenApps.includes(app.key)).map(app=>[app.key,app.auth]);
    assert.deepEqual(card,[['given-command','command'],['given-key','header'],['given-signin','oauth']],`the Apps screen lists the three for ${who}`);
    const header=await calls(who,'given-key',since);
    const command=await calls(who,'given-command',since);
    assert.match(command.said,/given command: hello \(key ok\)/,`${who}'s command server got its key`);
    console.log(`main Agent plugin: a Run of ${who} called the given header key App ${header.seconds} s and the command server ${command.seconds} s after the gift`);
   }
   // gtmworks writes one Activity log row per App given, the browser sign-in as waiting, with the Administrator.
   const kept=(await readAgentActs(connection,{session:owner})).acts.filter(one=>one.tool===giveAppsTool);
   assert.deepEqual(kept.map(one=>[one.agent_profile,one.setting,one.new]).filter(one=>givenApps.includes(one[1])).sort(),
    [[made.profile,'given-command','working'],[made.profile,'given-key','working'],[made.profile,'given-signin','sign_in'],
     [analyst.profile,'given-command','working'],[analyst.profile,'given-key','working'],[analyst.profile,'given-signin','sign_in']].sort());
   await adoptAgentActs(service,{company:company.id,from:{on,session:owner},since:recorded.cursor});
   await loggedOnce(kept.filter(one=>givenApps.includes(one.setting)));
   assert.ok(((await readAgentActs(connection,{})).acts?.length??0)>actsBefore);
  } finally {
   // The test Apps go from every profile, so no later check meets a server whose address was this check's.
   for(const who of (await profiles()).map(one=>one.name)) for(const key of givenApps) await disconnectApp({...connection,profile:who},key).catch(()=>{});
  }
  // #1136: the Administrator asks the main Agent to remove the made Agent. An unmarked session is refused; a Run that
  // asks and "confirms" in its one turn removes nothing; the Administrator's next message (gtmworks marks the session
  // again before its Run, as every send does) carries it out: the profile is gone from the Engine, and gtmworks removes
  // the Agent's row and its Conversations and writes the act with the Administrator's name.
  const mark=()=>markOwnerSession(connection,{session:owner,person:ownerId,seconds:3600,access:[{provider:'custom',models:['fake-model','fake-model-2']}]});
  const [unmarkedRemoval]=await askedRemoval(other,{agent:name});
  assert.equal(unmarkedRemoval.success,false,JSON.stringify(unmarkedRemoval));
  assert.match(unmarkedRemoval.error,/Only an Administrator of this Company can remove an Agent/);
  assert.equal((await mark()).state,'marked');
  const sameTurn=await askedRemoval(owner,{agent:name},{twice:true});
  assert.equal(sameTurn.length,2,`the tool was called twice in one turn: ${JSON.stringify(sameTurn)}`);
  assert.deepEqual(sameTurn.map(one=>[one.success,one.removed]),[[true,false],[true,false]],'asked and confirmed in one turn removes nothing');
  assert.match(sameTurn[0].ask,/memory, Skills, Routines, keys and every Conversation with it/);
  assert.ok((await profiles()).some(one=>one.name===made.profile),`${made.profile} is still on the Engine`);
  assert.equal((await mark()).state,'marked');
  const [removed]=await askedRemoval(owner,{agent:name});
  assert.deepEqual([removed.success,removed.removed,removed.profile],[true,true,made.profile],JSON.stringify(removed));
  assert.ok(!(await profiles()).some(one=>one.name===made.profile),`${made.profile} is gone from the Engine`);
  const agentId=made.profile.slice(3).replace(/^(.{8})(.{4})(.{4})(.{4})(.{12})$/,'$1-$2-$3-$4-$5');
  const removedRead=await adoptAgentActs(service,{company:company.id,from:{on,session:owner},since:recorded.cursor});
  // The read that wrote the removal says which Agent left; when the worker wrote it first, this one wrote nothing.
  assert.deepEqual([removedRead.written,removedRead.removed],removedRead.written===0?[0,[]]:[1,[agentId]],'gtmworks reads the removal once');
  const removals=(await readAgentActs(connection,{session:owner})).acts.filter(one=>one.tool===agentRemovalTool);
  assert.deepEqual(removals.map(one=>one.agent_profile),[made.profile],'the plugin kept one removal');
  await loggedOnce(removals);
  const {data:left,error:leftError}=await service.from('hermes_agents').select('id').eq('id',agentId);
  assert.equal(leftError,null,JSON.stringify(leftError));
  assert.deepEqual(left,[],'the Agent\'s row is gone from gtmworks');
  // The Owner stops being one (#886): their marks are taken off, and their next call in the same session is refused.
  const forgotten=await forgetOwnerSessions(connection,{person:ownerId});
  assert.equal(forgotten.state,'forgotten',JSON.stringify(forgotten));
  assert.ok(!(await readOwnerSessions(connection)).sessions.some(one=>one.session===owner),'the mark is taken off');
  const standing=(await profiles()).length;
  const after=await asked(owner,{name:`After ${marker.slice(-6)}`,speciality:'Should not be made.',instructions:''});
  assert.equal(after.success,false);
  assert.match(after.error,/Only an Administrator of this Company can make an Agent/);
  assert.equal((await profiles()).length,standing,'a refused call makes no profile, and the removed one stays gone');
  console.log(`main Agent plugin: an Owner's session made ${made.profile}, which answered, and changed its model, thinking effort, instructions and Fallback model, gave it the main Agent's Apps and made an Agent that started with them, then removed it only in the turn after it asked; another session was refused, a held setting was refused with its reason, the four acts are in the Activity log, and so was the Owner's next call once their mark was taken off`);
 } finally { forgetTurns(); await new Promise(resolve=>model.close(resolve)); }
}

if(step==='tell') {
 assert.ok(marker,'a marker names the session');
 await offered();
 assert.equal((await markOwnerSession(connection,{session:`install-owner-${marker}`,person:`owner-${marker}`,seconds:3600})).state,'marked');
 console.log(`main Agent plugin: told install-owner-${marker} is an Owner's session`);
}

if(step==='told') {
 assert.ok(marker,'a marker names the session');
 await offered();
 const told=await readOwnerSessions(connection);
 assert.equal(told.state,'found');
 assert.ok(told.sessions.some(one=>one.session===`install-owner-${marker}`&&one.person===`owner-${marker}`),'the restore brings back what the plugin was told');
 console.log('main Agent plugin: in place after the restore, with what it was told before the backup');
}
