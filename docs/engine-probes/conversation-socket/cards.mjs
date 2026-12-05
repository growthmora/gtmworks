// Probe of #1488: the cards a Turn leaves, on the Engine's socket (/api/ws), driven as docs/engine-probes/conversation-socket/
// probe.mjs drives it, on a throwaway Engine of the pinned image with the fake model. Run it through cards.sh beside it.
// It prints section 10 of docs/engine-probes/conversation-socket.md: a Turn that hands work to a sub-agent, a Turn that
// writes two files and edits one, and a session the Engine compacted, each as the socket sends it and as the session's
// read gives it back. One line per answer, with no ids and no times, so two runs print the same lines.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,sleep,docker} from '../engine-stack/engine.mjs';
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
  // The wait ends with the answer, so no timer keeps the probe running once it is done.
  const timer=setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer`)); },timeout);
  waiting.set(at,{resolve,timer});
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
 });
 const must2=async(method,params,timeout)=>{ const got=await call(method,params,timeout); if(got.error) fail(method,JSON.stringify(got.error)); return got.result; };
 return {ws,events,call,must:must2,ready:ready.then(()=>must2('client.capabilities',{server_requests:true}))};
}
async function turn(socket,session,text) {
 const before=socket.events.filter(event=>event.session_id===session&&event.type==='message.complete').length;
 const submitted=await socket.must('prompt.submit',{session_id:session,text});
 const until=Date.now()+180000;
 for(;;) {
  const done=socket.events.filter(event=>event.session_id===session&&event.type==='message.complete');
  if(done.length>before) return {submitted,complete:done[before].payload};
  if(Date.now()>until) fail('turn','no end');
  await sleep(100);
 }
}
const messages=async(session,extra='')=>(await must('read',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${PROFILE}&order=oldest&limit=200${extra}`))).messages;

const short=text=>String(text??'').replace(/\s+/g,' ').trim();
const keysOf=value=>Object.keys(value??{}).sort().join(', ');
const answer=(id,label,value)=>say(`${id} ${label}: ${value}`);
const kinds=events=>[...new Set(events.map(event=>event.type))].sort().join(', ');

