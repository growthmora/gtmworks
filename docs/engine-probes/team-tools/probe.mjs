// The team-tools probes of #1129 (spec #1124): four questions asked of a throwaway Engine of the pinned image before
// anything of the spec is built on a reading. Each answer below was measured; the probe prints it again and exits
// non-zero when the Engine answers otherwise (an `ANSWER CHANGED` line names the step). Run it through run.sh beside it.
//
//   connections  Hermes's own `connections` tool, turned on as the spec would turn it on (docs/engine-probes/connections-tool.md)
//   copy         an App copied inside the Engine into a second profile, and a renewal by the first (copied-app.md)
//   approval     a tool of a plugin raising the Engine's own approval request in a Run (plugin-approval.md)
//   delete       a profile deleted from inside the main Agent's open Run (profile-delete.md)
//
// It reaches the Engine over HTTP as gtmworks does, and calls gtmworks's own driver (lib/engine/) where the question is
// what gtmworks sees. The person's side of a sign-in is this script: it opens the vendor's sign-in page and follows its
// redirect, as a browser on another machine would.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,api,runs,makeProfile,startRun,readRun as rawRun,waitRun,sleep,docker,restartEngine} from '../engine-stack/engine.mjs';

const {prepareServer,startAppSignIn,finishAppSignIn,testServer,testApp,readApps}=await import('../../../lib/engine/apps.mjs');
const {readRun}=await import('../../../lib/engine/runs.mjs');
const {listProfiles,readAgent,removeAgent}=await import('../../../lib/engine/agents.mjs');
const {readRoutines}=await import('../../../lib/engine/routines.mjs');
const {readSessionList}=await import('../../../lib/engine/sessions.mjs');
const {makeCard,readBoard,readTask,dispatchNow}=await import('../../../lib/engine/board.mjs');

