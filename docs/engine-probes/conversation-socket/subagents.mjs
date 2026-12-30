// Probe of #5412: the sub-agents of a session while they work, as gtmworks's shelf reads and stops them. Run it through
// subagents.sh beside it. It prints section 26 of docs/engine-probes/conversation-socket.md: on the Engine's socket
// (/api/ws, a private Conversation's) and on a Bot Chat (a Run started as gtmworks starts it, watched by a viewer through
// the gateway's own socket, and by gtmworks's plugin route), `subagent.list` with working sub-agents and
// `subagent.interrupt`, found true and false, with the events that follow. One line per answer, with no ids and no times.
import {spawn} from 'node:child_process';
import {randomUUID} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {engine,main,fail,must,manage,api,makeProfile,startRun,sleep,docker} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='chat'; const BOT='alpha';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const say=line=>console.log(line);
const answer=(id,label,value)=>say(`${id} ${label}: ${value}`);
const keysOf=value=>Object.keys(value??{}).sort().join(', ');
const short=text=>String(text??'').replace(/\s+/g,' ').trim();
const mark=()=>randomUUID().slice(0,8);
const until=async(what,test,most=120000)=>{ const by=Date.now()+most; for(;;) { const got=await test(); if(got) return got; if(Date.now()>by) fail(what,'never came'); await sleep(200); } };
// What one `subagent.list` row holds, its ids and times told by their kind.
const rowsOf=list=>(list.subagents??[]).map(row=>`{${Object.entries(row).sort(([a],[b])=>a<b?-1:1).map(([key,value])=>`${key} ${
 /_id$/.test(key)&&typeof value==='string'?'<id>':key==='started_at'&&typeof value==='number'?'<epoch seconds>':key==='model'?typeof value:key==='goal'?JSON.stringify(short(value)):JSON.stringify(value)}`).join('; ')}}`).join(' ');
const byGoal=(list,word)=>(list.subagents??[]).find(row=>String(row.goal).includes(word));
// Two sub-agents to hand out, by their words: the first makes one Step and goes on, the second is slow enough to stop.
const child=(goal,delay,reply)=>({goal:`${goal}\nDELAY ${delay}\nCALL skills_list {"category":"none"}\nREPLY ${reply}`,context:''});
const delegate=(first,second)=>`CALL delegate_task ${JSON.stringify({tasks:[first,second]})}`;

