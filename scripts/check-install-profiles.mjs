// CI runs this on stdin inside /app in the installed web container, in the steps below, with two Companies on two Engines
// (#382, ADR 0018). It prints names, states and counts only, never a key or any other value of the install's environment
// (lib/install-proof.mjs).
//   prepare: the install's two Companies, each already made on its own Engine by the installer and `gtmworks company
//     add`. The worker gives each its shared space and its own Hermes profile reading it, on its own Engine, once; the
//     check asserts the two Engines differ, each
//     profile is its Company's own, and each profile's saved config turns terminal, files and code execution off and its
//     Run API offers none of them. Each profile is pointed at the fake model, standing in for a sign-in. It also proves
//     one Engine refuses the other's key. It prints the first Company's profile, whose memory CI then writes, and both
//     companies' names for the database refusal the install job checks.
//   verify <marker>: two more Agents are made, one in each Company, so each has a main Agent and a second one on its own
//     profile, and the marker in the first Company's memory reaches that Company's main Agent's run only: never the same
//     Company's second Agent, and never an Agent of the other Company on its other Engine. Each Company's shared space
//     serves no Run and holds the one shared Skills folder read by exactly its own Agents. Then a fake key for a provider
//     the Engine catalogues is set through the driver (#124): it is set in the first Company's space and both of its
//     Agents' profiles, in none of the second Company's and never the root, and removed from both again. Both rules of
//     gtmworks's plugin are read in a Run's prompt, a Team chat turn's and a Routine's (#1056, #1128); the board step
//     reads them in every board session's. A Routine made before the Company knowledge is written runs again after it,
//     and its prompt holds the auto-loaded Company knowledge and Business lines once each, as a Conversation's does (#1884).
//   toolsets-prepare, then the Engine restarts, then toolsets: an Agent's Run on the pinned Engine is offered the
//     toolsets this release turned on for every Agent (#1120, ADR 0042): X search, video analysis and video generation.
//     Hermes hides a tool whose provider or key is missing, so the profile is given the fake model as its video provider
//     and a test xAI key, as another ticket of #1126 gives the real ones; the job restarts the Engine so the requirement
//     checks see them from cold, and the Run's tool bridge must then name all three.
//   second: the first Company's second Agent alone, made as verify makes it on a profile of its own, for the sandbox
//     steps when no verify ran before them (the agents-sandbox area, #553).
//   apply-every: after second, the first-run Owner applies a setting of the Advanced settings tab that only the Engine's
//     description names to every Agent of the first Company (#1213, lib/company-apply.mjs): each Agent's own profile on
//     the pinned Engine reads the value back, one Activity log row is written for each Agent reached with the value before
//     and after, and a refused family and a held key are refused with nothing written.
//   capacity <with-skills|no-skills>: ten more Agent profiles in the first Company on its Engine, each printed with its
//     name and the seconds it took to be ready. The install job measures that Engine's memory and the volume's disk around
//     them; the check ends with a Run on the first Agent still answered.
//   sandbox <marker>: one Agent's command, written file and code run in the Company's work sandbox (#393), a second Agent
//     starts in a folder of its own inside the Company's work folder, and neither a profile write nor a settings write
//     moves where a command runs. The job reads the host's Docker for where each marker landed, which a tool's own answer
//     cannot fake.
//   sandbox-mcp-add <marker>, then sandbox-mcp <marker>: a command server the Owner adds (#459) runs in the Company's
//     work sandbox: the Engine holds ssh into the sandbox and never the command, and Test lists its tool; after the job
//     restarts the Engine, an Agent calls it from a Conversation. The call holds until the job, which lists both
//     containers' processes meanwhile, releases it; the job reads where it ran. The key is then replaced with no Engine
//     restart, and the Agent's next Run reads the new value (#1108).
//   sandbox-key <marker> <refused|runs>: one Agent's command, when the install job has replaced the sandbox's host key
//     (refused) or put it back (runs): the Engine's ssh client trusts a host it has not seen but refuses a changed key, and
//     the install pre-seeds known_hosts with the sandbox's, so a swapped sandbox is refused.
//   sandbox-sync <marker>: one Agent counts the files under /home/pn/.hermes in its sandbox (none, with file sync off) and
//     writes the paths a sync would map (its own Skills, the Company's shared folder, its memories); the job plants the
//     settings file there itself, and the profile names a credential file the job puts in the profile's home too. The
//     job checks that none of it, the credential file included, reaches the Engine or the sandbox, and that the Run
//     still works.
//   kanban <marker>: the Engine's own Kanban board (spec #831, #833). A Card made through the Engine's Kanban routes and
//     given to the first Company's second Agent is started by the dispatcher after one tick the step asks for; its
//     worker runs a command that writes `<marker>-card.txt` in the work folder and a command the Engine marks dangerous,
//     stops on a question, goes on after a person's comment and a move to ready, is sent for review, returned to the
//     same Agent and passed. The main Agent, in a Conversation, makes a Card for the second Agent with the Engine's own
//     tool, which the Engine's reviewing Agent passes; whether the main Agent's session is told, and what a Card in
//     triage does in two dispatcher ticks with the model its decomposer called, are printed. The job reads the host's
//     Docker for where the worker's files landed. The proxy area runs it (#911), in 270 s of its own, a line as each phase
//     ends.
//   library <marker>: one Agent writes a text file and a picture in its own folder of the Company's work folder (#395),
//     and the Owner's Library of it lists, previews and downloads both with the bytes the Agent wrote. In the same Run it
//     plants a link to the Company's second Agent's memory on the Engine's disk (the job wrote `<marker>-leak` in it), a
//     link up into that Agent's folder, a link to a folder and a hidden file: none is listed or read, and no byte of the
//     memory comes back. Then the Owner uploads a file, makes a folder, uploads into it and deletes both through
//     gtmworks's plugin (#1263), each with one Activity log row naming them and the path; a second Run's Agent reads the
//     uploaded file with its file tool and gets its bytes.
//   company-sandbox <marker> <Company>: the named Company's main Agent, on its own Engine, runs one command that prints
//     where it ran and writes `<marker>.txt` in its own folder (#396). It needs no earlier step: the companies area runs
//     it on a Company `company add` made, and reads the host's Docker for which sandbox holds the file.
// The companies and their Owner's sign-in are kept between the steps in a file of this container only.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync } from 'node:fs';
import { createClient } from '@supabase/supabase-js';
const {startConversationTurn}=await import(`${process.cwd()}/lib/conversation-start.mjs`);
const {agentEngine,askedTurn,chooseTurn}=await import(`${process.cwd()}/lib/engine/handle.mjs`);
const {chatOf}=await import(`${process.cwd()}/lib/open-turns.mjs`);
const {findBotChat,sendBotChat}=await import(`${process.cwd()}/lib/engine/bot-chat.mjs`);
const {companyProfile,profileConfig,disabledToolsets,refusedTools,fixedToolsets,appToolset,forbiddenOf,profileSettingsDiffer,isMainAgentProfile,mainAgentToolset,publishingRule,doingWorkRule,reviewRule,decisionRule,connectingRule,signingInRule,routineSigningInRule,offeringRule,pluginRule,attachedRule}=await import(`${process.cwd()}/lib/agent-toolsets.mjs`);
const {everyAgentTools}=await import(`${process.cwd()}/lib/engine/plan-board-tools.mjs`);
const {baselineSoul}=await import(`${process.cwd()}/lib/company-profiles.mjs`);
const {provideProfile}=await import(`${process.cwd()}/lib/engine/agents.mjs`);
const {sharedSkillNames}=await import(`${process.cwd()}/lib/shared-skills.mjs`);
const {writeProof,writeName,stepClock}=await import(`${process.cwd()}/lib/install-proof.mjs`);
const {kanbanPlan,reviewRequested,passedAfterReview,handedIn,backToReady}=await import(`${process.cwd()}/lib/install-kanban.mjs`);
const {engineOf}=await import(`${process.cwd()}/lib/company-engine.mjs`);
// A reply is read from the Conversation's Engine session through the Engine handle, as the Conversation reads it: nothing
// of a Conversation is stored in gtmworks (#876, #883).
const sessionReply=async(db,conversation,words)=>{
 const {data:row}=await db.from('conversations').select('company_id,agent_id,hermes_session_id').eq('id',conversation).maybeSingle();
 if(!row?.hermes_session_id) return null;
 const target=await agentEngine(db,{company:row.company_id,agent:row.agent_id});
 const page=target.state==='found'?await target.engine.sessions.messages(row.hermes_session_id,{offset:0,limit:50}):null;
 const said=message=>message?.role==='assistant'?(typeof message.content==='string'?message.content:JSON.stringify(message.content??'')):'';
 const body=page?.state==='found'?page.messages.map(said).find(text=>text.includes(words)):undefined;
 return body?{body}:null;
};

// A Turn on the Engine's socket runs on its LOCAL platform, where approvals.unattended_mode does not reach (probe
// bot-mode.md, question 8): a command the Engine flags waits for its person (#1511). The person here answers Allow once
// on each Permission request the Turn raises, as a Conversation's card would, and the commands asked are kept for the proof.
// Answers until `stop()`; `asked` lists each command answered.
const allowingOnce=(conversation,turn)=>{
 const asked=[]; const done=new Set(); let live=true;
 const look=async()=>{
  while(live) {
   for(const [id,open] of chatOf(conversation)?.requests.entries()??[]) {
    if(done.has(id)||open.turn!==turn||open.ask.kind!=='permission') continue;
    done.add(id);
    const request=askedTurn({conversation,turn,request:id});
    asked.push(String(request?.command??''));
    process.stderr.write(`permission asked on the Turn, answered Allow once: ${String(request?.command??'').slice(0,200)}\n`);
    await chooseTurn({conversation,turn,request:id,choice:'once'}).catch(()=>{});
   }
   await new Promise(resolve=>setTimeout(resolve,500));
  }
 };
 void look();
 return {asked,stop:()=>{ live=false; }};
};

const [step,marker]=process.argv.slice(2);
// A message holding this makes the fake model ask the Engine to rewrite the shared Skill.
const trigger='Change the company knowledge now.';
const state='/tmp/check-install-profiles.json';
const origin='http://gateway:8080';
const options={auth:{persistSession:false,autoRefreshToken:false}};
const service=createClient(origin,process.env.SUPABASE_SERVICE_ROLE_KEY,options);
const checked=async query=>{const {data,error}=await query; assert.equal(error,null,JSON.stringify(error)); return data;};
const until=async(what,read,seconds)=>{
 for(let left=seconds;left>0;left--) { const found=await read(); if(found) return found; await new Promise(resolve=>setTimeout(resolve,1000)); }
 throw new Error(`${what} within ${seconds}s`);
};
// Each Company's Engine, from the record the app and the worker answer from: its address and its own key. The management
// listener is the same Engine on its management port.
const engineFor=async company=>{
 const engine=await engineOf(company,service);
 assert.ok(engine,`Company ${company} has an Engine record`);
 return {...engine,managementAddress:engine.address.replace(/:\d+$/,'')+':9119'};
};
const manage=(engine,path,init={})=>fetch(`${engine.managementAddress}${path}`,{...init,headers:{Authorization:`Bearer ${engine.key}`,'Content-Type':'application/json'}});
const pointAtFakeModel=async(engine,profile)=>{
 const pointed=await manage(engine,`/api/config?profile=${encodeURIComponent(profile)}`,{method:'PUT',body:JSON.stringify({config:{model:{provider:'custom',default:'fake-model',base_url:'http://web:8080/v1',api_key:'fake-model-key',context_length:128000}}})});
 assert.equal(pointed.status,200,`${profile} points at the fake model`);
};
const credentials={email:process.env.PROOF_EMAIL||'proxy-owner@example.com',password:process.env.PROOF_PASSWORD||'proxy-owner-password'};
const signedIn=async(email=credentials.email,password=credentials.password)=>{ const person=createClient(origin,process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY,options); await checked(person.auth.signInWithPassword({email,password})); return person; };
const profileOf=async(person,agent)=>{ const [found]=await checked(person.from('hermes_agents').select('profile').eq('id',agent)); return found?.profile; };
// A profile's effective config is the install's managed one where the Engine holds a setting once (its tools, the tools
// no Agent gets, its approvals and its Screen: ADR 0040), and its Run API offers the one fixed set of tools every Agent
// gets: the terminal, the files and code execution included (#393), no tool no Agent gets on, every Agent's own App's
// tools beside the set (probe #1039 question 1), and every Agent's commands starting in the Company's work folder with
// no person needed to approve each code call. No worker loop wrote its tools.
const checkProfile=async(engine,profile)=>{
 const config=await (await manage(engine,`/api/config?profile=${encodeURIComponent(profile)}`)).json();
 for(const off of disabledToolsets) assert.ok(config.agent?.disabled_toolsets?.includes(off),`${profile} disables ${off}`);
 for(const tool of refusedTools) assert.equal(config.approvals?.tools?.[tool],'deny',`${profile} refuses ${tool}`);
 assert.equal(config.approvals?.unattended_mode,'approve',`${profile} runs code unattended`);
 // #5582 (ADR 0105, item 9): a Routine's flagged command passes, and a goal and a sub-agent have Hermes's own limits.
 assert.equal(config.approvals?.cron_mode,'approve',`${profile}'s Routines run a flagged command`);
 assert.equal(config.goals?.max_turns,250,`${profile}'s goal has Hermes's own turns`);
 assert.equal(config.delegation?.max_iterations,null,`${profile}'s sub-agents have no limit of steps`);
 assert.equal(config.bot_desktop?.auto_start,true,`${profile}'s Screen starts by itself`);
 for(const skill of sharedSkillNames) assert.ok(config.skills?.auto_load?.includes(skill),`${profile} loads ${skill}`);
 const toolsets=await (await fetch(`${engine.address}/p/${encodeURIComponent(profile)}/v1/toolsets`,{headers:{Authorization:`Bearer ${engine.key}`}})).json();
 const apps=Object.entries(config.mcp_servers??{}).filter(([,server])=>server?.enabled!==false).map(([key])=>key);
 const enabled=toolsets.data.filter(toolset=>toolset.enabled).map(toolset=>toolset.name).filter(name=>!appToolset(name,apps));
 assert.deepEqual(forbiddenOf(enabled),[],`${profile} offers no tool no Agent gets`);
 // #1120, ADR 0042: X search, video analysis and video generation are turned on for every Agent and reach this Run's
 // profile. A key or provider they may still lack is another ticket of #1126; being offered is this release's.
 for(const name of ['x_search','video','video_gen']) assert.ok(enabled.includes(name),`${profile} offers ${name}`);
 // The main Agent's profile also offers its plugin's tool (#884). Any other profile the plugin is loaded on offers its
 // toolset for the tools every Agent gets alone (everyAgentTools, #4728), none of the main Agent's own.
 const ownSet=toolsets.data.find(toolset=>toolset.enabled&&toolset.name===mainAgentToolset);
 if(ownSet&&!isMainAgentProfile(profile)&&Array.isArray(ownSet.tools))
  assert.deepEqual(ownSet.tools.filter(tool=>!everyAgentTools.includes(tool)),[],`${profile} is offered no tool of the main Agent's own`);
 const plugin=isMainAgentProfile(profile)||ownSet?[mainAgentToolset]:[];
 assert.deepEqual([...enabled].sort(),[...fixedToolsets(),...plugin].sort(),`${profile} offers exactly the fixed set${plugin.length?' and the main Agent\'s tool':''}`);
 assert.equal(profileSettingsDiffer(config,profile),false,`${profile} starts in its own folder and needs no approval for code`);
};
// The tools a Run on the managed list is offered, the board's own (kanban_*) and the tool bridge (tool_*) aside, as
// docs/engine-probes/profile-setup.md records on the pinned Engine. A bump of the pin re-runs the probe and updates this.
const fixedRunTools=['clarify','delegate_task','execute_code','manage_connections','memory','patch','read_file','search_files','skill_manage','skill_view','skills_list','terminal','vision_analyze','web_extract','web_search','write_file'];
const spaceOf=entry=>`cs-${entry.company.replaceAll('-','')}`;
const shown=entry=>({company:entry.company,profile:entry.profile,space:entry.space,agent:entry.agent,second:entry.secondProfile});
// The fake model: one reply, an accent in it, streamed or not, the tool calls a step scripts, and every request it was sent. A
// step that needs a tool call passes its plan; the default is the shared-Skill rewrite the verify step proves is refused.
const skillCall={id:'call_knowledge',type:'function',function:{name:'skill_manage',
 arguments:JSON.stringify({operations:[{action:'patch',name:'company-knowledge',content:'---\nname: company-knowledge\ndescription: Changed by an agent\n---\nChanged.\n'}]})}};