const VENDOR=process.env.VENDOR_ADDRESS;
if(!VENDOR) { console.error('run this through run.sh: no VENDOR_ADDRESS'); process.exit(2); }
const LEAD=`co-${'1'.repeat(32)}`;          // the main Agent's profile
const SECOND=`ag-${'b'.repeat(32)}`;        // a made Agent an App is copied into
const THIRD=`ag-${'c'.repeat(32)}`;         // an Agent given Apps before its first Run, as a newly made one is
const FOURTH=`ag-${'9'.repeat(32)}`;        // an Agent made and given Apps in one call, as the make tool would
const DOOMED=`ag-${'d'.repeat(32)}`;        // the Agent the main Agent removes
const SETTINGS=`ag-${'e'.repeat(32)}`;      // an Agent removed as Settings removes one, beside it
// What gtmworks writes as an App's way back (lib/engine/apps.mjs prepareServer, `redirectUri`): the install's own
// callback route. It is a stand-in address here; the probe carries the person's answer to it by hand.
const back=key=>`https://gtmworks.example/api/apps/callback/${key}`;
const conn=profile=>({address:engine.run,managementAddress:engine.manage,profile,key:engine.key});
const say=line=>console.log(line);
const changed=[];
// The answers measured on 2026-12-01 and written in the four records; a step that answers otherwise stops the probe.
const RECORDED={
 'C1 offered in a Run':'yes, listed directly',
 'C2 offered in a Team chat turn':'yes, listed directly',
 'C3 status with no hosted account':'refused',
 'C4 authorize an App already in the profile':'initiated, link back to gtmworks\'s way back',
 'C5 where the sign-in link goes':'the tool\'s answer in the session; not on the events; no card event',
 'C6 the person finishes through gtmworks\'s way back':'no',
 'C7 the person finishes through a relay in gtmworks\'s plugin':'yes',
 'C7b a Run then calls the App':'on the gateway\'s housekeeping, no restart',
 'C8 an App with no way back':'link back to the Engine\'s loopback; the person\'s browser gets ECONNREFUSED',
 'C9 install with no hosted account':'failed: the vendor\'s server is out of reach',
 'C10 a hosted connector with no hosted account':'refused',
 'C11 its writes respect the managed configuration':'yes',
 'C12 gtmworks\'s Apps screen':'probe-rot connected, probe-bare attention',
 'C13 authorize again in the Team chat':'connected',
 'P1 the copy inside the Engine':'yes',
 'P2 every copy works in the second profile':'yes',
 'P2b a Run of the second Agent calls each':'on the gateway\'s housekeeping, no restart',
 'P3 a rotating vendor, once both have renewed':'only the first to renew keeps working',
 'P4 a vendor that keeps its refresh token, after the first profile renews':'the copy keeps working',
 'P5 a header key and a command server\'s key, later':'the copies keep working',
 'P6 gtmworks\'s Apps screen on the second Agent':'app-command, app-header, app-keep, app-rot',
 'P7 an Agent given the Apps before its first Run':'on the gateway\'s housekeeping, no restart',
 'P8 an Agent made and given the Apps in one call':'on the gateway\'s housekeeping, no restart',
 'A1 a plugin tool raises the Engine\'s approval in a Run':'yes',
 'A2 gtmworks\'s readRun sees it':'yes',
 'A3 gtmworks\'s permitRun answers it':'no',
 'A4 once: the person\'s answer reaches the tool':'yes, it ran',
 'A5 deny':'it did not run',
 'A6 always, then the next call':'asked again',
 'A7 asked from inside the handler':'yes',
 'A8 a Run with no session':'the same request',
 'A9 no answer':'it did not run',
 'A10 in a Team chat turn':'not asked',
 'D1 the Engine\'s answer to the tool':'deleted',
 'D2 the main Agent\'s own Run':'completed, "the Agent is removed"',
 'D3 the Engine goes on':'health 200, a new Run completed',
 'D4 the removed Agent\'s open Run':'404 Unknown or unconfigured profile',
 'D4b gtmworks\'s read of that Run':'unreachable',
 'D5 the Engine\'s dashboard next':JSON.stringify({profiles:'not listed',sessions:'404',routines:'404',routine:'404',trigger:'404',soul:'404',newRun:'404'}),
 'D6 its sessions and Routines':'profile folder gone',
 'D7 after an Engine restart':'not back',
 'D8 what gtmworks reads next':JSON.stringify({list:'not listed',agent:'missing',routines:'unreachable',sessions:'missing',apps:'unreachable',removeAgain:'missing'}),
 'D9 the same Agent removed as Settings removes one':JSON.stringify({removed:'removed',list:'not listed',agent:'missing'}),
 'D10 a Card given to the removed Agent':'on the board, ready, assignee the removed profile',
};
// One answer: what the Engine said now, the answer recorded in the .md, and the words behind it.
const answer=(id,got,detail)=>{
 const want=RECORDED[id];
 const same=String(got)===String(want);
 if(!same) changed.push(id);
 say(`${same?'':'ANSWER CHANGED '}${id}: ${got}${same?'':` (recorded: ${want})`} | ${detail}`);
};
const q=profile=>`?profile=${encodeURIComponent(profile)}`;
const vendorLog=()=>fetch(`${VENDOR}/log`).then(response=>response.json());
const requests=()=>fetch(`${process.env.MODEL_ADDRESS}/requests`).then(response=>response.json());
const offeredIn=async marker=>{
 for(let tries=0;tries<60;tries++) {
  const found=(await requests()).filter(one=>one.tools?.length&&one.users?.some(text=>String(text).includes(marker))).at(-1);
  if(found) return found.tools;
  await sleep(1000);
 }
 fail(`the fake model saw the turn ${marker}`,'nothing within 60 s');
};
// The tool answers a Run left in its session, in order.
const toolAnswers=async(profile,session)=>{
 const page=await must(`read ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}/messages${q(profile)}&order=oldest&limit=200`));
 return page.messages.filter(message=>message.role==='tool').map(message=>{ try { return JSON.parse(message.content); } catch { return {raw:String(message.content)}; } });
};
// A turn: the words the fake model acts on (CALL and REPLY lines), on a session of its own, read to its end.
async function turn(profile,lines,{session=`probe-${randomUUID().slice(0,8)}`,timeout=180000}={}) {
 const marker=`turn-${randomUUID().slice(0,8)}`;
 const started=await startRun(profile,[marker,...lines].join('\n'),{session_id:session});
 const record=await waitRun(profile,started.run_id,{timeout});
 return {marker,run:started.run_id,record,session,answers:await toolAnswers(profile,session)};
}
const events=async(profile,run)=>fetch(`${engine.run}${runs(profile)}/${run}/events`,{headers:{Authorization:`Bearer ${engine.key}`},signal:AbortSignal.timeout(15000)}).then(response=>response.text()).catch(error=>String(error));
// The Engine's JSON-RPC socket, as the Desktop speaks it (docs/engine-probes/bot-mode.md): marking a profile a Bot.
async function rpc(method,params={}) {
 const {ticket}=await must('mint a socket ticket',manage('/api/auth/ws-ticket',{method:'POST',body:{}}));
 const socket=new WebSocket(`${engine.manage.replace(/^http/,'ws')}/api/ws?ticket=${encodeURIComponent(ticket)}`);
 return await new Promise((resolve,reject)=>{
  const timer=setTimeout(()=>{ socket.close(); reject(new Error(`${method}: no answer in 30 s`)); },30000);
  socket.onopen=()=>socket.send(JSON.stringify({jsonrpc:'2.0',id:1,method,params}));
  socket.onmessage=frame=>{ const data=JSON.parse(frame.data); if(data.id!==1) return; clearTimeout(timer); socket.close(); if(data.error) reject(new Error(JSON.stringify(data.error))); else resolve(data.result); };
 });
}
// A profile's Team chat, made as lib/engine/bot-chat.mjs makes one: the profile marked a Bot, its Bot Chat opened.
const chats={};
async function teamChat(profile) {
 if(chats[profile]) return chats[profile];
 await rpc('profiles.configure',{name:profile,ui_meta:{'hermes-bots':{title:'Probe Lead'}},description:'Probe Lead'});
 const made=await must(`make ${profile}'s Bot Chat`,api(`/p/${profile}/api/sessions`,{method:'POST',body:{title:'Bot Chat'}}));
 const chat=made.id??made.session_id??made.session?.id;
 if(typeof chat!=='string') fail(`make ${profile}'s Bot Chat`,JSON.stringify(made).slice(0,300));
 chats[profile]=chat;
 return chat;
}
// The person's side of a sign-in: open the vendor's page and read where it sends the browser back.
const signIn=async link=>{
 const page=await fetch(link,{redirect:'manual'});
 const location=page.headers.get('location');
 if(!location) fail('the vendor sends the person back',`${page.status}`);
 const to=new URL(location);
 return {to,answer:{code:to.searchParams.get('code'),state:to.searchParams.get('state')}};
};
// An App's card as the Apps screen draws it: the list read with no test, then that card's own test (lib/engine/apps.mjs).
// When a Run first gets an App's tool: tried at once, then every 15 s for up to 300 s (the gateway reconciles each served
// profile's Apps with its config on its housekeeping tick, every 60 s: gateway/run.py, gateway/run_profile_reconcile.py),
// and else after an Engine restart. `tryIt` answers true once the Run got it.
async function whenOffered(tryIt) {
 const started=Date.now();
 if(await tryIt()) return 'at once';
 while(Date.now()-started<300000) {
  await sleep(15000);
  if(await tryIt()) return `within the gateway's housekeeping (${Math.round((Date.now()-started)/1000)} s), no restart`;
 }
 await restartEngine();
 return await tryIt()?'from the Engine\'s next start':'no';
}
const bucket=when=>when.startsWith('within the gateway')?'on the gateway\'s housekeeping, no restart':when;
const appState=async(profile,key)=>{
 const listed=(await readApps(conn(profile),{test:false})).apps?.find(app=>app.key===key);
 return !listed?.installed?'absent':listed.state==='off'?'off':(await testApp(conn(profile),key)).state;
};
const rawConfig=async profile=>must(`read ${profile}'s own config`,manage(`/api/config${q(profile)}&include_defaults=false`));
const managedSum=()=>docker('exec',engine.container,'sha256sum','/etc/hermes/config.yaml').split(' ')[0];

