// Probe of the team chat grill of 2026-11-30: where are a Bot Chat turn's live Steps and its Stop on the pinned Engine?
// Hermes Desktop shows both in a Bot's Bot Chat; gtmworks's team chat shows neither (ADR 0037 item 7), because the Run
// that carries a person's message there streams only its end. This probe builds nothing in the product: it starts Runs
// in a Bot Chat as gtmworks does (the Run API), watches the same chat as the Desktop does (a viewer on the Engine's
// gateway socket, viewer.py, through the Engine's own client), and compares what each side is given. It ends with one
// verdict for each question, and exits non-zero when an answer differs from the record
// (docs/engine-probes/team-chat-viewer.md).
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {engine,main,fail,must,manage,api,runs,makeProfile,startRun,waitRun,sleep,imageLine,docker,restartEngine} from '../engine-stack/engine.mjs';
import {commandRoles} from '../../../lib/engine-commands.mjs';
import {directiveOf} from '../../../lib/engine/turns/commands.mjs';
import {standingTurn} from '../../../lib/standing-turn.mjs';
import {commandInvocationText} from '../../../lib/skill-invocation.mjs';

const ALPHA='alpha';
const say=line=>console.log(line);
const answers={};
const record=(question,ok,why)=>{ answers[question]=ok; say(`${ok?'YES':'NO '} question ${question}: ${why}`); };
const q=profile=>`?profile=${encodeURIComponent(profile)}`;
const mark=()=>randomUUID().slice(0,8);
const seconds=ms=>`${(ms/1000).toFixed(1)} s`;

// One JSON-RPC call on the management listener's socket, as lib/engine/bot-chat.mjs marks a profile.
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
const messages=async(profile,session)=>(await must(`read ${session}'s messages`,manage(`/api/sessions/${encodeURIComponent(session)}/messages${q(profile)}&order=oldest&limit=200&inline_images=false`))).messages;
const until=async(step,fn,{timeout=90000,every=250}={})=>{
 const end=Date.now()+timeout;
 for(;;) { const value=await fn(); if(value) return value; if(Date.now()>end) fail(step,`nothing within ${timeout/1000} s`); await sleep(every); }
};
// The Run's own event stream, read to its end as lib/engine/runs.mjs reads a Conversation's.
async function runEvents(profile,run) {
 const response=await fetch(`${engine.run}${runs(profile)}/${encodeURIComponent(run)}/events`,{headers:{Authorization:`Bearer ${engine.key}`},signal:AbortSignal.timeout(120000)});
 const text=await response.text();
 return [...text.matchAll(/^data: (.*)$/gm)].flatMap(([,data])=>{ try { const event=JSON.parse(data); return typeof event?.event==='string'?[event.event]:[]; } catch { return []; } });
}

// A viewer of the chat, as the Desktop is one: viewer.py inside the Engine's container, where the gateway's socket is.
function viewer(profile,session,listen,stopAfter) {
 if(!engine.container) fail('watch the chat as a viewer','no ENGINE_CONTAINER');
 const child=spawn('docker',['exec','-i','-u','10000',engine.container,'/opt/hermes/.venv/bin/python','-',
  profile,session,String(listen),...(stopAfter===undefined?[]:[String(stopAfter)])]);
 let out=''; let err='';
 child.stdout.on('data',data=>{ out+=data; });
 child.stderr.on('data',data=>{ err+=data; });
 child.stdin.end(readFileSync(new URL('./viewer.py',import.meta.url)));
 const done=new Promise(resolve=>child.on('close',code=>resolve(code)));
 const attached=()=>until('the viewer attaches to the chat',async()=>/^ATTACHED (\{.*\})$/m.exec(out)?.[1]??(err.includes('Traceback')?fail('the viewer attaches',err.slice(-600)):null),{timeout:120000,every:100}).then(JSON.parse);
 const frames=()=>[...out.matchAll(/^FRAME ([\d.]+) (\{.*\})$/gm)].map(([,at,json])=>({at:Number(at),frame:JSON.parse(json)}));
 const stop=()=>{ const hit=/^STOP (\{.*\})$/m.exec(out); return hit?JSON.parse(hit[1]):null; };
 return {done,attached,frames,stop,out:()=>out,err:()=>err};
}
// A frame's event type: the gateway's frames are JSON-RPC notifications `event` with `params.type`.
const typeOf=({frame})=>frame?.params?.type??frame?.method??'?';
const kinds=list=>{ const seen=[]; for(const one of list.map(typeOf)) if(seen.at(-1)?.type===one) seen.at(-1).count++; else seen.push({type:one,count:1}); return seen.map(one=>one.count>1?`${one.type}×${one.count}`:one.type).join(', '); };

// The Engine's listening sockets, read from the kernel's own table inside its container: `address:port` of each.
const listening=()=>docker('exec',engine.container,'sh','-c','awk \'$4=="0A"{print $2}\' /proc/net/tcp').split('\n').filter(Boolean).map(hex=>{
 const [ip,port]=hex.split(':');
 return `${[6,4,2,0].map(at=>Number.parseInt(ip.slice(at,at+2),16)).join('.')}:${Number.parseInt(port,16)}`;
});
// One request made from the fake model's container, a neighbour on the Engine's network, as gtmworks's app is one.
const neighbour=engine.container.replace(/-engine$/,'-model');
const fromNeighbour=script=>docker('exec',neighbour,'node','-e',script);