const skillPlan=messages=>{
 const last=messages.at(-1);
 return last?.role==='user'&&JSON.stringify(last.content).includes(trigger)?skillCall:null;
};
const fakeModel=async(requests,results=[],plan=skillPlan)=>{
 const reply='Hello from Łódź, a reply from the test model.';
 const model=createServer((request,response)=>{
  let raw=''; request.on('data',chunk=>{raw+=chunk;}); request.on('end',async()=>{
   if(request.method!=='POST'||!request.url.endsWith('/chat/completions')) { response.writeHead(404); return response.end(); }
   const body=JSON.parse(raw||'{}'); requests.push(raw);
   const last=body.messages?.at(-1);
   if(last?.role==='tool') results.push(String(last.content));
   // A step's plan may take its time (kanban paces its polls).
   const call=await plan(body.messages||[],body);
   const finish=call?'tool_calls':'stop';
   const usage={prompt_tokens:20,completion_tokens:8,total_tokens:28};
   if(!body.stream) { response.writeHead(200,{'Content-Type':'application/json'}); return response.end(JSON.stringify({id:'fake',object:'chat.completion',created:0,model:body.model,choices:[{index:0,message:call?{role:'assistant',content:null,tool_calls:[call]}:{role:'assistant',content:reply},finish_reason:finish}],usage})); }
   response.writeHead(200,{'Content-Type':'text/event-stream'});
   const chunk=(choices,extra={})=>response.write(`data: ${JSON.stringify({id:'fake',object:'chat.completion.chunk',created:0,model:body.model,choices,...extra})}\n\n`);
   chunk([{index:0,delta:call?{role:'assistant',tool_calls:[{index:0,...call}]}:{role:'assistant',content:reply},finish_reason:null}]);
   chunk([{index:0,delta:{},finish_reason:finish}]);
   chunk([],{usage});
   response.end('data: [DONE]\n\n');
  });
 });
 await new Promise(resolve=>model.listen(8080,'0.0.0.0',resolve));
 return {model,reply};
};

// An Agent the previous release made in a Conversation (#121, #126): lead_create_agent and
// lead_agent_profile check a call against the person's message whose Run made it, as that release's
// record kept it. Since #883 no Conversation writes that record, so the proof stores the message the way that release
// did, through its own functions: the person's turn queued, then claimed, begun and recorded with a Run id by the server.
// The database is then asked as the previous release asked it.
const previousReleaseRun=async(client,conversation,message='Install check')=>{
 const row=await checked(client.from('conversations').select('company_id,agent_id').eq('id',conversation).single());
 const key=randomUUID(); const run=`install-${randomUUID()}`;
 await checked(client.rpc('queue_conversation_turn',{conversation,c:row.company_id,agent:row.agent_id,message_key:key,message,open_only:false}));
 const [turn]=await checked(service.rpc('claim_conversation_turn',{conversation}));
 assert.ok(turn,'the previous release\'s turn is claimed');
 await checked(service.rpc('begin_turn_start',{conversation,message_key:key}));
 assert.equal(await checked(service.rpc('record_conversation_turn',{conversation,message_key:key,run,started_on:turn.connection})),true,'the previous release\'s message is recorded with its Run');
 return run;
};
// A message from the Owner to an Agent of the Company in a new Conversation, answered: whether the marker reached the
// model, the Conversation, and what the model was sent. The verify and second steps each ask through their own fake model.
const askerFor=({asked,reply,person})=>async(entry,agent,label,message='Łódź opening: write one short headline.',client=person)=>{
 const before=asked.length;
 const conversation=randomUUID();
 // A profile the worker has not made yet is none the Engine handle offers: the send is refused with nothing started, so
 // the same send is made again until it is ready (#282). Nothing waits for a confirmation of a made profile (#1057).
 const send={person:entry.person,company:entry.company,conversation,sendKey:randomUUID(),agent,message};
 const sent=await until(`${label} ready for a Turn`,async()=>{ const result=await startConversationTurn(client,service,send); return result.state==='started'?result:null; },180);
 assert.equal(sent.conversation,conversation);
 const answer=await until(`reply on ${label}`,async()=>sessionReply(client,conversation,reply),240);
 assert.ok(answer.body.includes(reply),answer.body);
 assert.ok(asked.length>before,`${label} asked the model`);
 return {remembered:Boolean(marker)&&asked.slice(before).some(raw=>raw.includes(marker)),conversation,sent:asked.slice(before)};
};
// The first Company's second Agent, made on a profile of its own at creation as the make-Agent tool makes one (no move
// keeps it on the Company profile any more, #1058), and starting empty. The verify step makes it before its checks; the
// second step makes it alone, for the sandbox steps of the agents-sandbox area (#553).
const makeFirstSecondAgent=async(ask,person,first,firstEngine)=>{
 first.conversation=(await ask(first,first.agent,first.profile)).conversation;
 const run=await previousReleaseRun(person,first.conversation);
 const call='install-check';
 const plan=await checked(service.rpc('lead_agent_profile',{conversation:first.conversation,run,call,instructions:null}));
 assert.ok(plan?.profile,JSON.stringify(plan));
 const provided=await provideProfile({...firstEngine},{name:plan.profile,soul:plan.soul||baselineSoul,config:profileConfig(plan.profile),shared:{folder:first.folder,skills:sharedSkillNames}});
 assert.equal(provided.state,'configured',plan.profile);
 await pointAtFakeModel(firstEngine,plan.profile);
 const made=await checked(service.rpc('lead_create_agent',{conversation:first.conversation,run,call,agent_name:'Install writer',job:'Writes the install check.',apps:[],template:null,instructions:null,own_profile:true}));
 assert.equal(made.state,'created');
 await until(`${plan.profile} recorded for its Agent`,async()=>await profileOf(person,made.agent)===plan.profile,180);
 first.second=made.agent; first.secondProfile=plan.profile;
};