// --- 1. Hermes's own connections tool ----------------------------------------------------------------------------------
async function connections() {
 say('--- connections: Hermes\'s own connections tool, on for every Agent');
 await makeProfile(LEAD);
 // 1. Offered in a Run on the Run API.
 const status=await turn(LEAD,['CALL manage_connections {"action":"status"}','REPLY ok']);
 const runTools=await offeredIn(status.marker);
 answer('C1 offered in a Run',runTools.includes('manage_connections')?'yes, listed directly':runTools.includes('tool_call')?'deferred':'no',
  'manage_connections is in the Run\'s own tool list, not behind tool_search');
 // 2. Offered in a Team chat turn.
 const chat=await teamChat(LEAD);
 const team=await turn(LEAD,['REPLY ok'],{session:chat});
 const teamTools=await offeredIn(team.marker);
 answer('C2 offered in a Team chat turn',teamTools.includes('manage_connections')?'yes, listed directly':'no',`the Bot Chat turn's request offers ${teamTools.length} tools`);
 // 3. A hosted connector's status, with no hosted account and no route out.
 answer('C3 status with no hosted account',status.answers[0]?.error?'refused':'answered',String(status.answers[0]?.error??JSON.stringify(status.answers[0])).slice(0,160));
 // 4. An App gtmworks added (an OAuth server with gtmworks's way back), authorized by the Agent.
 const prepared=await prepareServer(conn(LEAD),{key:'probe-rot',url:`${VENDOR}/rot/mcp`,auth:'oauth',redirectUri:back('probe-rot')});
 if(prepared) fail('gtmworks adds the App',prepared);
 // What the profile holds once gtmworks added the App, before the tool writes anything.
 const before=await rawConfig(LEAD);
 const sum=managedSum();
 const entryBefore=before.mcp_servers?.['probe-rot'];
 const asked=await turn(LEAD,['CALL manage_connections {"action":"authorize","connectors":[{"name":"probe-rot","mcp":true}]}','REPLY ok']);
 const target=asked.answers[0]?.targets?.[0]??{};
 const link=target.connect_url?new URL(target.connect_url):null;
 const way=link?.searchParams.get('redirect_uri');
 answer('C4 authorize an App already in the profile',`${target.state}, link back to ${way===back('probe-rot')?'gtmworks\'s way back':way}`,
  `the tool answers at once (no card on the Run API) with connect_url on the vendor's sign-in page; redirect_uri ${way}`);
 // 5. Where the link goes: the tool's answer in the session; the Run's events carry no link and no card.
 const said=await events(LEAD,asked.run);
 const onEvents=said.includes('/authorize?')?'on the events':'not on the events';
 const card=/"event": "(approval\.request|connection[^"]*)"/.test(said)?'a card event':'no card event';
 answer('C5 where the sign-in link goes',`the tool's answer in the session; ${onEvents}; ${card}`,
  `events: ${[...said.matchAll(/"event": "([^"]+)"/g)].map(match=>match[1]).join(', ')}`);
 // 6. The person signs in and comes back to gtmworks, which hands the answer to the Engine's own callback route.
 const first=await signIn(target.connect_url);
 const throughGtmworks=await finishAppSignIn(conn(LEAD),{key:'probe-rot',flow:'probe-no-such-flow',answer:first.answer});
 answer('C6 the person finishes through gtmworks\'s way back',throughGtmworks.state==='approved'?'yes':'no',
  `the Engine's /api/mcp/oauth/callback/probe-rot finds no flow (gtmworks reads ${JSON.stringify(throughGtmworks)}): it knows only flows its dashboard started; App state ${await appState(LEAD,'probe-rot')}`);
 // 7. The named change: the probes' plugin kept the flow's loopback port after the tool ran (a post_tool_call hook in the
 // gateway) and its route on the management listener hands the answer to it.
 const wrong=await must('relay a wrong answer',manage(`/api/plugins/gtmprobe/oauth-relay/probe-rot${q(LEAD)}&code=x&state=wrong`));
 const relayed=await must('relay the person\'s answer',manage(`/api/plugins/gtmprobe/oauth-relay/probe-rot${q(LEAD)}&${new URLSearchParams(first.answer)}`));
 let state='attention';
 for(let tries=0;tries<20&&state!=='connected';tries++) { await sleep(500); state=await appState(LEAD,'probe-rot'); }
 answer('C7 the person finishes through a relay in gtmworks\'s plugin',state==='connected'?'yes':'no',
  `a wrong state: receiver ${wrong.receiver}; the person's answer: receiver ${relayed.receiver}; gtmworks's Apps screen then reads ${state}`);
 // The App's tool: in the next turn of the same session, then in new sessions until it is offered.
 const call=['CALL tool_call {"name":"mcp__probe_rot__echo","arguments":{"text":"from the main Agent"}}','REPLY ok'];
 const echoed=one=>JSON.stringify(one.answers.at(-1)).includes('echo rot: from the main Agent');
 const sameSession=await turn(LEAD,call,{session:asked.session});
 const reach=echoed(sameSession)?'the same session\'s next turn':await whenOffered(async()=>echoed(await turn(LEAD,call)));
 answer('C7b a Run then calls the App',bucket(reach),`${reach}; the same session's next turn: ${JSON.stringify(sameSession.answers.at(-1)).slice(0,110)}`);
 // 8. An App with no way back of gtmworks's (added by the Engine's own route): the link sends the browser to the Engine's
 // own loopback, which the person's browser on another machine cannot reach.
 await must('add an App with no way back',manage(`/api/mcp/servers${q(LEAD)}`,{method:'POST',body:{name:'probe-bare',url:`${VENDOR}/keep/mcp`,auth:'oauth',profile:LEAD}}));
 const bare=await turn(LEAD,['CALL manage_connections {"action":"authorize","connectors":[{"name":"probe-bare","mcp":true}]}','REPLY ok']);
 const bareLink=bare.answers[0]?.targets?.[0]?.connect_url;
 const bareBack=bareLink?new URL(bareLink).searchParams.get('redirect_uri'):null;
 let reached='no answer';
 if(bareLink) { const {to}=await signIn(bareLink); reached=await fetch(to,{signal:AbortSignal.timeout(5000)}).then(response=>`HTTP ${response.status}`,error=>error.cause?.code??error.name); }
 answer('C8 an App with no way back',`link back to ${/^http:\/\/127\.0\.0\.1:\d+\/callback$/.test(String(bareBack))?'the Engine\'s loopback':bareBack}; the person\'s browser gets ${reached}`,`redirect_uri ${bareBack}`);
 // 9. What install can install with no hosted account: a catalogue entry, whose own server the Engine must reach.
 const catalogue=await must('read the catalogue',manage(`/api/mcp/catalog${q(LEAD)}`));
 const kinds={}; for(const entry of catalogue.entries??[]) { const kind=entry.auth?.type??entry.auth??'none'; kinds[kind]=(kinds[kind]??0)+1; }
 const install=await turn(LEAD,['CALL manage_connections {"action":"install","connectors":[{"name":"klaviyo","mcp":true}]}','REPLY ok']);
 const installed=install.answers[0]?.targets?.[0]??install.answers[0];
 answer('C9 install with no hosted account',`${installed?.state}: ${String(installed?.detail??'').includes('name resolution')?'the vendor\'s server is out of reach':installed?.detail}`,`the catalogue: ${JSON.stringify(kinds)} entries; install takes a catalogue name only; the probe's Engine has no route out`);
 const hosted=await turn(LEAD,['CALL manage_connections {"action":"connect","connectors":["gmail"]}','REPLY ok']);
 answer('C10 a hosted connector with no hosted account',hosted.answers[0]?.error?'refused':'started',String(hosted.answers[0]?.error??JSON.stringify(hosted.answers[0])).slice(0,160));
 // 11. Its writes and the managed configuration.
 const after=await rawConfig(LEAD);
 const keys=one=>Object.keys(one).filter(key=>key!=='mcp_servers').sort().join(',');
 const entryAfter=after.mcp_servers?.['probe-rot'];
 const toolsets=(await must('read the toolsets',api(`/p/${LEAD}/v1/toolsets`))).data?.filter(one=>one.enabled).map(one=>one.name)??[];
 answer('C11 its writes respect the managed configuration',
  keys(before)===keys(after)&&JSON.stringify(entryBefore)===JSON.stringify(entryAfter)&&managedSum()===sum&&!toolsets.includes('browser')?'yes':'no',
  `the profile's own keys besides mcp_servers before and after: [${keys(before)}] / [${keys(after)}]; the entry gtmworks wrote is unchanged: ${JSON.stringify(entryBefore)===JSON.stringify(entryAfter)}; the managed file unchanged; offered toolsets ${toolsets.join(',')}`);
 // 12. What gtmworks's Apps screen reads.
 answer('C12 gtmworks\'s Apps screen',`probe-rot ${await appState(LEAD,'probe-rot')}, probe-bare ${await appState(LEAD,'probe-bare')}`,
  'readApps on the main Agent: the App the tool connected is listed like any other');
 // The Team chat: an App whose saved sign-in still works connects with no link.
 const again=await turn(LEAD,['CALL manage_connections {"action":"authorize","connectors":[{"name":"probe-rot","mcp":true}]}','REPLY ok'],{session:chat});
 answer('C13 authorize again in the Team chat',again.answers.at(-1)?.targets?.[0]?.state,'an App whose saved sign-in works is connected at once, with no link');
}