await main(async()=>{
 say(`engine ${imageLine()}`);
 await makeProfile(ALPHA);
 await rpc('profiles.configure',{name:ALPHA,ui_meta:{'hermes-bots':{title:'Alpha Writer'}},description:'Alpha Writer: the probe\'s alpha'});
 const made=await must('make alpha\'s Bot Chat',api(`/p/${ALPHA}/api/sessions`,{method:'POST',body:{title:'Bot Chat'}}));
 const chat=made.id??made.session_id??made.session?.id;
 if(typeof chat!=='string') fail('make alpha\'s Bot Chat',JSON.stringify(made).slice(0,300));
 say(`alpha's Bot Chat: ${chat}`);

 // 1. A turn with a tool call and a reply, started as gtmworks starts it (the Run API), watched by a viewer.
 {
  const tag=mark();
  const watch=viewer(ALPHA,chat,20);
  const snap=await watch.attached();
  const run=await startRun(ALPHA,`Message from Mona: list the skills ${tag}.\nDELAY 2\nCALL skills_list {}\nREPLY the skills are listed ${tag}`,{session_id:chat});
  const events=runEvents(ALPHA,run.run_id);
  const done=await waitRun(ALPHA,run.run_id);
  await watch.done;
  const frames=watch.frames(); const types=frames.map(typeOf);
  const own=await events;
  say(`question 1: the viewer attached (running ${snap.running}, prompts ${JSON.stringify(snap.prompts)}); the Run ended ${done.status}`);
  say(`question 1: the Run's own event stream: ${JSON.stringify(own)}`);
  say(`question 1: the viewer was sent ${frames.length} frames: ${kinds(frames)}`);
  const tool=frames.find(one=>typeOf(one)==='tool.start')?.frame.params.payload;
  const reply=frames.find(one=>typeOf(one)==='message.complete')?.frame.params.payload;
  say(`question 1: its tool.start names ${JSON.stringify({name:tool?.name,tool_call_id:tool?.tool_call_id,args:tool?.args})}; its message.complete carries ${JSON.stringify({text:reply?.text,outcome:reply?.outcome})}`);
  const live=['message.start','agent.step','tool.generating','tool.start','tool.complete','message.delta','message.complete'].every(type=>types.includes(type));
  record('1-live-steps',live&&own.length===1&&own[0]==='run.completed'&&reply?.text===`the skills are listed ${tag}`,
   'a viewer on the gateway\'s socket is sent a Bot Chat turn\'s Steps as they happen (message.start, agent.step, tool.generating, tool.start, tool.complete, message.delta, message.complete), for a turn started on the Run API, while that Run\'s own stream carries only run.completed');
 }

 // 2. Stop: a slow turn, and the viewer's own `session.interrupt` two seconds after its first frame.
 {
  const tag=mark();
  const before=(await messages(ALPHA,chat)).length;
  const watch=viewer(ALPHA,chat,12,2);
  await watch.attached();
  const started=Date.now();
  const run=await startRun(ALPHA,`Message from Mona: a long job ${tag}.\nDELAY 20\nREPLY the long job is done ${tag}`,{session_id:chat});
  const done=await waitRun(ALPHA,run.run_id,{timeout:60000});
  const ended=Date.now()-started;
  await watch.done;
  const frames=watch.frames(); const stop=watch.stop();
  const closing=frames.find(one=>typeOf(one)==='message.complete')?.frame.params.payload;
  say(`question 2: the viewer's session.interrupt, sent with the turn's execution generation ${stop?.execution_generation}, answered ${JSON.stringify({execution_state:stop?.answer?.execution_state,error:stop?.answer?.error})}`);
  say(`question 2: the Run ended ${done.status} after ${seconds(ended)} (its model was to take 20 s); the viewer's frames: ${kinds(frames)}`);
  say(`question 2: its message.complete: ${JSON.stringify({text:closing?.text,outcome:closing?.outcome})}`);
  await sleep(22000);
  const after=(await messages(ALPHA,chat)).slice(before);
  const said=after.map(one=>`${one.role}:${String(typeof one.content==='string'?one.content:JSON.stringify(one.content)).split('\n')[0].slice(0,120)}`);
  say(`question 2: 22 s later, past the model's 20 s, the chat holds ${after.length} new messages: ${JSON.stringify(said)}`);
  record('2-stop',done.status==='cancelled'&&ended<10000&&!!stop&&!stop.answer?.error&&!after.some(one=>one.role==='assistant'&&String(one.content).includes(`the long job is done ${tag}`)),
   'the viewer\'s session.interrupt stops a Bot Chat turn started on the Run API: the turn ends within a second, its Run reads cancelled, and the reply the model would have given never arrives (the Run\'s own /stop only ends the Run while the turn finishes: docs/engine-probes/bot-mode.md, question 2)');
 }

 // 3. A viewer that arrives while a turn is already running: a Member who opens the chat mid-turn, or comes back to it.
 {
  const tag=mark();
  const run=await startRun(ALPHA,`Message from Mona: a slow list ${tag}.\nDELAY 6\nCALL skills_list {}\nREPLY listed late ${tag}`,{session_id:chat});
  await sleep(2500);
  const watch=viewer(ALPHA,chat,20);
  const snap=await watch.attached();
  const done=await waitRun(ALPHA,run.run_id,{timeout:60000});
  await watch.done;
  const frames=watch.frames(); const types=frames.map(typeOf);
  say(`question 3: a viewer attaching 2.5 s into a turn read running ${snap.running}, generation ${snap.execution_generation}, last_sequence ${snap.last_sequence}; the Run ended ${done.status}`);
  say(`question 3: it was then sent ${frames.length} frames: ${kinds(frames)}`);
  record('3-late-viewer',snap.running===true&&['tool.start','tool.complete','message.complete'].every(type=>types.includes(type))&&done.status==='completed',
   'a turn does not depend on a viewer: it runs with none attached, a viewer that attaches mid-turn reads running true and is sent every Step from then on, and the turn ends the same');
 }

 // 5. gtmworks's own way in (#2081): the plugin's `team-chat-watch` route on the management listener, called as gtmworks's
 // server calls it, with a profile name and the Engine's key. It is the viewer of question 1 made a route, so what it relays
 // is what the viewer is sent, and what it refuses is what a caller must not reach.
 {
  const url=(profile,key=engine.key)=>`${engine.manage.replace(/^http/,'ws')}/api/plugins/gtmworks/team-chat-watch?token=${encodeURIComponent(key)}&profile=${encodeURIComponent(profile)}`;
  // A socket of the route: what it sent as frames, how it closed, and a way to send one call.
  const dial=(profile,key)=>{
   const seen={frames:[],code:null,reason:'',opened:false}; const socket=new WebSocket(url(profile,key));
   const closed=new Promise(resolve=>{ socket.onclose=close=>{ seen.code=close.code; seen.reason=close.reason; resolve(seen); }; socket.onerror=()=>{}; });
   socket.onopen=()=>{ seen.opened=true; };
   socket.onmessage=message=>{ try { seen.frames.push(JSON.parse(message.data)); } catch { /* not a frame */ } };
   return {seen,socket,closed,types:()=>seen.frames.map(frame=>frame?.params?.type??(frame?.error?'error':'?'))};
  };
  // A profile with no Bot Chat: the Engine holds it, so the route accepts and then closes it with its own reason.
  await makeProfile('beta');
  const refusedKey=dial(ALPHA,'not-the-engines-key');
  await Promise.race([refusedKey.closed,sleep(10000)]);
  const refusedProfile=dial('nobody-at-all');
  await Promise.race([refusedProfile.closed,sleep(10000)]);
  const refusedName=dial('../../etc');
  await Promise.race([refusedName.closed,sleep(10000)]);
  const noChat=dial('beta');
  await Promise.race([noChat.closed,sleep(10000)]);
  say(`question 5: a wrong key ${refusedKey.seen.opened?`was let in (frames ${JSON.stringify(refusedKey.types())})`:'never opened'}; a profile the Engine does not hold ${refusedProfile.seen.opened?'was let in':'never opened'} (the Engine's own 404 before the route); a name that is no profile id ${refusedName.seen.opened?'was let in':'never opened'} (its 400); a profile with no Bot Chat ${noChat.seen.opened?'opened':'never opened'} and was closed ${noChat.seen.code} ${JSON.stringify(noChat.seen.reason)} with ${noChat.seen.frames.length} frames`);

  const tag=mark();
  const route=dial(ALPHA);
  const attached=await until('the route sends watch.attached',async()=>route.seen.frames.find(frame=>frame?.params?.type==='watch.attached')??null,{timeout:60000,every:100});
  // Any method a caller sends is refused, and a session a caller names is never used.
  route.socket.send(JSON.stringify({id:1,method:'session.interrupt',params:{session_id:chat}}));
  route.socket.send(JSON.stringify({id:2,method:'session.resume',params:{session_id:'local-someone-elses'}}));
  const run=await startRun(ALPHA,`Message from Mona: list the skills ${tag}.\nDELAY 2\nCALL skills_list {}\nREPLY the skills are listed ${tag}`,{session_id:chat});
  const done=await waitRun(ALPHA,run.run_id);
  await until('the route relays the turn\'s end',async()=>route.seen.frames.some(frame=>frame?.params?.type==='message.complete'),{timeout:60000,every:100});
  const refused=[1,2].map(id=>route.seen.frames.find(frame=>frame.id===id)?.error?.message);
  const types=route.types(); const startFrame=route.seen.frames.find(frame=>frame?.params?.type==='tool.start')?.params;
  const endFrame=route.seen.frames.find(frame=>frame?.params?.type==='message.complete')?.params;
  route.socket.close(); await route.closed;
  say(`question 5: the route sent watch.attached ${JSON.stringify(attached.params.payload)}, then ${route.seen.frames.length-1} frames: ${kinds(route.seen.frames.filter(frame=>frame?.params).map(frame=>({frame})))}`);
  say(`question 5: its tool.start carries ${JSON.stringify({tool_call_id:startFrame?.payload?.tool_call_id,name:startFrame?.payload?.name,seq:typeof startFrame?.seq,generation:typeof startFrame?.execution_generation})}; its message.complete ${JSON.stringify({text:endFrame?.payload?.text,outcome:endFrame?.payload?.outcome})}; the Run ended ${done.status}`);
  say(`question 5: a call to session.interrupt was answered ${JSON.stringify(refused[0])} and one to session.resume of another session ${JSON.stringify(refused[1])}`);
  const alone=route.seen.frames.filter(frame=>frame?.params&&frame.params.session_id&&frame.params.session_id!==chat).length;
  // A Member who comes mid-turn: the route attaches while a turn runs and replays the stream from its start, which already holds
  // the earlier turns of the chat, so only the running turn's own frames (its execution generation) may be sent.
  const slow=await startRun(ALPHA,`Message from Mona: a slow list ${tag}.\nDELAY 6\nCALL skills_list {}\nREPLY listed late ${tag}`,{session_id:chat});
  await sleep(2500);
  const late=dial(ALPHA);
  const lateState=await until('the route attaches to a running turn',async()=>late.seen.frames.find(frame=>frame?.params?.type==='watch.attached')??null,{timeout:60000,every:100});
  const slowDone=await waitRun(ALPHA,slow.run_id,{timeout:60000});
  await until('the route relays the running turn\'s end',async()=>late.seen.frames.some(frame=>frame?.params?.type==='message.complete'),{timeout:60000,every:100});
  late.socket.close(); await late.closed;
  const lateTypes=late.types();
  const generations=[...new Set(late.seen.frames.map(frame=>frame?.params?.execution_generation).filter(one=>one!==undefined&&one!==null))];
  say(`question 5: a route attaching 2.5 s into a turn was told ${JSON.stringify(lateState.params.payload)}, then ${late.seen.frames.length-1} frames: ${kinds(late.seen.frames.filter(frame=>frame?.params).map(frame=>({frame})))}; the generations of its frames: ${JSON.stringify(generations)}; the Run ended ${slowDone.status}`);
  const joined=lateState.params.payload.running===true&&lateState.params.payload.replayed===true&&generations.length===1&&generations[0]===lateState.params.payload.execution_generation
   &&['message.start','tool.start','tool.complete','message.complete'].every(type=>lateTypes.includes(type))&&slowDone.status==='completed';
  record('5-route',!refusedKey.seen.opened&&!refusedProfile.seen.opened&&!refusedName.seen.opened&&noChat.seen.code===4004&&noChat.seen.reason==='no_chat'&&noChat.seen.frames.length===0
   &&attached.params.payload.running===false&&['tool.start','tool.complete','message.delta','message.complete'].every(type=>types.includes(type))
   &&typeof startFrame?.payload?.tool_call_id==='string'&&endFrame?.payload?.text===`the skills are listed ${tag}`&&endFrame?.payload?.outcome==='completed'
   &&refused.every(one=>one==='method_not_named')&&alone===0&&done.status==='completed'&&joined,
   'gtmworks\'s plugin route attaches to a profile\'s Bot Chat as the Engine\'s own viewer: it never accepts a wrong key, a profile the Engine does not hold or a name that is no profile id (the Engine\'s own gate answers those before the route), closes a profile with no Bot Chat with 4004 no_chat and no frame, sends watch.attached and then the chat\'s own frames (tool.start with its call id, tool.complete, message.delta, message.complete with its outcome) and no other session\'s, and answers any method a caller sends, and a session a caller names, with method_not_named; attached mid-turn it replays the running turn from its first frame and no earlier turn\'s');
 }

 // 6. "/" in the Team chat (#4476, ADR 0090): the route's `command` call, by the Engine's own names, on the route's own chat.
 // Every command the gate says fits a Team chat is run, and every one it says the Engine refuses there, so the file's words
 // and the Engine's answers are held together (lib/engine-commands.mjs, `team`).
 {
  const socket=new WebSocket(`${engine.manage.replace(/^http/,'ws')}/api/plugins/gtmworks/team-chat-watch?token=${encodeURIComponent(engine.key)}&profile=${ALPHA}`);
  const frames=[]; const waiting=new Map(); let nextCall=100;
  socket.onmessage=message=>{ const frame=JSON.parse(message.data); frames.push(frame); waiting.get(frame.id)?.(frame); };
  await until('the route sends watch.attached',async()=>frames.some(frame=>frame?.params?.type==='watch.attached'),{timeout:60000,every:100});
  const call=params=>new Promise((resolve,reject)=>{
   const id=nextCall++; const timer=setTimeout(()=>reject(new Error(`command ${JSON.stringify(params)}: no answer in 45 s`)),45000);
   waiting.set(id,frame=>{ clearTimeout(timer); waiting.delete(id); resolve(frame); });
   socket.send(JSON.stringify({id,method:'command',params}));
  });
  const run=(name,arg='')=>call({name:name.replace(/^\//,''),arg});
  const kindOf=frame=>frame.error?`refused ${frame.error.message}`:directiveOf(frame.result).state;
  const brief=frame=>frame.error?`refused ${frame.error.code} ${frame.error.message}`:JSON.stringify(frame.result).slice(0,160);

  const catalogue=await rpc('commands.catalog',{profile:ALPHA});
  const listed=(catalogue.pairs??[]).map(([name])=>name);
  const skill=`probe-team-skill-${mark()}`;
  await must('add a Skill to alpha',manage(`/api/skills${q(ALPHA)}`,{method:'POST',body:{name:skill,content:`---\nname: ${skill}\ndescription: The probe's Skill.\n---\n\nSay that the Skill was read.\n`}}));
  // The Engine answers the catalogue it holds and reads the disk again behind that answer (tui_gateway/command_discovery.py
  // command_catalog), so the reads of the first few seconds after a Skill is added may be the older one.
  let reads=0;
  const added=await until('the added Skill is in the catalogue',async()=>{ reads++; return ((await rpc('commands.catalog',{profile:ALPHA})).pairs??[]).some(([name])=>name===`/${skill}`); },{timeout:30000,every:1000});
  say(`question 6: the catalogue answers ${listed.length} names; a Skill added since is in it with no restart, at read ${reads}, a second apart`);

  const invoked=await run(skill,'for March'); const told=await run('/version'); const planned=await run('/plan','the launch week');
  const learned=await run('/learn','how we write a caption'); const learnedHere=await run('/learn');
  const drawn=[invoked,planned,learned,learnedHere].map(frame=>commandInvocationText(directiveOf(frame.result).message??''));
  say(`question 6: a Skill answered ${kindOf(invoked)}; /version ${brief(told)}; /plan ${kindOf(planned)}; /learn ${kindOf(learned)}`);
  say(`question 6: what each message is drawn as: ${JSON.stringify(drawn)}`);

  const by=team=>Object.entries(commandRoles).flatMap(([name,entry])=>entry.team===team&&listed.includes(name)?[name]:[]);
  const fits=[]; for(const name of by('fits')) fits.push([name,kindOf(await run(name))]);
  const refusedHere=[]; for(const name of by('refused')) refusedHere.push([name,kindOf(await run(name))]);
  // The parts of a listed command the Engine refuses, and the useful forms of the two left out as `empty`.
  for(const [name,arg] of [['/platforms','pause telegram'],['/platforms','resume telegram'],['/skills','search brand'],['/suggestions','catalog'],['/suggestions','accept 1']]) refusedHere.push([`${name} ${arg.split(' ')[0]}`,kindOf(await run(name,arg))]);
  say(`question 6: the commands that fit a Team chat: ${fits.map(each=>each.join(' ')).join('; ')}`);
  say(`question 6: the ones left out because the Engine refuses them there: ${refusedHere.map(each=>each.join(' ')).join('; ')}`);

  // What a command answers goes to its caller alone: another viewer of the chat is sent none of it, and the session keeps none.
  const other=viewer(ALPHA,chat,6); await other.attached(); const kept=(await messages(ALPHA,chat)).length;
  const alone=directiveOf((await run('/version')).result).output??''; const line=alone.split('\n')[0];
  await other.done; const heard=other.frames().filter(one=>JSON.stringify(one.frame).includes(line)).length; const grew=(await messages(ALPHA,chat)).length-kept;
  say(`question 6: /version run beside another viewer: ${heard} of its ${other.frames().length} frames hold the answer, and the session has ${grew} new messages`);

  const named=await call({name:'version',session_id:'local-someone-elses'}); const method=await call({name:'session.resume'}); const spelled=await call({name:'../version now'});
  say(`question 6: a caller that names a session is answered ${brief(named)}; one that names a method as the command ${brief(method)}; a malformed name ${brief(spelled)}`);

  const slow=await startRun(ALPHA,`Message from Mona: a slow job ${mark()}.\nDELAY 8\nREPLY the slow job is done`,{session_id:chat});
  await until('the turn starts',async()=>frames.findLast(frame=>frame?.params?.type==='message.start')??null,{timeout:60000,every:100});
  const busy=await run('/plan','the launch week'); const running=await run(skill); const read=await run('/version');
  const during=await waitRun(ALPHA,slow.run_id,{timeout:60000});
  say(`question 6: while a turn runs, /plan answered ${brief(busy)}; the Skill ${kindOf(running)}; /version ${kindOf(read)}; the turn ended ${during.status}`);
  socket.close();
  record('6-commands',added&&kindOf(told)==='output'
   &&JSON.stringify(drawn)===JSON.stringify([`/${skill} for March`,'/plan the launch week','/learn how we write a caption','/learn'])
   &&fits.length>10&&fits.every(([,kind])=>['output','send'].includes(kind))&&refusedHere.every(([,kind])=>kind==='refused unsupported_command')
   &&line.length>5&&heard===0&&grew===0&&named.error?.message==='params'&&method.error?.message==='unsupported_command'&&spelled.error?.message==='name'
   &&/^⏳ Agent is running\b/.test(directiveOf(busy.result).output??'')&&kindOf(running)==='send'&&kindOf(read)==='output'&&during.status==='completed',
   'the route\'s command call runs a Skill, a command that answers words and one that writes a message on the profile\'s own Bot Chat; every command the gate says fits is answered there and every one it leaves out as refused is refused; a command\'s words go to its caller alone, no other viewer and not the session; a caller that names a session, a method or a malformed name is refused; while a turn runs a Skill still answers its message and /plan answers that the Agent is running');
 }

 // 7. A goal and a loop in the Team chat (#5069, ADR 0097): set through the route's `command` call, read and acted on through
 // its `control` call, and stopped through its `interrupt`. The stand-in model answers the goal's judge that there
 // is more to do, so a goal goes on until it is paused, cleared or stopped.
 {
  const dialled=async()=>{
   const socket=new WebSocket(`${engine.manage.replace(/^http/,'ws')}/api/plugins/gtmworks/team-chat-watch?token=${encodeURIComponent(engine.key)}&profile=${ALPHA}`);
   const frames=[]; const waiting=new Map(); let nextCall=1;
   socket.onmessage=message=>{ const frame=JSON.parse(message.data); if(frame.params) frames.push({at:Date.now(),...frame.params}); waiting.get(frame.id)?.(frame); };
   await until('the route sends watch.attached',async()=>frames.some(one=>one.type==='watch.attached'),{timeout:60000,every:100});
   const call=(method,params={})=>new Promise((resolve,reject)=>{
    const id=nextCall++; const timer=setTimeout(()=>reject(new Error(`${method} ${JSON.stringify(params)}: no answer in 45 s`)),45000);
    waiting.set(id,frame=>{ clearTimeout(timer); waiting.delete(id); resolve(frame); });
    socket.send(JSON.stringify({id,method,params}));
   });
   return {frames,call,close:()=>socket.close()};
  };
  const mona=await dialled(); const omar=await dialled();
  const act=async action=>{ const got=await mona.call('control',{action}); if(got.error) fail(`control ${action}`,JSON.stringify(got.error)); return got.result.control; };
  const read=async()=>{ const got=await omar.call('control'); if(got.error) fail('control',JSON.stringify(got.error)); return got.result.control; };
  const typed=async(name,arg)=>{ const got=await mona.call('command',{name,arg}); if(got.error) fail(`/${name}`,JSON.stringify(got.error)); return directiveOf(got.result); };
  const started=()=>mona.frames.filter(one=>one.type==='message.start');
  const ended=()=>mona.frames.filter(one=>one.type==='message.complete').length;
  const idle=()=>until('the chat is idle',async()=>started().length===ended(),{timeout:60000});
  // Rows the Engine wrote since `from`, by their first line, and how each is stored.
  const rows=async from=>(await messages(ALPHA,chat)).slice(from).filter(one=>one.role==='user');
  // The newest message the Engine wrote for a goal or a loop: stored as its Turn runs, a moment after the Turn's first frame.
  const wrote=from=>until('the Engine\'s own message is stored',async()=>(await rows(from)).findLast(one=>/^\[(?:Continuing toward your standing goal|\/loop wakeup)/.test(String(one.content)))??null);
  const shape=one=>({first:String(one.content).split('\n')[0].slice(0,90),display_kind:one.display_kind??null,display_metadata:one.display_metadata??null});
  const send=text=>startRun(ALPHA,text,{session_id:chat});
  const goalFrom=async(words,more='')=>{ const got=await typed('goal',`${words}${more}`); if(got.state!=='send') fail('/goal answers a message to send',JSON.stringify(got).slice(0,300)); return send(`Message from Mona: ${got.message}`); };
  const nothing=await read();
  say(`question 7: with nothing set the route reads ${JSON.stringify({goal:nothing.goal,loop:nothing.loop})}`);

  // A goal: the Engine begins its next Turn by itself, and the second viewer is told of each change.
  // The Engine puts a goal's words on one line, where the stand-in model reads no order: every Turn from here on that says none takes 5 s.
  await waitRun(ALPHA,(await send('Message from Mona: take your time.\nLATER DELAY 5\nREPLY I will')).run_id,{timeout:60000}); await idle();
  let from=(await messages(ALPHA,chat)).length; let turns=started().length; const updatesBefore=omar.frames.filter(one=>one.type==='session.control.update').length;
  await goalFrom(`write the launch copy ${mark()}`);
  await until('the goal begins its next Turn with nobody writing',async()=>started().length>=turns+2);
  const goal=(await read()).goal; const own=await wrote(from);
  say(`question 7: a goal's second Turn began with nobody writing; the goal reads ${JSON.stringify(goal)}`);
  say(`question 7: its message.start carries ${JSON.stringify(started().at(-1).payload)}; the message the Engine wrote is stored as ${JSON.stringify(shape(own))}`);
  // Stop during the goal's own Turn.
  const stopped=await mona.call('interrupt',{execution_generation:started().at(-1).execution_generation}); await idle();
  turns=started().length; await sleep(8000);
  const afterStop=(await read()).goal; const goalHeld=started().length===turns&&afterStop?.status==='paused';
  say(`question 7: a Stop in the goal's Turn answered ${JSON.stringify(stopped.error??{execution_state:stopped.result.execution_state})}; 8 s later ${started().length-turns} Turns had begun and the goal reads ${afterStop?.status} (${afterStop?.paused_reason})`);
  // Resume: the route sends the Engine's own message on.
  from=(await messages(ALPHA,chat)).length;
  const resumed=(await act('goal.resume')).goal; await until('the resumed goal begins a Turn',async()=>started().length>turns,{timeout:30000});
  const resumedRow=await wrote(from);
  say(`question 7: goal.resume read ${resumed?.status}, and a Turn began; its message is stored as ${JSON.stringify(shape(resumedRow))}`);
  // A Member's message while the goal is worked on, answered, with the goal going on after it.
  const beside=await send(`Message from Mona: what is the date ${mark()}?\nREPLY it is Tuesday`); const answered=await waitRun(ALPHA,beside.run_id,{timeout:60000});
  const texts=mona.frames.filter(one=>one.type==='message.complete').map(one=>one.payload?.text); 
  const lastOfHis=mona.frames.findLastIndex(one=>one.type==='message.complete'&&one.payload?.text==='it is Tuesday');
  await until('the goal goes on after a Member\'s message',async()=>mona.frames.slice(lastOfHis).some(one=>one.type==='message.start'),{timeout:40000}); const wentOn=(await read()).goal;
  say(`question 7: a Member's message sent meanwhile ended ${answered.status} and was answered ${texts.includes('it is Tuesday')}; the goal then reads ${wentOn?.status}, Turn ${wentOn?.turns_used} of ${wentOn?.max_turns}`);
  // Paused and resumed by the typed command: its message goes on from the route, and none comes back to be sent as the Member's.
  await typed('goal','pause'); await idle(); from=(await messages(ALPHA,chat)).length; turns=started().length;
  const typedPaused=(await read()).goal; const typedResume=await typed('goal','resume');
  await until('the goal resumed by its command begins a Turn',async()=>started().length>turns,{timeout:30000}); const typedRow=await wrote(from); const typedGoal=(await read()).goal;
  say(`question 7: a typed /goal pause reads ${typedPaused?.status}; a typed /goal resume answered ${JSON.stringify(typedResume)}, reads ${typedGoal?.status}, and a Turn began; its message is stored as ${JSON.stringify(shape(typedRow))}`);
  // An act for a goal set at another moment: one that took the place of the one a person saw.
  const other=await mona.call('control',{action:'goal.clear',created_at:typedGoal.created_at-1}); const kept=(await read()).goal;
  say(`question 7: goal.clear for a goal set at another moment answered ${JSON.stringify(other.error??other.result)}, and the goal reads ${kept?.status}`);
  const paused=(await mona.call('control',{action:'goal.pause',created_at:typedGoal.created_at})).result?.control?.goal; await idle(); const cleared=(await act('goal.clear')).goal;
  say(`question 7: goal.pause reads ${paused?.status}; goal.clear reads ${JSON.stringify(cleared)}`);
  // A goal with a completion contract: what its messages open with.
  from=(await messages(ALPHA,chat)).length; turns=started().length;
  await goalFrom(`the page is live ${mark()}`,'\nverify: the page answers 200\nboundaries: one page only');
  await until('the goal with a contract begins its next Turn',async()=>started().length>=turns+2);
  const contract=(await read()).goal; const contractRow=await wrote(from); await act('goal.clear'); await idle();
  say(`question 7: a goal with a completion contract reads ${JSON.stringify(contract?.contract)}; the message the Engine wrote is stored as ${JSON.stringify(shape(contractRow))}`);

  // A loop: its runs begin by themselves, and it waits while a goal is active.
  from=(await messages(ALPHA,chat)).length; turns=started().length;
  const set=await typed('loop',`30s --times 5 count the visitors ${mark()}\nDELAY 6`);
  await until('the loop begins its first run with nobody writing',async()=>started().length>turns,{timeout:60000}); await idle();
  const loop=(await read()).loop; const loopRow=await wrote(from);
  say(`question 7: /loop answered ${JSON.stringify(set.output?.split('\n')[0])}; the loop reads ${JSON.stringify(loop)}`);
  say(`question 7: the message the Engine wrote for its run is stored as ${JSON.stringify(shape(loopRow))}`);
  const loopPaused=(await act('loop.pause')).loop; const loopResumed=(await act('loop.resume')).loop;
  // The Engine's own interrupt in a loop's run, with nothing of gtmworks's round it: what it does to the loop.
  turns=started().length; const bare=viewer(ALPHA,chat,45,1);
  await until('a viewer\'s own interrupt lands in a run of the loop',async()=>bare.stop(),{timeout:60000}); await idle(); await sleep(2000);
  const loopAfterBare=(await read()).loop; if(loopAfterBare?.status!=='active') await act('loop.resume');
  say(`question 7: the Engine's own session.interrupt in a loop's run answered ${JSON.stringify({execution_state:bare.stop()?.answer?.execution_state,error:bare.stop()?.answer?.error})}, and the loop then reads ${loopAfterBare?.status}`);
  // A Stop through the route in a loop's run: the route pauses the loop.
  turns=started().length; await until('the resumed loop begins a run',async()=>started().length>turns,{timeout:60000});
  await mona.call('interrupt',{execution_generation:started().at(-1).execution_generation}); await idle();
  turns=started().length; await sleep(40000);
  const loopAfterStop=(await read()).loop; const loopHeld=started().length===turns&&loopAfterStop?.status==='paused';
  say(`question 7: loop.pause reads ${loopPaused?.status}, loop.resume ${loopResumed?.status}; after a Stop in a run, 40 s later (its interval is ${loopAfterStop?.interval_seconds} s) ${started().length-turns} Turns had begun and the loop reads ${loopAfterStop?.status}`);
  const loopStopped=(await act('loop.stop')).loop;
  // A loop with a stop condition, its wait for an active goal, and the end its Agent says.
  from=(await messages(ALPHA,chat)).length; turns=started().length;
  await typed('loop',`30s check the page ${mark()} --until the page is live`);
  await until('the loop with a stop condition begins its run',async()=>started().length>turns,{timeout:60000}); await idle();
  const untilLoop=(await read()).loop; const untilRow=await wrote(from);
  await goalFrom(`tidy the page ${mark()}`); const waits=(await read()).loop; await act('goal.clear'); const stoppedToo=(await act('loop.stop')).loop; await idle();
  say(`question 7: loop.stop reads ${JSON.stringify(loopStopped)}; a loop with a stop condition reads until ${JSON.stringify(untilLoop?.until)}, stored as ${JSON.stringify(shape(untilRow))}; while a goal is active it reads deferred_by_goal ${waits?.deferred_by_goal}`);

  const refused=[]; for(const params of [{action:'goal.edit'},{action:'heartbeat.stop'},{action:'goal.pause',session_id:'local-someone-elses'},{method:'session.control'},{action:null}]) refused.push((await mona.call('control',params)).error?.message??'taken');
  const updates=omar.frames.filter(one=>one.type==='session.control.update').slice(updatesBefore);
  say(`question 7: an action not named, a session, a method and no action's name are answered ${JSON.stringify(refused)}`);
  // Each state a change leaves, as the second viewer was sent it.
  const told=['goal active','goal paused','goal null','loop active','loop paused','loop null'].filter(state=>updates.some(({payload})=>{ const [kind,is]=state.split(' '); const one=payload?.control?.[kind]; return one!==undefined&&(one?.status??'null')===is; }));
  say(`question 7: the second viewer was sent ${updates.length} session.control.update frames, the first with ${JSON.stringify(Object.keys(updates[0]?.payload?.control??{}))}, and told ${JSON.stringify(told)}`);
  const left=await read(); mona.close(); omar.close();
  record('7-goal-loop',nothing.goal===null&&nothing.loop===null&&goal?.status==='active'&&stopped.result?.execution_state==='running'&&goalHeld&&resumed?.status==='active'&&answered.status==='completed'&&wentOn?.status==='active'&&texts.includes('it is Tuesday')
   &&typedPaused?.status==='paused'&&typedResume.state==='output'&&typedGoal?.status==='active'&&standingTurn(typedRow)?.kind==='goal'&&typedRow?.display_kind==='hidden'
   &&other.error?.message==='replaced'&&kept?.status==='active'&&typeof loop?.created_at==='number'&&paused?.status==='paused'&&cleared===null&&[own,resumedRow,contractRow].every(one=>standingTurn(one)?.kind==='goal')
   &&loop?.ticks_fired===1&&loop?.times===5&&/^\[\/loop wakeup #1, every 30s\]\n/.test(String(loopRow?.content))&&loopPaused?.status==='paused'&&loopResumed?.status==='active'&&bare.stop()?.answer?.execution_state!=='idle'&&!bare.stop()?.answer?.error&&loopAfterBare?.status==='active'&&loopHeld&&loopStopped===null
   &&untilLoop?.until==='the page is live'&&standingTurn(untilRow)?.run===1&&standingTurn(loopRow)?.run===1&&waits?.deferred_by_goal===true&&stoppedToo===null
   &&JSON.stringify(refused)===JSON.stringify(['action','action','params','params','action'])&&told.length===6&&left.goal===null&&left.loop===null,
   'a goal and a loop set on a Bot Chat begin their next Turn with nobody writing; the route\'s control call reads both and runs each of the six actions, and refuses any other, a session or a method; every change reaches a second viewer as session.control.update; a Stop through the route pauses the goal (the Engine, told hold_queue false) and the loop (the route), and no Turn begins until Resume; a Member\'s message meanwhile is answered and the goal goes on after it');
 }

 // 4. The way in from outside the Engine's container. The gateway's own listener is private by default; Hermes's own
 // setting for a client on another machine is its Webapp (`webapp.enabled`), whose listener is that same listener.
 {
  const before=listening();
  say(`question 4: the Engine listens on ${JSON.stringify(before)} (the Run API on 8642 and the management listener on 9119 at the network's address; the gateway's own listener on loopback)`);
  docker('exec','-u','10000',engine.container,'sh','-c','printf "webapp:\\n  enabled: true\\n  host: 0.0.0.0\\n  port: 9120\\n" >> /opt/data/config.yaml');
  await restartEngine();
  const bound=await until('the gateway binds its Webapp listener',async()=>listening().find(one=>one.endsWith(':9120'))??null,{timeout:120000,every:2000});
  const address=docker('inspect','-f','{{range .NetworkSettings.Networks}}{{.IPAddress}} {{end}}',engine.container).split(' ')[0];
  const stored=docker('exec','-u','10000',engine.container,'cat','/opt/data/webapp/session-token');
  const ask=key=>JSON.parse(fromNeighbour(`fetch("http://${address}:9120/api/profiles",{headers:{Authorization:"Bearer ${key}"}}).then(async r=>console.log(JSON.stringify({status:r.status,body:(await r.text()).slice(0,160)})),e=>console.log(JSON.stringify({status:0,body:String(e)})))`));
  const dial=key=>fromNeighbour(`const s=new WebSocket("ws://${address}:9120/api/ws?token=${key}");const t=setTimeout(()=>{console.log("no answer");process.exit(0)},8000);s.onopen=()=>{console.log("opened");clearTimeout(t);s.close();process.exit(0)};s.onerror=()=>{console.log("refused");clearTimeout(t);process.exit(0)}`);
  // The listener answers 503 gateway_not_ready until the restarted gateway is up; the answer after that is the gate's.
  const withKey=await until('the Webapp listener answers',async()=>{ const got=ask(engine.key); return got.status===503||got.status===0?null:got; },{timeout:180000,every:2000});
  const withStored=ask(stored);
  const socketKey=dial(engine.key); const socketStored=dial(stored);
  say(`question 4: with webapp.enabled on a wildcard bind the gateway's listener is ${bound}; GET /api/profiles there with the Engine's key answered ${withKey.status} ${withKey.body}; with the Webapp's own stored browser credential ${withStored.status}`);
  say(`question 4: /api/ws?token= on that listener: the Engine's key ${socketKey}, the stored browser credential ${socketStored}`);
  record('4-webapp-gate',before.some(one=>one.startsWith('127.0.0.1:'))&&withKey.status===200&&withStored.status===401&&socketKey==='opened'&&socketStored==='refused',
   'the gateway\'s own listener is on loopback unless Hermes\'s Webapp is turned on, and a Webapp bound where another container reaches it takes the Engine\'s own key on REST and on /api/ws, as the management listener does (since v1.1.0; v0.23.0 refused it), and refuses its own stored browser credential on both. No Engine of an install turns it on');
 }

 say('');
 say('VERDICT live Steps in a team chat: there, for a viewer — the Engine sends a Bot Chat turn\'s Steps on the session\'s own event stream, to a viewer attached on the gateway\'s socket, and nothing of them on the Run that carried the message. gtmworks reads the Run, so it sees only the end.');
 say('VERDICT Stop in a team chat: there, for a viewer — session.interrupt on the gateway\'s socket stops the turn; the Run\'s own /stop cannot.');
 say('VERDICT leaving and coming back: nothing is lost — the turn runs with no viewer, and a viewer that attaches mid-turn is sent the rest.');
 say('VERDICT the route: gtmworks\'s plugin route is the viewer inside the Engine — it takes a profile name and the Engine\'s key, relays the chat\'s own frames and names no method a caller may call.');
 say('VERDICT "/" in a team chat: there, on the route — a Skill and the commands that fit run on the profile\'s own chat; what the Engine refuses on a Bot Chat is refused by its own word, and left out of the list.');
 say('VERDICT a goal and a loop in a team chat: there, on the route — they begin their Turns by themselves, every viewer is told of each change, and a Stop holds both until someone resumes.');
 say('VERDICT the way in: one viewer inside the Engine — the gateway\'s socket is local to the Engine, and Hermes\'s own remote door (the Webapp) is a person\'s sign-in, not a server\'s key. The same viewer is what a question or a permission request needs (docs/engine-probes/bot-mode.md, question 7).');
 const wrong=Object.entries(answers).filter(([,ok])=>!ok).map(([question])=>question);
 if(wrong.length) { console.error(`PROBE FAILED: the Engine no longer answers as recorded: ${wrong.join(', ')}`); process.exit(1); }
});