await main(async()=>{
 say(`engine ${engine.image}`);
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===PROFILE)) await makeProfile(PROFILE);
 const socket=openSocket(); await socket.ready;

 // --- 10.1 A sub-agent ---------------------------------------------------------------------------------------------------
 say('--- 10. the cards a Turn leaves');
 const a=await socket.must('session.create',{profile:PROFILE});
 const child=JSON.stringify({goal:'probe child\nCALL skills_list {"category":"none"}\nREPLY child done',context:''});
 await turn(socket,a.session_id,`m-${randomUUID().slice(0,8)}\nCALL delegate_task ${child}\nREPLY parent done`);
 const own=()=>socket.events.filter(event=>event.session_id===a.session_id);
 const firstEnd=own().find(event=>event.type==='message.complete').seq;
 // The child's result comes back as a Turn the Engine begins itself: its end is the second message.complete.
 for(let i=0;i<120&&own().filter(event=>event.type==='message.complete').length<2;i++) await sleep(500);
 const delegated=own().find(event=>event.type==='tool.complete'&&event.payload.name==='delegate_task').payload.result;
 answer('10.1','delegate_task on the socket answers at once',`status ${delegated.status}, mode ${delegated.mode}; result holds ${keysOf(delegated)}`);
 const subs=own().filter(event=>event.type.startsWith('subagent.'));
 answer('10.2','the sub-agent\'s events on the parent\'s session, by name',kinds(subs));
 answer('10.2','those after the dispatching Turn\'s message.complete',kinds(subs.filter(event=>event.seq>firstEnd)));
 answer('10.2','every one carries subagent_id, goal and a seq',subs.every(event=>event.payload.subagent_id&&event.payload.goal&&Number.isInteger(event.seq)));
 answer('10.2','every one from subagent.start on carries the delegation_id the tool answered',subs.filter(event=>event.type!=='subagent.spawn_requested').every(event=>event.payload.delegation_id===delegated.delegation_id));
 answer('10.2','the subagent_ids the tool answered name them',subs.every(event=>delegated.subagent_ids.includes(event.payload.subagent_id)));
 const tool=subs.find(event=>event.type==='subagent.tool').payload;
 answer('10.3','subagent.tool carries',`tool_name ${tool.tool_name}, tool_preview "${short(tool.tool_preview)}"`);
 answer('10.3','subagent.progress carries text',`"${short(subs.find(event=>event.type==='subagent.progress')?.payload.text)}"`);
 const done=subs.find(event=>event.type==='subagent.complete').payload;
 answer('10.3','subagent.complete carries',`status ${done.status}, summary "${short(done.summary)}", duration_seconds ${typeof done.duration_seconds}, output_tail of ${done.output_tail?.length} (${keysOf(done.output_tail?.[0])})`);
 const second=own().filter(event=>event.type==='message.complete')[1].payload;
 answer('10.4','then the Engine begins a Turn of its own, which ends with',`"${short(second.text)}"`);
 const stored=await messages(a.stored_session_id,'&include_compacted=true');
 const call=stored.find(row=>row.role==='tool'&&row.tool_name==='delegate_task');
 answer('10.5','the stored delegate_task row holds',`status ${JSON.parse(call.content).status}, ${keysOf(JSON.parse(call.content)).includes('subagent_ids')?'subagent_ids':'no subagent_ids'}, ${keysOf(JSON.parse(call.content)).includes('delegation_id')?'delegation_id':'no delegation_id'}`);
 const back=stored.find(row=>row.display_kind==='async_delegation_complete');
 answer('10.5','the result is stored as',`role ${back.role}, display_kind ${back.display_kind}, display_metadata ${keysOf(back.display_metadata)}; delegation_id the tool's: ${back.display_metadata.delegation_id===delegated.delegation_id}; content starts "${short(back.content).slice(0,34)}"`);
 answer('10.5','its display_metadata counts',`task_count ${back.display_metadata.task_count}, completed_count ${back.display_metadata.completed_count}, failed_count ${back.display_metadata.failed_count}, duration_seconds ${typeof back.display_metadata.duration_seconds}`);
 answer('10.5','the session holds, in order',stored.map(row=>row.display_kind?`${row.role}(${row.display_kind})`:row.tool_name?`tool ${row.tool_name}`:row.role).join(', '));

 // --- 10.6 Files a Turn changed ------------------------------------------------------------------------------------------
 docker('exec','-u','0',engine.container,'sh','-c','mkdir -p /work && chmod 777 /work');
 const b=await socket.must('session.create',{profile:PROFILE});
 const w1=JSON.stringify({path:'/work/probe-cards/plan.md',content:'# Plan\none\ntwo\n'});
 const w2=JSON.stringify({path:'/work/probe-cards/notes.txt',content:'a\nb\nc\n'});
 const w3=JSON.stringify({path:'/work/probe-cards/plan.md',old_string:'one',new_string:'one and a half'});
 await turn(socket,b.session_id,`m-${randomUUID().slice(0,8)}\nCALL write_file ${w1}\nCALL write_file ${w2}\nCALL patch ${w3}\nREPLY wrote two`);
 const completes=socket.events.filter(event=>event.session_id===b.session_id&&event.type==='tool.complete').map(event=>event.payload);
 const plain=text=>String(text).replace(/\u001b\[[0-9;]*m/g,'');
 for(const each of completes) answer('10.6',`tool.complete of ${each.name}`,`inline_diff ${typeof each.inline_diff}, its hunk "${plain(each.inline_diff).split('\n').find(line=>line.startsWith('@@'))}"; result holds ${keysOf(each.result)}`);
 answer('10.6','inline_diff\'s lines once its colours are taken out',`"${plain(completes[2].inline_diff).split('\n').slice(0,2).map(short).join(' | ')}"`);
 const files=await messages(b.stored_session_id,'&include_compacted=true');
 const rows=files.filter(row=>row.role==='tool');
 answer('10.7','the stored tool rows carry display_metadata.tool_result_metadata.inline_diff',rows.map(row=>`${row.tool_name} ${plain(row.display_metadata?.tool_result_metadata?.inline_diff??'none')===plain(completes[rows.indexOf(row)].inline_diff)?'the same':'not the same'}`).join(', '));
 answer('10.7','their content (the tool\'s answer) names the file',rows.map(row=>`${row.tool_name} resolved_path ${JSON.parse(row.content).resolved_path}`).join(', '));

 // --- 10.8 A compacted session -------------------------------------------------------------------------------------------
 const c=await socket.must('session.create',{profile:PROFILE});
 for(let i=0;i<4;i++) await turn(socket,c.session_id,`m-${randomUUID().slice(0,8)} turn ${i} ${'filler words '.repeat(2000)}\nCALL skills_list {"category":"none"}\nREPLY answer ${i}`);
 const compressed=await socket.must('session.compress',{session_id:c.session_id},180000);
 answer('10.8','session.compress {session_id} answers',`status ${compressed.status}, ${compressed.before_messages} → ${compressed.after_messages} messages, removed ${compressed.removed}`);
 const withArchived=await messages(c.stored_session_id,'&include_compacted=true');
 const without=await messages(c.stored_session_id);
 const archived=withArchived.filter(row=>row.compacted===1);
 answer('10.9','the read with include_compacted=true gives the archived rows',archived.map(row=>`${row.role} active ${row.active} "${short(row.content).replace(/m-[0-9a-f]{8}/,'<marker>').replace(/(filler words ?)+/,'<filler> ').slice(0,40)}"`).join(', '));
 answer('10.9','each archived row keeps its words',archived.every(row=>short(row.content).length>0));
 answer('10.9','the read without it leaves them out',archived.every(row=>!without.some(other=>other.id===row.id)));
 const carrier=withArchived.find(row=>/CONTEXT COMPACTION/.test(String(row.content)));
 answer('10.10','the Engine\'s summary is stored as',`role ${carrier.role}, display_kind ${carrier.display_kind}, tool_calls ${Array.isArray(carrier.tool_calls)?carrier.tool_calls.length:0}, content starts "${short(carrier.content).slice(0,40)}"`);
 answer('10.10','the person\'s messages and the Agent\'s replies the read gives, in order',withArchived.filter(row=>row.role!=='tool'&&!row.tool_calls?.length&&row!==carrier).map(row=>`${row.role}${row.compacted?' (archived)':''} ${short(row.content).match(/turn \d|answer \d/)?.[0]}`).join(', '));
 socket.ws.close();
});