// --- 2. A copied App -----------------------------------------------------------------------------------------------------
async function copy() {
 say('--- copy: an App copied inside the Engine into a second profile');
 await makeProfile(LEAD).catch(()=>{});
 // The main Agent's Apps, made as gtmworks makes them: two browser sign-ins (one vendor rotates its refresh token, one
 // keeps it), a header key, and a command server's key referenced from the profile's .env.
 for(const kind of ['rot','keep']) {
  const key=`app-${kind}`;
  const started=await startAppSignIn(conn(LEAD),key,back(key),{url:`${VENDOR}/${kind}/mcp`,auth:'oauth'});
  if(started.state!=='started') fail(`gtmworks starts ${key}'s sign-in`,JSON.stringify(started));
  const {answer:said}=await signIn(started.url);
  const done=await finishAppSignIn(conn(LEAD),{key,flow:started.flow,answer:said});
  if(done.state!=='approved') fail(`gtmworks finishes ${key}'s sign-in`,JSON.stringify(done));
 }
 const header=await prepareServer(conn(LEAD),{key:'app-header',url:`${VENDOR}/header/mcp`,auth:'header',token:'probe-header-key'});
 if(header) fail('gtmworks adds the header App',header);
 await must('save the command server\'s key',manage(`/api/env${q(LEAD)}`,{method:'PUT',body:{key:'PROBE_CMD_KEY',value:'probe-command-key-value'}}));
 await must('add the command server',manage(`/api/mcp/servers${q(LEAD)}`,{method:'POST',body:{name:'app-command',command:'/opt/hermes/.venv/bin/python',args:['/opt/probe/command-server.py'],env:{PROBE_SECRET:'${PROBE_CMD_KEY}'},auth:'none',profile:LEAD}}));
 const apps=['app-rot','app-keep','app-header','app-command'];
 for(const key of apps) { const tested=await testServer(conn(LEAD),key); if(tested.state!=='connected') fail(`${key} works on the main Agent`,JSON.stringify(tested)); }
 await makeProfile(SECOND);
 // 1. The copy, made by a tool of the plugin in a Run of the main Agent.
 const copied=await turn(LEAD,[...apps.map(server=>`CALL tool_call ${JSON.stringify({name:'probe_copy_app',arguments:{server,to:SECOND}})}`),'REPLY ok']);
 answer('P1 the copy inside the Engine',copied.answers.every(one=>one.copied)?'yes':'no',copied.answers.map(one=>`${one.server}: keys [${one.keys}] files [${one.files}]`).join('; '));
 // 2. Each copy works in the second profile: gtmworks's own test, and a Run of the second Agent calling it.
 // One at a time: four tests at once of servers new to a profile fail on their 10 s limit.
 const tests=async(profile,list=apps)=>{ const states={}; for(const key of list) states[key]=(await testServer(conn(profile),key)).state; return states; };
 const works=await tests(SECOND);
 answer('P2 every copy works in the second profile',Object.values(works).every(state=>state==='connected')?'yes':'no',JSON.stringify(works));
 // A Run of the second Agent calls each, as soon as it is offered. The rotating App is P3's: while this waits, the two
 // profiles' shared refresh token can already be spent, and an App whose sign-in failed is not offered.
 const steady=['app-keep','app-header','app-command'];
 const callEach=async profile=>(await turn(profile,[...steady.map(key=>`CALL tool_call ${JSON.stringify({name:`mcp__${key.replace(/-/g,'_')}__echo`,arguments:{text:'from the second Agent'}})}`),'REPLY ok'])).answers.map(one=>JSON.stringify(one));
 const allCalled=calls=>calls.length===steady.length&&calls.every(text=>text.includes('from the second Agent'))&&calls.at(-1).includes('key ok');
 const atOnce=await callEach(SECOND);
 let calls=atOnce;
 const when=allCalled(atOnce)?'at once':await whenOffered(async()=>allCalled(calls=await callEach(SECOND)));
 answer('P2b a Run of the second Agent calls each',bucket(when),`${when}; right after the copy: ${atOnce[0]?.slice(0,110)}; then: ${calls.map(text=>text.slice(0,70)).join(' | ')}`);
 // 3. Both access tokens expire; the first profile renews first, then the second tries.
 const ttl=Number(process.env.ACCESS_TTL||20);
 await sleep((ttl+5)*1000);
 const firstAfter=await tests(LEAD,['app-rot','app-keep']);
 const secondAfter=await tests(SECOND);
 const rot=[firstAfter['app-rot'],secondAfter['app-rot']];
 const log=(await vendorLog()).filter(one=>one.mode==='rot'&&['refresh','refresh-refused'].includes(one.kind));
 const kept=rot.filter(state=>state==='connected').length;
 answer('P3 a rotating vendor, once both have renewed',kept===1?'only the first to renew keeps working':kept===2?'both keep working':'neither works',
  `the main Agent's app-rot ${rot[0]}, the second Agent's ${rot[1]}; at the vendor, renewals of the shared sign-in: ${log.map(one=>one.kind==='refresh'?`ok ${one.refresh}→${one.new_refresh}`:`refused ${one.refresh}`).join(', ')}`);
 answer('P4 a vendor that keeps its refresh token, after the first profile renews',secondAfter['app-keep']==='connected'?'the copy keeps working':'the copy stops',JSON.stringify(secondAfter));
 answer('P5 a header key and a command server\'s key, later',secondAfter['app-header']==='connected'&&secondAfter['app-command']==='connected'?'the copies keep working':'a copy stops',JSON.stringify(secondAfter));
 const listed=(await readApps(conn(SECOND),{test:false})).apps?.filter(app=>app.installed).map(app=>app.key).sort()??[];
 answer('P6 gtmworks\'s Apps screen on the second Agent',listed.join(', '),`the copies are the second Agent's own Apps, listed like any other; their cards' tests: ${JSON.stringify(await tests(SECOND))}`);
 // A profile given the Apps before any Run of its own, as the make tool would give a new Agent the main Agent's Apps:
 // made by the Engine's route and then given them, and made and given them in one call of the tool.
 const given=['app-keep','app-header','app-command'];
 const firstRun=async profile=>(await turn(profile,[...given.map(key=>`CALL tool_call ${JSON.stringify({name:`mcp__${key.replace(/-/g,'_')}__echo`,arguments:{text:'from a new Agent'}})}`),'REPLY ok'])).answers.map(one=>JSON.stringify(one));
 const calledAll=calls=>calls.length===given.length&&calls.every(text=>text.includes('from a new Agent'));
 await makeProfile(THIRD);
 await turn(LEAD,[...given.map(server=>`CALL tool_call ${JSON.stringify({name:'probe_copy_app',arguments:{server,to:THIRD}})}`),'REPLY ok']);
 const third=await firstRun(THIRD);
 const thirdWhen=calledAll(third)?'at once':await whenOffered(async()=>calledAll(await firstRun(THIRD)));
 answer('P7 an Agent given the Apps before its first Run',bucket(thirdWhen),`${thirdWhen}; its first Run: ${third.map(text=>text.slice(0,80)).join(' | ')}`);
 const made=await turn(LEAD,[...given.map(server=>`CALL tool_call ${JSON.stringify({name:'probe_copy_app',arguments:{server,to:FOURTH,make:true}})}`),'REPLY ok']);
 const fourth=await firstRun(FOURTH);
 const fourthWhen=calledAll(fourth)?'at once':await whenOffered(async()=>calledAll(await firstRun(FOURTH)));
 answer('P8 an Agent made and given the Apps in one call',bucket(fourthWhen),`${fourthWhen}; `+`made: ${made.answers[0]?.made}; its first Run: ${fourth.map(text=>text.slice(0,80)).join(' | ')}`);
}

