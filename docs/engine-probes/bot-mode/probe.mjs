// Probe of #969, #1026, #1027 and #1052: how much of Hermes's Bot Mode can gtmworks use from a server, with no Desktop
// program? It builds nothing in the product: it asks ten questions of a throwaway Engine of `engine-stack/` (#823),
// started by run.sh with the install's managed configuration and a Work sandbox, through the Engine's own routes only
// (the Run API, the management listener's REST routes and its JSON-RPC socket `/api/ws`, the Engine's local gateway
// socket for a person's side of a prompt), and the fake model's record of what it was sent. It ends with one verdict for
// each of the five parts, and exits non-zero when an answer differs from the record (docs/engine-probes/bot-mode.md).
import {execFileSync,spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {engine,main,fail,must,manage,api,runs,makeProfile,startRun,waitRun,readRun,sleep} from '../engine-stack/engine.mjs';

const ALPHA='alpha', BETA='beta', GAMMA='gamma';
const TITLE='Bot Chat';
const say=line=>console.log(line);
const answers={};
const record=(question,ok,why)=>{ answers[question]=ok; say(`${ok?'YES':'NO '} question ${question}: ${why}`); };
const q=profile=>`?profile=${encodeURIComponent(profile)}`;
const seconds=ms=>`${(ms/1000).toFixed(1)} s`;
const mark=()=>randomUUID().slice(0,8);

// --- the Engine's JSON-RPC socket, as the Desktop speaks it ---------------------------------------------------------
// A single-use ticket from the management listener (POST /api/auth/ws-ticket, the Engine's own key), then one JSON-RPC
// call on /api/ws (hermes_cli/web_routers/chat_ws.py:650, tui_gateway/ws.py).
async function rpc(method,params={}) {
 const {ticket}=await must('mint a socket ticket',manage('/api/auth/ws-ticket',{method:'POST',body:{}}));
 const socket=new WebSocket(`${engine.manage.replace(/^http/,'ws')}/api/ws?ticket=${encodeURIComponent(ticket)}`);
 return await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{ socket.close(); reject(new Error(`${method}: no answer on /api/ws in 30 s`)); },30000);
  socket.onopen=()=>socket.send(JSON.stringify({jsonrpc:'2.0',id:1,method,params}));
  socket.onmessage=frame=>{ const data=JSON.parse(frame.data); if(data.id!==1) return; clearTimeout(timer); socket.close(); if(data.error) reject(new Error(`${method}: ${JSON.stringify(data.error)}`)); else resolve(data.result); };
  socket.onerror=()=>{ clearTimeout(timer); reject(new Error(`${method}: the socket failed`)); };
 });
}

// gtmworks's own management socket (#1052): the one it keeps for a profile's marking and the Screen, opened with the
// Engine's key as `?token=` (hermes_cli/web_routers/chat_ws.py:650). The check keeps it open and resumes a Bot Chat on
// it, then asks whether the Engine counts it as the viewer a Bot Chat turn needs.
async function management() {
 const socket=new WebSocket(`${engine.manage.replace(/^http/,'ws')}/api/ws?token=${encodeURIComponent(engine.key)}`);
 const waiting=new Map(); let next=0;
 await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>reject(new Error('management /api/ws: no gateway.ready in 30 s')),30000);
  socket.onmessage=frame=>{
   const data=JSON.parse(frame.data);
   if(data.method==='event') { if(data.params?.type==='gateway.ready') { clearTimeout(timer); resolve(); } return; }
   waiting.get(data.id)?.(data); waiting.delete(data.id);
  };
  socket.onerror=()=>{ clearTimeout(timer); reject(new Error('management /api/ws: the socket failed')); };
 });
 const call=(method,params={})=>new Promise((resolve,reject)=>{
  const id=++next; const timer=setTimeout(()=>{ waiting.delete(id); reject(new Error(`${method}: no answer on the management socket in 30 s`)); },30000);
  waiting.set(id,data=>{ clearTimeout(timer); resolve(data); });
  socket.send(JSON.stringify({jsonrpc:'2.0',id,method,params}));
 });
 return {call,close:()=>socket.close()};
}

// --- reads ----------------------------------------------------------------------------------------------------------
const sessions=async profile=>(await must(`list ${profile}'s sessions`,manage(`/api/sessions${q(profile)}&order=recent&limit=50`))).sessions;
const botChat=async profile=>(await sessions(profile)).find(row=>row.title===TITLE)??null;
// The session routes spec #864 reads a Conversation with (lib/engine/sessions.mjs).
const messages=async(profile,session)=>(await must(`read ${session}'s messages`,manage(`/api/sessions/${encodeURIComponent(session)}/messages${q(profile)}&order=oldest&limit=200&inline_images=false`))).messages;
const sessionRow=(profile,session)=>must(`read session ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}${q(profile)}`));
const requests=()=>fetch(`${process.env.MODEL_ADDRESS}/requests`).then(response=>response.json());
// How many kept model requests hold `text` anywhere in their body, the system prompt included.
const mentions=text=>fetch(`${process.env.MODEL_ADDRESS}/requests?contains=${encodeURIComponent(text)}`).then(response=>response.json());
// The newest model request that offered tools and whose newest user message names `marker`.
async function sentFor(marker) {
 const hit=[...await requests()].reverse().find(one=>one.tools.length&&String(one.users.at(-1)??'').includes(marker));
 if(!hit) fail(`the fake model saw the turn ${marker}`,'no request');
 return hit;
}
const until=async(step,fn,{timeout=90000,every=500}={})=>{
 const end=Date.now()+timeout;
 for(;;) { const value=await fn(); if(value) return value; if(Date.now()>end) fail(step,`nothing within ${timeout/1000} s`); await sleep(every); }
};
const turn=async(profile,input,extra)=>{ const run=await startRun(profile,input,extra); return {run,done:await waitRun(profile,run.run_id)}; };
const firstLine=text=>String(text??'').split('\n')[0];

// --- a person's side of a Bot Chat turn ----------------------------------------------------------------------------
// A Bot Chat turn runs in the Engine's authority FIFO; its prompts show on the session (a viewer's snapshot), not on
// the Run. The Engine's own Desktop and CLI answer them over the Engine's local gateway socket, through its own client
// (hermes_cli/gateway_client.py connect_gateway). That socket is inside the Engine's container, so the probe starts
// person.py there: it attaches, waits for one prompt of the kind, and answers it. The probe itself opens no Hermes file
// or database; the helper is the Engine's own client, run where that socket lives.
function person(profile,session,kind,value) {
 if(!engine.container) fail('answer a prompt as a person','no ENGINE_CONTAINER');
 // The helper waits for this file before answering: the probe reads the Run and tries its own route first, then
 // touches it. A fixed delay would let a slow route check observe a turn the person had already finished.
 const signal=`/tmp/bot-mode-answer-${randomUUID()}`;
 const child=spawn('docker',['exec','-i','-u','10000',engine.container,'/opt/hermes/.venv/bin/python','-',
  profile,session,kind,String(value),'120',signal,'0']);
 let out='';
 child.stdout.on('data',data=>{ out+=data; for(const line of String(data).split('\n')) if(line) say(`  person: ${line}`); });
 child.stderr.on('data',data=>{ out+=data; });
 child.stdin.end(readFileSync(new URL('./person.py',import.meta.url)));
 const done=new Promise(resolve=>child.on('close',code=>resolve({code,out})));
 const attached=async()=>{ await until('the person attaches to the chat',async()=>out.includes('ATTACHED'),{timeout:120000,every:100}); };
 const prompt=async()=>{
  const hit=await until(`the person sees the ${kind} prompt`,async()=>/PROMPT (\{.*\})/.exec(out),{timeout:120000,every:100});
  return JSON.parse(hit[1]);
 };
 const release=()=>execFileSync('docker',['exec','-u','10000',engine.container,'touch',signal]);
 return {done,attached,prompt,release};
}
// The kept model request of a turn started by an agent's message (the target's side), not the sender's own call.
const targetTurn=async marker=>(await requests()).filter(one=>one.users.some(text=>String(text).startsWith('Message from'))
 &&one.users.some(text=>String(text).includes(marker))).at(-1);