function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(); const events=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(); return; }
   if(frame.method&&frame.id!==undefined) { ws.send(JSON.stringify({jsonrpc:'2.0',id:frame.id,result:{choice:'once'}})); return; }
   const pending=waiting.get(frame.id); waiting.delete(frame.id);
   if(pending) { clearTimeout(pending.timer); pending.resolve(frame); }
  });
 });
 const call=(method,params={})=>new Promise((resolve,reject)=>{
  const at=++id;
  const timer=setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer`)); },60000);
  waiting.set(at,{resolve,timer});
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
 });
 const must2=async(method,params)=>{ const got=await call(method,params); if(got.error) fail(method,JSON.stringify(got.error)); return got.result; };
 return {ws,events,call,must:must2,ready:ready.then(()=>must2('client.capabilities',{server_requests:true}))};
}
const told=got=>got.error?`error ${got.error.code}: ${short(got.error.message)}`:JSON.stringify(got.result,(key,value)=>key==='subagent_id'&&/^(sa|sub)/.test(String(value))?'<id>':value);
// The events of one sub-agent from `after` on, by name, each once in order.
const namesOf=events=>[...new Set(events.map(event=>event.type))].join(', ');

async function socketPart() {
 say('--- 26. sub-agents while they work, on the socket');
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===PROFILE)) await makeProfile(PROFILE);
 const socket=openSocket(); await socket.ready;
 const a=await socket.must('session.create',{profile:PROFILE});
 const own=()=>socket.events.filter(event=>event.session_id===a.session_id);
 const of=id=>own().filter(event=>event.type.startsWith('subagent.')&&event.payload.subagent_id===id);
 answer('26.1','subagent.list {session_id} with no sub-agent',JSON.stringify(await socket.must('subagent.list',{session_id:a.session_id})));
 const before=own().filter(event=>event.type==='message.complete').length;
 await socket.must('prompt.submit',{session_id:a.session_id,text:`m-${mark()}\n${delegate(child(`keep going ${mark()}`,12,'first done'),child(`stop me ${mark()}`,45,'second done'))}\nREPLY handed out`});
 await until('the dispatching Turn ends',()=>own().filter(event=>event.type==='message.complete').length>before);
 const first=await until('both sub-agents listed',async()=>{ const list=await socket.must('subagent.list',{session_id:a.session_id}); return list.subagents.length===2?list:null; });
 answer('26.2','subagent.list with two working, after the dispatching Turn ended, holds',keysOf(first));
 answer('26.2','its rows',rowsOf(first));
 const going=byGoal(first,'keep going'); const stopped=byGoal(first,'stop me');
 const stepped=await until('its Step',async()=>{ const list=await socket.must('subagent.list',{session_id:a.session_id}); return byGoal(list,'keep going')?.tool_count>0?list:null; });
 answer('26.3','the row once it made a Step',`tool_count ${byGoal(stepped,'keep going').tool_count}; last_tool ${JSON.stringify(byGoal(stepped,'keep going').last_tool)}; status ${byGoal(stepped,'keep going').status}`);
 // Views lost: another socket resumes the session and asks.
 const other=openSocket(); await other.ready;
 const back=await other.must('session.resume',{session_id:a.stored_session_id,profile:PROFILE});
 answer('26.4','subagent.list on a socket that resumed the session names',`${(await other.must('subagent.list',{session_id:back.session_id})).subagents.length} working`);
 const b=await socket.must('session.create',{profile:PROFILE});
 answer('26.5','subagent.interrupt of it from another session',told(await socket.call('subagent.interrupt',{session_id:b.session_id,subagent_id:stopped.subagent_id})));
 answer('26.5','subagent.interrupt of an unknown id',told(await socket.call('subagent.interrupt',{session_id:back.session_id,subagent_id:'sa-0-00000000'})));
 const mine=other.events; const seen=mine.length; const asked=Date.now();
 answer('26.6','subagent.interrupt {session_id, subagent_id} of a working one',told(await other.call('subagent.interrupt',{session_id:back.session_id,subagent_id:stopped.subagent_id})));
 const ended=await until('its end',()=>mine.slice(seen).find(event=>event.type==='subagent.complete'&&event.payload.subagent_id===stopped.subagent_id),90000);
 answer('26.6','the events of it that follow',namesOf(mine.slice(seen).filter(event=>event.payload?.subagent_id===stopped.subagent_id)));
 answer('26.6','its subagent.complete',`status ${ended.payload.status}; within ${Date.now()-asked<10000?'10 s':'more than 10 s'}; holds ${keysOf(ended.payload)}; duration_seconds ${typeof ended.payload.duration_seconds}`);
 const after=await other.must('subagent.list',{session_id:back.session_id});
 answer('26.7','subagent.list after it names',`${after.subagents.length} working: ${after.subagents.map(row=>`${short(row.goal).split(' ')[0]} (${row.status})`).join(', ')}; delegations ${JSON.stringify(after.delegations.map(row=>keysOf(row)))}`);
 answer('26.7','subagent.interrupt of the one that ended',told(await other.call('subagent.interrupt',{session_id:back.session_id,subagent_id:stopped.subagent_id})));
 const done=await until('the other one ends',()=>mine.find(event=>event.type==='subagent.complete'&&event.payload.subagent_id===going.subagent_id),90000);
 answer('26.8','the other one goes on and ends',`status ${done.payload.status}; summary ${JSON.stringify(short(done.payload.summary))}`);
 const last=await other.must('subagent.list',{session_id:back.session_id});
 answer('26.8','subagent.list once every one ended',`${last.subagents.length} working; delegations ${last.delegations.length?JSON.stringify(last.delegations.map(row=>keysOf(row))):'none'}`);
 other.ws.close(); socket.ws.close();
}

// --- the Bot Chat: a Run started as gtmworks starts it, watched by a viewer of the gateway --------------------------------
function viewer(profile,session) {
 const script=readFileSync(new URL('./subagents-viewer.py',import.meta.url),'utf8');
 const proc=spawn('docker',['exec','-i','-u','10000',engine.container,'/opt/hermes/.venv/bin/python','-c',script,profile,session]);
 let out=''; let err='';
 proc.stdout.on('data',data=>{ out+=data; }); proc.stderr.on('data',data=>{ err+=data; });
 const lines=kind=>out.split('\n').filter(line=>line.startsWith(`${kind} `)).flatMap(line=>{ try { return [JSON.parse(line.slice(kind.length+1))]; } catch { return []; } });
 const attached=()=>until('the viewer attaches',()=>lines('ATTACHED')[0]??(err.includes('Traceback')?fail('the viewer',err.slice(-600)):null));
 const call=async(method,params={})=>{ const at=lines('ANSWER').length; proc.stdin.write(`${JSON.stringify({method,params})}\n`); return await until(method,()=>lines('ANSWER')[at]??(err.includes('Traceback')?fail(method,err.slice(-600)):null),60000); };
 return {attached,call,frames:()=>lines('FRAME'),close:()=>proc.stdin.end('\n')};
}
const rpcTold=got=>got.error?`error ${got.code}: ${short(got.error)}`:JSON.stringify(got.result,(key,value)=>key==='subagent_id'&&/^(sa|sub)/.test(String(value))?'<id>':value);
const executions=frames=>[...new Set(frames.map(frame=>frame.execution_generation===undefined?'none':'the Turn\'s'))].join(' and ');

async function botPart() {
 say('--- 26b. sub-agents while they work, on a Bot Chat');
 await makeProfile(BOT);
 const made=await must('make the Bot Chat',api(`/p/${BOT}/api/sessions`,{method:'POST',body:{title:'Bot Chat'}}));
 const chat=made.id??made.session_id??made.session?.id;
 if(typeof chat!=='string') fail('make the Bot Chat',JSON.stringify(made).slice(0,300));
 const watch=viewer(BOT,chat);
 await watch.attached();
 await startRun(BOT,`Message from Mona: hand it out ${mark()}.\n${delegate(child(`keep going ${mark()}`,15,'first done'),child(`stop me ${mark()}`,60,'second done'))}\nREPLY handed out`,{session_id:chat});
 const starts=()=>watch.frames().filter(frame=>frame.type==='subagent.start');
 await until('both sub-agents start',()=>starts().length===2);
 answer('26b.1','the viewer is sent subagent.start of each, its execution_generation',executions(starts()));
 answer('26b.1','its payload holds',keysOf(starts()[0].payload));
 await until('the dispatching Turn ends',()=>watch.frames().some(frame=>frame.type==='message.complete'));
 const list=await watch.call('subagent.list');
 if(list.error) fail('subagent.list',JSON.stringify(list));
 answer('26b.2','subagent.list on the viewer after the dispatching Turn ended holds',`${keysOf(list.result)}; rows ${list.result.subagents.length}`);
 answer('26b.2','its rows',rowsOf(list.result));
 // A second viewer, mid-work: what a Member who opens the chat then is told.
 const late=viewer(BOT,chat); const attached=await late.attached();
 const seen=await late.call('subagent.list');
 answer('26b.3','a viewer that attaches while they work (running',`${attached.running}), subagent.list names ${seen.result?.subagents.length} working`);
 const since=await late.call('session.events.since',{last_sequence:0,replay_epoch:attached.replay_epoch});
 answer('26b.3','its session.events.since from 0 holds',since.error?rpcTold(since):`subagent frames: ${namesOf((since.result.events??[]).filter(event=>String(event.type).startsWith('subagent.')))||'none'}; snapshot_required ${since.result.snapshot_required}`);
 const target=byGoal(list.result,'stop me');
 const after=watch.frames().filter(frame=>frame.type==='subagent.tool'); 
 await until('a Step after the Turn',()=>watch.frames().some(frame=>frame.type==='subagent.tool'),60000);
 answer('26b.4','a Step made after the dispatching Turn ended comes with execution_generation',executions(watch.frames().filter(frame=>frame.type==='subagent.tool').slice(after.length)));
 answer('26b.4','that subagent.tool\'s payload holds',keysOf(watch.frames().filter(frame=>frame.type==='subagent.tool').at(-1).payload));
 const route=await late.call('plugin:subagents');
 answer('26b.4',"the plugin route's `subagents` on that viewer",route.error?rpcTold(route):`rows ${route.result.subagents.length}, each holding ${keysOf(route.result.subagents[0])}`);
 answer('26b.4',"the plugin route's `stop_subagent` of an unknown id",rpcTold(await late.call('plugin:stop_subagent',{subagent_id:'sa-0-00000000'})));
 answer('26b.5','subagent.interrupt of an unknown id',rpcTold(await late.call('subagent.interrupt',{subagent_id:'sa-0-00000000'})));
 const before=watch.frames().length;
 answer('26b.6',"the plugin route's `stop_subagent` of a working one, by the second viewer",rpcTold(await late.call('plugin:stop_subagent',{subagent_id:target.subagent_id})));
 const ended=await until('its end',()=>watch.frames().slice(before).find(frame=>frame.type==='subagent.complete'&&frame.payload.subagent_id===target.subagent_id),90000);
 answer('26b.6','the first viewer is sent its subagent.complete',`status ${ended.payload.status}, execution_generation ${executions([ended])}`);
 answer('26b.6','subagent.interrupt of it again',rpcTold(await late.call('subagent.interrupt',{subagent_id:target.subagent_id})));
 await until('the other one ends',()=>watch.frames().filter(frame=>frame.type==='subagent.complete').length===2,90000);
 answer('26b.7','subagent.list once every one ended',`${(await watch.call('subagent.list')).result.subagents.length} working`);
 watch.close(); late.close();
}

await main(async()=>{
 say(`engine ${engine.image}`);
 await socketPart();
 await botPart();
});