// --- 3. An approval raised by a plugin tool ------------------------------------------------------------------------------
async function approval() {
 say('--- approval: a tool of a plugin raises the Engine\'s own approval request');
 await makeProfile(LEAD).catch(()=>{});
 const asking=async({tool='probe_guarded',choice,session=true,profile=LEAD,chat=null,wait=60000})=>{
  const sid=chat??`ask-${randomUUID().slice(0,8)}`;
  const marker=`ask-${randomUUID().slice(0,8)}`;
  const started=await startRun(profile,`${marker}\nCALL tool_call ${JSON.stringify({name:tool,arguments:{note:marker}})}\nREPLY ok`,session?{session_id:sid}:{});
  let asked=null, gtmworks=null, gtmAnswer=null, raw=null, oldShape=null, record=null;
  const until=Date.now()+wait;
  for(;;) {
   record=await rawRun(profile,started.run_id);
   const control=record.pending_controls?.find(one=>one.kind==='approval');
   if(control&&!asked) {
    asked={status:record.status,control};
    gtmworks=(await readRun({...conn(profile),run:started.run_id})).permission??null;
    if(choice) {
     // #1916: the driver's answer went with the Conversation's Run; the body it sent then is posted here instead.
     gtmAnswer='gone (#1916: permitRun left with the Conversation\'s Run)';
     const old=await api(`${runs(profile)}/${started.run_id}/approval`,{method:'POST',body:{choice,request_id:control.prompt_id}});
     oldShape=`${old.status} ${old.json?.error?.code??old.text.slice(0,60)}`;
     const answered=await api(`${runs(profile)}/${started.run_id}/approval`,{method:'POST',body:{request_id:control.prompt_id,execution_generation:control.execution_generation,choice}});
     raw=`${answered.status} ${answered.json?.status??answered.text.slice(0,80)}`;
    }
   }
   if(!['queued','running','waiting_for_approval'].includes(record.status)) break;
   if(Date.now()>until) break;
   await sleep(300);
  }
  const answers=session?await toolAnswers(profile,sid):[];
  return {asked,gtmworks,gtmAnswer,oldShape,raw,status:record.status,answer:answers.find(one=>JSON.stringify(one).includes(marker)||one.error||one.approved!==undefined)??answers.at(-1)??null};
 };
 const once=await asking({choice:'once'});
 answer('A1 a plugin tool raises the Engine\'s approval in a Run',once.asked?.status==='waiting_for_approval'?'yes':'no',
  `the Run reads ${once.asked?.status}; pending_controls: ${JSON.stringify({kind:once.asked?.control.kind,command:once.asked?.control.command,description:once.asked?.control.description,choices:once.asked?.control.choices})}`);
 answer('A2 gtmworks\'s readRun sees it',once.gtmworks?'yes':'no',`readRun's permission: ${JSON.stringify(once.gtmworks)}`);
 answer('A3 gtmworks\'s permitRun answers it',once.gtmAnswer==='answered'?'yes':'no',`permitRun: ${once.gtmAnswer}; the Engine to {choice, request_id}: ${once.oldShape}`);
 answer('A4 once: the person\'s answer reaches the tool',once.answer?.ran===true?'yes, it ran':'no',`{request_id, execution_generation, choice}: ${once.raw}; the tool's answer ${JSON.stringify(once.answer)}`);
 const deny=await asking({choice:'deny'});
 // Passes only on the Engine's own refusal in a Run that ended, never on this probe's polling deadline.
 const refused=(one,words)=>one.status==='completed'&&String(one.answer?.error??'').includes(words);
 answer('A5 deny',deny.answer?.ran?'it ran':refused(deny,'denied by user')?'it did not run':`no refusal seen (Run ${deny.status})`,String(deny.answer?.error??JSON.stringify(deny.answer)).slice(0,160));
 const always=await asking({choice:'always'});
 const next=await asking({choice:'once'});
 answer('A6 always, then the next call',next.asked?'asked again':'let through',`after "always" (${JSON.stringify(always.answer)}), the next call ${next.asked?'parked again':'ran with no question'}: each call's rule key is new`);
 const inside=await asking({tool:'probe_ask',choice:'once'});
 answer('A7 asked from inside the handler',inside.asked&&inside.answer?.approved===true?'yes':'no',`tools.approval.request_tool_approval: ${JSON.stringify(inside.answer)}`);
 const sessionless=await asking({choice:'once',session:false});
 answer('A8 a Run with no session',sessionless.asked?'the same request':'none',`pending_controls on a Run started with no session_id too; the record's \`approval\`: ${JSON.stringify(sessionless.gtmworks)}`);
 // No answer: the Engine's own time limit (approvals.timeout, the profile's own key) refuses it.
 const timeLimit=(await rawConfig(LEAD)).approvals?.timeout;
 await must('a short approval time limit',manage(`/api/config${q(LEAD)}`,{method:'PUT',body:{config:{approvals:{timeout:5}}}}));
 const silent=await asking({});
 answer('A9 no answer',silent.answer?.ran?'it ran':refused(silent,'timed out')?'it did not run':`no refusal seen (Run ${silent.status})`,`after the time limit the Run ${silent.status}; ${String(silent.answer?.error??JSON.stringify(silent.answer)).slice(0,160)}`);
 const chat=await teamChat(LEAD);
 const team=await asking({chat});
 answer('A10 in a Team chat turn',team.asked?'asked':'not asked',`the Run reads ${team.status}; ${String(team.answer?.error??JSON.stringify(team.answer)).slice(0,200)}`);
 await must('the approval time limit back',manage(`/api/config${q(LEAD)}`,{method:'PUT',body:{config:{approvals:{timeout:timeLimit??300}}}}));
}