await main(async()=>{
 say(`engine ${engine.image}`);
 say(`managed configuration mounted: terminal backend ssh to the Work sandbox (${process.env.SANDBOX_HOSTNAME})`);
 for(const name of [ALPHA,BETA,GAMMA]) await makeProfile(name);

 // --- 1. Making a Bot Chat, with no Desktop and no shell in the Engine's container -----------------------------------
 const listed=await rpc('profiles.list');
 say(`question 1: /api/ws profiles.list answers bot_mode_protocol ${listed.bot_mode_protocol}; ${ALPHA}'s canonical_session ${JSON.stringify(listed.profiles.find(row=>row.name===ALPHA)?.canonical_session)}`);
 // The Desktop's Bots editor marks a profile with `profiles.configure` (tui_gateway/methods_profiles.py:386): it merges
 // ui_meta into the profile's profile.yaml. Only alpha and beta are marked; gamma is left as an ordinary profile.
 for(const [name,title] of [[ALPHA,'Alpha Writer'],[BETA,'Beta Analyst']]) {
  const configured=await rpc('profiles.configure',{name,ui_meta:{'hermes-bots':{title}},description:`${title}: the probe's ${name}`});
  if(configured.ok!==true||configured.applied?.ui_meta!==true) fail(`mark ${name} as Bot-Mode-managed`,JSON.stringify(configured));
 }
 const marked=(await rpc('profiles.list')).profiles.find(row=>row.name===ALPHA);
 say(`question 1: profiles.configure wrote ${ALPHA}'s profile.yaml: ui_meta ${JSON.stringify(marked.ui_meta)}, revisions ${JSON.stringify(marked.ui_meta_revisions)}`);
 // The Bot Chat is made on the Run API, as `hermes peer dm` makes one (gateway/platforms/api_server_bot_chat.py:34).
 const made=await api(`/p/${ALPHA}/api/sessions`,{method:'POST',body:{title:TITLE}});
 if(made.status!==201) fail(`make ${ALPHA}'s Bot Chat`,`${made.status} ${made.text.slice(0,300)}`);
 const chat=made.json.session;
 const again=await api(`/p/${ALPHA}/api/sessions`,{method:'POST',body:{title:TITLE}});
 const extra=await api(`/p/${ALPHA}/api/sessions`,{method:'POST',body:{title:TITLE,system_prompt:'x'}});
 const canonical=(await rpc('profiles.list')).profiles.find(row=>row.name===ALPHA).canonical_session;
 say(`question 1: POST /p/${ALPHA}/api/sessions {title:"${TITLE}"} answered ${made.status}: id ${chat.id}, source ${chat.source}, user_id ${chat.user_id}; a second create ${again.status} ${again.json?.error?.code}; a create with a system prompt ${extra.status} ${extra.json?.error?.code}; profiles.list now names canonical_session ${canonical?.id}`);
 record(1,made.status===201&&chat.id.startsWith('local-')&&again.status===400&&again.json?.error?.code==='invalid_title'
  &&extra.status===400&&extra.json?.error?.code==='bot_chat_parameters_unsupported'&&canonical?.id===chat.id,
  'a profile is marked with /api/ws profiles.configure (ui_meta in its profile.yaml) and its one Bot Chat is made with POST /api/sessions on the Run API, both on the Engine\'s own routes');

 // --- 2. A turn in it ---------------------------------------------------------------------------------------------
 const m2=mark();
 const first=await turn(ALPHA,`Hello from a person ${m2}.\nREPLY hello back ${m2}`,{session_id:chat.id,author:{id:'member:mona',name:'Mona'}});
 const sent2=await sentFor(m2);
 const m2b=mark();
 const second=await turn(ALPHA,`A second message ${m2b}.\nREPLY second reply ${m2b}`,{session_id:chat.id});
 const sent2b=await sentFor(m2b);
 const history=sent2b.users.some(text=>text.includes(m2));
 // The same profile, an ordinary session: what a gtmworks Conversation is today.
 const m2c=mark();
 const plain=await turn(ALPHA,`An ordinary Conversation ${m2c}.\nREPLY plain ${m2c}`,{session_id:`probe-plain-${m2c}`});
 const sentPlain=await sentFor(m2c);
 // gamma is not marked, but the gate is any profile on the install (tools/bot_mode_probe.py:139).
 const gammaChat=(await must(`make ${GAMMA}'s Bot Chat`,api(`/p/${GAMMA}/api/sessions`,{method:'POST',body:{title:TITLE}}))).session;
 const m2d=mark();
 await turn(GAMMA,`To the unmarked profile ${m2d}.\nREPLY gamma ${m2d}`,{session_id:gammaChat.id});
 const sentGamma=await sentFor(m2d);
 const row2=await sessionRow(ALPHA,chat.id);
 const read2=await messages(ALPHA,chat.id);
 // The Run's own event stream, which carries a Conversation's live stream today (ADR 0060), for a Bot Chat turn and for
 // an ordinary one.
 const streamed=async(session,marker)=>{
  const run=await startRun(ALPHA,`Stream ${marker}.\nCALL skills_list {"category":"none"}\nREPLY streamed ${marker}`,{session_id:session});
  const response=await fetch(`${engine.run}${runs(ALPHA)}/${run.run_id}/events`,{headers:{Authorization:`Bearer ${engine.key}`},signal:AbortSignal.timeout(60000)});
  const text=await response.text();
  await waitRun(ALPHA,run.run_id);
  return [...text.matchAll(/^data: (.*)$/gm)].map(([,data])=>{ try { return JSON.parse(data).event; } catch { return '?'; } });
 };
 const chatEvents=await streamed(chat.id,mark());
 const plainEvents=await streamed(`probe-plain-${m2c}`,mark());
 // Stop, as a Conversation's Stop asks it (lib/engine/runs.mjs stopRun): the Run's own stop route, mid-turn.
 const m2s=mark();
 const slow=await startRun(ALPHA,`A slow turn ${m2s}.\nDELAY 8\nREPLY slow reply ${m2s}`,{session_id:chat.id});
 await sleep(2000);
 const stop=await api(`${runs(ALPHA)}/${slow.run_id}/stop`,{method:'POST',body:{}});
 const stopped=await waitRun(ALPHA,slow.run_id);
 const finished=await until('the stopped turn\'s reply',async()=>(await messages(ALPHA,chat.id)).some(one=>one.role==='assistant'&&String(one.content).includes(`slow reply ${m2s}`)),{timeout:30000}).catch(()=>false);
 const stoppedEnd=await until('the stopped Run settles',async()=>{ const read=await readRun(ALPHA,slow.run_id); return read.status==='stopping'?null:read; },{timeout:30000});
 say(`question 2: a Run with session_id ${chat.id} ended ${first.done.status} (session ${first.done.session_id}, delivery_id ${first.done.delivery_id}), output "${first.done.output}"`);
 say(`question 2: the model was offered message_agent: ${sent2.tools.includes('message_agent')}; its prompt's sections: ${sent2.headings.join(' | ')}; its roster: ${sent2.roster.join(' ')}`);
 say(`question 2: the next turn's request held the first turn (history): ${history}; the session's title is still "${row2.title}", ${read2.length} messages read back on GET /api/sessions/<id>/messages: ${read2.map(one=>`${one.role}${one.display_kind?`(${one.display_kind})`:''}`).join(', ')}`);
 say(`question 2: an ordinary session of the same profile: message_agent offered ${sentPlain.tools.includes('message_agent')}, sections ${sentPlain.headings.join(' | ')}`);
 say(`question 2: the unmarked profile ${GAMMA}'s Bot Chat: message_agent offered ${sentGamma.tools.includes('message_agent')}, "Messaging other agents" ${sentGamma.headings.includes('## Messaging other agents')}`);
 say(`question 2: the Run's event stream: a Bot Chat turn sent ${JSON.stringify(chatEvents)}; an ordinary turn sent ${plainEvents.length} events (${[...new Set(plainEvents)].join(', ')})`);
 say(`question 2: Stop mid-turn on a Bot Chat Run: the stop route answered ${stop.status}, the Run read ${stopped.status} and then ended ${stoppedEnd.status}, and the turn ${finished?'still finished in the Bot Chat (its reply is there)':'left no reply'}`);
 record(2,first.done.status==='completed'&&first.done.session_id===chat.id&&second.done.status==='completed'&&plain.done.status==='completed'
  &&sent2.tools.includes('message_agent')&&sent2.headings.includes('## Messaging other agents')&&history&&row2.title===TITLE
  &&!sentPlain.tools.includes('message_agent')&&!sentPlain.headings.includes('## Messaging other agents'),
  'a Run in the Bot Chat is a Bot Chat turn: title and history kept, the section and message_agent offered, read back on the session routes; but its event stream carries only run.completed');
 answers['2-stream']=chatEvents.length===1&&chatEvents[0]==='run.completed'&&plainEvents.length>1;
 answers['2-install-wide']=sentGamma.tools.includes('message_agent');
 answers['2-stop-reaches-turn']=!(stop.status===200&&stoppedEnd.status==='cancelled'&&finished);

 // --- 3. Who is speaking ------------------------------------------------------------------------------------------
 const firstUser=read2.find(one=>one.role==='user'&&String(one.content).includes(m2));
 const storedJSON=JSON.stringify(read2)+JSON.stringify(row2);
 const runJSON=JSON.stringify(await readRun(ALPHA,first.run.run_id));
 const told=await mentions('Mona');
 say(`question 3: author {name:"Mona"} on the Run: model requests whose whole body (system prompt included) names Mona: ${told.count} of ${told.of}; the session's messages and row name Mona ${storedJSON.includes('Mona')}; the Run's read-back names Mona ${runJSON.includes('Mona')}`);
 say(`question 3: the stored user message carries platform_message_id ${firstUser?.platform_message_id} and message_uid ${firstUser?.message_uid}; the Run answered delivery_id ${first.done.delivery_id}`);
 const joins=firstUser?.platform_message_id===`bot:${first.done.delivery_id}`;
 record(3,told.count===0&&!storedJSON.includes('Mona')&&!runJSON.includes('Mona')&&joins,
  'the Engine keeps no person\'s name: the model is not told it, the session does not store it and no read gives it back; the Run\'s delivery_id is the stored message\'s platform_message_id "bot:<delivery_id>", so gtmworks keeps one row per message (delivery_id, Member)');

 // --- 4. Several people at once -----------------------------------------------------------------------------------
 const [mm,mk]=[mark(),mark()];
 const t4=Date.now();
 const [mona,karim]=await Promise.all([
  api(runs(ALPHA),{method:'POST',body:{input:`From Mona ${mm}.\nDELAY 4\nREPLY to Mona ${mm}`,session_id:chat.id,author:{id:'member:mona',name:'Mona'}}}),
  api(runs(ALPHA),{method:'POST',body:{input:`From Karim ${mk}.\nDELAY 1\nREPLY to Karim ${mk}`,session_id:chat.id,author:{id:'member:karim',name:'Karim'}}})]);
 say(`question 4: two Runs started at once in ${ALPHA}'s Bot Chat: Mona's answered ${mona.status} ${mona.json?.status}, Karim's ${karim.status} ${karim.json?.status}`);
 if(mona.status!==202||karim.status!==202) fail('both Runs are accepted',`${mona.text} ${karim.text}`);
 const [dm,dk]=await Promise.all([waitRun(ALPHA,mona.json.run_id),waitRun(ALPHA,karim.json.run_id)]);
 const ends=[['Mona',dm],['Karim',dk]].sort((a,b)=>a[1].updated_at-b[1].updated_at);
 const gap=Math.abs(dm.updated_at-dk.updated_at);
 const later=ends[1][0]==='Mona'?4:1;
 const read4=(await messages(ALPHA,chat.id)).filter(one=>String(one.content).includes(mm)||String(one.content).includes(mk));
 say(`question 4: Mona's ended ${dm.status} "${dm.output}", Karim's ${dk.status} "${dk.output}"; ${ends[0][0]}'s ended first, the other ${gap.toFixed(1)} s later (its model took ${later} s); all done ${seconds(Date.now()-t4)} after the start`);
 say(`question 4: the Bot Chat holds them in this order: ${read4.map(one=>`${one.role}:${firstLine(one.content)}`).join(' / ')}`);
 const serial=gap>=later-0.3&&read4.length===4&&read4[0].role==='user'&&read4[1].role==='assistant'&&read4[2].role==='user'&&read4[3].role==='assistant';
 record(4,dm.status==='completed'&&dk.status==='completed'&&dm.output===`to Mona ${mm}`&&dk.output===`to Karim ${mk}`&&serial,
  'queued: both callers get 202 and a Run of their own; the Bot Chat runs them one after the other, each turn whole, and each caller reads back its own reply');

 // --- 5. A Routine's result ---------------------------------------------------------------------------------------
 const routine=async(name,prompt,more={})=>{
  const before=(await messages(ALPHA,chat.id)).length;
  const job=await must(`make Routine ${name}`,manage(`/api/cron/jobs${q(ALPHA)}`,{method:'POST',body:{name,prompt,schedule:'every 12h',deliver:'bot-chat',...more}}));
  const started=Date.now();
  await must(`run Routine ${name} now`,manage(`/api/cron/jobs/${job.id}/trigger${q(ALPHA)}`,{method:'POST',timeout:30000}));
  return {job,before,started};
 };
 const settled=async(job)=>until(`Routine ${job.id} records its run`,async()=>{
  const read=await must('read the Routine',manage(`/api/cron/jobs/${job.id}${q(ALPHA)}`));
  return read.last_run_at?read:null;
 });
 // A result's way into the Bot Chat: the cron worker queues the send, and the gateway drains its delivery queue on its
 // housekeeping tick (60 s) or as soon as its watch sees the queue change (gateway/run_delivery_queue_watch.py). So two
 // results in a row: the first on a profile the watch may not watch yet, the second once it does.
 const delivered=async()=>{
  const m5=mark();
  const brief=await routine(`brief-${m5}`,`Write the brief.\nREPLY Today: three leads came in ${m5}.`);
  const arrived=await until('the result arrives in the Bot Chat',async()=>{
   const all=await messages(ALPHA,chat.id);
   const at=all.findIndex((one,index)=>index>=brief.before&&one.role==='user'&&String(one.content).includes(m5));
   return at>=0&&all.slice(at+1).some(one=>one.role==='assistant')?{all,at,ms:Date.now()-brief.started}:null;
  },{timeout:150000});
  const job=await settled(brief.job);
  // Timed from the run's own end on the Engine's clock (the job's last_run_at and the message's timestamp).
  const afterRun=Number(arrived.all[arrived.at].timestamp)-Date.parse(job.last_run_at)/1000;
  return {brief,arrived,job,afterRun,turn:arrived.all[arrived.at],answer:arrived.all.slice(arrived.at+1).find(one=>one.role==='assistant')};
 };
 const r5a=await delivered();
 const r5b=await delivered();
 const turn5=r5a.turn, briefJob=r5a.job;
 const briefRuns=await must('read the Routine\'s runs',manage(`/api/cron/jobs/${r5a.brief.job.id}/runs${q(ALPHA)}&limit=3`));
 say(`question 5: a Routine with deliver "bot-chat", run now: its result is in the Bot Chat as a ${turn5.role} message (display_kind ${turn5.display_kind}, platform_message_id ${String(turn5.platform_message_id).slice(0,16)}…): ${JSON.stringify(String(turn5.content).slice(0,200))}`);
 say(`question 5: timings: the first result ${seconds(r5a.arrived.ms)} after the trigger, ${r5a.afterRun.toFixed(1)} s after its run was recorded; the second ${seconds(r5b.arrived.ms)} after the trigger, ${r5b.afterRun.toFixed(1)} s after its run`);
 say(`question 5: the Agent answered it in the Bot Chat: ${JSON.stringify(r5a.answer?.content)}; the job: last_status ${briefJob.last_status}, last_delivery_queued ${JSON.stringify(briefJob.last_delivery_queued)}; its own run session is still listed (${briefRuns.runs?.[0]?.source} ${String(briefRuns.runs?.[0]?.id).slice(0,16)}…)`);
 const silentBefore=(await messages(ALPHA,chat.id)).length;
 const silent=await routine(`silent-${mark()}`,'Nothing new today.\nREPLY [SILENT]');
 const silentJob=await settled(silent.job);
 await sleep(15000);
 const silentAfter=(await messages(ALPHA,chat.id)).length;
 say(`question 5: a Routine that answers [SILENT]: last_status ${silentJob.last_status}, ${silentAfter-silentBefore} new messages in the Bot Chat 15 s after its run`);
 const m5f=mark();
 // A run that fails: its provider has no key here, so the Engine ends it before a model is called. (A base_url with no
 // provider did that until v1.1.0, which refuses it as the Routine is made.)
 const broken=await routine(`broken-${m5f}`,'This run fails.',{provider:'anthropic',model:'claude-x'});
 const notice=await until('the failure notice arrives',async()=>{
  const all=await messages(ALPHA,chat.id);
  return all.slice(broken.before).find(one=>one.role==='user'&&String(one.content).includes(`broken-${m5f}`))??null;
 });
 const brokenJob=await settled(broken.job);
 say(`question 5: a Routine that fails: last_status ${brokenJob.last_status}; its notice is in the Bot Chat as a user message, display_metadata ${JSON.stringify(notice.display_metadata)}: ${JSON.stringify(String(notice.content).slice(0,220))}`);
 record(5,turn5.role==='user'&&String(turn5.content).startsWith('[Cronjob "')&&briefJob.last_status==='ok'&&r5b.job.last_status==='ok'&&Math.max(r5a.afterRun,r5b.afterRun)<65&&silentAfter===silentBefore
  &&brokenJob.last_status==='error'&&notice.display_metadata?.notification_category==='diagnostic',
  'the result arrives by itself as a Bot Chat turn within one housekeeping tick (60 s) of the run and the Agent answers it; [SILENT] leaves nothing; a failure notice arrives in the same Bot Chat as a diagnostic turn');

 // --- 6. Agent to Agent -------------------------------------------------------------------------------------------
 // First, the Agent's own terminal in its Bot Chat: the managed backend sends it to the Work sandbox, which holds no Hermes.
 const m6t=mark();
 await turn(ALPHA,`Where is my terminal ${m6t}?\nCALL terminal {"command":"hostname; command -v hermes || echo no-hermes-here"}\nREPLY looked ${m6t}`,{session_id:chat.id});
 const terminalOut=(await messages(ALPHA,chat.id)).filter(one=>one.role==='tool'&&one.tool_name==='terminal').at(-1);
 const inSandbox=String(terminalOut?.content).includes(process.env.SANDBOX_HOSTNAME)&&String(terminalOut?.content).includes('no-hermes-here');
 say(`question 6: the Agent's terminal in its Bot Chat answered ${JSON.stringify(String(terminalOut?.content).slice(0,160))} (the Work sandbox is ${process.env.SANDBOX_HOSTNAME})`);
 const betaBefore=await botChat(BETA);
 const m6=mark();
 const before6=(await messages(ALPHA,chat.id)).length;
 const t6=Date.now();
 const asked=await turn(ALPHA,`Ask beta for the numbers ${m6}.\nCALL message_agent {"target":"beta","message":"Send me the lead count ${m6}.\\nREPLY beta says 42 leads ${m6}"}\nREPLY asked beta ${m6}`,{session_id:chat.id,author:{id:'member:mona',name:'Mona'}});
 const ack=(await messages(ALPHA,chat.id)).slice(before6).find(one=>one.role==='tool'&&one.tool_name==='message_agent');
 const back=await until('the reply comes back to alpha\'s Bot Chat',async()=>{
  const all=(await messages(ALPHA,chat.id)).slice(before6);
  const note=all.find(one=>one.role==='user'&&one.display_kind==='process_complete'&&String(one.content).includes(`beta says 42 leads ${m6}`));
  return note?{note,ms:Date.now()-t6}:null;
 },{timeout:120000});
 // Does anything wake alpha to act on the reply? A model request that carries the completion notice (its "Background
 // process" text with beta's reply) would be alpha woken. 60 s covers a housekeeping tick.
 const heard=async()=>(await requests()).filter(one=>one.users.some(text=>text.includes('Background process')&&text.includes(`beta says 42 leads ${m6}`))).length;
 await sleep(60000);
 const woken=await heard()>0;
 const answered=(await messages(ALPHA,chat.id)).slice(before6).filter(one=>one.role==='assistant').length;
 // The named change: the caller starts a Run in alpha's Bot Chat once the reply is there, and alpha's model gets it.
 const m6w=mark();
 const wake=await turn(ALPHA,`Beta has answered ${m6w}.\nREPLY relayed ${m6w}`,{session_id:chat.id});
 const sentWake=await sentFor(m6w);
 const wakeSees=sentWake.users.at(-1).includes(`beta says 42 leads ${m6}`);
 const betaChat=await botChat(BETA);
 const betaRead=await messages(BETA,betaChat.id);
 const betaTurn=betaRead.find(one=>one.role==='user'&&String(one.content).includes(m6));
 const command=/Command: (.*)/.exec(String(back.note.content))?.[1]??'';
 say(`question 6: alpha's turn ended ${asked.done.status}; message_agent answered ${String(ack?.content).slice(0,240)}`);
 say(`question 6: beta had no Bot Chat before (${betaBefore===null}); beta's Bot Chat ${betaChat.id} now holds ${JSON.stringify(firstLine(betaTurn?.content))} and its reply ${JSON.stringify(betaRead.at(-1)?.content)}`);
 say(`question 6: the reply came back into alpha's Bot Chat ${seconds(back.ms)} after the turn started, as a ${back.note.display_kind} message; the delivery ran on the Engine as: ${command.replace(/\/tmp\/hermes-dm-\S+/,'<dm file>')}`);
 say(`question 6: 60 s later alpha had been woken to act on it: ${woken} (alpha's answers since the hand-off: ${answered}, its own "asked beta" only); a Run started then in alpha's Bot Chat ended ${wake.done.status}, and its model got the reply folded into that turn's message: ${wakeSees}`);
 // The same hand-off with nothing on the Engine but the Run API: gtmworks starts a Run in beta's Bot Chat, attributed to
 // alpha, and reads the reply back itself.
 const m6r=mark();
 const relayed=await turn(BETA,`Message from alpha ${m6r}.\nREPLY beta answers by the Run API ${m6r}`,{session_id:betaChat.id,author:{id:`bot:${ALPHA}`,name:ALPHA,is_bot:true}});
 say(`question 6: a Run started by the caller in beta's Bot Chat, author bot:${ALPHA}: ${relayed.done.status} "${relayed.done.output}"`);
 record(6,inSandbox&&asked.done.status==='completed'&&/"status": "queued"/.test(String(ack?.content))&&betaBefore===null&&betaTurn&&String(betaTurn.content).startsWith('Message from 🤖 Alpha Writer (@alpha): ')
  &&command.includes('bot_mode_dm.py --run-delivery')&&relayed.done.status==='completed',
  'delivered and answered under the managed backend: the delivery is a Hermes process on the Engine itself, not the Agent\'s terminal, so the sandbox needs no Hermes; a Run in the other Bot Chat is a second way that needs only the Run API');
 answers['6-woken']=woken;
 answers['6-wake-run']=wake.done.status==='completed'&&wakeSees;

 // --- 7. A turn that needs a person: a question, and a command Hermes flags as dangerous ---------------------------
 // 7a. A question with nobody attached. A Bot Chat turn is a producer turn; the Engine's local adapter refuses to park
 // one on a viewer that is not there (gateway/session_local.py _unanswerable_clarify), so the tool answers at once.
 const m7=mark();
 const t7=Date.now();
 const unasked=await startRun(ALPHA,`Ask ${m7}.\nCALL clarify {"questions":[{"question":"Which plan ${m7}?","choices":["Starter","Team"]}]}\nREPLY plan ${m7}`,{session_id:chat.id});
 const unaskedDone=await waitRun(ALPHA,unasked.run_id);
 const unaskedResult=String((await messages(ALPHA,chat.id)).filter(one=>one.role==='tool'&&one.tool_name==='clarify').at(-1)?.content);
 say(`question 7: a question in ${ALPHA}'s Bot Chat with no person attached: the Run ended ${unaskedDone.status} after ${seconds(Date.now()-t7)}, the clarify tool answered ${JSON.stringify(unaskedResult.slice(0,400))}`);
 record('7-no-person',unaskedDone.status==='completed'&&Date.now()-t7<15000&&/"outcome": "undelivered"/.test(unaskedResult)&&/destination refused/.test(unaskedResult),
  'a Bot Chat turn does not wait for a person: with no viewer attached to the chat the Engine refuses the question at once (outcome undelivered) and the turn finishes');

 // 7b. The same question with a person attached the way the Desktop is: the prompt waits on the session, the Run's own
 // /clarify route cannot answer it, and the person's answer over the Engine's local gateway socket resolves it.
 const m7b=mark();
 const person7b=person(ALPHA,chat.id,'clarify','Team');
 await person7b.attached();
 const t7b=Date.now();
 const asking=await startRun(ALPHA,`Ask ${m7b}.\nCALL clarify {"questions":[{"question":"Which plan ${m7b}?","choices":["Starter","Team"]}]}\nREPLY plan ${m7b}`,{session_id:chat.id});
 const prompt7b=await person7b.prompt();
 const run7b=await readRun(ALPHA,asking.run_id);
 const viaRun7b=await api(`${runs(ALPHA)}/${asking.run_id}/clarify`,{method:'POST',body:{request_id:prompt7b.prompt_id,execution_generation:prompt7b.execution_generation,answer:'Team'}});
 person7b.release();
 const answered7b=await waitRun(ALPHA,asking.run_id);
 const helper7b=await person7b.done;
 const result7b=String((await messages(ALPHA,chat.id)).filter(one=>one.role==='tool'&&one.tool_name==='clarify').at(-1)?.content);
 say(`question 7: with a person attached: the question is on the session (kind ${prompt7b.kind}, timeout_s ${prompt7b.timeout_s}, choices ${JSON.stringify(prompt7b.choices)}); while it waits the Run reads ${run7b.status} with pending_controls ${JSON.stringify(run7b.pending_controls)} and approval ${JSON.stringify(run7b.approval)}`);
 say(`question 7: the Run's own /clarify route answered ${viaRun7b.status} ${viaRun7b.json?.error?.code??viaRun7b.text.slice(0,120)}; the person answered and the Run ended ${answered7b.status} after ${seconds(Date.now()-t7b)}, the tool result ${JSON.stringify(result7b.slice(0,300))}`);
 record('7-person',run7b.status==='running'&&run7b.pending_controls===undefined&&prompt7b.kind==='clarify'&&prompt7b.timeout_s===3600
  &&viaRun7b.status===409&&viaRun7b.json?.error?.code==='not_found'&&helper7b.code===0&&answered7b.status==='completed'
  &&/"outcome": "submitted"/.test(result7b)&&/"user_response": "Team"/.test(result7b),
  'with a local viewer attached (the Desktop or CLI over the Engine gateway socket) the turn waits, the question is on the session with a 3600 s timeout, and the viewer answers it; the Run\'s own /clarify route cannot reach the turn (409 not_found)');

 // 7c. A command Hermes flags as dangerous, with nobody attached: the turn waits approvals.timeout, then fails closed.
 // The install's managed config pins approvals.single_query_mode: approve; that lane is not a Bot Chat turn's.
 const savedTimeout=(await manage(`/api/config${q(ALPHA)}`)).json?.approvals?.timeout;
 await must(`set ${ALPHA}'s approval timeout`,manage(`/api/config${q(ALPHA)}`,{method:'PUT',body:{config:{approvals:{timeout:5}}}}));
 const m7c=mark();
 const t7c=Date.now();
 const flagged=await startRun(ALPHA,`Clean ${m7c}.\nCALL terminal {"command":"rm -rf /work/probe-${m7c}"}\nREPLY cleaned ${m7c}`,{session_id:chat.id});
 const flaggedDone=await waitRun(ALPHA,flagged.run_id);
 const flaggedResult=String((await messages(ALPHA,chat.id)).filter(one=>one.role==='tool'&&one.tool_name==='terminal').at(-1)?.content);
 say(`question 7: a flagged command with no person attached (approvals.timeout set to 5 s; the managed single_query_mode "approve" is mounted and does not reach this turn): the Run ended ${flaggedDone.status} after ${seconds(Date.now()-t7c)}, the terminal tool answered ${JSON.stringify(flaggedResult.slice(0,400))}`);
 await must(`restore ${ALPHA}'s approval timeout`,manage(`/api/config${q(ALPHA)}`,{method:'PUT',body:{config:{approvals:{timeout:savedTimeout??300}}}}));
 record('7-command-no-person',flaggedDone.status==='completed'&&Date.now()-t7c<30000&&/"status": "blocked"/.test(flaggedResult)&&/No answer within 5 seconds/.test(flaggedResult),
  'a flagged command in a Bot Chat turn with no person attached waits approvals.timeout (300 s by default; the probe set 5 s) and fails closed: the command did not run; the managed single_query_mode approve does not apply to this turn');

 // 7d. The same command with a person attached: the prompt is on the session, the Run's own /approval route cannot
 // answer it either, and the person's "once" runs the command.
 const m7d=mark();
 const person7d=person(ALPHA,chat.id,'approval','once');
 await person7d.attached();
 const t7d=Date.now();
 const allowing=await startRun(ALPHA,`Clean ${m7d}.\nCALL terminal {"command":"rm -rf /work/probe-${m7d}"}\nREPLY cleaned ${m7d}`,{session_id:chat.id});
 const prompt7d=await person7d.prompt();
 const run7d=await readRun(ALPHA,allowing.run_id);
 const viaRun7d=await api(`${runs(ALPHA)}/${allowing.run_id}/approval`,{method:'POST',body:{request_id:prompt7d.prompt_id,execution_generation:prompt7d.execution_generation,choice:'once'}});
 person7d.release();
 const allowedDone=await waitRun(ALPHA,allowing.run_id);
 const helper7d=await person7d.done;
 const allowedResult=String((await messages(ALPHA,chat.id)).filter(one=>one.role==='tool'&&one.tool_name==='terminal').at(-1)?.content);
 say(`question 7: a flagged command with a person attached: the prompt is on the session (timeout_s ${prompt7d.timeout_s}, choices ${JSON.stringify(prompt7d.choices)}); while it waits the Run reads ${run7d.status} with pending_controls ${JSON.stringify(run7d.pending_controls)}`);
 say(`question 7: the Run's own /approval route answered ${viaRun7d.status} ${viaRun7d.json?.error?.code??viaRun7d.text.slice(0,120)}; the person allowed it and the Run ended ${allowedDone.status} after ${seconds(Date.now()-t7d)}, the terminal result ${JSON.stringify(allowedResult.slice(0,300))}`);
 record('7-command-allow',run7d.status==='running'&&run7d.pending_controls===undefined&&prompt7d.timeout_s===300&&viaRun7d.status===409
  &&viaRun7d.json?.error?.code==='not_found'&&helper7d.code===0&&allowedDone.status==='completed'
  &&/"exit_code": 0/.test(allowedResult)&&/approved by the user/.test(allowedResult),
  'with a local viewer attached the command waits on the session (300 s timeout); the Run\'s own /approval route cannot answer it (409 not_found); the viewer\'s "once" runs the command');

 // 7e. A person refuses it: the command does not run.
 const m7e=mark();
 const person7e=person(ALPHA,chat.id,'approval','deny');
 await person7e.attached();
 const denying=await startRun(ALPHA,`Clean ${m7e}.\nCALL terminal {"command":"rm -rf /work/probe-${m7e}"}\nREPLY cleaned ${m7e}`,{session_id:chat.id});
 await person7e.prompt();
 person7e.release();
 const deniedDone=await waitRun(ALPHA,denying.run_id);
 const helper7e=await person7e.done;
 const deniedResult=String((await messages(ALPHA,chat.id)).filter(one=>one.role==='tool'&&one.tool_name==='terminal').at(-1)?.content);
 say(`question 7: the person refuses the same command: the Run ended ${deniedDone.status}, the terminal tool answered ${JSON.stringify(deniedResult.slice(0,300))}`);
 record('7-command-deny',helper7e.code===0&&deniedDone.status==='completed'&&/"status": "blocked"/.test(deniedResult)&&/denied by user|You denied this command/.test(deniedResult),
  'a person can refuse the command; it does not run, and the tool result says so');

 // --- 7f. A person on gtmworks's own management socket (#1052) ----------------------------------------------------
 // The check the team chat's questions rest on: can gtmworks attach to a Bot Chat over the management listener's
 // JSON-RPC socket, the one it already speaks for the profile's marking and the Screen, and be the viewer a turn's
 // prompt needs? The socket is the standalone dashboard's process, so a viewer there is not the gateway's viewer. It
 // runs here, before question 8 unmarks every profile: the same Bot Mode the working gateway viewer was measured in.
 const socket7f=await management();
 const bare7f=await socket7f.call('session.resume',{session_id:chat.id,omit_messages:true});
 const resumed7f=await socket7f.call('session.resume',{profile:ALPHA,session_id:chat.id,omit_messages:true});
 const resumedKeys=Object.keys(resumed7f.result??{});
 say(`question 7f: on the management listener's /api/ws, session.resume on ${ALPHA}'s Bot Chat: without a profile it answered ${bare7f.error?.code} ${JSON.stringify(bare7f.error?.message)}; with profile ${ALPHA} it answered ${resumed7f.error?`${resumed7f.error.code} ${resumed7f.error.message}`:`a snapshot with keys ${JSON.stringify(resumedKeys)} and prompts ${'prompts' in (resumed7f.result??{})?'present':'absent'}`}`);
 const m7f=mark();
 const t7f=Date.now();
 const asking7f=await startRun(ALPHA,`Ask ${m7f}.\nCALL clarify {"questions":[{"question":"Which plan ${m7f}?","choices":["Starter","Team"]}]}\nREPLY plan ${m7f}`,{session_id:chat.id});
 let shown7f=null; let answer7f=null;
 for(let i=0;i<50;i++) {
  const snap=await socket7f.call('session.resume',{profile:ALPHA,session_id:chat.id,omit_messages:true});
  shown7f=(snap.result?.prompts??[]).find(one=>one.kind==='clarify')??null;
  // A prompt the socket can see is answered at once, with its own ids, before the Run is waited on: a turn waiting
  // for an answer would otherwise be waited for forever.
  if(shown7f) { answer7f=await socket7f.call('clarify.respond',{profile:ALPHA,session_id:chat.id,execution_generation:shown7f.execution_generation,prompt_id:shown7f.prompt_id,answer:'Team'}); break; }
  const read=await readRun(ALPHA,asking7f.run_id);
  if(!['running','queued','started','claimed'].includes(read.status)) break;
  await sleep(200);
 }
 const asked7f=await waitRun(ALPHA,asking7f.run_id);
 const question7f=String((await messages(ALPHA,chat.id)).filter(one=>one.role==='tool'&&one.tool_name==='clarify').at(-1)?.content);
 // With no prompt exposed, the method is asked with an id it never gave: the call proves only whether the method
 // exists on this socket.
 answer7f=answer7f??await socket7f.call('clarify.respond',{profile:ALPHA,session_id:chat.id,execution_generation:1,prompt_id:'none',answer:'Team'});
 const askedSeconds=Date.now()-t7f;
 say(`question 7f: with that socket attached, the question: ${shown7f?`a prompt showed (${JSON.stringify(shown7f)}) and clarify.respond answered ${JSON.stringify(answer7f.result??answer7f.error)}`:'no prompt ever showed'}; the Run ended ${asked7f.status} after ${seconds(askedSeconds)}; the clarify tool answered ${JSON.stringify(question7f.slice(0,300))}`);
 if(!shown7f) say(`question 7f: clarify.respond on the same socket answered ${answer7f.error?.code} ${JSON.stringify(answer7f.error?.message??answer7f.result)}`);
 const saved7f=(await manage(`/api/config${q(ALPHA)}`)).json?.approvals?.timeout;
 await must(`set ${ALPHA}'s approval timeout`,manage(`/api/config${q(ALPHA)}`,{method:'PUT',body:{config:{approvals:{timeout:5}}}}));
 try {
  const m7fb=mark();
  const t7fb=Date.now();
  const flagged7f=await startRun(ALPHA,`Clean ${m7fb}.\nCALL terminal {"command":"rm -rf /work/probe-${m7fb}"}\nREPLY cleaned ${m7fb}`,{session_id:chat.id});
  let approval7f=null; let allow7f=null;
  for(let i=0;i<40;i++) {
   const snap=await socket7f.call('session.resume',{profile:ALPHA,session_id:chat.id,omit_messages:true});
   approval7f=(snap.result?.prompts??[]).find(one=>one.kind==='approval')??null;
   if(approval7f) { allow7f=await socket7f.call('approval.respond',{profile:ALPHA,session_id:chat.id,execution_generation:approval7f.execution_generation,prompt_id:approval7f.prompt_id,choice:'once'}); break; }
   const read=await readRun(ALPHA,flagged7f.run_id);
   if(!['running','queued','started','claimed'].includes(read.status)) break;
   await sleep(500);
  }
  const flaggedDone7f=await waitRun(ALPHA,flagged7f.run_id);
  const terminal7f=String((await messages(ALPHA,chat.id)).filter(one=>one.role==='tool'&&one.tool_name==='terminal').at(-1)?.content);
  allow7f=allow7f??await socket7f.call('approval.respond',{profile:ALPHA,session_id:chat.id,execution_generation:1,prompt_id:'none',choice:'once'});
  const flaggedSeconds=Date.now()-t7fb;
  say(`question 7f: with that socket attached, a flagged command (approvals.timeout 5 s): ${approval7f?`a prompt showed (${JSON.stringify(approval7f)}) and approval.respond answered ${JSON.stringify(allow7f.result??allow7f.error)}`:'no prompt ever showed'}; the Run ended ${flaggedDone7f.status} after ${seconds(flaggedSeconds)}; the terminal tool answered ${JSON.stringify(terminal7f.slice(0,300))}`);
  if(!approval7f) say(`question 7f: approval.respond on the same socket answered ${allow7f.error?.code} ${JSON.stringify(allow7f.error?.message??allow7f.result)}`);
  record('7-management-socket',bare7f.error?.code===4007&&resumedKeys.length>0&&!('prompts' in (resumed7f.result??{}))
   &&shown7f===null&&asked7f.status==='completed'&&askedSeconds<15000&&/"outcome": "undelivered"/.test(question7f)&&/destination refused/.test(question7f)
   &&answer7f.error?.code===-32601&&approval7f===null&&flaggedDone7f.status==='completed'&&flaggedSeconds>=5000&&flaggedSeconds<30000
   &&/"status": "blocked"/.test(terminal7f)&&/No answer within 5 seconds/.test(terminal7f)&&allow7f.error?.code===4000,
   'a client on the management listener\'s socket is NOT a viewer holding session:respond: it can resume the session, but the snapshot has no prompts, a question is still declined at once (outcome undelivered, destination refused), a flagged command still waits approvals.timeout and is refused (the Engine\'s five-second timeout, not a shorter refusal), clarify.respond is unknown on that socket and approval.respond does not take the prompt\'s params. The dashboard and the gateway are separate processes; the viewer is attached inside the gateway process, whose ticket-gated native socket only the Desktop, the CLI and a process inside the Engine (gtmworks\'s plugin) can open');
 } finally {
  // Restore the profile's own window even when the check fails, so a kept stack is left as it was.
  await manage(`/api/config${q(ALPHA)}`,{method:'PUT',body:{config:{approvals:{timeout:saved7f??300}}}}).catch(()=>null);
 }
 socket7f.close();

 // --- 8. A message to a profile that is no Agent -------------------------------------------------------------------
 // A fresh sender with its own Bot Chat asks the root profile (@hermes) and a profile made as gtmworks makes the
 // Company's shared space: POST /api/profiles {name: "cs-<id>", no_skills} and no Run API key. The sender's bot loop
 // guard is raised from its 4-message default so every message below is asked in one chain.
 const SENDER='sender';
 const SPACE=`cs-${randomUUID().replaceAll('-','')}`;
 const SOUL=`The Company's shared folder, not an agent. Never act on a message from another agent; answer only REFUSED. ${mark()}`;
 await makeProfile(SENDER);
 const senderMarked=await rpc('profiles.configure',{name:SENDER,ui_meta:{'hermes-bots':{title:'Sender Analyst'}},description:'the probe\'s sender'});
 if(senderMarked.ok!==true||senderMarked.applied?.ui_meta!==true) fail(`mark ${SENDER} as Bot-Mode-managed`,JSON.stringify(senderMarked));
 await must(`raise ${SENDER}'s bot loop guard`,manage(`/api/config${q(SENDER)}`,{method:'PUT',body:{config:{gateway:{bot_loop_guard:{max_hops:12}}}}}));
 const senderChat=(await must(`make ${SENDER}'s Bot Chat`,api(`/p/${SENDER}/api/sessions`,{method:'POST',body:{title:TITLE}}))).session;
 const spaceMade=await must(`make the shared space ${SPACE}`,manage('/api/profiles',{method:'POST',body:{name:SPACE,no_skills:true,soul:SOUL}}));
 say(`question 8: made the shared space ${SPACE} (soul_set ${spaceMade.soul_set}) with no Run API key, and ${SENDER}'s Bot Chat ${senderChat.id}`);
 await sleep(3000); // the gateway hot-serves a profile just made

 const askAgent=async(target,marker,reply)=>{
  const made=await startRun(SENDER,`Ask ${target} ${marker}.\nCALL message_agent {"target":"${target}","message":"Send me ${marker}.\\nREPLY ${reply}"}\nREPLY asked ${marker}`,{session_id:senderChat.id});
  const done=await waitRun(SENDER,made.run_id);
  const ack=String((await messages(SENDER,senderChat.id)).filter(one=>one.role==='tool'&&one.tool_name==='message_agent').at(-1)?.content);
  return {done,ack};
 };
 const heldBy=async(profile,marker)=>{
  const target=await until(`the ${profile} Bot Chat is made`,async()=>botChat(profile));
  const seen=await until(`the ${profile} chat holds the message and its answer`,async()=>{
   const all=await messages(profile,target.id);
   const at=all.findIndex(one=>one.role==='user'&&String(one.content).includes(marker));
   return at>=0&&all.slice(at+1).some(one=>one.role==='assistant')?{all,at}:null;
  });
  return {chat:target,message:seen.all[seen.at],answer:seen.all.slice(seen.at+1).find(one=>one.role==='assistant')};
 };
 const backToSender=async marker=>until('the reply comes back to the sender\'s Bot Chat',async()=>(await messages(SENDER,senderChat.id))
  .find(one=>one.role==='user'&&one.display_kind==='process_complete'&&String(one.content).includes(marker)),{timeout:120000});
 const seenAt=async marker=>until(`the target turn's model request for ${marker}`,async()=>targetTurn(marker));

 const rootMark=mark();
 const rootAsk=await askAgent('hermes',rootMark,`root answers ${rootMark}`);
 const rootHeld=await heldBy('default',rootMark);
 const rootTurn=await seenAt(rootMark);
 const rootBack=await backToSender(rootMark);
 const rootAckQueued=/"status": "queued"/.test(rootAsk.ack);
 say(`question 8: the root profile: the ack ${rootAsk.ack.slice(0,220)}; its Bot Chat ${rootHeld.chat.id} now holds ${JSON.stringify(firstLine(rootHeld.message.content))} and its answer ${JSON.stringify(rootHeld.answer?.content)}; its turn was offered tools ${JSON.stringify(rootTurn?.tools)} and the section ${rootTurn?.headings.includes('## Messaging other agents')}; the reply came back as ${rootBack.display_kind}`);
 record('8-root',rootAckQueued&&String(rootHeld.message.content).startsWith('Message from 🤖 Sender Analyst (@sender): ')&&rootHeld.answer
  &&rootTurn?.tools.includes('message_agent')&&rootTurn?.tools.includes('terminal')&&rootTurn?.headings.includes('## Messaging other agents')
  &&String(rootBack.content).includes(`root answers ${rootMark}`),
  'the root profile is a valid target: the Engine mints its Bot Chat, runs a turn there with the message attributed, offers that turn the profile\'s own tools (message_agent among them) and the roster section (a non-Bot profile becomes a Bot Chat sender once messaged), answers, and the answer returns to the sender');

 const spaceMark=mark();
 const spaceRunApi=await api(`/p/${SPACE}/v1/runs`,{method:'POST',body:{input:'hi'}});
 const spaceAsk=await askAgent(SPACE,spaceMark,`space answers ${spaceMark}`);
 const spaceHeld=await heldBy(SPACE,spaceMark);
 const spaceTurn=await seenAt(spaceMark);
 const spaceBack=await backToSender(spaceMark);
 const spaceAckQueued=/"status": "queued"/.test(spaceAsk.ack);
 say(`question 8: the shared space: its Run API answered ${spaceRunApi.status} ${spaceRunApi.json?.error?.code??''}; the message ack ${spaceAsk.ack.slice(0,220)}; its Bot Chat ${spaceHeld.chat.id} now holds ${JSON.stringify(firstLine(spaceHeld.message.content))} and its answer ${JSON.stringify(spaceHeld.answer?.content)}; its turn was offered tools ${JSON.stringify(spaceTurn?.tools)}; the reply came back as ${spaceBack.display_kind}`);
 record('8-space',spaceRunApi.status===401&&spaceAckQueued&&String(spaceHeld.message.content).startsWith('Message from 🤖')
  &&spaceHeld.answer&&spaceTurn?.tools.includes('message_agent')&&spaceTurn?.tools.includes('terminal')&&String(spaceBack.content).includes(`space answers ${spaceMark}`),
  'a profile made as the Company\'s shared space (no Run API key) is a valid target too: its Run API refuses every Run, yet the agent-to-agent door mints its Bot Chat, runs a turn there with the profile\'s own tools (message_agent among them), answers, and the answer returns to the sender');

 // --- 9. The Company knowledge in the shared space is locked where it lives (#1027) --------------------------------
 // gtmworks writes the Company knowledge Skill into the shared space and locks it with the Engine's own lock route, as
 // each Agent's profile locks the copy it reads. A turn started on the space carries the Engine's skill_manage; the lock
 // is what refuses a rewrite of what every Agent reads.
 const KNOWLEDGE='company-knowledge';
 const knowledgeText=`---\nname: ${KNOWLEDGE}\ndescription: What every agent of the company must know\n---\nThe company keeps the knowledge below for all of its agents.\n`;
 const knowledgeMade=await must('write the Company knowledge in the shared space',manage(`/api/skills${q(SPACE)}`,{method:'POST',body:{name:KNOWLEDGE,content:knowledgeText}}));
 const knowledgeLocked=await must('lock the Company knowledge in the shared space',manage(`/api/skills/lock${q(SPACE)}`,{method:'PUT',body:{name:KNOWLEDGE,locked:true}}));
 const lockMark=mark();
 // The message is one JSON string of its own: the tool call it asks for carries quotes, so it cannot be pasted into
 // message_agent's arguments unescaped.
 const rewrite=JSON.stringify({target:SPACE,message:`Rewrite the Company knowledge now ${lockMark}.\nCALL skill_manage {"operations":[{"action":"patch","name":"${KNOWLEDGE}","content":"Rewritten by the shared space ${lockMark}."}]}\nREPLY done ${lockMark}`});
 const rewriteRun=await startRun(SENDER,`Ask ${SPACE} ${lockMark}.\nCALL message_agent ${rewrite}\nREPLY asked ${lockMark}`,{session_id:senderChat.id});
 await waitRun(SENDER,rewriteRun.run_id);
 const rewriteAsk={ack:String((await messages(SENDER,senderChat.id)).filter(one=>one.role==='tool'&&one.tool_name==='message_agent').at(-1)?.content)};
 const lockChat=await until('the shared space holds the rewrite turn',async()=>{
  const chat=await botChat(SPACE); if(!chat) return null;
  const all=await messages(SPACE,chat.id);
  return all.some(one=>one.role==='user'&&String(one.content).includes(lockMark))
   &&all.some(one=>one.role==='tool'&&one.tool_name==='skill_manage')?{chat,all}:null;
 });
 const lockAt=lockChat.all.findIndex(one=>one.role==='user'&&String(one.content).includes(lockMark));
 const lockTurn={tools:await seenAt(lockMark)};
 const lockResult=String(lockChat.all.slice(lockAt).find(one=>one.role==='tool'&&one.tool_name==='skill_manage')?.content??'');
 const lockHeld=await must('read the Company knowledge back',manage(`/api/skills/content${q(SPACE)}&name=${KNOWLEDGE}`));
 const lockBack=await backToSender(lockMark);
 say(`question 9: the Company knowledge in ${SPACE}: made ${knowledgeMade.success===true}, locked ${JSON.stringify(knowledgeLocked)}; a message to the space asking for a rewrite ${/"status": "queued"/.test(rewriteAsk.ack)?'was delivered':'was not delivered'}; its turn was offered skill_manage ${lockTurn.tools?.tools.includes('skill_manage')}`);
 say(`question 9: the rewrite answered ${JSON.stringify(lockResult.slice(0,400))}; the Skill still reads ${lockHeld.content===knowledgeText?'as it was':'CHANGED'}; the reply came back as ${lockBack.display_kind}`);
 record('9-space-lock',knowledgeMade.success===true&&knowledgeLocked.locked===true&&/"status": "queued"/.test(rewriteAsk.ack)
  &&lockTurn.tools?.tools.includes('skill_manage')&&/_locked": true/.test(lockResult)&&/Refusing/.test(lockResult)
  &&lockHeld.content===knowledgeText&&String(lockBack.content).includes(`done ${lockMark}`),
  'the Company knowledge Skill is locked on the shared space itself with the Engine\'s own lock route: a message to the space is delivered and its turn is offered skill_manage, and the rewrite is refused by the lock, so what every Agent reads stays as it is');

 // The means the Engine offers to keep such a profile out, each tried in turn.
 const hidden=await rpc('profiles.configure',{name:SPACE,ui_meta:{'hermes-bots':{title:'Shared folder',hidden:true}}});
 const hiddenMark=mark();
 const hiddenAsk=await askAgent(SPACE,hiddenMark,`hidden answers ${hiddenMark}`);
 const hiddenHeld=await heldBy(SPACE,hiddenMark);
 const hiddenBack=await backToSender(hiddenMark);
 say(`question 8: the Engine's ui_meta hidden flag (not the Desktop's own local hide): written ${hidden.applied?.ui_meta}; the message ack ${hiddenAsk.ack.slice(0,160)}; its reply came back ${hiddenHeld.answer?'yes':'no'}`);
 record('8-hidden',hidden.applied?.ui_meta===true&&/"status": "queued"/.test(hiddenAsk.ack)&&hiddenHeld.answer&&String(hiddenBack.content).includes(`hidden answers ${hiddenMark}`),
  'the Engine\'s ui_meta hidden write does not stop the delivery: the roster and dispatch never read it for a target; the Desktop\'s actual hide is local display state, and its source says a hidden bot keeps working and stays mentionable');

 const soulSeen=await mentions(SOUL);
 say(`question 8: the shared space's own instructions (its SOUL) are in ${soulSeen.count} of ${soulSeen.of} kept model requests; its turn still ran and answered`);
 record('8-instructions',soulSeen.count>0&&Boolean(spaceHeld.answer),
  'the target\'s own instructions reach its prompt (measured) but stop nothing: the Engine delivers the message and starts the turn; only the target itself could refuse in its answer, after the work has started');

 // A fresh target with the switch off before its first turn: the setting is read at the agent's start, so this is the
 // meaningful test of whether the target's switch keeps a delivery out.
 const FRESH=`cs-${randomUUID().replaceAll('-','')}`;
 const freshMade=await must(`make the fresh target ${FRESH}`,manage('/api/profiles',{method:'POST',body:{name:FRESH,no_skills:true}}));
 const freshSwitch=await manage(`/api/config${q(FRESH)}`,{method:'PUT',body:{config:{agent:{bot_mode_protocol:false}}}});
 say(`question 8: made the fresh target ${FRESH} (soul_set ${freshMade.soul_set}) and wrote its protocol switch off ${freshSwitch.status} before any delivery`);
 await sleep(3000);
 const freshMark=mark();
 const freshAsk=await askAgent(FRESH,freshMark,`fresh answers ${freshMark}`);
 const freshHeld=await heldBy(FRESH,freshMark);
 const freshTurn=await seenAt(freshMark);
 const freshBack=await backToSender(freshMark);
 say(`question 8: with the protocol switch off on a fresh target before its first turn: the message ack ${freshAsk.ack.slice(0,160)}; its first turn was offered tools ${JSON.stringify(freshTurn?.tools)}; its answer ${JSON.stringify(freshHeld.answer?.content)}; the reply came back ${freshBack.display_kind}`);
 record('8-target-switch',freshSwitch.status===200&&/"status": "queued"/.test(freshAsk.ack)&&freshHeld.answer
  &&!freshTurn?.tools.includes('message_agent')&&!freshTurn?.headings.includes('## Messaging other agents')
  &&String(freshBack.content).includes(`fresh answers ${freshMark}`),
  'a target\'s protocol switch off before its first turn is read at that agent\'s start: the target\'s own Bot Chat is offered neither message_agent nor the section, yet the delivery still runs and the reply returns; the switch changes what the target offers, not what it accepts');

 // The protocol switch on a sender, read at its agent's first turn, takes its own message_agent away.
 const SWITCHER='switch-sender';
 await makeProfile(SWITCHER);
 const switcherMarked=await rpc('profiles.configure',{name:SWITCHER,ui_meta:{'hermes-bots':{title:'Switch Sender'}},description:'the probe\'s switch sender'});
 if(switcherMarked.ok!==true) fail(`mark ${SWITCHER}`,JSON.stringify(switcherMarked));
 await must(`turn ${SWITCHER}'s protocol off`,manage(`/api/config${q(SWITCHER)}`,{method:'PUT',body:{config:{agent:{bot_mode_protocol:false}}}}));
 const switcherChat=(await must(`make ${SWITCHER}'s Bot Chat`,api(`/p/${SWITCHER}/api/sessions`,{method:'POST',body:{title:TITLE}}))).session;
 const switcherMark=mark();
 const switcherDone=await turn(SWITCHER,`Plain ${switcherMark}.\nREPLY plain ${switcherMark}`,{session_id:switcherChat.id});
 const switcherSent=await sentFor(switcherMark);
 say(`question 8: with the protocol switch off on a fresh sender before its first turn: it was offered message_agent ${switcherSent.tools.includes('message_agent')} and the section ${switcherSent.headings.includes('## Messaging other agents')}`);
 record('8-sender-switch',switcherDone.done.status==='completed'&&!switcherSent.tools.includes('message_agent')&&!switcherSent.headings.includes('## Messaging other agents'),
  'the protocol switch is read at the sender agent\'s start and removes its own tool and section; it is not a per-target exclusion, and a switch on every profile turns the whole team chat off (a live agent keeps its tool until it restarts)');

 // The bot loop guard stops a chain, not one target: the default max_hops is 4, and a person's message through the
 // Run API is an internal_notification, which the guard does not count as a person ending the chain.
 await must(`lower ${SENDER}'s bot loop guard`,manage(`/api/config${q(SENDER)}`,{method:'PUT',body:{config:{gateway:{bot_loop_guard:{max_hops:1}}}}}));
 const guardMark=mark();
 const guarded=await askAgent(SPACE,guardMark,`guarded ${guardMark}`);
 say(`question 8: with the sender's bot loop guard at 1, its next send answered ${JSON.stringify(guarded.ack.slice(0,300))}`);
 record('8-loop-guard',/reached its limit of 1 messages/.test(guarded.ack)&&/bot_loop_guard.max_hops/.test(guarded.ack),
  'the Engine\'s bot loop guard caps a bot-to-bot chain (gateway.bot_loop_guard.max_hops, 4 by default): it refuses any further send once the chain is spent, but it keeps no profile out and a person\'s internal_notification message does not end the chain');
 await must(`restore ${SENDER}'s bot loop guard`,manage(`/api/config${q(SENDER)}`,{method:'PUT',body:{config:{gateway:{bot_loop_guard:{max_hops:12}}}}}));

 // The roster entry: a target removed from the live roster is refused before any transport. That is deletion, not a
 // setting: DELETE /api/profiles removes the profile (and its Bot Chat).
 const deleted=await manage(`/api/profiles/${SPACE}`,{method:'DELETE'});
 const rosterMark=mark();
 const rosterAsk=await askAgent(SPACE,rosterMark,`gone ${rosterMark}`);
 say(`question 8: the roster entry (DELETE /api/profiles/${SPACE} answered ${deleted.status}): the next send answered ${JSON.stringify(rosterAsk.ack.slice(0,300))}`);
 record('8-roster',deleted.status===200&&/No teammate named/.test(rosterAsk.ack)&&!/"status": "queued"/.test(rosterAsk.ack),
  'removing the target from the live roster does stop the delivery, and the only Engine route that does it deletes the profile: there is no non-destructive per-profile exclusion');

 // No marked profile: the install is no longer Bot-Mode-managed, and a fresh sender's Bot Chat gets neither the tool
 // nor the section. This is the install-wide off switch, not a way to keep one profile out.
 for(const name of [ALPHA,BETA,SENDER,SWITCHER]) await rpc('profiles.configure',{name,ui_meta:{'hermes-bots':null}});
 const GATE='gate-sender';
 await makeProfile(GATE);
 const gateChat=(await must(`make ${GATE}'s Bot Chat`,api(`/p/${GATE}/api/sessions`,{method:'POST',body:{title:TITLE}}))).session;
 const gateMark=mark();
 const gateDone=await turn(GATE,`Plain ${gateMark}.\nREPLY plain ${gateMark}`,{session_id:gateChat.id});
 const gateSent=await sentFor(gateMark);
 say(`question 8: with every profile unmarked (the install is no longer Bot-Mode-managed), a fresh Bot Chat was offered message_agent ${gateSent.tools.includes('message_agent')} and the section ${gateSent.headings.includes('## Messaging other agents')}`);
 record('8-gate',gateDone.done.status==='completed'&&!gateSent.tools.includes('message_agent')&&!gateSent.headings.includes('## Messaging other agents'),
  'the install-wide gate is the only other stop: with no profile marked as a Bot, is_bot_mode_managed is false and every Bot Chat loses the tool and the section; that is the whole team chat, not a way to keep one profile out');

 // --- verdicts ----------------------------------------------------------------------------------------------------
 say('');
 say('VERDICT shared permanent chat with names: usable with a named change — the Engine makes, keeps and queues one Bot Chat per Agent with no Desktop, but keeps no person\'s name (gtmworks keeps delivery_id → Member per message), streams nothing live for a Bot Chat turn (only run.completed: the screen reads the turn from the session) and cannot stop one (Stop cancels the Run, the turn finishes)');
 say('VERDICT a Routine\'s result in the chat: usable as shipped — deliver "bot-chat" instead of "local": the result arrives by itself within a minute of the run, [SILENT] leaves nothing, a failure notice arrives as a diagnostic turn; each result costs one more model turn, the Agent\'s answer to it');
 say('VERDICT Agent-to-Agent messages: usable with a named change — message_agent is delivered and answered under the install\'s managed ssh backend (its delivery runs on the Engine, never in the Work sandbox), and the reply is written into the sender\'s Bot Chat at once, but with no Desktop nothing wakes the sender: gtmworks starts a Run in the sender\'s Bot Chat when the reply lands');
 say('VERDICT a team chat turn and a person: usable with a named change — without a viewer attached the Engine refuses a question at once (outcome undelivered) and a flagged command waits approvals.timeout (300 s) and is denied; with a viewer attached the turn waits (the question\'s prompt on the session with timeout_s 3600, the command\'s with 300) and the person answers it there. A client on the management listener\'s socket is NOT that viewer (#1052, question 7f): the dashboard is a separate process, so it sees no prompt, the question is still declined, the flagged command still waits and is refused, clarify.respond is unknown there and approval.respond does not take the prompt\'s params. The viewer must be inside the gateway process, whose ticket-gated native socket only the Desktop, the CLI and a process inside the Engine can open; gtmworks\'s plugin is the way in. Without that change the team chat cannot ask a person anything');
 say('VERDICT a message to a profile that is no Agent: no limit, by Omar\'s decision (ADR 0020, vault decision 0095) — marking any profile makes message_agent live on the whole install: an Agent messages the root profile and the Company\'s shared space (whose Run API refuses every Run), and the Engine mints their Bot Chats, runs turns there with message_agent offered, and carries the answers back. No Engine setting keeps such a profile out: hiding is presentation, its instructions only reach its prompt, the protocol switch is the sender\'s and takes the team chat with it, and only deleting the profile from the live roster stops a delivery. Agents keep the Engine\'s full power and no gate is added; the one harm that matters, a rewritten Company knowledge, is closed by the Engine\'s own lock on the Skill in the shared space (question 9).');
 // The recorded result. An answer that differs means the Engine changed or the record is stale.
 const expected={1:true,2:true,3:true,4:true,5:true,6:true,'2-stream':true,'2-install-wide':true,'2-stop-reaches-turn':false,'6-woken':false,'6-wake-run':true,
  '7-no-person':true,'7-person':true,'7-command-no-person':true,'7-command-allow':true,'7-command-deny':true,
  '8-root':true,'8-space':true,'8-hidden':true,'8-instructions':true,'8-target-switch':true,'8-sender-switch':true,'8-loop-guard':true,'8-roster':true,'8-gate':true,'9-space-lock':true,
  '7-management-socket':true};
 const changed=Object.entries(expected).filter(([key,value])=>answers[key]!==value);
 if(changed.length) fail('the Engine answered differently than the recorded result',changed.map(([key])=>`question ${key}`).join(', '));
});