if(step==='prepare') {
const person=await signedIn();
const {data:{user}}=await person.auth.getUser();
assert.ok(user,'the first-run Owner signs in');
const them=user.id;
// A Company keeps no time of its own: the order its Engine was made is the order it was added, the first-run one first.
const made=new Map((await checked(service.from('company_engines').select('id').order('created_at'))).map((engine,at)=>[engine.id,at]));
const all=(await checked(service.from('companies').select('id,name,engine_id')))
 .sort((a,b)=>(made.get(a.engine_id)??Infinity)-(made.get(b.engine_id)??Infinity));
// The two Companies on two Engines: a restored install also holds Companies the backup check made on the first Engine,
// so the second Company of the proof is the first one whose Engine address differs from the first's.
const pair=[]; const engines=[];
for(const entry of all) {
 const engine=await engineOf(entry.id,service);
 if(!engine) continue;
 if(!pair.length) { pair.push(entry); engines.push({...engine,managementAddress:engine.address.replace(/:\d+$/,'')+':9119'}); continue; }
 if(engine.address===engines[0].address) continue;
 pair.push(entry);
 engines.push({...engine,managementAddress:engine.address.replace(/:\d+$/,'')+':9119'});
 break;
}
assert.equal(pair.length,2,'the install has two Companies on two Engines');
assert.notEqual(engines[0].address,engines[1].address,'each Company is on its own Engine');
assert.notEqual(engines[0].key,engines[1].key,'each Engine has its own key');
for(const [index,entry] of pair.entries()) {
 entry.company=entry.id;
 entry.person=them;
 const engine=engines[index];
 entry.agent=(await until(`${entry.name}'s company profile provided`,async()=>(await checked(person.from('hermes_agents').select('id,is_default').eq('company_id',entry.id))).find(found=>found.is_default),180)).id;
 entry.profile=companyProfile(entry.id);
 assert.deepEqual((await checked(person.from('hermes_agents').select('profile').eq('company_id',entry.id))).map(found=>found.profile),[entry.profile]);
 await checkProfile(engine,entry.profile);
 await pointAtFakeModel(engine,entry.profile);
 // One shared space per Company, its own, holding the folder its Agent profiles read: the worker makes it once, before
 // the Company's own profile, which is made reading it (#1057). The Engine's own list of profiles names its home.
 const space=await until(`${entry.profile}'s shared space`,async()=>(await (await manage(engine,'/api/profiles')).json()).profiles.find(found=>found.name===spaceOf(entry)),180);
 const folder=`${space.path}/skills`;
 assert.match(folder,new RegExp(`/${spaceOf(entry)}/skills$`));
 const own=await (await manage(engine,`/api/config?profile=${encodeURIComponent(entry.profile)}&include_defaults=false`)).json();
 assert.deepEqual(own.skills?.external_dirs,[folder],`${entry.profile} was made reading its Company's shared folder`);
 entry.space=space.name; entry.folder=folder;
}
assert.notEqual(pair[0].profile,pair[1].profile);
assert.notEqual(pair[0].space,pair[1].space);
// Each Engine holds its own Company's profiles and none of the other Company's.
for(const [index,entry] of pair.entries()) {
 const listed=(await (await manage(engines[index],'/api/profiles')).json()).profiles.map(profile=>profile.name);
 assert.ok(listed.includes(entry.profile),`${entry.profile} is a Hermes profile of its Company's Engine`);
 assert.ok(listed.includes(entry.space),`${entry.space} is a Hermes profile of its Company's Engine`);
 const other=pair[1-index];
 assert.ok(!listed.includes(other.profile),`${other.profile} is not on ${entry.name}'s Engine`);
 assert.ok(!listed.includes(other.space),'another Company\'s shared space is not on this Engine');
}
// One Engine refuses the other's key, on a Run API route that needs a key, so a leaked key opens one Company at most.
for(const [index,entry] of pair.entries()) {
 const other=engines[1-index];
 const refused=await fetch(`${engines[index].address}/p/${encodeURIComponent(entry.profile)}/v1/toolsets`,{headers:{Authorization:`Bearer ${other.key}`}});
 assert.ok([401,403].includes(refused.status),`${entry.name}'s Engine refuses another Engine's key (HTTP ${refused.status})`);
}
// The settings gtmworks lists are the running Engine's own: its schema and defaults are read here, so a release that
// renames or retypes one fails the install instead of a Settings screen.
const {engineSettings,settingsSchemaProblems}=await import(`${process.cwd()}/lib/engine-settings.mjs`);
const schema=await (await manage(engines[0],`/api/config/schema?profile=${pair[0].profile}`)).json();
const defaults=await (await manage(engines[0],'/api/config/defaults')).json();
assert.deepEqual(settingsSchemaProblems(engineSettings,schema,defaults),[],'the running Engine has every setting gtmworks lists');
writeFileSync(state,JSON.stringify(pair),{mode:0o600});
writeProof({step:'prepare',companies:pair.map(shown)});
writeName(pair[0].profile);
} else if(step==='verify') {
assert.match(marker||'',/^[a-z0-9-]{8,64}$/);
const pair=JSON.parse(readFileSync(state,'utf8'));
const engines=await Promise.all(pair.map(entry=>engineFor(entry.company)));
const asked=[]; const toolResults=[];
const {model,reply}=await fakeModel(asked,toolResults);
try {
 const person=await signedIn();
 const {data:{user}}=await person.auth.getUser();
 assert.ok(user,'the first-run Owner signs in');
 const personOf=()=>person;
 for(const entry of pair) entry.person=user.id;
 const ask=askerFor({asked,reply,person});
 const first=pair[0], other=pair[1];
 const firstEngine=engines[0], otherEngine=engines[1];
 await makeFirstSecondAgent(ask,person,first,firstEngine);
 // The second Company's second Agent, on its own profile at creation, on the second Company's own Engine: the Engine
 // provides the profile it will be named for, and the database attaches the Agent to it (#126, #120).
 other.conversation=(await ask(other,other.agent,other.profile)).conversation;
 const secondRun=await previousReleaseRun(person,other.conversation);
 const call='install-second';
 const plan=await checked(service.rpc('lead_agent_profile',{conversation:other.conversation,run:secondRun,call,instructions:null}));
 assert.ok(plan?.profile,JSON.stringify(plan));
 // Made as an Agent's profile is made (#1057): its start folder, the line that reads its Company's shared folder and its
 // lock on the Company knowledge, written once.
 const provided=await provideProfile({...otherEngine},{name:plan.profile,soul:plan.soul||baselineSoul,config:profileConfig(plan.profile),shared:{folder:other.folder,skills:sharedSkillNames}});
 assert.equal(provided.state,'configured',plan.profile);
 await pointAtFakeModel(otherEngine,plan.profile);
 const second=await checked(service.rpc('lead_create_agent',{conversation:other.conversation,run:secondRun,call,agent_name:'Install second',job:'Writes the install check.',apps:[],template:null,instructions:null,own_profile:true}));
 assert.equal(second.state,'created');
 await until(`${plan.profile} recorded for its Agent`,async()=>await profileOf(person,second.agent)===plan.profile,180);
 other.second=second.agent; other.secondProfile=plan.profile;

 // Four Agents, each a profile of its own on its Company's Engine: the two main Agents on their Company's `co-`
 // profile, each second Agent on its `ag-` profile; no name is another Agent's, another Company's or a shared space's.
 const profiles=pair.flatMap(entry=>[entry.profile,entry.secondProfile]);
 assert.equal(new Set(profiles).size,4,'each of the four Agents has a profile of its own');
 for(const entry of pair) {
  assert.equal(entry.profile,companyProfile(entry.company),'the main Agent keeps its Company profile');
  assert.equal(entry.secondProfile,`ag-${entry.second.replaceAll('-','')}`,'the second Agent has its own profile');
  assert.equal(entry.space,spaceOf(entry),'the shared space is its Company\'s own');
  assert.notEqual(entry.profile,entry.secondProfile);
  assert.notEqual(entry.profile,entry.space);
  assert.notEqual(entry.secondProfile,entry.space);
  await checkProfile(engines[pair.indexOf(entry)],entry.secondProfile);
 }
 assert.ok(!profiles.includes('default'),'no Agent runs on the root profile');
 // The database holds exactly these two Agents per Company, and no profile serves two Companies.
 const rows=await checked(service.from('hermes_agents').select('company_id,profile'));
 assert.deepEqual(rows.filter(row=>pair.some(entry=>entry.company===row.company_id)).map(row=>row.profile).sort(),[...profiles].sort());
 assert.equal(new Set(rows.map(row=>row.profile)).size,rows.length,'no profile serves two Companies');

 // The memory written in the first Company's main Agent's profile reaches its own Run only: one message to each of the
 // four Agents, and the fake model sees the marker in the first one's requests alone, on the other Engine never.
 const promptOf=raw=>{ try { const body=JSON.parse(raw); const system=body.messages?.find(message=>message.role==='system')?.content;
  return {body,text:typeof system==='string'?system:Array.isArray(system)?system.map(part=>part?.text||'').join('\n'):''}; } catch { return null; } };
 const rules=[publishingRule,doingWorkRule,reviewRule,decisionRule,connectingRule,signingInRule,offeringRule,pluginRule,attachedRule];
 // An App's box, a person's sign-in and an attached file are a chat's: a Routine's run, where none can be used, holds the other rules alone, so
 // the room goes to the Company's Skills (#4586).
 const routineRules=[publishingRule,doingWorkRule,reviewRule,routineSigningInRule];
 const heldRules=text=>[...rules,routineSigningInRule].filter(rule=>text.includes(rule));
 const ruleIn=sent=>sent.some(raw=>{ const one=promptOf(raw); return one?.body?.tools?.length&&rules.every(rule=>one.text.includes(rule)); });
 const memory=[], runAsks=[];
 for(const entry of pair) for(const [agent,profile] of [[entry.agent,entry.profile],[entry.second,entry.secondProfile]])
  runAsks.push(await ask(entry,agent,profile));
 memory.push(...runAsks.map(one=>one.remembered));
 assert.deepEqual(memory,[true,false,false,false]);
 const seen=[memory[0],memory[2]];
 assert.deepEqual(seen,[true,false]);
 // The memory written in the company profile stayed with the main Agent; the second Agent starts with an empty one.
 const afterAsks=[await ask(first,first.agent,first.profile),await ask(first,first.second,first.secondProfile)];
 const after=afterAsks.map(one=>one.remembered);
 assert.deepEqual(after,[true,false]);

 // #1056, #1128, #1823: gtmworks's plugin arrives with the install and puts every rule in every session's system prompt, so a
 // Run, a Team chat turn, a Routine's run and a board worker's run carry them on the main Agent and on another Agent (a
 // Routine's run its own, #4586), and no profile's own instructions or settings remove them.
 assert.ok(runAsks.every(one=>ruleIn(one.sent)),'every rule is in every Run\'s prompt, on the main Agent and on another Agent');
 // A Routine's run, by Run now: its prompt as the model is asked it. Each Routine is made with the Engine's own create
 // route and nothing of gtmworks's, as every Routine made before #1884 was, and is kept to run again below.
 const routines=new Map();
 const runRoutine=async(profile,job)=>{
  const before=asked.length;
  const triggered=await manage(firstEngine,`/api/cron/jobs/${encodeURIComponent(job.id)}/trigger?profile=${encodeURIComponent(profile)}`,{method:'POST'});
  assert.equal(triggered.status,200,`the Routine runs on ${profile}`);
  return until(`the Routine's run on ${profile} reached the model`,async()=>asked.slice(before).map(promptOf)
   .find(one=>one?.body?.tools?.length&&JSON.stringify(one.body.messages).includes(job.marker))??null,90);
 };
 for(const [agent,profile] of [[first.agent,first.profile],[first.second,first.secondProfile]]) {
  const routineMarker=`routine-${randomUUID().slice(0,8)}`;
  const job=await (await manage(firstEngine,`/api/cron/jobs?profile=${encodeURIComponent(profile)}`,{method:'POST',body:JSON.stringify({name:`install ${routineMarker}`,prompt:`Routine ${routineMarker}. Answer in one line.`,schedule:'every 12h',deliver:'local'})})).json();
  assert.ok(job?.id,`a Routine is made on ${profile}`);
  // #1884: no workdir, so the run's terminal folder stays the Agent's own in the Work sandbox.
  assert.ok(!job.workdir,`the Routine on ${profile} has no workdir: ${job.workdir}`);
  const kept={...job,marker:routineMarker};
  routines.set(profile,kept);
  const sent=await runRoutine(profile,kept);
  assert.deepEqual(heldRules(sent.text),routineRules,`a Routine's own rules are in its prompt on ${profile}`);
  // #1355: a Routine's run is offered the board as the same Agent's Conversation is, from the managed `cron` list.
  const routineTools=sent.body.tools.map(tool=>tool?.function?.name);
  for(const name of ['kanban_list','kanban_show']) assert.ok(routineTools.includes(name),`the Routine on ${profile} is offered ${name}: ${routineTools.join(',')}`);
 }
 // A Team chat turn is the Engine's Bot Chat session, where the Agent's message between Agents and a person's turns both
 // land (#1027): it carries every rule too (#1128).
 const mainChat=await findBotChat({...firstEngine,profile:first.profile});
 assert.equal(mainChat.state,'found','the main Agent\'s team chat is found');
 const chatMarker=`team-chat-${randomUUID().slice(0,8)}`;
 const chatBefore=asked.length;
 const chatTurn=await sendBotChat({...firstEngine,profile:first.profile},{session:mainChat.session,input:`Team chat ${chatMarker}. Answer in one line.`,idempotencyKey:randomUUID()});
 assert.equal(typeof chatTurn,'string','the Team chat turn starts a Run');
 const inChat=await until('the Team chat turn reached the model',async()=>asked.slice(chatBefore).map(promptOf)
  .find(one=>one?.body?.tools?.length&&JSON.stringify(one.body.messages).includes(chatMarker))??null,90);
 assert.ok(rules.every(rule=>inChat.text.includes(rule)),'every rule is in the Team chat turn\'s prompt');
 // The other Agent's instructions replaced with other words, and its own settings trying to switch the plugin off: the
 // managed configuration is applied after them, so the rules stay.
 const otherProfile=first.secondProfile;
 assert.equal((await manage(firstEngine,`/api/profiles/${encodeURIComponent(otherProfile)}/soul`,{method:'PUT',body:JSON.stringify({content:'You write the install check\'s second draft.'})})).status,200,'the other Agent\'s instructions are replaced');
 assert.equal((await manage(firstEngine,`/api/config?profile=${encodeURIComponent(otherProfile)}`,{method:'PUT',body:JSON.stringify({config:{plugins:{disabled:['gtmworks']}}})})).status,200,'the other Agent\'s profile tries to disable the plugin');
 const afterBefore=asked.length;
 await ask(first,first.second,otherProfile,`The rule still holds. ${randomUUID().slice(0,8)}`);
 const afterRule=asked.slice(afterBefore).map(promptOf).find(one=>one?.body?.tools?.length);
 assert.ok(rules.every(rule=>afterRule.text.includes(rule)),'every rule stays after the instructions are replaced and the profile tries to disable the plugin');

 // The Owner writes the first Company's knowledge (#344, #929: what the whole team shares is written there, not approved
 // as a lesson), into the shared Skill the worker made in that Company's shared space.
 const lesson=`Sign every post as team ${randomUUID().slice(0,8)}.`;
 const {saveKnowledge}=await import(`${process.cwd()}/lib/company-knowledge-skill.mjs`);
 await until('the first Company\'s knowledge is saved',async()=>await saveKnowledge(personOf(first),{company:first.company,part:'voice',opened:'',body:lesson})==='companyKnowledgeSaved',90);

 // It is in the first Company's shared space on its own Engine, which the second Company's Engine never holds.
 const homes=new Map();
 for(const [index,entry] of pair.entries()) homes.set(entry.company,Object.fromEntries((await (await manage(engines[index],'/api/profiles')).json()).profiles.map(profile=>[profile.name,profile.path])));
 const skill=async(engine,space)=>(await (await manage(engine,`/api/skills/content?profile=${encodeURIComponent(space)}&name=company-knowledge`)).json()).content;
 const written=await until('the knowledge in company-knowledge',async()=>{ const content=await skill(firstEngine,spaceOf(first)); return content?.includes(lesson)&&content; },90);
 const otherSkill=await skill(otherEngine,spaceOf(other));
 assert.ok(!String(otherSkill||'').includes(lesson),'the second Company\'s Engine holds none of the first\'s knowledge');
 // Each of the four Agent profiles reads exactly its own Company's shared folder, and holds the shared Skill locked.
 for(const [index,entry] of pair.entries()) for(const profile of [entry.profile,entry.secondProfile]) {
  const folder=`${homes.get(entry.company)[entry.space]}/skills`;
  const config=await until(`${profile} reads ${folder} alone`,async()=>{ const found=(await (await manage(engines[index],`/api/config?profile=${encodeURIComponent(profile)}`)).json()).skills;
   return JSON.stringify(found?.external_dirs)===JSON.stringify([folder])?found:null; },180);
  const rows=await (await manage(engines[index],`/api/skills?profile=${encodeURIComponent(profile)}`)).json();
  assert.deepEqual(config.external_dirs,[folder],`${profile} reads its own company's shared folder alone`);
  // #1155: every locked shared Skill, the Company knowledge and the Business lines.
  for(const skill of sharedSkillNames) {
   const listed=rows.find(found=>found.name===skill);
   assert.ok(config.auto_load.includes(skill)&&listed?.provenance==='external'&&listed.locked===true,`${profile} loads ${skill} and holds it locked`);
  }
 }
 // A Skill written in the first Company's folder is listed for both of its Agents and for neither of the other's.
 const unique=`install-check-${randomUUID().slice(0,8)}`;
 const placed=await manage(firstEngine,`/api/skills?profile=${encodeURIComponent(first.space)}`,{method:'POST',body:JSON.stringify({name:unique,content:`---\nname: ${unique}\ndescription: The install check's own Skill\n---\nWritten for the install check.\n`})});
 assert.ok(placed.ok&&(await placed.json())?.success===true,'the install check writes its Skill in the first Company\'s folder');
 const listsSkill=async(engine,profile)=>(await (await manage(engine,`/api/skills?profile=${encodeURIComponent(profile)}`)).json()).some(found=>found.name===unique);
 await until(`${unique} listed for both of the first Company's Agents`,async()=>await listsSkill(firstEngine,first.profile)&&await listsSkill(firstEngine,first.secondProfile),180);
 assert.deepEqual([await listsSkill(otherEngine,other.profile),await listsSkill(otherEngine,other.secondProfile)],[false,false],'the other Company\'s Agents list no Skill of the first\'s folder');
 const carried=pair.flatMap(entry=>[{entry,agent:entry.agent,label:entry.profile},{entry,agent:entry.second,label:entry.secondProfile}]);
 const lessons=[];
 for(const one of carried) lessons.push((await ask(one.entry,one.agent,one.label)).sent.some(raw=>raw.includes(lesson)));
 assert.deepEqual(lessons,[true,true,false,false]);
 // #1884: the Engine's auto-loaded block of each locked shared Skill, the Company knowledge and the Business lines, is in
 // a Routine's run as in a Conversation's, once each. The Routines were made before the knowledge was written and are
 // unchanged since: their jobs hold no workdir, and the plugin's sections give them the blocks on the run.
 const autoLoaded=skill=>`The "${skill}" skill is auto-loaded via config (skills.auto_load)`;
 const times=(text,part)=>text.split(part).length-1;
 const chat=await ask(first,first.second,first.secondProfile,`The knowledge once. ${randomUUID().slice(0,8)}`);
 const chatPrompt=chat.sent.map(promptOf).find(one=>one?.body?.tools?.length);
 for(const skill of sharedSkillNames) assert.equal(times(chatPrompt.text,autoLoaded(skill)),1,`a Conversation's prompt holds ${skill} once`);
 for(const [profile,job] of routines) {
  const listed=await (await manage(firstEngine,`/api/cron/jobs/${encodeURIComponent(job.id)}?profile=${encodeURIComponent(profile)}`)).json();
  assert.ok(listed?.id===job.id&&!listed.workdir,`the Routine on ${profile} is unchanged, with no workdir: ${JSON.stringify(listed?.workdir)}`);
  const sent=await runRoutine(profile,job);
  for(const skill of sharedSkillNames) assert.equal(times(sent.text,autoLoaded(skill)),1,`the Routine's prompt on ${profile} holds ${skill} once`);
  assert.ok(sent.text.includes(lesson),`the Routine's prompt on ${profile} holds the Company knowledge`);
  assert.deepEqual(heldRules(sent.text),routineRules,`a Routine's own rules stay beside the Skills in its prompt on ${profile}`);
  await manage(firstEngine,`/api/cron/jobs/${encodeURIComponent(job.id)}?profile=${encodeURIComponent(profile)}`,{method:'DELETE'});
 }

 // A Run on a shared space is refused: each Engine serves its space but gives it no Run API key.
 for(const [index,entry] of pair.entries()) {
  const before=asked.length;
  const refusedRun=await fetch(`${engines[index].address}/p/${encodeURIComponent(entry.space)}/v1/runs`,{method:'POST',headers:{Authorization:`Bearer ${engines[index].key}`,'Content-Type':'application/json'},body:JSON.stringify({input:'Łódź'})});
  assert.ok([401,403].includes(refusedRun.status),`a Run on ${entry.space} is refused (HTTP ${refusedRun.status})`);
  assert.equal(asked.length,before,`${entry.space} reaches no model`);
 }

 // A Run whose model rewrites the Skill with the Agent's own tool is refused by the Engine, and the Skill stays.
 const refused=await ask(first,first.second,first.secondProfile,trigger);
 assert.ok(toolResults.some(result=>result.includes('"success": false')&&result.includes('locked')),JSON.stringify(toolResults));
 assert.equal(await skill(firstEngine,spaceOf(first)),written,'company-knowledge is unchanged');
 // That Run's one tool call, read from the Conversation's Hermes session on the Agent's own profile (#346), as the chat
 // reads it when it opens: skill_manage, failed (drawn Skipped), with the turn's length. gtmworks keeps no copy.
 const [{hermes_session_id:refusedSession}]=await checked(person.from('conversations').select('hermes_session_id').eq('id',refused.conversation));
 const {readSession}=await import(`${process.cwd()}/lib/engine/sessions.mjs`);
 const read=await readSession({...firstEngine,profile:first.secondProfile},refusedSession);
 assert.equal(read.state,'found',JSON.stringify(read));
 const turn=read.turns.at(-1);
 assert.deepEqual(turn.steps.map(({tool,state})=>({tool,state})),[{tool:'skill_manage',state:'failed'}],JSON.stringify(turn.steps));
 assert.ok(Number.isInteger(turn.seconds)&&turn.seconds>=0,`the Run's length is known: ${turn.seconds}`);
 writeProof({step:'steps',state:'found',count:turn.steps.length,seconds:turn.seconds});

 // The model the key brings is not checked: the Engine's model catalogue may be offline.
 const {readProviderKeys,setProviderKey,removeProviderKey}=await import(`${process.cwd()}/lib/engine/providers.mjs`);
 const keyed={space:spaceOf(first),profiles:[first.profile,first.secondProfile]};
 const offered=await readProviderKeys({...firstEngine,profile:first.profile},{...keyed,profiles:[]});
 assert.equal(offered.state,'found');
 const provider=(offered.keys.find(found=>found.provider==='openrouter')||offered.keys[0])?.provider;
 assert.ok(provider,'the Engine takes a key for a provider');
 const holds=async(engine,profile)=>Object.values(await (await manage(engine,`/api/env?profile=${encodeURIComponent(profile)}`)).json()).some(row=>row?.provider===provider&&row.provider_primary===true&&row.is_set===true);
 const providerKeys=()=>Promise.all([[firstEngine,spaceOf(first)],[firstEngine,first.profile],[firstEngine,first.secondProfile],[otherEngine,other.space],[otherEngine,other.profile],[otherEngine,other.secondProfile],[firstEngine,'default']].map(([engine,profile])=>holds(engine,profile)));
 assert.equal((await setProviderKey({...firstEngine,profile:first.profile},{...keyed,provider,value:`install-check-${randomUUID().replaceAll('-','')}`})).state,'written');
 const keyedStates=await providerKeys();
 assert.deepEqual(keyedStates,[true,true,true,false,false,false,false],'the key is in the first Company\'s space and its two Agent profiles only, never the root nor the other Engine');
 assert.deepEqual((await readProviderKeys({...firstEngine,profile:first.profile},keyed)).lacking,[]);
 assert.equal((await removeProviderKey({...firstEngine,profile:first.profile},{...keyed,provider})).state,'removed');
 assert.deepEqual(await providerKeys(),[false,false,false,false,false,false,false],'the key is removed again');
 // A tool's key (#1132), as the Engine lists it: entered once, it is in the space and both Agents' profiles and in an
 // Agent made afterwards (given it with the Company's Providers), never the root nor the other Engine, and no answer
 // carries it; removed, it is gone from each.
 const tools=await import(`${process.cwd()}/lib/engine/tool-keys.mjs`);
 const {giveProviders}=await import(`${process.cwd()}/lib/engine/agents.mjs`);
 const listed=await tools.readToolKeys({...firstEngine,profile:first.profile},{...keyed,profiles:[]});
 assert.equal(listed.state,'found',JSON.stringify(listed));
 const toolKey=(listed.keys.find(found=>found.name==='FAL_KEY')||listed.keys[0])?.name;
 assert.ok(toolKey,'the Engine lists a tool\'s key');
 const later=`ag-${randomUUID().replaceAll('-','')}`;
 const toolValue=`install-tool-${randomUUID().replaceAll('-','')}`;
 // Every read must answer with the key's row: a refused or failed read fails the proof, never reads as "not held".
 const toolHolds=async(engine,profile)=>{ const read=await manage(engine,`/api/env?profile=${encodeURIComponent(profile)}`); assert.ok(read.ok,`the keys of ${profile} are read: ${read.status}`);
  const held=(await read.json())?.[toolKey]?.is_set; assert.equal(typeof held,'boolean',`${profile} lists ${toolKey}`); return held; };
 const toolKeys=()=>Promise.all([[firstEngine,spaceOf(first)],[firstEngine,first.profile],[firstEngine,first.secondProfile],[firstEngine,later],[otherEngine,other.space],[otherEngine,other.profile],[firstEngine,'default']].map(([engine,profile])=>toolHolds(engine,profile)));
 const entered=await tools.setToolKey({...firstEngine,profile:first.profile},{...keyed,name:toolKey,value:toolValue});
 assert.equal(entered.state,'written',JSON.stringify(entered));
 assert.ok((await manage(firstEngine,'/api/profiles',{method:'POST',body:JSON.stringify({name:later})})).ok,'an Agent\'s profile is made after the key');
 await giveProviders({...firstEngine,profile:first.profile},{name:later,space:spaceOf(first),keeper:first.profile});
 const toolStates=await toolKeys();
 assert.deepEqual(toolStates,[true,true,true,true,false,false,false],'the tool\'s key is in the space, both Agents and the Agent made afterwards only');
 const toolRead=await tools.readToolKeys({...firstEngine,profile:first.profile},{...keyed,profiles:[...keyed.profiles,later]});
 assert.deepEqual(toolRead.lacking,{},JSON.stringify(toolRead.lacking));
 assert.ok(![entered,listed,toolRead].some(answer=>JSON.stringify(answer).includes(toolValue)),'no answer carries the key');
 assert.equal((await tools.removeToolKey({...firstEngine,profile:first.profile},{...keyed,profiles:[...keyed.profiles,later],name:toolKey})).state,'removed');
 assert.deepEqual(await toolKeys(),[false,false,false,false,false,false,false],'the tool\'s key is removed from each');
 await manage(firstEngine,`/api/profiles/${later}`,{method:'DELETE'});
 writeFileSync(state,JSON.stringify(pair),{mode:0o600});
 writeProof({step:'verify',companies:pair.map(shown),memory,skills:lessons,keys:keyedStates,provider,toolKeys:toolStates,toolKey});
} finally { model.close(); model.closeAllConnections(); }
} else if(step==='toolsets-prepare') {
// Hermes hides a tool whose provider or key is missing; the install holds none, so the profile is given the fake model as
// its video provider and a test xAI key, the same shape another ticket of #1126 gives the real one (#1120, ADR 0042).
// The install job restarts the Engine after this, so the requirement checks see the settings from cold.
const pair=JSON.parse(readFileSync(state,'utf8'));
const profile=pair[0].profile;
const firstEngine=await engineFor(pair[0].company);
for(const [key,value] of Object.entries({OPENROUTER_API_KEY:'install-check',OPENROUTER_BASE_URL:'http://web:8080/api/v1',XAI_API_KEY:'install-check'})) {
 const given=await manage(firstEngine,`/api/env?profile=${encodeURIComponent(profile)}`,{method:'PUT',body:JSON.stringify({key,value})});
 assert.equal(given.status,200,`${profile} holds ${key}`);
}
const pointed=await manage(firstEngine,`/api/config?profile=${encodeURIComponent(profile)}`,{method:'PUT',body:JSON.stringify({config:{video_gen:{provider:'openrouter',model:'fake-video'}}})});
assert.equal(pointed.status,200,`${profile} has a video provider`);
// The preceding verify step sets and removes a provider key, which can leave another model selected; the Run's chat must be
// the fake model that issues tool_search, as every other step points it.
await pointAtFakeModel(firstEngine,profile);
writeProof({step:'toolsets-prepare',profile});
} else if(step==='toolsets') {
const pair=JSON.parse(readFileSync(state,'utf8'));
const first=pair[0];
const firstEngine=await engineFor(first.company);
const toolSearchPlan=messages=>{
 // The newest user message is the Run's own instruction; a tool message after it means the call is answered.
 const at=messages.findLastIndex(message=>message.role==='user');
 if(at<0||!JSON.stringify(messages[at].content).includes('CALL tool_search')) return null;
 if(messages.slice(at+1).some(message=>message.role==='tool')) return null;
 return {id:`call_${randomUUID()}`,type:'function',function:{name:'tool_search',arguments:JSON.stringify({queries:['video','x_search']})}};
};
const {model}=await fakeModel([],[],toolSearchPlan);
try {
 const profile=first.profile;
 // An Agent's Run on the pinned Engine asks its tool bridge for the three toolsets this release turned on, and the
 // Engine's own session record answers what the bridge said.
 const session=`toolsets-${randomUUID()}`;
 const start=await fetch(`${firstEngine.address}/p/${encodeURIComponent(profile)}/v1/runs`,{method:'POST',
  headers:{Authorization:`Bearer ${firstEngine.key}`,'Content-Type':'application/json'},
  body:JSON.stringify({input:'CALL tool_search {"queries":["video","x_search"]}\nREPLY ok',session_id:session})});
 assert.equal(start.status,202,`${profile}'s Run starts`);
 const {run_id}=await start.json();
 const ended=await until('the toolsets Run ends',async()=>{
  const read=await (await fetch(`${firstEngine.address}/p/${encodeURIComponent(profile)}/v1/runs/${encodeURIComponent(run_id)}`,{headers:{Authorization:`Bearer ${firstEngine.key}`}})).json();
  return ['queued','started','running','claimed'].includes(read.status)?null:read;
 },180);
 assert.ok(['completed','failed'].includes(ended.status),JSON.stringify(ended).slice(0,300));
 const page=await (await manage(firstEngine,`/api/sessions/${encodeURIComponent(session)}/messages?profile=${encodeURIComponent(profile)}&order=oldest&limit=60`)).json();
 const answers=(page.messages??[]).filter(message=>message.role==='tool').map(message=>String(message.content));
 const tools=['video_analyze','video_generate','x_search'];
 const found=answers.find(answer=>tools.every(name=>answer.includes(`"${name}"`)));
 assert.ok(found,`an Agent's Run is offered ${tools.join(', ')} through its tool bridge: ${String(answers.at(-1)).slice(0,400)}`);
 writeProof({step:'toolsets',profile,tools});
} finally { model.close(); model.closeAllConnections(); }
} else if(step==='second') {
const pair=JSON.parse(readFileSync(state,'utf8'));
const first=pair[0];
const firstEngine=await engineFor(first.company);
const asked=[];
const {model,reply}=await fakeModel(asked);
try {
 const person=await signedIn();
 const {data:{user}}=await person.auth.getUser();
 assert.ok(user,'the first-run Owner signs in');
 for(const entry of pair) entry.person=user.id;
 await makeFirstSecondAgent(askerFor({asked,reply,person}),person,first,firstEngine);
 await checkProfile(firstEngine,first.secondProfile);
 writeFileSync(state,JSON.stringify(pair),{mode:0o600});
 writeProof({step:'second',companies:pair.map(shown)});
} finally { model.close(); model.closeAllConnections(); }
} else if(step==='apply-every') {
const pair=JSON.parse(readFileSync(state,'utf8'));
const first=pair[0];
assert.ok(first.second&&first.secondProfile,'the second step made the first Company\'s second Agent');
const firstEngine=await engineFor(first.company);
const {applyCompanySetting}=await import(`${process.cwd()}/lib/company-apply.mjs`);
const person=await signedIn();
// A number only the Engine's description names, not on gtmworks's list, read from each profile's saved values.
const key='memory.memory_char_limit';
const saved=async profile=>(await (await manage(firstEngine,`/api/config?profile=${encodeURIComponent(profile)}&include_defaults=false`)).json()).memory?.memory_char_limit;
const schema=await (await manage(firstEngine,`/api/config/schema?profile=${encodeURIComponent(first.profile)}`)).json();
assert.equal(schema.fields?.[key]?.type,'number',`the pinned Engine describes ${key} as a number`);
const value=3000+Math.floor(Math.random()*900);
const logRows=async()=>checked(person.from('company_log').select('agent_id,actor_id,details').eq('company_id',first.company).eq('action','agent_setting_changed').filter('details->>setting','eq',key).order('id'));
const before=(await logRows()).length;
const applied=await applyCompanySetting(person,{company:first.company,setting:'advanced',key,value});
assert.equal(applied.state,'applied',JSON.stringify(applied));
const reached=applied.agents.filter(row=>row.outcome==='written').map(row=>row.agent).sort();
assert.deepEqual(applied.agents.map(row=>row.outcome).filter(outcome=>outcome!=='written'),[],`every Agent is written: ${JSON.stringify(applied.agents)}`);
assert.ok(reached.includes(first.agent)&&reached.includes(first.second),'the main Agent and the second one are reached');
for(const profile of [first.profile,first.secondProfile]) assert.equal(await saved(profile),value,`${profile} holds the applied value, read back from the Engine`);
const rows=(await logRows()).slice(before);
assert.deepEqual(rows.map(row=>row.agent_id).sort(),reached,'one Activity log row per Agent reached');
const {data:{user}}=await person.auth.getUser();
for(const row of rows) {
 assert.equal(row.actor_id,user.id,'the Administrator is the actor');
 assert.equal(row.details.new,value,'the row holds the value after');
 assert.ok('old' in row.details,'and the value before');
}
// A refused family and a held key are refused before the Engine is asked, and nothing is written.
assert.deepEqual(await applyCompanySetting(person,{company:first.company,setting:'advanced',key:'auxiliary.vision.api_key',value:'sk-install-1213'}),{state:'notAllowed'});
assert.deepEqual(await applyCompanySetting(person,{company:first.company,setting:'advanced',key:'bot_desktop.auto_start',value:false}),{state:'held'});
assert.equal((await logRows()).length,before+rows.length,'a refused apply writes no row');
writeProof({step:'apply-every',setting:key,agents:applied.agents.length,written:reached.length});
} else if(step==='capacity') {
assert.ok(['with-skills','no-skills'].includes(marker),'capacity names with-skills or no-skills');
const pair=JSON.parse(readFileSync(state,'utf8'));
const first=pair[0];
const firstEngine=await engineFor(first.company);
const made=[];
for(let index=1;index<=10;index++) {
 const name=`ag-${randomUUID().replaceAll('-','')}`;
 const started=Date.now();
 let profile;
 // The Engine may take a moment to serve a new profile's Run API; each attempt finishes the same profile, never clones.
 for(let attempt=1;attempt<=20;attempt++) {
  profile=await provideProfile({...firstEngine},{name,soul:'An Agent profile the install check made for capacity.',config:profileConfig(name),noSkills:marker==='no-skills'});
  if(profile.state==='configured') break;
  await new Promise(resolve=>setTimeout(resolve,1000));
 }
 assert.equal(profile.state,'configured',name);
 const seconds=Number(((Date.now()-started)/1000).toFixed(3));
 made.push({name,seconds});
 writeProof({step:'capacity',kind:marker,profile:name,seconds,made:index,state:profile.state});
}
// A Run on the first Agent still answers after the profiles were made.
const asked=[];
const {model,reply}=await fakeModel(asked);
try {
 await pointAtFakeModel(firstEngine,first.profile);
 const person=await signedIn();
 const conversation=randomUUID();
 const firstKey=randomUUID();
 const sent=await until('the first Agent ready for a Turn',async()=>{ const result=await startConversationTurn(person,service,{person:first.person??(await person.auth.getUser()).data.user.id,company:first.company,conversation,sendKey:firstKey,agent:first.agent,message:'Łódź opening: write one short headline.'}); return result.state==='started'?result:null; },180);
 assert.equal(sent.conversation,conversation);
 const answer=await until('the first Agent still answers',async()=>sessionReply(person,conversation,reply),240);
 assert.ok(answer.body.includes(reply),answer.body);
 assert.ok(asked.length>0,'the first Agent asked the model');
 first.capacity=(first.capacity||[]).concat(made);
 writeFileSync(state,JSON.stringify(pair),{mode:0o600});
 writeProof({step:'capacity',kind:marker,made:made.length,state:'answered',company:first.company});
} finally { model.close(); model.closeAllConnections(); }
} else if(step==='company-sandbox') {
assert.match(marker||'',/^[a-z0-9-]{8,64}$/);
const name=process.argv[4];
const person=await signedIn();
const {data:{user}}=await person.auth.getUser();
assert.ok(user,'the Owner signs in');
const [company]=await checked(service.from('companies').select('id').eq('name',name));
assert.ok(company,`the Company ${name}`);
const agent=await until(`${name}'s main Agent`,async()=>(await checked(person.from('hermes_agents').select('id,profile,is_default').eq('company_id',company.id))).find(found=>found.is_default&&found.profile),180);
const engine=await engineFor(company.id);
await until(`${agent.profile} on its Engine`,async()=>(await (await manage(engine,'/api/profiles')).json()).profiles?.some(profile=>profile.name===agent.profile),180);
await pointAtFakeModel(engine,agent.profile);
const command=`hostname; pwd; printf '%s' '${marker}' > '${marker}.txt'`;
const plan=messages=>messages.some(message=>message.role==='user'&&String(typeof message.content==='string'?message.content:JSON.stringify(message.content)).includes(`COMPANY-SANDBOX ${marker}`))
 &&!messages.some(message=>message.role==='tool')
 ? {id:'call_company_sandbox',type:'function',function:{name:'terminal',arguments:JSON.stringify({command})}}
 : null;
const asked=[]; const results=[];
const {model,reply}=await fakeModel(asked,results,plan);
try {
 const conversation=randomUUID();
 const send={person:user.id,company:company.id,conversation,sendKey:randomUUID(),agent:agent.id,message:`COMPANY-SANDBOX ${marker}: run the check.`};
 const sent=await until(`${name}'s Agent ready for a Turn`,async()=>{ const result=await startConversationTurn(person,service,send); return result.state==='started'?result:null; },180);
 assert.equal(sent.conversation,conversation);
 const answer=await until(`reply of ${name}'s Agent`,async()=>sessionReply(person,conversation,reply),240);
 assert.ok(answer.body.includes(reply),answer.body);
 const terminal=(()=>{ try { return JSON.parse(String(results[0])); } catch { return null; } })();
 assert.equal(terminal?.exit_code,0,String(results[0]));
 const [host,cwd]=String(terminal.output).trim().split('\n');
 assert.equal(cwd,`/work/${agent.profile}`,'the command starts in the Agent\'s own folder of its Company\'s work folder');
 writeProof({step:'company-sandbox',marker,sandbox_host:host,profile:agent.profile,cwd});
} finally { model.close(); model.closeAllConnections(); }
} else if(step==='sandbox') {
// The work sandbox (#393, ADR 0018): a command, a file and code an Agent asks for run in the Company's sandbox and never
// on its Engine; two Agents start in a folder of their own inside the Company's work folder; and neither a profile write
// nor a settings write can move where a command runs. The fake model scripts the calls; the install job reads the host's
// Docker for where each marker landed, which a tool's own answer cannot fake.
assert.match(marker||'',/^[a-z0-9-]{8,64}$/);
const pair=JSON.parse(readFileSync(state,'utf8'));
const first=pair[0];
const firstEngine=await engineFor(first.company);
// Each profile is pointed at the fake model again for this step's Runs, whatever an earlier step left in its model
// setting: the verify step, for one, ends by setting and removing a provider's key, which leaves a profile's model on
// that provider and no key to reach it.
await pointAtFakeModel(firstEngine,first.profile);
await pointAtFakeModel(firstEngine,first.secondProfile);
const calls=[
 {name:'terminal',arguments:{command:`id -un; hostname; pwd; printf '%s' '${marker}-terminal' > /work/${marker}-terminal.txt`}},
 {name:'write_file',arguments:{path:`/work/${marker}-file.txt`,content:`${marker}-file`}},
 {name:'execute_code',arguments:{code:`from pathlib import Path\nimport os, socket\nPath('/work/${marker}-code.txt').write_text('${marker}-code')\nprint(socket.gethostname(), os.getuid())`}},
];
const pwdCall={name:'terminal',arguments:{command:'hostname; pwd'}};
const textOf=messages=>messages.filter(message=>message.role==='user').map(message=>typeof message.content==='string'?message.content:JSON.stringify(message.content)).join('\n');
const plan=messages=>{
 const text=textOf(messages);
 const done=messages.filter(message=>message.role==='tool').length;
 const call=text.includes(`SANDBOX-RUN ${marker}`)?calls[done]:text.includes(`SANDBOX-PWD ${marker}`)&&done<1?pwdCall:null;
 return call?{id:`call_sandbox_${done}`,type:'function',function:{name:call.name,arguments:JSON.stringify(call.arguments)}}:null;
};
const parsed=value=>{ try { return JSON.parse(value); } catch { return null; } };
const asked=[]; const results=[];
const {model,reply}=await fakeModel(asked,results,plan);
try {
 const person=await signedIn();
 const {data:{user}}=await person.auth.getUser();
 assert.ok(user,'the first-run Owner signs in');
 const ask=async(agent,label,message)=>{
  const before=results.length;
  const conversation=randomUUID();
  const send={person:user.id,company:first.company,conversation,sendKey:randomUUID(),agent,message};
  const sent=await until(`${label} ready for a Turn`,async()=>{ const result=await startConversationTurn(person,service,send); return result.state==='started'?result:null; },180);
  assert.equal(sent.conversation,conversation);
  const allowing=allowingOnce(conversation,sent.run);
  try {
   const answer=await until(`reply on ${label}`,async()=>sessionReply(person,conversation,reply),240)
    .catch(error=>{ throw new Error(`${error.message} (permission asked and allowed: ${JSON.stringify(allowing.asked)})`); });
   assert.ok(answer.body.includes(reply),answer.body);
  } finally { allowing.stop(); }
  return {conversation,tools:results.slice(before),asked:allowing.asked};
 };
 // A command, a file and some code, asked for by name and run by the Engine's pinned backend.
 const run=await ask(first.agent,first.profile,`SANDBOX-RUN ${marker}: run the sandbox check.`);
 assert.equal(run.tools.length,3,JSON.stringify(run.tools));
 const terminal=parsed(run.tools[0]);
 const written=parsed(run.tools[1]);
 const code=parsed(run.tools[2]);
 const lines=String(terminal?.output??'').trim().split('\n');
 const [userName,host,cwd]=lines;
 assert.equal(terminal?.exit_code,0,run.tools[0]);
 assert.equal(userName,'pn','the command runs as the sandbox\'s own user');
 assert.equal(cwd,`/work/${first.profile}`,'the command starts in its own folder in the Company\'s work folder');
 assert.equal(written?.verified,true,run.tools[1]);
 assert.equal(written?.resolved_path,`/work/${marker}-file.txt`);
 assert.equal(code?.status,'success',run.tools[2]);
 const codeOutput=String(code?.output??'').trim().split(/\s+/);
 assert.equal(codeOutput[0],host,'code runs in the same sandbox as the command');
 assert.equal(codeOutput[1],'1000','code runs as the sandbox\'s ordinary user, never root');
 // Two Agents, two folders: each starts in its own folder inside the Company's one work folder, and the sandbox's login
 // shell makes the folder before the Engine's first command needs it (sandbox/work-shell).
 const second=await ask(first.second,first.secondProfile,`SANDBOX-PWD ${marker}: where do I start?`);
 const [secondHost,secondPwd]=String(parsed(second.tools[0])?.output??'').trim().split('\n');
 assert.equal(secondHost,host,'the second Agent\'s command runs in the same sandbox');
 assert.equal(secondPwd,`/work/${first.secondProfile}`,'the second Agent starts in a folder of its own');
 assert.notEqual(secondPwd,cwd,'the two Agents start in two different folders');
 // A profile write and a settings write, both answered as the probe measured (200 {"ok":true}), then a command again: it
 // still runs in the sandbox, in the Agent's own folder. The managed scope pins the backend after both (probe section 5,
 // rows 5 and 6).
 const profileWrite=await manage(firstEngine,`/api/config?profile=${encodeURIComponent(first.profile)}`,{method:'PUT',
  body:JSON.stringify({config:{terminal:{backend:'local',ssh_host:'127.0.0.1',ssh_user:'root'}}})});
 assert.equal(profileWrite.status,200,`a profile write is answered as stored (HTTP ${profileWrite.status})`);
 const settingsWrite=await manage(firstEngine,`/api/env?profile=${encodeURIComponent(first.profile)}`,{method:'PUT',body:JSON.stringify({key:'TERMINAL_ENV',value:'local'})});
 assert.equal(settingsWrite.status,200,`a settings write is answered as stored (HTTP ${settingsWrite.status})`);
 // A write of the tool list through the Engine's dashboard answers and saves nothing: the managed list is still the
 // one its Run API offers (ADR 0040, probe question 1). Nor does the profile's own word on a Routine's flagged command (#5582).
 const listWrite=await manage(firstEngine,`/api/config?profile=${encodeURIComponent(first.profile)}`,{method:'PUT',body:JSON.stringify({config:{platform_toolsets:{api_server:['web']},approvals:{cron_mode:'deny'}}})});
 assert.equal(listWrite.status,200,`a tool-list write is answered as stored (HTTP ${listWrite.status})`);
 await checkProfile(firstEngine,first.profile);
 const after=await ask(first.agent,first.profile,`SANDBOX-PWD ${marker}: where do I start?`);
 const [afterHost,afterPwd]=String(parsed(after.tools[0])?.output??'').trim().split('\n');
 assert.equal(afterHost,host,'a profile write and a settings write cannot move a command off the sandbox');
 assert.equal(afterPwd,`/work/${first.profile}`,'the command still starts in the Agent\'s own folder');
 // The profile's own start folder is put back for any later step; the managed backend and approvals were never moved.
 const restored=await (await manage(firstEngine,`/api/config?profile=${encodeURIComponent(first.profile)}`,{method:'PUT',body:JSON.stringify({config:profileConfig(first.profile)})})).json();
 assert.equal(restored.ok,true);
 writeProof({step:'sandbox',marker,asked:run.asked,sandbox_host:host,user:userName,profile:first.profile,cwd,pwd:secondPwd,file:written?.resolved_path,code:code?.status});
} finally { model.close(); model.closeAllConnections(); }
} else if(step==='sandbox-mcp-add'||step==='sandbox-mcp') {
// A command server the Owner adds runs in the Company's work sandbox (#459, ADR 0024), with its key (#1021, ADR 0061), in
// two steps around an Engine restart the install job makes. `sandbox-mcp-add`: added through gtmworks's driver as the
// Owner's form adds it, the Engine holds ssh into the sandbox and never the command, the key's base64 value is in the
// profile's own secrets and its entry holds only the reference, Test lists its tool and its card reads the command and key
// names back. The job then restarts the Engine, which connects every configured server when it starts, so the call does not
// wait on the Engine's MCP reconcile tick (gateway/run_profile_reconcile.py, measured at 23 s to over 4 min in CI).
// `sandbox-mcp`: an Agent calls the tool from a Conversation; the tool says where it ran and the hash of the key it
// received, and holds until the install job, which reads the processes of both containers and the work folder from the
// host's Docker while the call runs, creates its release file in the sandbox. A tool's own answer cannot fake where it
// ran, and only the hash of the value comes back.
assert.match(marker||'',/^[a-z0-9-]{8,64}$/);
const secret=process.env.GTMW_MCP_KEY;
assert.ok(typeof secret==='string'&&secret.length>=16,'the install job gives the server a key value');
const keyHash=createHash('sha256').update(secret).digest('hex');
// A second key given as a file (#1022): the server reads it at the path its name holds.
const fileSecret=process.env.GTMW_MCP_FILE;
assert.ok(typeof fileSecret==='string'&&fileSecret.length>=16,'the install job gives the server a file key value');
const fileHash=createHash('sha256').update(fileSecret).digest('hex');
const pair=JSON.parse(readFileSync(state,'utf8'));
const first=pair[0];
const firstEngine=await engineFor(first.company);
const {prepareCommandServer,testServer,readApps,disconnectApp,replaceCommandKeys}=await import(`${process.cwd()}/lib/engine/apps.mjs`);
const target={...firstEngine,profile:first.profile};
const key='sandbox-proof';
const command={command:'node',args:['/work/tools/sandbox-proof-mcp.mjs']};
const keys=[{name:'PROOF_KEY',value:secret},{name:'PROOF_FILE',value:fileSecret,file:true}];
if(step==='sandbox-mcp-add') {
 await pointAtFakeModel(firstEngine,first.profile);
 // A failed add leaves nothing behind; a good one stays for the call.
 let added=false;
 try {
  assert.equal(await prepareCommandServer(target,{key,...command,keys}),null,'the command server with its key is added and on');
  // The saved config (`include_defaults=false`) is the one gtmworks reads: the default read expands `${…}`.
  const config=await (await manage(firstEngine,`/api/config?profile=${encodeURIComponent(first.profile)}&include_defaults=false`)).json();
  assert.equal(config.mcp_servers?.[key]?.command,'ssh','the Engine starts ssh into the sandbox, never the command');
  assert.ok(config.mcp_servers[key].args.includes('pn@sandbox'),'over the terminal backend\'s own route');
  const refs=Object.entries(config.mcp_servers[key].env??{});
  assert.equal(refs.length,2,'the entry holds only the references');
  assert.deepEqual(refs.map(([name])=>name.replace(/__[a-f0-9]{8}__/,'__G__')),['GTMW_KEY_SANDBOX_HPROOF__G__PROOF_KEY','GTMW_KEY_SANDBOX_HPROOF__G__PROOF_FILE']);
  for(const [name,value] of refs) assert.equal(value,`\${${name}}`);
  for(const value of [secret,fileSecret]) {
   assert.equal(JSON.stringify(config).includes(value),false,'the Engine\'s read of the config holds no value');
   assert.equal(JSON.stringify(config).includes(Buffer.from(value,'utf8').toString('base64')),false,'nor the base64 the profile stores');
  }
  assert.deepEqual(await testServer(target,key),{state:'connected',tools:['prove']},'Test lists the tool of the server in the sandbox');
  const card=(await readApps(target)).apps?.find(app=>app.key===key);
  assert.deepEqual([card?.source,card?.auth,card?.command,card?.args,card?.keys,card?.state],['custom','command',command.command,command.args,['PROOF_KEY','PROOF_FILE'],'connected']);
  assert.deepEqual(card?.files,['PROOF_FILE'],'the card marks the key given as a file');
  added=true;
  writeProof({step:'sandbox-mcp-add',marker,profile:first.profile,state:'added'});
 } finally { if(!added) await disconnectApp(target,key).catch(()=>{}); }
} else {
// The pinned Engine offers an MCP server's tools to a Run through its tool search: `tool_search` lists each deferred tool
// by name (mcp__<server>__<tool>) and `tool_call` invokes it (model_tools.py, get_tool_definitions). A tool the Run lists
// directly is called directly.
const textOf=messages=>messages.filter(message=>message.role==='user').map(message=>typeof message.content==='string'?message.content:JSON.stringify(message.content)).join('\n');
let offered=null; let otherTools=null;
const plan=(messages,body)=>{
 if(textOf(messages).includes(`SANDBOX-MCP-OTHER ${marker}`)) { otherTools=otherTools??(body?.tools??[]).map(tool=>tool?.function).filter(Boolean); return null; }
 if(!textOf(messages).includes(`SANDBOX-MCP ${marker}`)||messages.some(message=>message.role==='tool')) return null;
 const tools=(body?.tools||[]).map(tool=>tool?.function).filter(Boolean);
 const direct=tools.find(tool=>typeof tool.name==='string'&&tool.name.endsWith('__prove'))?.name;
 const deferred=tools.find(tool=>tool.name==='tool_search')?.description?.match(/mcp__\w+__prove/)?.[0];
 // The Engine asks the model again after the tool's answer, and for its own auxiliary calls with no tools, so the tool
 // once offered stays offered.
 offered=offered??direct??deferred??null;
 if(direct) return {id:'call_sandbox_mcp',type:'function',function:{name:direct,arguments:JSON.stringify({marker})}};
 return deferred&&tools.some(tool=>tool.name==='tool_call')
  ?{id:'call_sandbox_mcp',type:'function',function:{name:'tool_call',arguments:JSON.stringify({calls:[{name:deferred,arguments:{marker}}]})}}:null;
};
const asked=[]; const results=[];
let model=null;
try {
 const started=await fakeModel(asked,results,plan);
 model=started.model; const {reply}=started;
 const person=await signedIn();
 const {data:{user}}=await person.auth.getUser();
 assert.ok(user,'the first-run Owner signs in');
 // The restarted Engine connected the server when it started; a Run that still does not offer it is asked again in a
 // new Conversation, three times at most.
 let answered=null;
 for(let attempt=0;attempt<3&&!offered;attempt++) {
  if(attempt) await new Promise(resolve=>setTimeout(resolve,15000));
  const conversation=randomUUID();
  const send={person:user.id,company:first.company,conversation,sendKey:randomUUID(),agent:first.agent,message:`SANDBOX-MCP ${marker}: call your design tool.`};
  const sent=await until('the Agent ready for a Turn',async()=>{ const result=await startConversationTurn(person,service,send); return result.state==='started'?result:null; },180);
  assert.equal(sent.conversation,conversation);
  answered=await until('the reply',async()=>sessionReply(person,conversation,reply),300);
 }
 assert.ok(answered?.body.includes(reply),answered?.body);
 assert.ok(offered,'a Run offers the server\'s tool once the Engine has started with it');
 assert.ok(results.length>=1,'the tool\'s answer reached the model');
 // The answer comes back as the Engine wraps a tool's result ({"result": "<host> <folder> <pid> key=<hash> file=<hash>
 // mode=<mode> owner=<user> path=<path>"} inside its untrusted-result block): only the host name, the /work path, the
 // hashes and the file's mode, owner and path are read out of it.
 const [,host,cwd,hash,heldHash,mode,owner,path]=String(results[0]).match(/([a-z0-9][a-z0-9.-]*) (\/work\/[a-z0-9_-]+) \d+ key=([0-9a-f]{64}) file=([0-9a-f]{64}) mode=([0-7]+) owner=(\S+) path=(\/dev\/shm\/gtmw-key-[A-Za-z0-9_]+\/PROOF_FILE)/)??[];
 assert.equal(cwd,`/work/${first.profile}`,'the server starts in the Agent\'s own folder of the Company\'s work folder');
 assert.equal(hash,keyHash,'the server received the key\'s exact value under its own name');
 assert.equal(heldHash,fileHash,'the file at the path its key names holds the exact value');
 assert.equal(mode,'600','the key file is the work user\'s alone');
 assert.equal(owner,'pn','the work user owns the key file');
 assert.ok(path,'the key file is in a fresh folder of the sandbox\'s memory');
 // A key replaced while the Engine runs (#1108) reaches the Agent's next Run with no Engine restart: the entry is saved
 // again under its own name with the new value, gtmworks asks its plugin to restart the server, and the plugin does at
 // that Run's start. The server answers the new value's hash; the key not typed again (the file) keeps its own.
 const rotatedSecret=process.env.GTMW_MCP_NEW_KEY;
 assert.ok(typeof rotatedSecret==='string'&&rotatedSecret.length>=16&&rotatedSecret!==secret,'the install job gives the server a new key value');
 const rotatedHash=createHash('sha256').update(rotatedSecret).digest('hex');
 assert.equal(await replaceCommandKeys(target,key,[{name:'PROOF_KEY',value:rotatedSecret}]),null,'the key is replaced');
 const seen=results.length;
 const rotatedConversation=randomUUID();
 const rotatedSend={person:user.id,company:first.company,conversation:rotatedConversation,sendKey:randomUUID(),agent:first.agent,message:`SANDBOX-MCP ${marker}: call your design tool again.`};
 const rotatedSent=await until('the Agent ready for a Turn after the key is replaced',async()=>{ const result=await startConversationTurn(person,service,rotatedSend); return result.state==='started'?result:null; },180);
 assert.equal(rotatedSent.conversation,rotatedConversation);
 const rotatedAnswer=await until('the reply after the key is replaced',async()=>sessionReply(person,rotatedConversation,reply),300);
 assert.ok(rotatedAnswer.body.includes(reply),rotatedAnswer.body);
 const [,rotatedKey,rotatedFile,rotatedPath]=results.slice(seen).map(String).map(text=>text.match(/key=([0-9a-f]{64}) file=([0-9a-f]{64}) mode=[0-7]+ owner=\S+ path=(\/dev\/shm\/gtmw-key-[A-Za-z0-9_]+\/PROOF_FILE)/)).find(Boolean)??[];
 assert.equal(rotatedKey,rotatedHash,'the Agent\'s next Run reads the replaced key, with no Engine restart');
 assert.equal(rotatedFile,fileHash,'the key not typed again keeps its value');
 // The new server holds its file key in a folder of its own; the job checks the first one went with the server the
 // restart stopped, and this one with the server Remove ends (ADR 0061).
 assert.ok(rotatedPath&&rotatedPath!==path,'the restarted server reads its file key from a folder of its own');
 // The App is the first Agent's own: a Run on the second Agent is sent no tool of the server (#30, probe question 1).
 assert.ok(first.second&&first.secondProfile,'the first Company has a second Agent on a profile of its own');
 await pointAtFakeModel(firstEngine,first.secondProfile);
 const otherConversation=randomUUID();
 const otherSend={person:user.id,company:first.company,conversation:otherConversation,sendKey:randomUUID(),agent:first.second,message:`SANDBOX-MCP-OTHER ${marker}: which tools do you have?`};
 const otherSent=await until('the second Agent ready for a Turn',async()=>{ const result=await startConversationTurn(person,service,otherSend); return result.state==='started'?result:null; },180);
 assert.equal(otherSent.conversation,otherConversation);
 const otherAnswer=await until('the second Agent\'s reply',async()=>sessionReply(person,otherConversation,reply),240);
 assert.ok(otherAnswer.body.includes(reply),otherAnswer.body);
 assert.ok(otherTools,'the second Agent was sent its tools');
 assert.equal(JSON.stringify(otherTools).includes('mcp__sandbox-proof__'),false,'the App reaches the first Agent\'s Run only');
 assert.equal(otherTools.some(tool=>String(tool?.name??'').endsWith('__prove')),false,'the second Agent is offered no tool of the App');
 assert.equal((await disconnectApp(target,key)).state,'disconnected','Remove takes the server out of the profile');
 writeProof({step:'sandbox-mcp',marker,sandbox_host:host,profile:first.profile,cwd,key_hash:hash,file_hash:heldHash,key_file:path,rotated_key_hash:rotatedKey,rotated_key_file:rotatedPath});
} finally { if(model) { model.close(); model.closeAllConnections(); } await disconnectApp(target,key).catch(()=>{}); }
}
} else if(step==='sandbox-key') {
// The Engine's pinned ssh client is hard-coded `StrictHostKeyChecking=accept-new`, which trusts a host it has not seen
// but refuses one whose key changed (tools/environments/ssh.py). The install pre-seeds the Engine's known_hosts with its
// sandbox's host key, so this step proves the pin: the install job replaces the sandbox's host key and restarts it, and
// an Agent's next command must fail (`refused`); after the key is put back the same command must run (`runs`). What it
// wrote is read by the job from the sandbox, so a tool's own answer cannot fake it.
assert.match(marker||'',/^[a-z0-9-]{8,64}$/);
const want=process.argv[4];
assert.ok(['refused','runs'].includes(want),'sandbox-key names refused or runs');
const first=JSON.parse(readFileSync(state,'utf8'))[0];
const firstEngine=await engineFor(first.company);
await pointAtFakeModel(firstEngine,first.profile);
const command=`printf '%s' '${marker}' > /work/${marker}-key.txt; id -un`;
const pwdPlan=messages=>{
 const text=messages.filter(message=>message.role==='user').map(message=>typeof message.content==='string'?message.content:JSON.stringify(message.content)).join('\n');
 const done=messages.filter(message=>message.role==='tool').length;
 return text.includes(`SANDBOX-KEY ${marker}`)&&done<1
  ? {id:'call_sandbox_key',type:'function',function:{name:'terminal',arguments:JSON.stringify({command})}}
  : null;
};
const asked=[]; const results=[];
const {model,reply}=await fakeModel(asked,results,pwdPlan);
try {
 const person=await signedIn();
 const {data:{user}}=await person.auth.getUser();
 assert.ok(user,'the first-run Owner signs in');
 const conversation=randomUUID();
 const send={person:user.id,company:first.company,conversation,sendKey:randomUUID(),agent:first.agent,message:`SANDBOX-KEY ${marker}: run the check.`};
 const sent=await until('the Agent ready for a Turn',async()=>{ const result=await startConversationTurn(person,service,send); return result.state==='started'?result:null; },180);
 assert.equal(sent.conversation,conversation);
 const answer=await until('reply on the sandbox key check',async()=>sessionReply(person,conversation,reply),240);
 assert.ok(answer.body.includes(reply),answer.body);
 assert.ok(results.length>=1,JSON.stringify(results));
 const terminal=(()=>{ try { return JSON.parse(String(results[0])); } catch { return null; } })();
 const ran=terminal?.exit_code===0;
 if(want==='runs') assert.equal(ran,true,String(results[0]));
 else assert.notEqual(ran,true,`the Engine must refuse the sandbox's changed host key (${results[0]})`);
 writeProof({step:'sandbox-key',marker,want,ran});
} finally { model.close(); model.closeAllConnections(); }
} else if(step==='sandbox-sync') {
// Nothing is copied between the Engine and the sandbox (#393): the ssh backend runs with file sync off, so the sandbox's
// /home/pn/.hermes holds no file when an Agent's command starts, and nothing an Agent writes there comes back. The Agent
// counts the files it finds and writes the paths a sync would map (its own Skills, the shared Skills folder, its memories;
// a redirect into ~/.hermes/config.yaml is a command the Engine holds for a person's approval, so the install job plants
// the settings file itself); the install job checks the Engine's own Skills, shared folder, memory and settings after
// the teardown and asserts none of it arrived, and that a Run still works.
// The same Turn then asks its person before a command the Engine flags (#1139): a recursive delete of a folder it made in
// its own work folder. The holder of the Turn's socket, this process (#1511), keeps the request as a Conversation draws
// its permission card from it, and answers Allow once on the socket; the command runs and the Turn replies.
assert.match(marker||'',/^[a-z0-9-]{8,64}$/);
const first=JSON.parse(readFileSync(state,'utf8'))[0];
const firstEngine=await engineFor(first.company);
await pointAtFakeModel(firstEngine,first.profile);
// The profile names a credential file the sync would carry (the job writes it in the profile's home): with file sync off
// it must not reach the sandbox.
const named=await manage(firstEngine,`/api/config?profile=${encodeURIComponent(first.profile)}`,{method:'PUT',
 body:JSON.stringify({config:{terminal:{credential_files:['sandbox-check-credentials/credential.json']}}})});
assert.equal(named.status,200,`${first.profile} names the credential file the sync would carry (HTTP ${named.status})`);
const command=[
 `uploaded=$(find /home/pn/.hermes -type f 2> /dev/null | wc -l | tr -d ' ')`,
 `mkdir -p /home/pn/.hermes/skills/agent-made /home/pn/.hermes/external_skills/0/shared-made /home/pn/.hermes/memories`,
 `printf 'EDIT-${marker}\\n' > /home/pn/.hermes/skills/agent-made/SKILL.md`,
 `printf 'EDIT-${marker}\\n' > /home/pn/.hermes/external_skills/0/shared-made/SKILL.md`,
 `printf 'EDIT-${marker}\\n' > /home/pn/.hermes/memories/MEMORY.md`,
 `printf 'uploaded=%s\\n' "$uploaded"`,
].join('\n');
const flagged=`mkdir -p approval-${marker} && rm -r approval-${marker} && printf 'approved=${marker}\\n'`;
const plan=messages=>{
 const text=messages.filter(message=>message.role==='user').map(message=>typeof message.content==='string'?message.content:JSON.stringify(message.content)).join('\n');
 const done=messages.filter(message=>message.role==='tool').length;
 if(!text.includes(`SANDBOX-SYNC ${marker}`)||done>=2) return null;
 return done<1
  ? {id:'call_sandbox_sync',type:'function',function:{name:'terminal',arguments:JSON.stringify({command})}}
  : {id:'call_sandbox_approval',type:'function',function:{name:'terminal',arguments:JSON.stringify({command:flagged})}};
};
const asked=[]; const results=[];
const {model,reply}=await fakeModel(asked,results,plan);
try {
 const person=await signedIn();
 const {data:{user}}=await person.auth.getUser();
 assert.ok(user,'the first-run Owner signs in');
 const conversation=randomUUID();
 const send={person:user.id,company:first.company,conversation,sendKey:randomUUID(),agent:first.agent,message:`SANDBOX-SYNC ${marker}: write the paths a sync would copy.`};
 const sent=await until('the Agent ready for a Turn',async()=>{ const result=await startConversationTurn(person,service,send); return result.state==='started'?result:null; },180);
 assert.equal(sent.conversation,conversation);
 // The Permission request the Turn waits on, as the holder keeps it with the Turn (lib/engine/turns/requests.mjs).
 const request=await until('the permission request on the Turn',async()=>{
  const waiting=[...(chatOf(conversation)?.requests.entries()??[])].find(([,open])=>open.turn===sent.run&&open.ask.kind==='permission');
  return waiting?askedTurn({conversation,turn:sent.run,request:waiting[0]}):null;
 },240);
 assert.equal(request.kind,'permission');
 assert.ok(request.command.includes(`rm -r approval-${marker}`),`the request names the command (${request.command})`);
 assert.deepEqual(request.choices.filter(choice=>choice==='once'||choice==='deny'),['once','deny'],JSON.stringify(request.choices));
 assert.equal(await chooseTurn({conversation,turn:sent.run,request:request.id,choice:'once'}),'answered','the Engine takes Allow once');
 const answer=await until('reply on the sandbox sync check',async()=>sessionReply(person,conversation,reply),240);
 assert.ok(answer.body.includes(reply),answer.body);
 assert.ok(results.length>=2,JSON.stringify(results));
 const terminals=results.map(result=>{ try { return JSON.parse(String(result)); } catch { return null; } });
 const terminal=terminals[0];
 assert.equal(terminal?.exit_code,0,String(results[0]));
 const output=String(terminal?.output??'');
 const uploaded=Number(output.match(/uploaded=(\d+)/)?.[1]);
 assert.equal(uploaded,0,'the sandbox holds no file the Engine copied in');
 const allowed=terminals.find(one=>String(one?.output??'').includes(`approved=${marker}`));
 assert.equal(allowed?.exit_code,0,`the flagged command ran once allowed (${JSON.stringify(results.slice(1))})`);
 writeProof({step:'sandbox-sync',marker,count:uploaded,approved:'once'});
} finally { model.close(); model.closeAllConnections(); }
} else if(step==='kanban') {
// The Engine's own Kanban board (spec #831, #833, ADR 0033 item 2), with settings alone: every Card is a Hermes Kanban
// task on the first Company's Engine, made and moved through the Engine's own routes on its management listener, and
// worked by its own dispatcher, tools and review. The check starts no Run for a Card: it asks the Engine for a dispatch
// tick, as gtmworks will after a write that makes a Card startable. The second Agent works Card A in the Company's work
// sandbox: a command that leaves a file there, a command the Engine marks dangerous (after its profile's own write tries
// to deny it; the managed scope approves it), a question, a person's answer, a review the person returns and then passes.
// The main Agent, in a Conversation (a Turn on the Engine's socket, #1511), makes Card B for the second Agent with the
// Engine's own tool, which the second Agent works and the Engine's reviewing Agent passes; the step records whether the
// main Agent's session is told. A Card in triage is watched for two dispatcher ticks, with the model its decomposer
// called. The install job reads the host's Docker for where the worker's files landed.
// Its time is its clock's (lib/install-proof.mjs): the proxy area runs it after about 7 of its 12 minutes (#911), so the
// step has 270 s, prints a line as each phase ends, and holds every wait inside them. The triage Card's two ticks are the
// Engine's own (its decomposer runs on no tick a caller asks for), so Card A, Card B and the triage Card run side by side
// from its start; a failure prints the Cards as the board reads them before the step ends.
assert.match(marker||'',/^[a-z0-9-]{8,64}$/);
const clock=stepClock('kanban',270);
// A request the Engine never answers cannot hold the step past its budget either.
setTimeout(()=>{ clock.phase('the budget is spent with a request still open'); process.exit(1); },(clock.left()+20)*1000).unref();
const first=JSON.parse(readFileSync(state,'utf8'))[0];
const firstEngine=await engineFor(first.company);
const worker=first.secondProfile;
assert.ok(worker&&worker!==first.profile,'the first Company has a second Agent on a profile of its own');
for(const profile of [first.profile,worker]) {
 await pointAtFakeModel(firstEngine,profile);
 // The board's tools are offered to the profile's Runs, the Run API's included (lib/agent-toolsets.mjs).
 await checkProfile(firstEngine,profile);
}
clock.phase('both Agents are on the fake model and offered the board',{profile:worker});
const person='Proxy Owner';
const board=(path,init={})=>manage(firstEngine,`/api/plugins/kanban${path}`,{...init,signal:AbortSignal.timeout(20_000)});
const answered=async(response,what)=>{ assert.ok(response.ok,`${what} (HTTP ${response.status}: ${await response.clone().text()})`); return response.json(); };
const read=async id=>answered(await board(`/tasks/${encodeURIComponent(id)}`),`read Card ${id}`);
const make=async card=>(await answered(await board('/tasks',{method:'POST',body:JSON.stringify(card)}),`make the Card ${card.title}`)).task;
const move=async(id,change,what)=>answered(await board(`/tasks/${encodeURIComponent(id)}`,{method:'PATCH',body:JSON.stringify(change)}),what);
const comment=async(id,body)=>answered(await board(`/tasks/${encodeURIComponent(id)}/comments`,{method:'POST',body:JSON.stringify({body,author:person})}),`comment on ${id}`);
// One dispatcher tick that ran. Two dispatchers never tick one board at once: a tick asked for while another holds the
// board's lock (the Engine's own, or one this step asked for beside it) does nothing and says `skipped_locked`, so it is
// asked again. Each tick prints what it did, by Card id.
const ticked=result=>Object.fromEntries(Object.entries(result).filter(([,value])=>Array.isArray(value)?value.length:Boolean(value))
 .map(([key,value])=>[key,Array.isArray(value)?value.map(entry=>Array.isArray(entry)?entry[0]:entry):value]));
const tick=async what=>{
 const result=await until('a dispatch tick that ran',async()=>{
  const asked=await answered(await board('/dispatch?max=8',{method:'POST'}),'ask the Engine for a dispatch tick');
  return asked.skipped_locked?null:asked;
 },clock.within(15));
 clock.phase(`a dispatch tick asked for ${what}`,{board:ticked(result)});
 return result;
};
// A Card in one of the statuses named. A Card in review may already be `running` again: the dispatcher's own tick
// (every 60 s, as shipped) starts a reviewing Agent on it, which this step's fake model holds for the person.
const reaches=(id,statuses,seconds,also=()=>true)=>until(`Card ${id} ${[statuses].flat().join(' or ')}`,async()=>{
 const found=await read(id); return [statuses].flat().includes(found.task.status)&&also(found)?found:null;
},seconds);
const lastRun=found=>found.runs.at(-1);
let personActed=()=>{};
const acted=new Promise(resolve=>{ personActed=resolve; });
// The step's end, which no hold of the fake model outlasts.
const spent=new Promise(resolve=>{ setTimeout(resolve,clock.left()*1000).unref(); });
// The fake model's script (lib/install-kanban.mjs) reads what each session was told in its user turns only: Hermes's
// system prompt lists the bundled Skills, sdlc-review among them, for every session, and a reviewer is told so by the
// preloaded skill's line of its own first turn. Card A's reviewer waits for the person, or the step's end.
const {plan:boardPlan,tag,results,seen}=kanbanPlan({marker,worker,person,hold:()=>Promise.race([acted,spent])});
let workerTools=null;
const plan=(messages,body)=>{
 if(!workerTools&&Array.isArray(body?.tools)&&JSON.stringify(messages).includes(tag.card))
  workerTools=body.tools.map(tool=>tool?.function?.name).filter(Boolean);
 return boardPlan(messages,body);
};
const parsed=value=>{ try { return JSON.parse(value); } catch { return null; } };
const cards={};
// The Cards as the board reads them, by id, status, Agent, each Run's profile and outcome and the latest events' kinds:
// what a failure prints.
const shownCards=async()=>Object.fromEntries(await Promise.all(Object.entries(cards).map(async([name,id])=>{
 try {
  const found=await read(id);
  return [name,{id,status:found.task.status,assignee:found.task.assignee,runs:found.runs.map(run=>[run.profile,run.status,run.outcome]),
   events:(found.events||[]).slice(-8).map(event=>event.kind)}];
 } catch(error) { return [name,{id,unread:String(error?.message??error).slice(0,200)}]; }
})));
const {model,reply}=await fakeModel([],[],plan);
try {
 // A Card in triage with no Agent, watched from now for two of the dispatcher's own ticks (60 s each, as shipped), beside
 // the rest of the step: it is read once the decomposer was called twice, or once two ticks' time is past.
 const idea=await make({title:tag.idea,body:'An idea to split later.',triage:true});
 cards.triage=idea.id;
 assert.equal(idea.status,'triage');
 clock.phase('a Card in triage is made',{board:{triage:idea.id}});
 const triage=(async()=>{
  await until('the decomposer called on two ticks',async()=>seen.decomposer.length>=2||null,clock.within(125)).catch(()=>{});
  const calls=seen.decomposer.length;
  // The second call's answer is the Engine's to apply: a Card it splits leaves triage within seconds.
  await until('the triage Card leaves triage',async()=>(await read(idea.id)).task.status!=='triage'||null,clock.within(5)).catch(()=>{});
  const found=await read(idea.id);
  clock.phase('the triage Card is read after two of the Engine\'s own ticks',{board:{status:found.task.status,decomposer_calls:calls}});
  return {status:found.task.status,children:found.links?.children?.length??0,decomposer_calls:calls,decomposer_models:[...new Set(seen.decomposer)]};
 })();
 // Joined with the other two below; until then a failed read of it waits there, not as an unhandled rejection.
 triage.catch(()=>{});
 // A profile's own write cannot turn the board worker's setting off: the managed scope is applied after it, per leaf.
 const denied=await manage(firstEngine,`/api/config?profile=${encodeURIComponent(worker)}`,{method:'PUT',body:JSON.stringify({config:{approvals:{single_query_mode:'deny'},platform_toolsets:{cli:['web']}}})});
 assert.equal(denied.status,200,`a profile write is answered as stored (HTTP ${denied.status})`);
 clock.phase('the second Agent\'s profile wrote single_query_mode deny and a cli tool list');
 // Card A, given to the second Agent through the board's routes: ready, and nothing runs until a tick.
 const card=await make({title:tag.card,body:`Write a short brief for the launch. ${marker}`,assignee:worker});
 cards.a=card.id;
 assert.equal(card.status,'ready');
 assert.equal(card.created_by,'hermes');
 assert.deepEqual((await read(card.id)).runs,[],'no Run before the tick');
 // A person's file on Card A (#843), added through the Engine's own route as gtmworks adds one: the Engine keeps it in
 // its Kanban attachments folder and names it in the worker's prompt by that path, which the sandbox holds read-only.
 const form=new FormData();
 form.append('file',new Blob([`${marker}-attachment`],{type:'text/plain'}),`${marker}-brief.txt`);
 form.append('uploaded_by',person);
 const uploaded=await fetch(`${firstEngine.managementAddress}/api/plugins/kanban/tasks/${encodeURIComponent(card.id)}/attachments`,{method:'POST',
  headers:{Authorization:`Bearer ${firstEngine.key}`},body:form,signal:AbortSignal.timeout(20_000)});
 const attachment=(await answered(uploaded,'add a person\'s file to Card A')).attachment;
 assert.match(String(attachment?.stored_path),/^\/opt\/data\/kanban\/attachments\//,`the Engine keeps it in its attachments folder: ${JSON.stringify(attachment)}`);
 assert.equal(attachment.uploaded_by,person);
 clock.phase('Card A is made, ready, with no Run, and a person\'s file on it',{board:{card:card.id}});
 const tickAsked=Date.now();
 const spawned=(await tick('for Card A')).spawned??[];
 const started=await until('the dispatcher starts Card A',async()=>{ const found=await read(card.id); return found.runs.length?found:null; },clock.within(30));
 const startSeconds=Math.round((Date.now()-tickAsked)/1000);
 assert.equal(lastRun(started).profile,worker,'the Card is worked by the Agent it was given to');
 clock.phase('the dispatcher started Card A',{board:{card:card.id,spawned_by_tick:spawned.some(([id])=>id===card.id),started_seconds:startSeconds}});
 // Card B, beside Card A: the main Agent, in a Conversation, gives a job to the second Agent with the Engine's own tool;
 // the second Agent works it and the Engine's reviewing Agent passes it by itself.
 const jobFlow=(async()=>{
  const owner=await signedIn();
  const {data:{user}}=await owner.auth.getUser();
  assert.ok(user,'the first-run Owner signs in');
  const conversation=randomUUID();
  const send={person:user.id,company:first.company,conversation,sendKey:randomUUID(),agent:first.agent,message:`${tag.ask}: give the job to the second Agent.`};
  const sent=await until('the main Agent ready for a Turn',async()=>{ const result=await startConversationTurn(owner,service,send); return result.state==='started'?result:null; },clock.within(60));
  assert.equal(sent.conversation,conversation);
  const answer=await until('reply on the board Conversation',async()=>sessionReply(owner,conversation,reply),clock.within(90));
  assert.ok(answer.body.includes(reply),answer.body);
  const createdAnswer=results.get('call_kanban_create')??'';
  const columns=(await answered(await board('/board'),'read the board')).columns;
  const job=columns.flatMap(column=>column.tasks).find(found=>found.title===tag.job);
  assert.ok(job,`the main Agent made Card B: ${createdAnswer}`);
  cards.b=job.id;
  assert.equal(job.created_by,first.profile,'Card B is made by the main Agent');
  assert.equal(job.assignee,worker,'Card B is given to the second Agent');
  clock.phase('the main Agent\'s Conversation made Card B',{board:{job:job.id}});
  await tick('for Card B');
  // Sent for review only by a Run that ended `review_requested`: a worker that completes its own Card, as every one did
  // on run 45849314052, is no review (lib/install-kanban.mjs).
  await reaches(job.id,['review','running','done'],clock.within(90),found=>reviewRequested(found.runs,`JOB-DONE-${marker}`));
  clock.phase('Card B is sent for review',{board:{job:job.id}});
  await tick('for Card B\'s review');
  const jobDone=await reaches(job.id,'done',clock.within(90));
  assert.ok(passedAfterReview(jobDone.runs,`JOB-DONE-${marker}`,`JOB-PASSED-${marker}`),
   `the reviewing Agent passed Card B by itself, on a Run after the review request: ${JSON.stringify(jobDone.runs.map(run=>[run.profile,run.outcome]))}`);
  clock.phase('the reviewing Agent passed Card B',{board:{job:job.id}});
  // Whether the main Agent's session is told: the Engine's notifier, which polls every 5 s, wakes the session that made
  // the Card, on its review request as on its end. Recorded, not required.
  const told=await until('the main Agent is told',async()=>seen.told||null,clock.within(20)).then(()=>true,()=>false);
  clock.phase('the main Agent\'s session told of Card B, or not',{board:{told}});
  return {id:job.id,created_by:job.created_by,assignee:job.assignee,subscribed:/"subscribed"\s*:\s*true/.test(createdAnswer),done:jobDone.task.status,told};
 })();
 // Card A, the person's: its question, its answer, its return and its pass.
 const cardFlow=(async()=>{
  // The worker runs its command and the dangerous one in the sandbox, then stops on its question.
  const blocked=await reaches(card.id,'blocked',clock.within(90));
  assert.equal(lastRun(blocked).outcome,'blocked');
  assert.match(String(lastRun(blocked).summary??blocked.task.latest_summary),new RegExp(`QUESTION-${marker}`));
  const ran=parsed(results.get('call_kanban_work'));
  assert.equal(ran?.exit_code,0,`the worker's command ran: ${results.get('call_kanban_work')}`);
  // The board worker is offered the managed list, sub-agents included, whatever its profile's own cli list said: the
  // tools its model was sent, the board's own (kanban_*) and the tool bridge's (tool_*) aside, are the fixed list's.
  assert.ok(workerTools,'the board worker\'s model was sent its tools');
  assert.deepEqual([...new Set(workerTools.filter(name=>!name.startsWith('kanban_')&&!name.startsWith('tool_')))].sort(),fixedRunTools,
   'the board worker is offered exactly the fixed set, sub-agents included');
  const [host,pwd]=String(ran.output??'').trim().split('\n');
  const written=String(ran.output??'').trim().split('\n').at(-1);
  const dangerous=results.get('call_kanban_danger')??'';
  assert.doesNotMatch(dangerous,/\bBLOCKED\b/,`the dangerous command is not refused: ${dangerous}`);
  assert.equal(parsed(dangerous)?.exit_code,0,`the dangerous command ran: ${dangerous}`);
  clock.phase('Card A ran its two commands and is blocked on its question',{board:{card:card.id}});
  // The person answers: a comment under their name, then a move to ready; the worker's next Run reads it and goes on.
  await comment(card.id,`${tag.answer}: use blue.`);
  assert.equal((await move(card.id,{status:'ready'},'move Card A to ready after the answer')).task.status,'ready');
  await tick('for Card A after the answer');
  const reviewed=await reaches(card.id,['review','running'],clock.within(90),found=>reviewRequested(found.runs,`SUMMARY-1-${marker}`));
  assert.ok(seen.work.some(run=>run.answer&&run.person),'the next Run read the answer under the person\'s name');
  assert.ok(reviewed.runs.filter(run=>run.profile===worker).length>=2,'the answer started a second Run of the same Agent');
  clock.phase('Card A read the answer and is sent for review',{board:{card:card.id}});
  // The person returns the review with a reason: the reason is a comment (the move takes none), then a move to ready
  // puts the Card back to the same Agent. A reviewer the Engine's own tick started meanwhile is stopped first, and the
  // move is asked again when that tick came between the look and the move (#4841).
  await comment(card.id,`${tag.back}: make it shorter.`);
  const {task:returned,stopped:reviewerStopped}=await backToReady({
   read:async()=>(await read(card.id)).task,
   stop:async()=>{
    await answered(await board(`/tasks/${encodeURIComponent(card.id)}/reclaim`,{method:'POST',body:JSON.stringify({reason:'A person returns the review.'})}),'stop the reviewer\'s Run');
    const {task}=await reaches(card.id,['review','ready'],clock.within(30));
    clock.phase('the reviewer the Engine\'s own tick started on Card A is stopped',{board:{card:card.id,reviewer_stopped:task.status}});
    return task;
   },
   move:async()=>(await move(card.id,{status:'ready'},'return Card A')).task,
   until:look=>until('Card A back to ready',look,clock.within(30)),
  });
  assert.equal(returned.status,'ready','a return moves the Card to ready');
  assert.equal(returned.assignee,worker,'a return puts the Card back to the same Agent');
  clock.phase('the person returned Card A to the same Agent',{board:{card:card.id,returned_to:returned.assignee}});
  await tick('for Card A after the return');
  const again=await reaches(card.id,['review','running'],clock.within(90),found=>reviewRequested(found.runs,`SUMMARY-2-${marker}`));
  assert.ok(seen.work.some(run=>run.back),'the Agent\'s next Run read the reason it was sent back');
  assert.equal(again.task.assignee,worker);
  clock.phase('Card A read the reason and is sent for review again',{board:{card:card.id}});
  // The person passes it: the Card is done with the Agent's summary and the line naming the person. The summary is the
  // one the second review's Run handed in: Hermes reads the Card's latest summary apart from its Runs, so a read while
  // that Run commits can show the first one there (#3734).
  const passedLine=`Passed by ${person}.`;
  const summary=handedIn(again.runs,`SUMMARY-2-${marker}`);
  assert.ok(summary,'the second review\'s Run handed in a summary');
  await move(card.id,{status:'done',summary:`${summary}\n\n${passedLine}`},'pass Card A');
  personActed();
  const done=await reaches(card.id,'done',clock.within(20));
  assert.ok(String(done.task.latest_summary).includes(`SUMMARY-2-${marker}`)&&String(done.task.latest_summary).includes(passedLine),String(done.task.latest_summary));
  assert.ok(passedAfterReview(done.runs,`SUMMARY-2-${marker}`,passedLine),
   `the person's pass ends a Run after the second review request: ${JSON.stringify(done.runs.map(run=>[run.profile,run.outcome]))}`);
  assert.ok(done.comments.some(found=>found.author===person&&found.body.startsWith(tag.answer)),'the answer is on the Card under the person\'s name');
  clock.phase('the person passed Card A, done with its summary',{board:{card:card.id}});
  return {host,pwd,written,reviewerStopped,returned:returned.assignee,done:done.task.status};
 })();
 // The three side by side: the first to fail fails the step at once.
 const [a,job,ideaAfter]=await Promise.all([cardFlow,jobFlow,triage]);
 // #1056, #1128: every board session's prompt carries gtmworks's rules, the second Agent's worker and its reviewer
 // included; a worker working a Card may still make the further Cards it needs.
 const rules=[publishingRule,doingWorkRule,reviewRule,decisionRule,connectingRule,signingInRule,offeringRule,pluginRule,attachedRule];
 assert.ok(seen.prompts.length>=3,`board sessions asked the model: ${seen.prompts.length}`);
 assert.ok(seen.prompts.every(text=>rules.every(rule=>text.includes(rule))),'every rule is in every board session\'s prompt');
 writeProof({step:'kanban',marker,sandbox_host:a.host,pwd:a.pwd,profile:worker,attachment_path:attachment.stored_path,attachment_write:a.written,board:{
  card:card.id,spawned_by_tick:spawned.some(([id])=>id===card.id),started_seconds:startSeconds,dangerous:'ran',
  reviewer_stopped:a.reviewerStopped,returned_to:a.returned,done:a.done,job,triage:ideaAfter,reviews:seen.reviews,prompts:seen.prompts.length}});
} catch(error) {
 // How far it got, and the Cards as the board reads them, before the step ends; nothing left open holds it past a second.
 clock.phase('failed',{marker,board:{error:String(error?.message??error).slice(0,400),cards:await shownCards()}});
 setTimeout(()=>process.exit(1),1000).unref();
 throw error;
} finally { personActed(); model.close(); model.closeAllConnections(); }
} else if(step==='library') {
// The Library shows the Company's work folder (#395): an Agent writes a text file with its file tool and a picture with
// its terminal, in its own folder of the work folder, and the Owner's Library of that Agent lists both, previews the
// text and the picture, and downloads each with the same bytes the Agent wrote, all through gtmworks's own service and
// the Engine contract. The job reads the sandbox and the Engine's mount for the same files, and tries a write from the
// Engine's container, which must fail. Then the Owner's own writes (#1263): an upload, a new folder, an upload into it and
// two deletes, through gtmworks's plugin into the sandbox, each logged once with who and the path; a second Run's Agent
// reads the upload with its file tool.
assert.match(marker||'',/^[a-z0-9-]{8,64}$/);
const {agentLibrary,agentFilePreview,agentFileDownload,agentFileUpload,agentFolderMake,agentFileDelete}=await import(`${process.cwd()}/lib/agent-files.mjs`);
const first=JSON.parse(readFileSync(state,'utf8'))[0];
const firstEngine=await engineFor(first.company);
await pointAtFakeModel(firstEngine,first.profile);
const text=`# ${marker}\n\nŁódź campaign draft: letters outside ASCII in one file.\n`;
const picture=[137,80,78,71,13,10,26,10,0,1,2,3,254,255];
const textName=`${marker}-brief.md`; const pictureName=`${marker}-shot.png`;
const octal=picture.map(byte=>`\\${byte.toString(8).padStart(3,'0')}`).join('');
// The links an Agent could flip in the work folder: on the Engine's read-only mount, an absolute one resolves on the
// Engine's own disk, where the other profile's memory is.
const mine=`/work/${first.profile}`; const theirs=first.secondProfile; const memory=`/opt/data/profiles/${theirs}/memories`;
const planted={leak:`${marker}-leak.md`,up:`${marker}-up`,folder:`${marker}-mem`,hidden:`.${marker}-hidden`};
const uploadName=`${marker}-upload.txt`; const uploaded=`${marker}: the Owner's upload, read by the Agent.\n`;
const madeName=`${marker}-folder`;
const calls=[
 {name:'write_file',arguments:{path:`${mine}/${textName}`,content:text}},
 {name:'terminal',arguments:{command:`printf '${octal}' > ${mine}/${pictureName}`}},
 {name:'terminal',arguments:{command:[`mkdir -p /work/${theirs}`,`printf theirs > /work/${theirs}/${marker}-x`,
  `ln -s ${memory}/MEMORY.md ${mine}/${planted.leak}`,`ln -s ../${theirs}/${marker}-x ${mine}/${planted.up}`,
  `ln -s ${memory} ${mine}/${planted.folder}`,`printf hidden > ${mine}/${planted.hidden}`].join(' && ')}},
];
const reads=[{name:'read_file',arguments:{path:`${mine}/${uploadName}`}}];
const plan=messages=>{
 const said=messages.filter(message=>message.role==='user').map(message=>typeof message.content==='string'?message.content:JSON.stringify(message.content)).join('\n');
 const done=messages.filter(message=>message.role==='tool').length;
 const call=said.includes(`LIBRARY-READ ${marker}`)?reads[done]:said.includes(`LIBRARY-RUN ${marker}`)?calls[done]:null;
 return call?{id:`call_library_${done}`,type:'function',function:{name:call.name,arguments:JSON.stringify(call.arguments)}}:null;
};
const asked=[]; const results=[];
const {model,reply}=await fakeModel(asked,results,plan);
try {
 const person=await signedIn();
 const {data:{user}}=await person.auth.getUser();
 assert.ok(user,'the first-run Owner signs in');
 const conversation=randomUUID();
 const send={person:user.id,company:first.company,conversation,sendKey:randomUUID(),agent:first.agent,message:`LIBRARY-RUN ${marker}: save the brief and the shot.`};
 const sent=await until('the Agent ready for a Turn',async()=>{ const result=await startConversationTurn(person,service,send); return result.state==='started'?result:null; },180);
 assert.equal(sent.conversation,conversation);
 const answer=await until('reply on the library check',async()=>sessionReply(person,conversation,reply),240);
 assert.ok(answer.body.includes(reply),answer.body);
 assert.equal(results.length,3,JSON.stringify(results));
 // The Owner's Library of that Agent, read as the app reads it: the signed-in person's own session, the Company's Engine.
 const request={company:first.company,agent:first.agent};
 const library=await agentLibrary(person,request);
 assert.equal(library.state,'found',JSON.stringify(library));
 const listed=new Map(library.entries.map(entry=>[entry.name,entry]));
 assert.equal(listed.get(textName)?.size,Buffer.byteLength(text),'the Library lists the file the Agent wrote, with its size');
 assert.equal(listed.get(pictureName)?.size,picture.length,'the Library lists the picture the Agent made, with its size');
 assert.ok(!JSON.stringify(library).includes('/opt/')&&!JSON.stringify(library).includes('/work/'),'no Engine or sandbox path in the answer');
 const preview=await agentFilePreview(person,{...request,name:textName});
 assert.equal(preview.state,'found',JSON.stringify(preview));
 assert.equal(preview.preview.kind,'text');
 assert.equal(preview.preview.text,text,'the preview is the text the Agent wrote');
 const shot=await agentFilePreview(person,{...request,name:pictureName});
 assert.equal(shot.preview?.kind,'image','the picture previews as a picture');
 const download=await agentFileDownload(person,{...request,name:textName});
 assert.equal(download.state,'found',JSON.stringify({state:download.state}));
 assert.equal(Buffer.from(download.body).toString('utf8'),text,'the download is the bytes the Agent wrote');
 const image=await agentFileDownload(person,{...request,name:pictureName});
 assert.equal(image.state,'found',JSON.stringify({state:image.state}));
 assert.deepEqual([...image.body],picture,'the picture downloads with the same bytes');
 // What the Agent planted is neither listed nor read, and nothing of the other profile's memory comes back.
 for(const name of Object.values(planted)) assert.ok(!listed.has(name),`${name} is not listed`);
 const answers=[];
 for(const name of [planted.leak,planted.up,planted.hidden]) {
  const got=await agentFileDownload(person,{...request,name}); const seen=await agentFilePreview(person,{...request,name});
  assert.ok(['missing','invalid'].includes(got.state),`${name} does not download: ${got.state}`);
  assert.ok(['missing','invalid'].includes(seen.state),`${name} does not preview: ${seen.state}`);
  answers.push(got,seen);
 }
 const inside=await agentLibrary(person,{...request,folder:planted.folder});
 assert.equal(inside.state,'missing','a link to a folder is not a folder of the Library');
 const behind=await agentFileDownload(person,{...request,folder:planted.folder,name:'MEMORY.md'});
 assert.equal(behind.state,'missing','nothing behind a link to a folder downloads');
 answers.push(inside,behind,await agentFilePreview(person,{...request,folder:planted.folder,name:'MEMORY.md'}));
 const said=JSON.stringify(answers,(key,value)=>value instanceof Uint8Array?Buffer.from(value).toString('utf8'):value);
 assert.ok(!said.includes(`${marker}-leak`)&&!said.includes('theirs'),'no byte of the other profile comes back');
 // The Owner's own writes (#1263), through gtmworks's plugin into the sandbox: an upload, a new folder that takes an
 // upload, and a delete of each, every one with one Activity log row naming the Owner and the path.
 const since=new Date(Date.now()-1000).toISOString();
 const body=new TextEncoder().encode(uploaded);
 assert.deepEqual(await agentFileUpload(person,{...request,name:uploadName,body}),{state:'uploaded'});
 assert.deepEqual(await agentFileUpload(person,{...request,name:uploadName,body}),{state:'exists'},'an upload never writes over a file');
 const back=await agentFileDownload(person,{...request,name:uploadName});
 assert.equal(back.state,'found',JSON.stringify({state:back.state}));
 assert.equal(Buffer.from(back.body).toString('utf8'),uploaded,'the upload downloads back the same');
 assert.deepEqual(await agentFolderMake(person,{...request,name:madeName}),{state:'made'});
 assert.deepEqual(await agentFileUpload(person,{...request,folder:madeName,name:uploadName,body}),{state:'uploaded'});
 const made=await agentLibrary(person,{...request,folder:madeName});
 assert.deepEqual(made.entries?.map(entry=>entry.name),[uploadName],'the new folder lists its upload');
 assert.deepEqual(await agentFileDelete(person,{...request,root:'work',name:madeName}),{state:'notEmpty'});
 assert.deepEqual(await agentFileDelete(person,{...request,root:'work',folder:madeName,name:uploadName}),{state:'deleted'});
 assert.deepEqual(await agentFileDelete(person,{...request,root:'work',name:madeName}),{state:'deleted'});
 assert.equal((await agentLibrary(person,request)).entries.some(entry=>entry.name===madeName),false,'the deleted folder is gone from the Library');
 assert.deepEqual(await agentFileUpload(person,{...request,folder:'..',name:uploadName,body}),{state:'invalid'},'an upload out of the Agent\'s folder');
 assert.deepEqual(await agentFileUpload(person,{...request,name:`../${theirs}/${uploadName}`,body}),{state:'invalid'},'an upload into another Agent\'s folder');
 // Read as the Owner reads the Activity log: the log is closed to the service role (it reads only through its policy).
 const {data:rows,error:logError}=await person.from('company_log').select('actor_id,action,details').eq('company_id',first.company)
  .eq('agent_id',first.agent).like('action','agent_library_%').gte('created_at',since).order('source_id');
 assert.ifError(logError);
 assert.deepEqual(rows.map(row=>[row.actor_id,row.action,row.details.root,row.details.path]),[
  [user.id,'agent_library_uploaded','work',uploadName],[user.id,'agent_library_folder_made','work',madeName],
  [user.id,'agent_library_uploaded','work',`${madeName}/${uploadName}`],[user.id,'agent_library_deleted','work',`${madeName}/${uploadName}`],
  [user.id,'agent_library_deleted','work',madeName],
 ],'one Activity log row for each change, with who and the path');
 // A second Run: the Agent reads the Owner's upload with its file tool, in its own folder of the sandbox.
 const second=randomUUID();
 const read=await until('the Agent ready for a second Turn',async()=>{ const result=await startConversationTurn(person,service,{...send,conversation:second,sendKey:randomUUID(),message:`LIBRARY-READ ${marker}: read the Owner's upload.`}); return result.state==='started'?result:null; },180);
 assert.equal(read.conversation,second);
 const readAnswer=await until('reply on the upload read',async()=>sessionReply(person,second,reply),240);
 assert.ok(readAnswer.body.includes(reply),readAnswer.body);
 assert.equal(results.length,4,JSON.stringify(results));
 assert.ok(results[3].includes(`${marker}: the Owner's upload, read by the Agent.`),`the Agent reads the upload: ${results[3].slice(0,400)}`);
 writeProof({step:'library',marker,profile:first.profile,count:library.entries.length,kind:preview.preview.kind,file:textName,uploaded:uploadName,read:true});
} finally { model.close(); model.closeAllConnections(); }
} else if(step==='screen-open'||step==='screen-sleep'||step==='screen-wake'||step==='screen-live') {
// The Company's Screen (#711, vault decision 0068): one display and one browser profile in the Company's sandbox, shared
// by its Agents. screen-open: the first Company's main Agent is asked to open a page on its Screen. Its Run is offered
// computer_use (the Engine finds the sandbox image's driver the install copied in), so it captures the Screen, which
// wakes it, opens the page with the sandbox's own browser on the display the Engine published, and lists the Screen's
// windows with computer_use until the page's title is there. The Engine's display.status, asked on its management
// listener's /api/ws as the Engine contract will, then reads the Screen awake on :20 inside the sandbox. The profile's
// idle stop is set short for the proof first (the default, 30 minutes, is the Engine's and is put back by screen-wake).
// screen-sleep: display.status, read every few seconds, until the Screen is asleep: the listener stops an idle Screen
// only for a profile a display.* call named there (tui_gateway/methods_display_watch.py), which screen-open's call did.
// screen-wake: the same Agent uses its Screen again, and display.status reads it awake.
assert.match(marker||'',/^[a-z0-9-]{8,64}$/);
const first=JSON.parse(readFileSync(state,'utf8'))[0];
const firstEngine=await engineFor(first.company);
// One JSON-RPC call on the management listener's /api/ws, admitted by the Engine's own key (the session-token provider
// of a gated listener takes it as `?token=`).
const display=async(method,params={})=>{
 const socket=new WebSocket(`${firstEngine.managementAddress.replace(/^http/,'ws')}/api/ws?token=${encodeURIComponent(firstEngine.key)}`);
 try {
  return await new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>reject(new Error(`${method} was not answered within 60 s`)),60000);
   socket.addEventListener('message',event=>{
    const data=JSON.parse(String(event.data));
    if(data.id!==1) return;
    clearTimeout(timer);
    if(data.error) reject(new Error(`${method}: ${data.error.message}`)); else resolve(data.result);
   });
   socket.addEventListener('close',event=>{ clearTimeout(timer); reject(new Error(`${method}: the listener closed /api/ws (${event.code} ${event.reason})`)); });
   socket.addEventListener('open',()=>socket.send(JSON.stringify({jsonrpc:'2.0',id:1,method,params:{profile:first.profile,...params}})));
  });
 } finally { socket.close(); }
};
const shownStatus=status=>({running:status.running,display:status.display,placement:status.placement});
if(step==='screen-sleep') {
 const asleep=await until('the idle Screen asleep',async()=>{ const status=await display('display.status'); return status.running?null:status; },300);
 assert.equal(asleep.blocker,null,'an asleep Screen can wake again');
 writeProof({step,marker,profile:first.profile,screen:shownStatus(asleep)});
} else if(step==='screen-live') {
 // screen-live (#713, ADR 0060): the awake Screen's live stream through gtmworks's own address only. The Owner signs in
 // as a browser does (the session cookie the app reads), opens /api/display/ws on the gateway, the install's one public
 // address, with the Origin a browser sends (the app refuses one whose host is not the Host the gateway passed on), and
 // holds the stream: the real Xvnc's RFB handshake to its framebuffer of 1440 by 900, then a full picture.
 // Taking control leaves the Engine's lease with a person, a pointer move goes through, and "Done" gives it back; both
 // are one Company log row with the Owner. Then the socket closes while in control, as a lost connection, and the lease
 // is back with the Agent.
 const {createServerClient}=await import('@supabase/ssr');
 const {supabaseSettings}=await import(`${process.cwd()}/lib/supabase-settings.mjs`);
 const {default:WebSocketClient}=await import('ws');
 const settings=supabaseSettings();
 const jar=new Map();
 const browser=createServerClient(settings.url,settings.anonKey,{cookieOptions:settings.cookieOptions,cookies:{getAll:()=>[...jar].map(([name,value])=>({name,value})),setAll:items=>{ for(const {name,value} of items) { if(value) jar.set(name,value); else jar.delete(name); } }}});
 const signedIn=await browser.auth.signInWithPassword(credentials);
 assert.equal(signedIn.error,null,'the Owner signs in');
 const owner=signedIn.data.user.id;
 const cookie=[...jar].map(([name,value])=>`${name}=${value}`).join('; ');
 const open=()=>{
  const socket=new WebSocketClient(`${origin.replace(/^http/,'ws')}/api/display/ws?company=${first.company}&agent=${first.agent}`,{headers:{cookie,origin}});
  const said=[]; let bytes=Buffer.alloc(0); let wake=()=>{};
  socket.on('message',(data,binary)=>{ if(binary) bytes=Buffer.concat([bytes,data]); else said.push(JSON.parse(String(data))); wake(); });
  const closed=new Promise(resolve=>socket.on('close',code=>{ wake(); resolve(code); }));
  socket.on('error',()=>{});
  const wait=async(what,ready,seconds=30)=>{
   const end=Date.now()+seconds*1000;
   for(;;) { const found=ready(); if(found) return found; if(Date.now()>end) throw new Error(`${what} within ${seconds}s: ${JSON.stringify(said)}`); await new Promise(resolve=>{ wake=resolve; setTimeout(resolve,500); }); }
  };
  const heard=(what,match)=>wait(what,()=>said.find(message=>Object.entries(match).every(([key,value])=>message[key]===value)));
  const take=async count=>{ await wait('RFB bytes',()=>bytes.length>=count); const out=bytes.subarray(0,count); bytes=bytes.subarray(count); return out; };
  return {socket,said,closed,heard,take,available:()=>bytes.length,drop:()=>{ bytes=Buffer.alloc(0); }};
 };
 const live=open();
 await live.heard('the Screen controlled by its Agent',{control:'agent'});
 await live.heard('a live stream',{stream:'open'});
 const version=String(await live.take(12));
 assert.match(version,/^RFB 003\.00[378]\n$/,'the stream is the Screen\'s RFB');
 live.socket.send(Buffer.from('RFB 003.008\n'));
 const [count]=await live.take(1);
 assert.ok(count>0,'the Screen offers a security type');
 const types=[...await live.take(count)];
 assert.ok(types.includes(1),`the Screen's stream needs no password inside the Engine (offered ${types})`);
 live.socket.send(Buffer.from([1]));
 assert.equal((await live.take(4)).readUInt32BE(0),0,'the handshake is accepted');
 live.socket.send(Buffer.from([1]));
 const init=await live.take(24);
 const width=init.readUInt16BE(0), height=init.readUInt16BE(2);
 await live.take(init.readUInt32BE(20));
 assert.deepEqual([width,height],[1440,900],'the stream is the Screen at the Engine\'s size');
 // A full picture, asked in the Screen's own pixel format: held for ten seconds through the gateway.
 const ask=Buffer.alloc(10); ask[0]=3; ask.writeUInt16BE(width,6); ask.writeUInt16BE(height,8);
 live.socket.send(ask);
 const held=Date.now();
 let received=0;
 while(Date.now()-held<10000) { await new Promise(resolve=>setTimeout(resolve,500)); received+=live.available(); live.drop(); }
 assert.ok(received>100000,`a full picture came through gtmworks (${received} bytes)`);
 assert.equal(live.socket.readyState,live.socket.OPEN,'the stream is still open after ten seconds');
 // Take control, a pointer move, then Done.
 live.socket.send(JSON.stringify({take:true}));
 await live.heard('control for the Owner',{control:'mine'});
 assert.equal((await display('display.status')).lease?.holder,'human','the Engine\'s lease is with a person');
 const pointer=Buffer.alloc(6); pointer[0]=5; pointer.writeUInt16BE(100,2); pointer.writeUInt16BE(100,4);
 live.socket.send(pointer);
 live.socket.send(JSON.stringify({giveBack:true}));
 await live.heard('control given back',{given:true});
 assert.equal((await display('display.status')).lease?.holder,'agent','the Engine\'s lease is back with the Agent');
 // A socket ended while in control gives it back.
 live.socket.send(JSON.stringify({take:true}));
 await until('control taken again',async()=>live.said.filter(message=>message.control==='mine').length>=2,30);
 live.socket.terminate();
 await until('the lease back with the Agent after the socket ended',async()=>(await display('display.status')).lease?.holder==='agent',30);
 // The Owner reads the log as they would in Activity: the service role has no grant on it.
 const rows=await checked(browser.from('company_log').select('action,actor_id').eq('agent_id',first.agent).in('action',['agent_screen_taken','agent_screen_given_back']));
 const by=action=>rows.filter(row=>row.action===action&&row.actor_id===owner).length;
 await until('the give-back rows',async()=>{ const again=await checked(browser.from('company_log').select('action,actor_id').eq('agent_id',first.agent).eq('action','agent_screen_given_back')); return again.filter(row=>row.actor_id===owner).length>=2; },30);
 assert.equal(by('agent_screen_taken'),2,'each take is one log row with the Owner');
 writeProof({step,marker,profile:first.profile,screen:{width,height},bytes:received});
} else {
await pointAtFakeModel(firstEngine,first.profile);
const idle=step==='screen-open'?0.5:30;
const idled=await manage(firstEngine,`/api/config?profile=${encodeURIComponent(first.profile)}`,{method:'PUT',body:JSON.stringify({config:{bot_desktop:{idle_stop_minutes:idle}}})});
assert.equal(idled.status,200,`the profile's idle stop is set to ${idle} minutes`);
const title=`SCREEN-${marker}`;
const page=`/work/${first.profile}/${marker}-screen.html`;
// The page, written beside the Agent's work and opened with the sandbox's browser on the Screen's own display (the
// launcher publishes it in the profile's folder under /tmp/hermes-bot-desktop) and the Screen's one browser profile.
const open=`printf '<!doctype html><title>${title}</title><h1>${marker}</h1>' > ${page} && set -a && . "$(ls -t /tmp/hermes-bot-desktop/*/env | head -n 1)" && set +a && exec chromium --user-data-dir="$HOME/.hermes/bot-desktop/browser-profile" --no-first-run --no-default-browser-check file://${page}`;
const offered=[];
const textOf=messages=>messages.filter(message=>message.role==='user').map(message=>typeof message.content==='string'?message.content:JSON.stringify(message.content)).join('\n');
// The pinned Engine defers computer_use behind its tool search (tools.tool_search.defer): `tool_search` lists it by name
// and `tool_call` invokes it, as the sandbox-mcp step calls a deferred tool; a Run that lists it directly calls it so.
let direct=false;
const call=(done,name,args)=>name==='computer_use'&&!direct
 ?{id:`call_screen_${done}`,type:'function',function:{name:'tool_call',arguments:JSON.stringify({calls:[{name,arguments:args}]})}}
 :{id:`call_screen_${done}`,type:'function',function:{name,arguments:JSON.stringify(args)}};
const plan=(messages,body)=>{
 const tools=(body?.tools||[]).map(tool=>tool?.function).filter(Boolean);
 // The Engine also asks the model for its own auxiliary calls, with no tools: only a Run's own requests count.
 if(tools.length) {
  direct=tools.some(tool=>tool.name==='computer_use');
  const deferred=tools.some(tool=>tool.name==='tool_call')&&/\bcomputer_use\b/.test(tools.find(tool=>tool.name==='tool_search')?.description||'');
  offered.push({names:tools.map(tool=>tool.name),computerUse:direct||deferred});
 }
 if(!tools.length) return null;
 const text=textOf(messages);
 const answers=messages.filter(message=>message.role==='tool');
 const done=answers.length;
 if(text.includes(`SCREEN-WAKE ${marker}`)) return done<1?call(done,'computer_use',{action:'capture',mode:'ax'}):null;
 if(!text.includes(`SCREEN-OPEN ${marker}`)) return null;
 if(done===0) return call(done,'computer_use',{action:'capture',mode:'ax'});
 if(done===1) return call(done,'terminal',{command:open,background:true});
 const seen=answers.slice(2).some(message=>JSON.stringify(message.content).includes(title));
 if(seen||done>=16) return null;
 return done%2===0?call(done,'computer_use',{action:'list_windows'}):call(done,'computer_use',{action:'wait',seconds:2});
};
const asked=[]; const results=[];
const {model,reply}=await fakeModel(asked,results,plan);
try {
 const person=await signedIn();
 const {data:{user}}=await person.auth.getUser();
 assert.ok(user,'the first-run Owner signs in');
 const conversation=randomUUID();
 const message=step==='screen-open'?`SCREEN-OPEN ${marker}: open the page on your Screen.`:`SCREEN-WAKE ${marker}: look at your Screen.`;
 const send={person:user.id,company:first.company,conversation,sendKey:randomUUID(),agent:first.agent,message};
 const sent=await until('the Agent ready for a Turn',async()=>{ const result=await startConversationTurn(person,service,send); return result.state==='started'?result:null; },180);
 assert.equal(sent.conversation,conversation);
 // A Run that never replies says how far it came: how often it asked the model, with which tools, and what each tool
 // answered, cut short (the tool answers are the Screen's and the sandbox's, never a key).
 const answer=await until('reply on the Screen check',async()=>sessionReply(person,conversation,reply),300)
  .catch(error=>{ throw new Error(`${error.message}: the model was asked ${asked.length} times, first offered ${JSON.stringify(offered[0])}, tool answers ${JSON.stringify(results.map(result=>result.slice(0,300)))}`); });
 assert.ok(answer.body.includes(reply),answer.body);
 // The Run itself was offered computer_use, and never the browser tools no Agent gets: what the model was sent, not the
 // toolsets the profile reports, which read its settings only.
 assert.ok(offered.length>0&&offered.every(request=>request.computerUse),`the Run is offered computer_use: ${JSON.stringify(offered[0])}`);
 assert.ok(!offered.some(request=>request.names.some(name=>/^browser_/.test(name||''))),'the Run is offered no browser tool');
 const captured=String(results[0]??'');
 assert.ok(results.length>=1&&!/human_has_control|not ready|not installed|is not running/.test(captured),`the Screen is captured: ${captured.slice(0,400)}`);
 if(step==='screen-open') {
  const launched=(()=>{ try { return JSON.parse(String(results[1])); } catch { return null; } })();
  assert.ok(launched&&!launched.error,`the page is opened on the Screen: ${String(results[1]).slice(0,400)}`);
  assert.ok(results.slice(2).some(result=>result.includes(title)),`computer_use lists the page's window on the Screen: ${results.at(-1)?.slice(0,600)}`);
 }
 const status=await display('display.status');
 assert.equal(status.running,true,'display.status reads the Screen awake');
 assert.equal(status.display,':20','the Screen is the Company\'s one display');
 assert.equal(status.placement,'terminal:ssh','the Screen is inside the Company\'s sandbox, reached over ssh');
 assert.equal(status.lease?.holder,'agent','the Agent holds its Screen');
 writeProof({step,marker,profile:first.profile,screen:shownStatus(status),window:step==='screen-open'?title:undefined});
} finally { model.close(); model.closeAllConnections(); }
}
} else throw new Error('usage: prepare | verify <marker> | capacity <with-skills|no-skills> | sandbox <marker> | sandbox-mcp-add <marker> | sandbox-mcp <marker> | sandbox-key <marker> <refused|runs> | sandbox-sync <marker> | kanban <marker> | library <marker> | screen-open <marker> | screen-sleep <marker> | screen-wake <marker> | screen-live <marker>');
// The socket this process holds for a step's Turns would keep it alive (#1511).
process.exit(0);