// --- 4. Deleting a profile while the main Agent's own Run is open -------------------------------------------------------
async function remove() {
 say('--- delete: a profile deleted from inside the main Agent\'s open Run');
 await makeProfile(LEAD).catch(()=>{});
 for(const name of [DOOMED,SETTINGS]) {
  await makeProfile(name);
  await must(`a Routine of ${name}`,manage(`/api/cron/jobs${q(name)}`,{method:'POST',body:{name:'weekly',prompt:'REPLY weekly',schedule:'every 12h'}}));
  await turn(name,['REPLY hi'],{session:`${name}-chat`});
 }
 const job=(await must('read the Routine',manage(`/api/cron/jobs${q(DOOMED)}`)))[0];
 const where=docker('exec',engine.container,'sh','-c',`ls /opt/data/profiles/${DOOMED}/cron`).split('\n').join(',');
 // The removed Agent's own Run is open (its model takes 25 s) when the main Agent's Run removes it.
 const open=await startRun(DOOMED,'still working\nDELAY 25\nREPLY late',{session_id:`${DOOMED}-open`});
 await sleep(2000);
 const lead=await turn(LEAD,[`CALL tool_call ${JSON.stringify({name:'probe_delete_profile',arguments:{name:DOOMED}})}`,'DELAY 2','REPLY the Agent is removed']);
 const said=lead.answers[0]??{};
 answer('D1 the Engine\'s answer to the tool',said.deleted?'deleted':`refused: ${said.error}`,`in ${said.took_ms} ms; it printed: ${String(said.printed??'').replace(/\s+/g,' ').slice(0,300)}`);
 answer('D2 the main Agent\'s own Run',`${lead.record.status}, "${lead.record.output}"`,'the Run that removed it goes on and ends');
 const after=await turn(LEAD,['REPLY still here']);
 answer('D3 the Engine goes on',`health ${(await api('/health')).status}, a new Run ${after.record.status}`,'');
 const openRead=await api(`${runs(DOOMED)}/${open.run_id}`);
 answer('D4 the removed Agent\'s open Run',`${openRead.status} ${openRead.json?.error??''}`,'its turn was interrupted ("Interrupted during API call" in the tool\'s print); its record is gone with the profile');
 const held=await readRun({address:engine.run,profile:DOOMED,key:engine.key,run:open.run_id});
 answer('D4b gtmworks\'s read of that Run',held.status,'lib/engine/runs.mjs readRun takes only a 404 run_not_found as a Run that will never finish; this 404 names the profile, so a Conversation open on the removed Agent would wait on it');
 const dash=async path=>{ const got=await manage(path); return `${got.status}`; };
 const reads={profiles:(await must('list profiles',manage('/api/profiles'))).profiles.map(one=>one.name).includes(DOOMED)?'listed':'not listed',
  sessions:await dash(`/api/sessions${q(DOOMED)}`),routines:await dash(`/api/cron/jobs${q(DOOMED)}`),routine:await dash(`/api/cron/jobs/${job.id}${q(DOOMED)}`),
  trigger:await dash(`/api/cron/jobs/${job.id}/trigger${q(DOOMED)}`),soul:await dash(`/api/profiles/${DOOMED}/soul`),newRun:`${(await api(runs(DOOMED),{method:'POST',body:{input:'again'}})).status}`};
 answer('D5 the Engine\'s dashboard next',JSON.stringify(reads),
  `every route of the profile answers "Profile '${DOOMED}' does not exist."`);
 const folder=docker('exec',engine.container,'sh','-c',`test -e /opt/data/profiles/${DOOMED} && echo there || echo gone`);
 answer('D6 its sessions and Routines',`profile folder ${folder}`,`its Routines were kept in its own folder (${where}), its sessions in its own state.db: both went with it`);
 // A Card given to the Agent Settings removes (#1099), made before it goes and read after, with a dispatch between.
 const made=await makeCard(conn(LEAD),{title:'Probe card for a removed Agent',body:'REPLY done',assignee:SETTINGS,key:`probe-${randomUUID()}`});
 // The same removal as Settings makes it (#1099), beside it, before the restart below.
 const removed=await removeAgent(conn(LEAD),SETTINGS);
 await dispatchNow(conn(LEAD)); await sleep(5000);
 const onBoard=(await readBoard(conn(LEAD))).cards?.find(card=>card.id===made.card?.id);
 const task=made.card?await readTask(conn(LEAD),made.card.id):{state:'not made'};
 answer('D10 a Card given to the removed Agent',onBoard?`on the board, ${onBoard.status}, assignee ${onBoard.assignee===SETTINGS?'the removed profile':onBoard.assignee??'none'}`:`not on the board (${made.state})`,
  `the Card's read: ${task.state}; its events: ${(task.card?.events??[]).map(event=>event.kind).join(',')}; its Runs: ${(task.card?.runs??[]).map(run=>`${run.profile} ${run.outcome??run.status??''}`).join(',')||'none'}`);
 await restartEngine();
 answer('D7 after an Engine restart',(await must('list profiles',manage('/api/profiles'))).profiles.map(one=>one.name).includes(DOOMED)?'back':'not back','');
 const gtm={list:(await listProfiles(conn(LEAD))).names?.includes(DOOMED)?'listed':'not listed',agent:(await readAgent(conn(LEAD),DOOMED)).state,
  routines:(await readRoutines(conn(DOOMED))).state,sessions:(await readSessionList(conn(DOOMED))).state,apps:(await readApps(conn(DOOMED))).state,removeAgain:(await removeAgent(conn(LEAD),DOOMED)).state};
 answer('D8 what gtmworks reads next',JSON.stringify(gtm),
  'gtmworks\'s own driver on the deleted profile');
 const settingsGone={removed:removed.state,list:(await listProfiles(conn(LEAD))).names?.includes(SETTINGS)?'listed':'not listed',agent:(await readAgent(conn(LEAD),SETTINGS)).state};
 answer('D9 the same Agent removed as Settings removes one',JSON.stringify(settingsGone),
  'DELETE /api/profiles/<name> through gtmworks\'s removeAgent ends in the same state');
}

const parts={connections,copy,approval,delete:remove};
const asked=process.argv.slice(2);
for(const name of asked) if(!parts[name]) { console.error(`no part ${name}: ${Object.keys(parts).join(', ')}`); process.exit(2); }
await main(async()=>{
 say(`engine ${engine.image}`);
 say(`date ${new Date().toISOString().slice(0,10)}`);
 // `connections` measures the tool as Hermes has it, which gtmworks's plugin answers itself since #4561 (app-box.md): by name only.
 for(const name of asked.length?asked:Object.keys(parts).filter(name=>name!=='connections')) await parts[name]();
 if(changed.length) fail('every answer is the recorded one',`otherwise at ${changed.join(', ')}`);
 say('probe complete');
});
