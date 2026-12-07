// Probe of #1508: the shelf above the box, on the Engine's socket (/api/ws), driven as Hermes Desktop's status stack
// drives it (apps/desktop/src/store/composer-status.ts, store/todos.ts, store/session-control.ts, read in the image), on
// a throwaway Engine of the pinned image with the fake model. Run it through shelf.sh beside it. It prints section 13 of
// docs/engine-probes/conversation-socket.md: a background process an Agent started (process.list, process.kill, and the
// Turn the Engine begins when one it is told of ends), the goal (/goal, session.control.read, session.control with
// goal.pause, goal.resume and goal.clear, session.control.update), and the to-do list (todo.updated, and todo_state on
// session.resume). One line per answer, with no ids and no times, so two runs print the same lines.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,makeProfile,manage,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='chat';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const say=line=>console.log(line);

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
 const call=(method,params={},timeout=120000)=>new Promise((resolve,reject)=>{
  const at=++id;
  const timer=setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer`)); },timeout);
  waiting.set(at,{resolve,timer});
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
 });
 const must2=async(method,params,timeout)=>{ const got=await call(method,params,timeout); if(got.error) fail(method,JSON.stringify(got.error)); return got.result; };
 return {ws,events,call,must:must2,ready:ready.then(()=>must2('client.capabilities',{server_requests:true}))};
}
const ends=(socket,session)=>socket.events.filter(event=>event.session_id===session&&event.type==='message.complete');
async function turn(socket,session,text) {
 const before=ends(socket,session).length;
 const submitted=await socket.must('prompt.submit',{session_id:session,text});
 await until(()=>ends(socket,session).length>before,'turn end');
 return {submitted,complete:ends(socket,session)[before].payload};
}
async function until(test,what,most=120000) {
 const by=Date.now()+most;
 for(;;) { const got=await test(); if(got) return got; if(Date.now()>by) fail(what,'never came'); await sleep(250); }
}
const keysOf=value=>Object.keys(value??{}).sort().join(', ');
const short=text=>String(text??'').replace(/\s+/g,' ').trim();
const answer=(id,label,value)=>say(`${id} ${label}: ${value}`);
const errorOf=got=>got.error?`error ${got.error.code}: ${short(got.error.message)}`:'answered';

await main(async()=>{
 say(`engine ${engine.image}`);
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===PROFILE)) await makeProfile(PROFILE);
 const socket=openSocket(); await socket.ready;
 say('--- 20. the shelf');

 // --- 20.1 A background process --------------------------------------------------------------------------------------
 const a=await socket.must('session.create',{profile:PROFILE});
 const own=()=>socket.events.filter(event=>event.session_id===a.session_id);
 const short1=JSON.stringify({command:'sleep 4; echo built; exit 3',background:true,notify_on_complete:true});
 const long=JSON.stringify({command:'sleep 600',background:true});
 // Counted before the Turn: the short command, and the Turn its end begins, may finish before the Turn's answer is read.
 const base=ends(socket,a.session_id).length;
 const started=await turn(socket,a.session_id,`m-${randomUUID().slice(0,8)}\nCALL terminal ${short1}\nCALL terminal ${long}\nREPLY started two`);
 answer('20.1','the Turn that started two background commands ends',`"${short(started.complete.text)}"`);
 const spawned=own().filter(event=>event.type==='tool.complete'&&event.payload.name==='terminal').map(event=>event.payload.result);
 answer('20.1','terminal(background=true) answers',spawned.map(result=>keysOf(result)).join(' | '));
 const listed=await socket.must('process.list',{session_id:a.session_id});
 answer('20.2','process.list {session_id} answers',`${listed.processes.length} processes; a row holds ${keysOf(listed.processes[0])}`);
 answer('20.2','their state while they run',listed.processes.map(row=>`${short(row.command)}: status ${row.status}, exit_code ${row.exit_code}, notify_on_complete ${row.notify_on_complete}`).join(' | '));
 answer('20.2','a row\'s session_id is the process\'s own id, as terminal answered it',listed.processes.every(row=>spawned.some(result=>result.session_id===row.session_id)));
 const before=base+1;
 const exited=await until(async()=>{ const now=await socket.must('process.list',{session_id:a.session_id}); const row=now.processes.find(each=>/exit 3/.test(each.command)); return row?.status==='exited'?row:null; },'the short command ends');
 answer('20.3','once it ended',`status ${exited.status}, exit_code ${exited.exit_code}, output_tail "${short(exited.output_tail)}", completion_reason ${exited.completion_reason}`);
 await until(()=>ends(socket,a.session_id).length>before,'the Turn the Engine begins');
 const told=own().filter(event=>event.type==='status.update'&&event.payload?.kind==='process');
 answer('20.4','the Engine tells the session as it ends',told.length?`status.update kind process, text "${short(told[0].payload.text).slice(0,60)}"`:'nothing');
 answer('20.4','then begins a Turn of its own (message.start, message.complete), which ends with',`"${short(ends(socket,a.session_id)[before].payload.text)}"`);
 const longRow=(await socket.must('process.list',{session_id:a.session_id})).processes.find(each=>each.command==='sleep 600');
 answer('20.5','the long one, which asked no notice',`status ${longRow.status}, notify_on_complete ${longRow.notify_on_complete}`);
 const killed=await socket.must('process.kill',{session_id:a.session_id,process_id:longRow.session_id});
 answer('20.5','process.kill {session_id, process_id} answers',`status ${killed.status}, exit_code ${killed.exit_code}, termination_source ${killed.termination_source}; holds ${keysOf(killed)}`);
 const afterKill=(await socket.must('process.list',{session_id:a.session_id})).processes.find(each=>each.session_id===longRow.session_id);
 answer('20.5','process.list after it',`status ${afterKill?.status}, exit_code ${afterKill?.exit_code}, completion_reason ${afterKill?.completion_reason}`);
 const again=await socket.call('process.kill',{session_id:a.session_id,process_id:longRow.session_id});
 answer('20.5','process.kill of it again',again.error?errorOf(again):`status ${again.result.status}`);
 const b=await socket.must('session.create',{profile:PROFILE});
 answer('20.6','process.kill of it from another session',errorOf(await socket.call('process.kill',{session_id:b.session_id,process_id:longRow.session_id})));
 answer('20.6','process.list of another session',`${(await socket.must('process.list',{session_id:b.session_id})).processes.length} processes`);
 answer('20.6','process.list of a session not open',errorOf(await socket.call('process.list',{session_id:'nope'})));
 answer('20.7','no event names a process\'s start or end beyond these',[...new Set(own().map(event=>event.type).filter(type=>/process|terminal|background/.test(type)))].join(', ')||'none');

 // --- 20.8 The goal ----------------------------------------------------------------------------------------------------
 const g=await socket.must('session.create',{profile:PROFILE});
 const gown=()=>socket.events.filter(event=>event.session_id===g.session_id);
 answer('20.8','session.control.read with no goal',JSON.stringify((await socket.must('session.control.read',{session_id:g.session_id})).control));
 await turn(socket,g.session_id,'hello\nREPLY hi');
 const gBefore=ends(socket,g.session_id).length;
 const set=await socket.must('command.dispatch',{session_id:g.session_id,name:'goal',arg:'Write three posts\nverify: three posts saved\nconstraints: no prices'});
 answer('20.8','/goal by command.dispatch answers',`type ${set.type}; output "${short(set.output??set.message).slice(0,80)}"`);
 const read=(await socket.must('session.control.read',{session_id:g.session_id})).control;
 answer('20.9','session.control.read then holds',`${keysOf(read)}; goal holds ${keysOf(read.goal)}`);
 answer('20.9','the goal',`title "${read.goal.title}", status ${read.goal.status}, turns_used ${read.goal.turns_used}, max_turns ${read.goal.max_turns}, contract ${JSON.stringify(read.goal.contract)}, subgoals ${JSON.stringify(read.goal.subgoals)}`);
 const updates=()=>gown().filter(event=>event.type==='session.control.update');
 answer('20.9','session.control.update events so far',`${updates().length}, the last's goal status ${updates().at(-1)?.payload.control.goal?.status}`);
 await sleep(3000);
 answer('20.10','a Turn the Engine began toward the goal',ends(socket,g.session_id).length>gBefore?`yes, ending "${short(ends(socket,g.session_id).at(-1).payload.text).slice(0,60)}"`:'none');
 await until(async()=>!(await socket.call('session.control',{session_id:g.session_id,action:'goal.pause'})).error,'pause taken',60000).catch(()=>null);
 const paused=(await socket.must('session.control.read',{session_id:g.session_id})).control.goal;
 answer('20.11','session.control {action: goal.pause}',`status ${paused?.status}, paused_reason ${paused?.paused_reason}; an update came: ${updates().at(-1)?.payload.control.goal?.status}`);
 const resumed=await socket.call('session.control',{session_id:g.session_id,action:'goal.resume'});
 answer('20.12','session.control {action: goal.resume}',resumed.error?errorOf(resumed):`status ${resumed.result.control.goal?.status}; dispatch ${keysOf(resumed.result.dispatch)}, output "${short(resumed.result.dispatch.output).slice(0,60)}"`);
 await until(async()=>{ const busy=await socket.call('session.control',{session_id:g.session_id,action:'goal.pause'}); return !busy.error; },'pause again',120000).catch(()=>null);
 answer('20.13','session.control {action: goal.unknown}',errorOf(await socket.call('session.control',{session_id:g.session_id,action:'goal.unknown'})));
 const cleared=await socket.call('session.control',{session_id:g.session_id,action:'goal.clear'});
 answer('20.13','session.control {action: goal.clear}',cleared.error?errorOf(cleared):`goal ${JSON.stringify(cleared.result.control.goal)}, output "${short(cleared.result.dispatch.output).slice(0,60)}"`);
 answer('20.13','the last update after it',`goal ${JSON.stringify(updates().at(-1)?.payload.control.goal)}`);
 const wait=await socket.must('command.dispatch',{session_id:g.session_id,name:'goal',arg:'Ship the report'});
 const waited=await socket.call('command.dispatch',{session_id:g.session_id,name:'goal',arg:'wait 1 build running'});
 answer('20.14','/goal wait <pid> <reason>',waited.error?errorOf(waited):`"${short(waited.result.output).slice(0,70)}"`);
 const barrier=(await socket.must('session.control.read',{session_id:g.session_id})).control.goal;
 answer('20.14','the goal then',`status ${barrier?.status}, wait_barrier ${barrier?.wait_barrier?`type ${barrier.wait_barrier.type}, reason "${barrier.wait_barrier.reason}", holds ${keysOf(barrier.wait_barrier)}`:'none'}; set answered "${short(wait.output).slice(0,40)}"`);
 await socket.call('session.control',{session_id:g.session_id,action:'goal.clear'});

 // --- 20.15 The to-do list ---------------------------------------------------------------------------------------------
 const t=await socket.must('session.create',{profile:PROFILE});
 const items=[{id:'1',content:'Draft the posts',status:'completed'},{id:'2',content:'Pick the images',status:'in_progress'},{id:'3',content:'Schedule them',status:'pending'}];
 await turn(socket,t.session_id,`m-${randomUUID().slice(0,8)}\nCALL tool_call ${JSON.stringify({name:'todo_list',arguments:{todos:items}})}\nREPLY planned`);
 const todos=socket.events.filter(event=>event.session_id===t.session_id&&event.type==='todo.updated');
 answer('20.15','todo.updated after the todo tool',`${todos.length} event; payload holds ${keysOf(todos[0]?.payload)}; revision ${todos[0]?.payload.revision}; items ${todos[0]?.payload.todos.map(item=>`${item.id} ${item.status}`).join(', ')}; an item holds ${keysOf(todos[0]?.payload.todos[0])}`);
 const done=items.map(item=>({...item,status:'completed'}));
 await turn(socket,t.session_id,`m-${randomUUID().slice(0,8)}\nCALL tool_call ${JSON.stringify({name:'todo_list',arguments:{todos:done}})}\nREPLY all done`);
 const last=socket.events.filter(event=>event.session_id===t.session_id&&event.type==='todo.updated').at(-1).payload;
 answer('20.16','after the second',`revision ${last.revision}; items ${last.todos.map(item=>`${item.id} ${item.status}`).join(', ')}`);
 const other=openSocket(); await other.ready;
 const back=await other.must('session.resume',{session_id:t.stored_session_id??t.session_id,profile:PROFILE});
 answer('20.17','session.resume on another socket carries todo_state',back.todo_state?`revision ${back.todo_state.revision}; items ${back.todo_state.todos.map(item=>`${item.id} ${item.status}`).join(', ')}`:'none');
 const fresh=await other.must('session.create',{profile:PROFILE});
 answer('20.17','a session with no list',fresh.todo_state?'carries one':'carries no todo_state');
 other.ws.close(); socket.ws.close();
});
