import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { engineSocket, forgetListeners } from '../lib/engine/transport.mjs';
import { forgetTurns, linkOf, ready } from '../lib/engine/turns/socket.mjs';
import { png as probePng } from '../docs/engine-probes/conversation-socket/attach-files.mjs';

// The Hermes wire fake speaks the Engine's own chat socket as docs/engine-probes/conversation-socket.md recorded it on the
// pinned Engine (#1462, spec #1460). Each case below drives the fake as the probe drove the real Engine, through
// gtmworks's own transport (engineSocket), prints its answer as the probe's line, and compares it with the line the
// probe printed. A change to the fake's answer fails here; so does a probe run again at a pin bump whose answer moved,
// until the fake learns it.

const PROFILE='chat';
const KEY='test-only-key';
// The probe's run, section 4 of the record: one line per answer, `<id> <label>: <value>`.
const record=readFileSync('docs/engine-probes/conversation-socket.md','utf8').split('# 4. The run')[1];
const recorded=(id,label)=>{
 const start=`${id} ${label}: `;
 const found=record.split('\n').find(line=>line.startsWith(start));
 assert.ok(found,`the probe recorded no line "${start}"`);
 return found.slice(start.length);
};
const line=(id,label,value)=>assert.equal(value,recorded(id,label),`line ${id} ${label}`);
// The probe's own shortening of what the Engine said (probe.mjs `short`).
const short=text=>String(text??'').replace(/\bm-[0-9a-f]{8}\b/g,'<marker>').replace(/"session_id": "[^"]*"/g,'"session_id": "<id>"')
 .replace(/\s+/g,' ').trim().slice(0,140);
let markers=0;
const mark=()=>`m-${(++markers).toString(16).padStart(8,'0')}`;
// Polled, never a fixed wait: the condition the probe slept for.
async function until(check,what) {
 const ends=Date.now()+5000;
 for(;;) { const got=check(); if(got) return got; if(Date.now()>ends) assert.fail(`waited for ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); }
}

let fake; let connection;
before(async()=>{
 fake=await fakeHermes();
 // The probe's Engine had its files on its own disk.
 fake.settings.chat.filesOnDisk=true;
 // The probe's throwaway profile: the fake model's name and forty Skills (line 5.1).
 fake.settings.profiles.set(PROFILE,{soul:'',provider:'custom',model:'fake-model',key:KEY,config:{},credentials:{}});
 fake.settings.skills.set(PROFILE,new Map(Array.from({length:39},(_,at)=>[`skill-${at+1}`,`---\nname: skill-${at+1}\n---\n`])));
 // The probe's guarded tool (team-tools/plugin's probe_guarded): its hook asks the Engine's approval under a new rule key
 // for each call, and the tool answers what it was given with the session id the Engine passed it.
 let guardedCalls=0;
 fake.settings.chat.tools.set('probe_guarded',{
  approval:()=>({command:'probe_guarded',description:'the probe asks before this tool runs',pattern_key:`probe_guarded:${++guardedCalls}`}),
  run:(args,{stored})=>({ran:true,note:args.note,session_id:stored}),
 });
 connection={address:fake.address,managementAddress:fake.managementAddress,key:KEY};
});
after(()=>fake.close());
beforeEach(()=>forgetListeners());

// One socket through gtmworks's transport, as the probe opens it: the Engine's gateway.ready first, then calls and their
// answers by id, the Engine's events and its requests to the client, which `onRequest` answers.
function openSocket({token=KEY,capabilities=true,onRequest=null}={}) {
 const ws=engineSocket(connection,{path:'/api/ws',search:token===null?{}:{token}});
 const waiting=new Map(); const events=[]; const requests=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  // A refused socket errs and may never say it closed: it is done with then.
  ws.addEventListener('error',()=>{ socket.failed=true; reject(new Error('socket error')); });
  ws.addEventListener('close',event=>reject(new Error(`socket closed ${event.code}`)));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(frame.params); return; }
   if(frame.method&&frame.id!==undefined) { requests.push(frame); onRequest?.(frame,result=>ws.send(JSON.stringify({jsonrpc:'2.0',id:frame.id,result}))); return; }
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 // A call the fake never answers fails the test within the deadline instead of holding the run.
 const call=(method,params={},within=5000)=>new Promise((resolve,reject)=>{
  const at=++id;
  const late=setTimeout(()=>{ waiting.delete(at); reject(new Error(`${method}: no answer`)); },within);
  waiting.set(at,frame=>{ clearTimeout(late); resolve(frame); });
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
 });
 const socket={ws,events,requests,call,
  must:async(method,params)=>{ const got=await call(method,params); assert.equal(got.error,undefined,`${method}: ${JSON.stringify(got.error)}`); return got.result; },
  failed:false,
  close:()=>new Promise(resolve=>{ if(ws.readyState===WebSocket.CLOSED||socket.failed) return resolve(); ws.addEventListener('close',()=>resolve(),{once:true}); ws.close(); })};
 socket.ready=ready.then(async frame=>{ if(capabilities) await socket.must('client.capabilities',{server_requests:true}); return frame; });
 return socket;
}
const completes=(socket,session)=>socket.events.filter(event=>event.session_id===session&&event.type==='message.complete');
// A turn is read once it has settled, not at its message.complete: the Engine sends the session's title and the
// session.info that says it is idle after that end, in frames of their own (#1953).
const settled=(socket,session,before)=>{
 const own=socket.events.filter(event=>event.session_id===session);
 const end=own.filter(event=>event.type==='message.complete')[before];
 return end&&own.slice(own.indexOf(end)+1).some(event=>event.type==='session.info'&&event.payload?.running===false)?end:null;
};
const waitTurn=async(socket,session,before)=>(await until(()=>settled(socket,session,before),`a turn of ${session} to settle`)).payload;
async function turn(socket,session,text) {
 const before=completes(socket,session).length;
 const submitted=await socket.must('prompt.submit',{session_id:session,text});
 return {submitted,complete:await waitTurn(socket,session,before)};
}
const create=socket=>socket.must('session.create',{profile:PROFILE});
const held=live=>until(()=>fake.settings.chat.held.has(live),'the model call held');
const manage=async path=>(await fetch(`${fake.managementAddress}${path}`,{headers:{authorization:`Bearer ${KEY}`}})).json();
const storedRow=session=>manage(`/api/sessions/${encodeURIComponent(session)}?profile=${PROFILE}`);
const storedMessages=async session=>(await manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${PROFILE}&order=oldest&limit=100`)).messages;
const runOn=(session,input)=>fetch(`${fake.address}/p/${PROFILE}/v1/runs`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},body:JSON.stringify({input,session_id:session})});

test('a whole Turn through gtmworks\'s socket transport: create, send, its events in order, its end', async()=>{
 const socket=openSocket(); await socket.ready;
 const made=await create(socket);
 const {submitted,complete}=await turn(socket,made.session_id,'Write the launch plan.\nCALL skills_list {"category":"none"}\nREPLY The plan is ready.');
 assert.equal(submitted.status,'streaming');
 assert.equal(complete.text,'The plan is ready.');
 const own=socket.events.filter(event=>event.session_id===made.session_id);
 assert.deepEqual(own.map(event=>event.seq),own.map((_,at)=>at+1),'numbered one by one from 1');
 assert.deepEqual(own.map(event=>event.type),['session.info','message.start','thinking.delta','tool.generating','tool.start','tool.complete',
  'session.usage','message.delta','message.delta','message.delta','message.delta','message.complete','session.title','session.info']);
 assert.equal(own.filter(event=>event.type==='message.delta').map(event=>event.payload.text).join(''),'The plan is ready.');
 assert.equal(own.at(-1).payload.running,false,'the session is idle once it ended');
 // The Turn is stored where a Run's is, and reads back the same way.
 assert.deepEqual((await storedMessages(made.stored_session_id)).map(row=>row.role),['user','assistant','tool','assistant']);
 await socket.close();
});

test('1. a turn, start to end, answers as the pinned Engine did', async()=>{
 for(const [label,token] of [['no token',null],['a wrong token','probe-wrong']]) {
  const refused=openSocket({token,capabilities:false});
  const outcome=await refused.ready.then(()=>'opened',error=>error.message.replace(/ \d+$/,'').replace('socket error','refused'));
  line('1.1',`a socket with ${label}`,outcome);
  await refused.close().catch(()=>{});
 }
 const socket=openSocket({capabilities:false});
 const ready=await socket.ready;
 line('1.2','gtmworks\'s engineSocket with the Engine key (token=) opens',`yes, first frame ${ready.type}`);
 const capabilities=await socket.must('client.capabilities',{server_requests:true});
 line('1.3','client.capabilities {server_requests:true} answers the requests the Engine may send',capabilities.server_requests.join(', '));
 const first=await create(socket);
 line('1.4','session.create {profile} answers',`${Object.keys(first).join(', ')}; info.profile_name ${first.info.profile_name}, info.model ${first.info.model}`);
 const one=await turn(socket,first.session_id,`${mark()}\nCALL skills_list {"category":"none"}\nREPLY Hi from the socket.`);
 line('1.5','prompt.submit {session_id, text} answers',JSON.stringify({...one.submitted,user_row_id:typeof one.submitted.user_row_id}));
 const own=socket.events.filter(event=>event.session_id===first.session_id).map(event=>event.type);
 line('1.6','the turn\'s own events (session_id set), by name, besides session.usage',[...new Set(own)].filter(type=>type!=='session.usage').sort().join(', '));
 const end=own.indexOf('message.complete');
 const afterEnd=own.slice(end+1).filter(type=>/^(message\.delta|tool\.)/.test(type));
 line('1.6','the order',`${own[0]} first, then message.start; message.complete comes after every message.delta and tool event: ${afterEnd.length===0}`);
 const global=new Set(socket.events.filter(event=>!event.session_id&&event.type!=='gateway.ready').map(event=>event.type));
 line('1.7','events with no session arrive on the same socket',global.has('sessions.changed')?'yes, sessions.changed among them':[...global].join(', ')||'none');
 const toolDone=socket.events.find(event=>event.session_id===first.session_id&&event.type==='tool.complete')?.payload;
 assert.deepEqual(toolDone?.args,{category:'none'},'the call\'s own arguments');
 line('1.8','tool.complete carries',`name ${toolDone?.name}, args, result ${toolDone?.result?.success===true?'(the tool\'s own answer, parsed)':JSON.stringify(toolDone?.result)}`);
 line('1.9','message.complete carries',`text "${one.complete.text}", usage with ${Object.keys(one.complete.usage??{}).length} fields`);
 line('1.10','every event of the turn carries a seq',socket.events.filter(event=>event.session_id===first.session_id).every(event=>Number.isInteger(event.seq))?'yes':'no');
 await socket.close();
});

test('2. stop and steer answer as the pinned Engine did', async()=>{
 const socket=openSocket(); await socket.ready;
 const rowsOf=async session=>(await storedMessages(session)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''} "${short(row.content).slice(0,60)}"`);
 // A steer while the model holds a turn that calls a tool.
 const steered=await create(socket);
 const steerBefore=completes(socket,steered.session_id).length;
 await socket.must('prompt.submit',{session_id:steered.session_id,text:`${mark()}\nCALL skills_list {"category":"none"}\nDELAY 4\nREPLY not steered`});
 await held(steered.session_id);
 const steer=await socket.must('session.steer',{session_id:steered.session_id,text:'Answer this instead.\nREPLY steered'});
 line('2.1','session.steer during a turn that calls a tool answers',JSON.stringify({status:steer.status}));
 fake.settings.chat.release(steered.session_id);
 const steerEnd=await waitTurn(socket,steered.session_id,steerBefore);
 line('2.2','the turn ends with',`"${steerEnd.text}"`);
 line('2.3','the session holds afterwards',(await storedMessages(steered.stored_session_id)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''}`).join(', '));
 // A steer while the model writes its only answer: the next turn of its own.
 const late=await create(socket);
 const lateBefore=completes(socket,late.session_id).length;
 await socket.must('prompt.submit',{session_id:late.session_id,text:`${mark()}\nDELAY 4\nREPLY answered first`});
 await held(late.session_id);
 const lateSteer=await socket.must('session.steer',{session_id:late.session_id,text:'A steer with no tool to follow.\nREPLY steered late'});
 fake.settings.chat.release(late.session_id);
 const lateEnd=await waitTurn(socket,late.session_id,lateBefore);
 await waitTurn(socket,late.session_id,lateBefore+1);
 line('2.4','session.steer during a turn with no tool call',`${lateSteer.status}; the turn ends "${lateEnd.text}"; the session holds ${(await rowsOf(late.stored_session_id)).join(', ')}`);
 // Stop.
 const stopped=await create(socket);
 const stopBefore=completes(socket,stopped.session_id).length;
 await socket.must('prompt.submit',{session_id:stopped.session_id,text:`${mark()}\nDELAY 30\nREPLY never seen`});
 await held(stopped.session_id);
 const interrupt=await socket.must('session.interrupt',{session_id:stopped.session_id});
 const stopEnd=await waitTurn(socket,stopped.session_id,stopBefore);
 line('2.5','session.interrupt during a held turn answers',`${JSON.stringify(interrupt)}; message.complete text "${stopEnd.text}"`);
 const afterStop=await turn(socket,stopped.session_id,`${mark()}\nREPLY after the stop`);
 line('2.6','the next turn after a stop',`"${afterStop.complete.text}"; the session holds ${(await rowsOf(stopped.stored_session_id)).join(', ')}`);
 await socket.close();
});

test('4. an approval asks, and is answered, as the pinned Engine did', async()=>{
 const asked=[]; let reply=null;
 const approving=openSocket({onRequest:(frame,respond)=>{ asked.push(frame); if((frame.method==='approval'||frame.method==='clarify')&&reply) reply(frame,respond); }});
 await approving.ready;
 const guarded=await create(approving);
 const guardedCall=`CALL tool_call ${JSON.stringify({name:'probe_guarded',arguments:{note:'socket'}})}`;
 const lastTool=async session=>(await storedMessages(session)).findLast(row=>row.role==='tool');
 const guardedTurn=async how=>{
  reply=how; const before=asked.length;
  await turn(approving,guarded.session_id,`${mark()}\n${guardedCall}\nREPLY ok`);
  return {request:asked[before],tool:short((await lastTool(guarded.stored_session_id))?.content)};
 };
 const once=await guardedTurn((frame,respond)=>respond({choice:'once'}));
 const params=once.request?.params??{};
 line('4.1','a turn that needs an approval is announced as',`the Engine's request "${once.request?.method}" to the client, params ${Object.keys(params).sort().join(', ')}; choices ${params.choices?.join(', ')}; timeout_s ${params.timeout_s}`);
 assert.match(once.request.id,/^srq-[0-9a-f]{12}$/,'a request of the Engine\'s, by its own id');
 line('4.2','once (the reply to the request)',once.tool);
 const hookSession=JSON.parse((await lastTool(guarded.stored_session_id))?.content||'{}').session_id;
 line('4.2','the session id the plugin\'s tool was given is the stored one',String(hookSession===guarded.stored_session_id));
 let pending=null;
 const deny=await guardedTurn(async frame=>{
  pending=await approving.must('approval.pending',{session_id:guarded.session_id});
  await approving.must('approval.respond',{session_id:guarded.session_id,request_id:frame.params.request_id,choice:'deny'});
 });
 // The probe's line reads either shape; the pinned Engine answers {approvals} (methods_prompt.py, _approval_reply).
 assert.deepEqual(Object.keys(pending),['approvals']);
 line('4.3','approval.pending while it waits answers',short(JSON.stringify(pending.approvals.map(row=>Object.keys(row).sort().join('/')))));
 line('4.4','deny (approval.respond {session_id, request_id, choice: deny})',deny.tool);
 const session=await guardedTurn(async frame=>{ await approving.must('approval.respond',{session_id:guarded.session_id,request_id:frame.params.request_id,choice:'session'}); });
 line('4.5','allow for the rest of the session (choice: session)',session.tool);
 const next=await guardedTurn((frame,respond)=>respond({choice:'once'}));
 line('4.6','the next call in the same session',next.request?'asked again (the probe plugin\'s hook gives each call a new rule key)':'not asked');
 const silent=openSocket({capabilities:false}); await silent.ready;
 const unsaid=await create(silent);
 await turn(silent,unsaid.session_id,`${mark()}\n${guardedCall}\nREPLY ok`);
 line('4.7','a socket that never sent client.capabilities',`${silent.requests.length} requests reached it; the tool answered ${short((await lastTool(unsaid.stored_session_id))?.content)}`);
 // #1484: a question of three parts asked as one request, each part locked on its own, one skipped with null.
 const clarifyCall=`CALL clarify ${JSON.stringify({questions:[{question:'Which channel?',choices:['Email','LinkedIn']},{question:'Which tone?',choices:['Warm','Plain']},{question:'Anything to add?'}]})}`;
 const locks=[];
 reply=async frame=>{
  if(frame.method!=='clarify') return;
  for(const [at,part] of frame.params.questions.entries()) locks.push(await approving.must('clarify.lock',{request_id:frame.id,question_id:part.qid,answer:at===1?null:at===0?part.choices[1]:'Keep it short'}));
 };
 const clarifyBefore=asked.length;
 await turn(approving,guarded.session_id,`${mark()}\n${clarifyCall}\nREPLY ok`);
 const clarifyRequest=asked.slice(clarifyBefore).find(frame=>frame.method==='clarify');
 line('4.12','a question of three parts is asked as',clarifyRequest?`one request "clarify", params ${Object.keys(clarifyRequest.params).sort().join(', ')}; parts ${clarifyRequest.params.questions.map(part=>`${part.qid} {${Object.keys(part).sort().join(', ')}}`).join(', ')}`:'no clarify request');
 line('4.13','clarify.lock per part, the second with null, answers',locks.map(lock=>JSON.stringify(lock)).join(', '));
 const clarifyTool=JSON.parse((await lastTool(guarded.stored_session_id))?.content||'{}');
 line('4.14','the stored tool result',JSON.stringify({outcome:clarifyTool.outcome,responses:clarifyTool.responses?.map(one=>({status:one.status,user_response:one.user_response}))}));
 const lateLock=await approving.must('clarify.lock',{request_id:clarifyRequest?.id??'none',question_id:'q0',answer:'Email'});
 line('4.15','clarify.lock after the question settled answers',JSON.stringify(lateLock));
 // An approval left unanswered while its Turn is stopped: the Engine's request.cancel and its reason.
 reply=null;
 const cancelBefore=approving.events.filter(event=>event.type==='request.cancel').length;
 const heldBefore=completes(approving,guarded.session_id).length;
 const approvalsBefore=asked.filter(frame=>frame.method==='approval').length;
 await approving.must('prompt.submit',{session_id:guarded.session_id,text:`${mark()}\n${guardedCall}\nREPLY ok`});
 await until(()=>asked.filter(frame=>frame.method==='approval').length===approvalsBefore+1,'the approval asked');
 await approving.must('session.interrupt',{session_id:guarded.session_id});
 await waitTurn(approving,guarded.session_id,heldBefore);
 const cancelled=approving.events.filter(event=>event.type==='request.cancel').slice(cancelBefore);
 line('4.16','an approval waiting when its Turn is stopped ends with',cancelled.map(event=>`request.cancel {${Object.keys(event.payload??{}).sort().join(', ')}} reason ${event.payload?.reason}`).join('; '));
 await silent.close(); await approving.close();
});

test('an approval with no socket attached waits for one, and a stop ends it unanswered', async()=>{
 // Read in code, not run by the probe: the request stays open (session.events.since's open_requests) until a socket that
 // answers comes back; its answer then settles it. A stop withdraws it and the tool does not run.
 const first=openSocket(); await first.ready;
 const made=await create(first);
 await first.must('prompt.submit',{session_id:made.session_id,text:`${mark()}\nCALL tool_call {"name":"probe_guarded","arguments":{"note":"later"}}\nREPLY done`});
 await until(()=>first.requests.length===1,'the approval asked');
 await first.close();
 const back=openSocket({onRequest:(frame,respond)=>respond({choice:'once'})}); await back.ready;
 await back.must('session.resume',{session_id:made.stored_session_id,profile:PROFILE});
 const since=await back.must('session.events.since',{session_id:made.session_id,last_seen:0});
 assert.equal(since.open_requests.length,1); assert.equal(since.open_requests[0].method,'approval');
 // The client answers the open request by its own id, as Desktop re-delivers it to its handler.
 back.ws.send(JSON.stringify({jsonrpc:'2.0',id:since.open_requests[0].id,result:{choice:'once'}}));
 await waitTurn(back,made.session_id,0);
 assert.equal(JSON.parse((await storedMessages(made.stored_session_id)).findLast(row=>row.role==='tool').content).note,'later');
 // A stop while an approval waits.
 const asking=openSocket({onRequest:()=>{}}); await asking.ready;
 await asking.must('session.resume',{session_id:made.stored_session_id,profile:PROFILE});
 const before=completes(asking,made.session_id).length;
 await asking.must('prompt.submit',{session_id:made.session_id,text:`${mark()}\nCALL tool_call {"name":"probe_guarded","arguments":{"note":"stopped"}}\nREPLY never`});
 await until(()=>asking.requests.length===1,'the approval asked');
 await asking.must('session.interrupt',{session_id:made.session_id});
 assert.equal((await waitTurn(asking,made.session_id,before)).text,'');
 assert.ok(asking.events.some(event=>event.type==='request.cancel'&&event.payload.id===asking.requests[0].id),'the request is withdrawn on the wire');
 assert.equal((await storedMessages(made.stored_session_id)).findLast(row=>row.role==='tool').content.includes('stopped'),false,'the tool did not run');
 await asking.close(); await back.close();
});

test('5. the commands list answers as the pinned Engine did', async()=>{
 const socket=openSocket(); await socket.ready;
 const listed=await create(socket);
 // The fake holds the whole catalogue the probe recorded (line 5.6, #1490). "/" alone completes 110 items on the pinned
 // Engine, its TUI's own completer's, not the catalogue's: the fake completes the catalogue's commands.
 const sized=text=>text.replace(/\d+ items by kind \{"command":\d+\}/,'<n> items by kind {"command":<n>}');
 const catalog=await socket.must('commands.catalog',{session_id:listed.session_id});
 line('5.1','commands.catalog answers',`${Object.keys(catalog).join(', ')}; ${catalog.pairs.length} pairs, skill_count ${catalog.skill_count}`);
 const builtIns=catalog.categories.filter(category=>!['Plugin commands','User commands'].includes(category.name)).flatMap(category=>category.pairs);
 assert.equal(recorded('5.6','the catalogue\'s built-in commands, kept in commands.json').startsWith(`${builtIns.length} in ${catalog.categories.length} categories`),true);
 const slash=await socket.must('complete.slash',{session_id:listed.session_id,text:'/'});
 const kinds={}; for(const item of slash.items) kinds[item.kind]=(kinds[item.kind]||0)+1;
 assert.equal(sized(`${slash.items.length} items by kind ${JSON.stringify(kinds)}`),sized(recorded('5.2','complete.slash {text: "/"} answers')));
 assert.equal(slash.items.length,fake.settings.chat.commands.length);
 const help=await socket.must('slash.exec',{session_id:listed.session_id,command:'/help'});
 line('5.3','slash.exec {command: /help} answers',`${Object.keys(help).join(', ')}; the output ${/Available Commands/.test(help.output)?'lists the commands':short(help.output)}`);
 const skill='probe-socket-skill';
 const added=await fetch(`${fake.managementAddress}/api/skills?profile=${PROFILE}`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},
  body:JSON.stringify({name:skill,content:`---\nname: ${skill}\ndescription: A Skill the probe adds while the Engine runs.\n---\n\n# Probe\n\nSay that the Skill was read.\n`})});
 assert.equal(added.status,200);
 const catalogAfter=await socket.must('commands.catalog',{session_id:listed.session_id});
 const slashAfter=await socket.must('complete.slash',{session_id:listed.session_id,text:'/probe-socket'});
 // Since v1 the Engine answers its list as it last built it and builds it again behind the answer, so a Skill just added is in
 // the list the next time it is asked for (tui_gateway/command_discovery.py); the fake lists it at once. Its name completes at once.
 assert.equal(JSON.stringify(catalogAfter).includes(skill),true);
 assert.equal(recorded('5.4','a Skill added on the management listener, with no restart').split('; ')[1],`complete.slash "/probe-socket" gives ${slashAfter.items.map(item=>`${item.display} (${item.kind})`).join(', ')||'nothing'}`);
 const ranSkill=await socket.call('slash.exec',{session_id:listed.session_id,command:`/${skill}`});
 line('5.5','slash.exec of the Skill answers',ranSkill.error?`error ${ranSkill.error.code}: ${short(ranSkill.error.message).slice(0,120)}`:short(JSON.stringify(ranSkill.result)).slice(0,140));
 // A Skill run as the probe ran it (#1490): command.dispatch gives the message, which runs as the next turn.
 const skillMarker=mark();
 const dispatched=await socket.call('command.dispatch',{session_id:listed.session_id,name:skill,arg:`on this request ${skillMarker}`});
 const directive=dispatched.result;
 line('5.7','command.dispatch {name: the Skill, arg} answers',`${Object.keys(directive).join(', ')}; type ${directive.type}; display ${short(directive.display)}; the message holds the Skill's words: ${String(directive.message).includes('Say that the Skill was read.')}, the request: ${String(directive.message).includes(skillMarker)}`);
 assert.ok(String(directive.message).startsWith('[IMPORTANT: The user has invoked the "probe-socket-skill" skill'));
 const dispatchedHelp=await socket.call('command.dispatch',{session_id:listed.session_id,name:'help',arg:''});
 line('5.11','command.dispatch of a built-in (/help) answers',`error ${dispatchedHelp.error.code}: ${short(dispatchedHelp.error.message)}`);
 const planned=await socket.must('slash.exec',{session_id:listed.session_id,command:'/plan a launch week'});
 line('5.12','slash.exec {command: /plan a launch week} answers',`${Object.keys(planned).join(', ')}; type ${planned.type??'none'}`);
 const whoami=await socket.must('slash.exec',{session_id:listed.session_id,command:'/whoami'});
 line('5.13','slash.exec {command: /whoami} answers',`${Object.keys(whoami).join(', ')}; ${short(whoami.output)}`);
 // The session's usage, the same seventeen fields message.complete carries (line 6.1), read as the probe did on a session that
 // had run a Turn: before its first model call the pinned Engine leaves the context's five out (context_usage_fields, #5521).
 assert.equal(Object.keys(await socket.must('session.usage',{session_id:listed.session_id})).some(field=>field.startsWith('context_')),false);
 await turn(socket,listed.session_id,`${mark()}\nREPLY counted`);
 assert.equal(Object.keys(await socket.must('session.usage',{session_id:listed.session_id})).join(', '),recorded('6.1','session.usage answers'));
 await socket.close();
});

test('7. the record: a socket session is stored as a Run\'s, refuses a Run, and the socket resumes a Run\'s session', async()=>{
 const socket=openSocket(); await socket.ready;
 const first=await create(socket);
 await turn(socket,first.session_id,`${mark()}\nCALL skills_list {"category":"none"}\nREPLY stored`);
 const row=await storedRow(first.stored_session_id);
 line('7.1','a socket session\'s stored row',`id is session.create's stored_session_id: ${row.id===first.stored_session_id}; source ${row.source}`);
 const rows=await storedMessages(first.stored_session_id);
 line('7.2','GET /api/sessions/<id>/messages?profile= gives its turn as',rows.map(message=>`${message.role}${message.tool_name?` ${message.tool_name}`:''}`).join(', '));
 const list=await manage(`/api/sessions?profile=${PROFILE}&order=recent&limit=100`);
 line('7.3','the profile\'s session list holds it',list.sessions.some(one=>one.id===first.stored_session_id)?'yes':'no');
 const outcome=async response=>`${response.status} ${(await response.json())?.error?.code??''}`.trim();
 line('7.4','POST /p/<profile>/v1/runs with a socket session\'s id, its socket open',await outcome(await runOn(first.stored_session_id,`${mark()}\nREPLY by a Run`)));
 await socket.close();
 line('7.5','the same after the socket closed',await outcome(await runOn(first.stored_session_id,`${mark()}\nREPLY by a Run`)));
 // A session a Run made, then a turn on the socket, then a Run again.
 // The fake's Run answers with `settings.reply`: here the probe's fake model's REPLY line, as the probe's Run did.
 const reply=fake.settings.reply;
 fake.settings.reply=input=>String(input).split('\n').find(text=>text.startsWith('REPLY '))?.slice(6)??'fake reply';
 const byRun=`probe-run-${mark()}`;
 const made=await runOn(byRun,`${mark()}\nREPLY by the Run API`);
 assert.equal(made.status,202);
 await until(()=>fake.settings.sessions.get(byRun)?.messages.some(message=>message.role==='assistant'),'the Run\'s turn stored');
 const lastWords=text=>short(text).split(' ').slice(-3).join(' ');
 const crossing=openSocket(); await crossing.ready;
 const takeOver=await crossing.must('session.resume',{session_id:byRun,profile:PROFILE});
 const socketTurn=await turn(crossing,takeOver.session_id,`${mark()}\nREPLY by the socket`);
 const both=(await storedMessages(byRun)).filter(message=>message.role!=='tool').map(message=>`${message.role} "${lastWords(typeof message.content==='string'?message.content:'')}"`);
 line('7.6','session.resume of a session a Run made, then prompt.submit',`"${socketTurn.complete.text}"; the session holds ${both.join(', ')}`);
 line('7.7','then a Run on it again, the socket open',await outcome(await runOn(byRun,`${mark()}\nREPLY by a Run again`)));
 // A Run's turn is not the socket's to stop: the live session answers interrupted, and the Run runs on.
 fake.settings.liveHold=true;
 const heldRun=await (await runOn(byRun,`${mark()}\nDELAY 20\nREPLY never seen by a Run`)).json();
 const run=await until(()=>fake.settings.runs.find(each=>each.id===heldRun.run_id&&each.turnStarted),'the Run holds its turn');
 const stop=await crossing.must('session.interrupt',{session_id:takeOver.session_id});
 const read=await (await fetch(`${fake.address}/p/${PROFILE}/v1/runs/${heldRun.run_id}`,{headers:{authorization:`Bearer ${KEY}`}})).json();
 line('7.9','session.interrupt on the socket while a Run of the same session is held',`${JSON.stringify(stop)}; within 8 s the Run reads ${read.status}`);
 // Let go, the Run ends as if nobody had stopped it.
 fake.settings.liveHold=false; run.release?.();
 const ends=Date.now()+5000; let ended;
 for(;;) {
  ended=await (await fetch(`${fake.address}/p/${PROFILE}/v1/runs/${heldRun.run_id}`,{headers:{authorization:`Bearer ${KEY}`}})).json();
  if(ended.status!=='running'||Date.now()>ends) break;
  await new Promise(resolve=>setTimeout(resolve,5));
 }
 assert.equal(ended.status,'completed'); assert.equal(ended.output,'never seen by a Run');
 fake.settings.reply=reply;
 await crossing.close();
});

test('11. a branch answers as the pinned Engine did, and leaves its parent as it was', async()=>{
 const socket=openSocket(); await socket.ready;
 const parent=await create(socket);
 await turn(socket,parent.session_id,`${mark()}\nCALL skills_list {"category":"none"}\nREPLY the first reply`);
 await turn(socket,parent.session_id,`${mark()}\nREPLY the second reply`);
 await turn(socket,parent.session_id,`${mark()}\nREPLY the third reply`);
 const wordsOf=content=>typeof content==='string'?content:'';
 const readable=message=>(message?.role==='user'||message?.role==='assistant')&&!!wordsOf(message.content).trim();
 const parentRows=await storedMessages(parent.stored_session_id);
 const at=parentRows.findIndex(message=>message.role==='assistant'&&wordsOf(message.content)==='the second reply');
 const count=parentRows.slice(0,at+1).filter(readable).length;
 const key=`probe-branch-${mark()}`;
 const branched=await socket.must('session.branch',{session_id:parent.session_id,count,name:'Probe · branch',idempotency_key:key});
 line('11.2','session.branch {session_id, count, name, idempotency_key} answers',`${Object.keys(branched).join(', ')}; parent is the parent's stored id: ${branched.parent===parent.stored_session_id}; title "${branched.title}"; message_count ${branched.message_count} (count ${count})`);
 const childRows=await storedMessages(branched.stored_session_id);
 line('11.3','the branch\'s stored messages',`${childRows.map(message=>`${message.role} "${short(wordsOf(message.content)).split(' ').slice(-2).join(' ')}"`).join(', ')}; the last is the reply branched from: ${wordsOf(childRows.at(-1)?.content)==='the second reply'}`);
 // Each carried message keeps the parent's time (11.4), and the branch's row and list row name its parent (11.5, 11.6).
 assert.deepEqual(childRows.map(message=>message.timestamp),parentRows.filter(readable).slice(0,count).map(message=>message.timestamp));
 const childRow=await storedRow(branched.stored_session_id);
 assert.equal(childRow.parent_session_id,parent.stored_session_id);
 assert.ok(childRow.started_at>=childRows.at(-1).timestamp,'started after its last carried message');
 const listed=(await manage(`/api/sessions?profile=${PROFILE}&order=recent&limit=100`)).sessions.find(one=>one.id===branched.stored_session_id);
 assert.equal(listed?.parent_session_id,parent.stored_session_id);
 const again=await socket.must('session.branch',{session_id:parent.session_id,count,name:'Probe · branch',idempotency_key:key});
 line('11.7','the same branch asked again with its key',`the same session: ${again.stored_session_id===branched.stored_session_id}`);
 const childTurn=await turn(socket,branched.session_id,`${mark()}\nREPLY only in the branch`);
 const parentAfter=await storedMessages(parent.stored_session_id);
 line('11.8','a turn in the branch',`"${childTurn.complete.text}"; the parent's rows are as before: ${parentAfter.length===parentRows.length&&!parentAfter.some(message=>wordsOf(message.content).includes('only in the branch'))}`);
 const nothing=await create(socket);
 const empty=await socket.call('session.branch',{session_id:nothing.session_id,count:1});
 line('11.10','session.branch of a session with no message',empty.error?`error ${empty.error.code}: ${short(empty.error.message)}`:'answers');
 await socket.close();
});


test('17. Hermes\'s own commands answer as the pinned Engine did', async()=>{
 const socket=openSocket(); await socket.ready;
 const live=(await create(socket)).session_id;
 // The probe's own shortening (own-commands.mjs `plain`, `short`).
 const plain=value=>String(value??'').replace(/\b(bg|btw)_[0-9a-f]{6}\b/g,'$1_<id>').replace(/\b[0-9a-f]{8}\b/g,'<id>')
  .replace(/probe [0-9a-f-]{8}/g,'<marker>').replace(/\s*\n\s*/g,' | ').trim();
 const cut=(value,most=160)=>{ const text=plain(value); return text.length>most?`${text.slice(0,most)}…`:text; };
 const errorOf=got=>got.error?`error ${got.error.code}: ${cut(got.error.message,120)}`:null;
 const event=(type,match)=>until(()=>socket.events.find(each=>each.session_id===live&&each.type===type&&match(each.payload))?.payload,type);
 await turn(socket,live,`${mark()}\nREPLY the first reply`);

 const bg=await socket.call('prompt.background',{session_id:live,text:`${mark()}\nREPLY done in the background`});
 const task=bg.result.task_id;
 line('17.1','prompt.background {session_id, text} answers',`${Object.keys(bg.result).join(', ')}; task_id ${plain(task)}`);
 const done=await event('background.complete',payload=>payload.task_id===task);
 line('17.2','the background.complete event on the parent session carries',`${Object.keys(done).sort().join(', ')}; text "${cut(done.text)}"`);
 const listed=await manage(`/api/sessions?profile=${PROFILE}&order=recent&limit=100`);
 line('17.5','the profile\'s session list holds it',listed.sessions.some(one=>one.id===task)?'yes':'no');
 const resumed=await socket.must('session.resume',{session_id:task,profile:PROFILE});
 const again=await turn(socket,resumed.session_id,`${mark()}\nREPLY the background session goes on`);
 assert.equal(again.complete.text,'the background session goes on');
 assert.deepEqual((await storedMessages(task)).filter(message=>typeof message.content==='string'&&message.content.trim()).map(message=>message.content.split('\n').at(-1)),
  ['REPLY done in the background','done in the background','REPLY the background session goes on','the background session goes on']);
 line('17.7','prompt.background with no text',errorOf(await socket.call('prompt.background',{session_id:live,text:''})));

 const btw=await socket.call('prompt.btw',{session_id:live,text:'What did you reply first?'});
 line('17.8','prompt.btw {session_id, text} during a Turn answers',`${Object.keys(btw.result).join(', ')}; task_id ${plain(btw.result.task_id)}`);
 const side=await event('btw.complete',payload=>payload.task_id===btw.result.task_id);
 line('17.9','the btw.complete event carries',`${Object.keys(side).sort().join(', ')}; question "${cut(side.question)}"; text "${cut(side.text)}"`);
 line('17.12','prompt.btw with no text',errorOf(await socket.call('prompt.btw',{session_id:live,text:''})));

 const subagents=await socket.must('subagent.list',{session_id:live});
 line('17.13','subagent.list {session_id} answers',`${Object.keys(subagents).join(', ')}; ${subagents.subagents.length} sub-agents`);
 const processes=await socket.must('process.list',{session_id:live});
 line('17.14','process.list {session_id} answers',`${Object.keys(processes).join(', ')}; ${processes.processes.length} processes`);

 const exec=async(id,command)=>{
  const result=await socket.must('slash.exec',{session_id:live,command});
  line(id,`slash.exec {command: ${plain(command)}} answers`,result.type?`type ${result.type}; ${Object.keys(result).join(', ')}; message "${cut(result.message,100)}"${result.notice?`; notice "${cut(result.notice,120)}"`:''}`:`output "${cut(result.output,240)}"`);
 };
 await exec('17.17','/moa which headline is better');
 const catalog=await socket.must('commands.catalog',{session_id:live});
 line('17.22','commands.catalog lists /pause',catalog.pairs.some(pair=>pair[0]==='/pause')?'yes':'no');
 await exec('17.23','/pause');
 await exec('17.24','/pause off');

 // A held Skill write, as tools/write_approval.py stage_write keeps it in the profile's pending/skills.
 await exec('17.25','/skills pending');
 const stage=(id,name,description)=>{
  const content=`---\nname: ${name}\ndescription: ${description}\n---\n\n# ${name}\n\nA Skill held for approval by the probe.\n`;
  fake.settings.chat.pendingSkills.set(id,{profile:PROFILE,name,content,summary:`create '${name}' — ${description} (${content.length} chars)`});
 };
 stage('0a1b2c3d','probe-held-skill','A Skill the probe held for approval.');
 stage('4e5f6a7b','probe-rejected-skill','A second held Skill the probe rejects.');
 await exec('17.26','/skills pending');
 await exec('17.27','/skills diff 0a1b2c3d');
 await exec('17.28','/skills approve 0a1b2c3d');
 const after=await socket.must('commands.catalog',{session_id:live});
 const skillNames=async()=>{ const got=await manage(`/api/skills?profile=${PROFILE}`); return (Array.isArray(got)?got:got.skills??[]).map(skill=>skill.name); };
 const skills=await skillNames();
 // The Engine's own list is one read behind a Skill just approved (5.4 above); the fake's has it at once.
 assert.ok(Object.hasOwn(after.skills??{},'/probe-held-skill'));
 assert.ok(recorded('17.29','the approved Skill afterwards').endsWith(`GET /api/skills lists it: ${skills.includes('probe-held-skill')?'yes':'no'}`));
 await exec('17.30','/skills reject 4e5f6a7b');
 const later=await skillNames();
 line('17.31','the rejected Skill afterwards',`GET /api/skills lists it: ${later.includes('probe-rejected-skill')?'yes':'no'}`);
 await exec('17.32','/skills pending');
 await exec('17.33','/memory pending');
 await exec('17.34','/skills approve nothing-held');

 // #1757: a /bg whose asking socket closed. A task still running when a new socket resumes the session sends its
 // background.complete to that socket (17.35 to 17.37); one that ended while no socket was attached is in the events
 // session.events.since replays after a resume (17.38, 17.39).
 const probeText=at=>`probe ${at.toString(16).padStart(8,'0')}`;
 const rowsOf=messages=>messages.filter(message=>message.role==='user'||message.role==='assistant')
  .map(message=>`${message.role} "${cut(message.content,60)}"`).join(', ');
 fake.settings.chat.holdBackground=true;
 const gone=await create(socket);
 const goneLive=gone.session_id;
 const away=await socket.call('prompt.background',{session_id:goneLive,text:`${probeText(1)}\nDELAY 8\nREPLY the background reply after the drop`});
 const awayTask=away.result.task_id;
 await socket.close();
 await until(()=>fake.settings.chat.sockets.size===0,'the asking socket to close');
 const back=openSocket(); await back.ready;
 const resumedAway=await back.must('session.resume',{session_id:gone.stored_session_id,profile:PROFILE});
 line('17.35','session.resume on a new socket after the asking socket closed, its task still running',`same live session id: ${resumedAway.session_id===goneLive?'yes':'no'}`);
 fake.settings.chat.release('bg');
 const arrived=await until(()=>back.events.find(event=>event.type==='background.complete'&&event.session_id===resumedAway.session_id&&event.payload?.task_id===awayTask),'the task end on the resumed socket');
 line('17.36','a task still running when its asking socket closed',`background.complete arrives on the resumed socket: ${arrived?'yes':'no'}`);
 await until(()=>fake.settings.sessions.get(awayTask)?.messages.some(message=>message.role==='assistant'),'the task reply stored');
 line('17.37','the background session\'s stored reply after the drop',rowsOf(await storedMessages(awayTask)));
 await back.close();
 // A task that ends while its asking socket is away: no socket hears it live, and a resume's playback holds it.
 const slept=openSocket(); await slept.ready;
 const endedAway=await create(slept);
 const endedLive=endedAway.session_id;
 const endedSeen=Math.max(0,...slept.events.filter(event=>event.session_id===endedLive).map(event=>event.seq||0));
 const finished=await slept.call('prompt.background',{session_id:endedLive,text:`${probeText(2)}\nDELAY 3\nREPLY the background reply while away`});
 const finishedTask=finished.result.task_id;
 await slept.close();
 await until(()=>fake.settings.chat.sockets.size===0,'the asking socket to close');
 fake.settings.chat.release('bg');
 await until(()=>fake.settings.sessions.get(finishedTask)?.messages.some(message=>message.role==='assistant'),'the task reply stored');
 fake.settings.chat.holdBackground=false;
 const replay=openSocket(); await replay.ready;
 const resumedEnded=await replay.must('session.resume',{session_id:endedAway.stored_session_id,profile:PROFILE});
 const missed=await replay.must('session.events.since',{session_id:resumedEnded.session_id,last_seen:endedSeen});
 const held=(missed.events??[]).find(event=>event.type==='background.complete'&&event.payload?.task_id===finishedTask);
 line('17.38','a task that ended while its asking socket was away, the missed events after a resume',held?`hold its background.complete; text "${cut(held.payload?.text)}"`:`hold no background.complete (${[...new Set((missed.events??[]).map(event=>event.type))].join(', ')||'none'})`);
 line('17.39','the background session\'s stored reply while away',rowsOf(await storedMessages(finishedTask)));
 await replay.close();
 await socket.close();
});
test('8. a dropped socket loses nothing, as on the pinned Engine', async()=>{
 const dropping=openSocket(); await dropping.ready;
 const dropped=await create(dropping);
 await dropping.must('prompt.submit',{session_id:dropped.session_id,text:`${mark()}\nDELAY 6\nREPLY after the drop`});
 await held(dropped.session_id);
 const lastSeen=Math.max(0,...dropping.events.filter(event=>event.session_id===dropped.session_id).map(event=>event.seq||0));
 await dropping.close();
 const back=openSocket(); await back.ready;
 const resumed=await back.must('session.resume',{session_id:dropped.stored_session_id,profile:PROFILE});
 line('8.1','session.resume after the drop, mid-turn',`the same live session id: ${resumed.session_id===dropped.session_id}; info.running ${resumed.info?.running}`);
 // The turn goes on with no page: it ends while the probe slept, here once the held call is let go.
 fake.settings.chat.release(dropped.session_id);
 await until(()=>fake.settings.sessions.get(dropped.stored_session_id).messages.some(message=>message.role==='assistant'),'the turn stored');
 const since=await back.must('session.events.since',{session_id:dropped.session_id,last_seen:lastSeen});
 line('8.2','session.events.since {session_id, last_seen} after the turn ended',`${Object.keys(since).join(', ')}; truncated ${since.truncated}; the missed events, by name, ${[...new Set(since.events.map(event=>event.type))].sort().join(', ')}`);
 const missed=since.events.find(event=>event.type==='message.complete');
 line('8.3','the missed message.complete holds',`"${missed?.payload?.text}"; the stored reply "${(await storedMessages(dropped.stored_session_id)).findLast(message=>message.role==='assistant')?.content}"`);
 assert.deepEqual(since.events.map(event=>event.seq),since.events.map((_,at)=>lastSeen+at+1),'every missed event, in its order');
 const many=[];
 for(let i=0;i<4;i++) many.push(await create(back));
 // Each held until all four run at once, as the probe's DELAY 2 held them.
 const all=Promise.all(many.map((one,i)=>turn(back,one.session_id,`${mark()}\nDELAY 2\nREPLY session ${i}`)));
 for(const one of many) await held(one.session_id);
 for(const one of many) fake.settings.chat.release(one.session_id);
 line('8.4','four sessions on one socket, a turn in each at once',(await all).map(one=>`"${one.complete.text}"`).join(', '));
 await back.close();
 const sockets=Array.from({length:16},()=>openSocket());
 const opened=await Promise.allSettled(sockets.map(one=>one.ready));
 line('8.5','sixteen sockets opened at once',`${opened.filter(one=>one.status==='fulfilled').length} got gateway.ready`);
 await Promise.all(sockets.map(one=>one.close()));
});

test('a send while a Turn runs waits for it, and the pinned Engine\'s missing methods are refused', async()=>{
 // Read in code, not run by the probe (tui_gateway/methods_prompt.py, the busy queue): the send is answered queued and
 // runs as the next Turn once the running one ends.
 const socket=openSocket(); await socket.ready;
 const made=await create(socket);
 await socket.must('prompt.submit',{session_id:made.session_id,text:`${mark()}\nDELAY 1\nREPLY first`});
 await held(made.session_id);
 assert.equal((await socket.must('prompt.submit',{session_id:made.session_id,text:`${mark()}\nREPLY second`})).status,'queued');
 fake.settings.chat.release(made.session_id);
 assert.equal((await waitTurn(socket,made.session_id,0)).text,'first');
 assert.equal((await waitTurn(socket,made.session_id,1)).text,'second');
 assert.equal((await socket.must('session.steer',{session_id:made.session_id,text:'too late'})).status,'rejected','no turn to steer');
 for(const name of ['session.model','session.rewind']) {
  const got=await socket.call(name,{session_id:made.session_id});
  line('9.1',name,`error ${got.error.code} ${short(got.error.message)}`);
 }
 assert.equal((await socket.call('prompt.submit',{session_id:'00000000',text:'lost'})).error.code,4001,'a live id the Engine does not hold');
 await socket.close();
});

test('a clarify is the Engine\'s request answered by its reply, and an approval nobody answers times out', async()=>{
 // Read in code, not run by the probe (tui_gateway/server.py _clarify_block, tools/approval.py): a clarify asks its
 // questions as a request of the Engine's and the tool gets the answers; an approval left unanswered past
 // approvals.timeout is refused, silence not being consent.
 const socket=openSocket({onRequest:(frame,respond)=>{ if(frame.method==='clarify') respond({answers:{[frame.params.questions[0].qid]:'Cairo'}}); }});
 await socket.ready;
 const made=await create(socket);
 await turn(socket,made.session_id,`${mark()}\nCALL clarify {"question":"Which city?","choices":["Cairo","Giza"]}\nREPLY noted`);
 const clarify=socket.requests.find(frame=>frame.method==='clarify');
 assert.deepEqual(clarify.params.questions.map(({question,choices,multi_select})=>({question,choices,multi_select})),[{question:'Which city?',choices:['Cairo','Giza'],multi_select:false}]);
 const rows=await storedMessages(made.stored_session_id);
 assert.deepEqual(JSON.parse(rows.findLast(row=>row.role==='tool').content).responses[0],{question:'Which city?',choices_offered:['Cairo','Giza'],status:'answered',user_response:'Cairo'});
 const limit=fake.settings.chat.approvalTimeout;
 fake.settings.chat.approvalTimeout=30;
 try {
  await turn(socket,made.session_id,`${mark()}\nCALL tool_call {"name":"probe_guarded","arguments":{"note":"silent"}}\nREPLY ok`);
  assert.match(JSON.parse((await storedMessages(made.stored_session_id)).findLast(row=>row.role==='tool').content).error,/^BLOCKED: Action timed out without user response\..* Silence is not consent\.$/);
 } finally { fake.settings.chat.approvalTimeout=limit; }
 await socket.close();
});

test('18. attachments answer as the pinned Engine did', async()=>{
 const socket=openSocket(); await socket.ready;
 const made=await create(socket); const live=made.session_id;
 const keys=value=>Object.keys(value).join(', ');
 const dataUrl=(type,bytes)=>`data:${type};base64,${Buffer.from(bytes).toString('base64')}`;
 // The probe's own picture, so the byte counts it printed are this one's.
 const png=probePng();
 const image=await socket.must('image.attach_bytes',{session_id:live,content_base64:png.toString('base64'),filename:'shot.png'});
 line('18.1','image.attach_bytes {session_id, content_base64, filename} answers',`${keys(image)}; attached ${image.attached}, count ${image.count}, text "${short(image.text).replace(/upload_\S+/,'upload_<name>.png')}"`);
 const imageMarker=mark();
 await turn(socket,live,`${imageMarker}\nREPLY seen the image`);
 const paged=await socket.call('pdf.attach',{session_id:live,content_base64:Buffer.from('%PDF-1.4').toString('base64'),filename:'brief.pdf'});
 line('18.4','pdf.attach {session_id, content_base64, filename} answers',`error ${paged.error.code}: ${short(paged.error.message)}`);
 for(const [id,label,name,type] of [['18.5','a PDF','brief.pdf','application/pdf'],['18.7','a CSV','week1.csv','text/csv'],
  ['18.9','an Excel workbook','week1.xlsx','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'],
  ['18.11','a Word document','plan.docx','application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
  ['18.13','a large paste, as a text file','pasted_content.txt','text/plain']]) {
  const staged=await socket.must('file.attach',{session_id:live,name,data_url:dataUrl(type,'Shop,Cans\n')});
  line(id,`file.attach {session_id, name, data_url} of ${label} answers`,`${keys(staged)}; attached ${staged.attached}, uploaded ${staged.uploaded}, name ${staged.name}, ref_text ${staged.ref_text.startsWith('@file:')?'"@file:<the path>"':JSON.stringify(staged.ref_text)}, the path ${staged.ref_path.includes('attachments/')?'in the session\'s attachments/':short(staged.ref_path)}`);
 }
 // 35 MB of text there and read: seconds of work, not a wait, on a machine whose every core is busy.
 const big=await socket.call('image.attach_bytes',{session_id:live,content_base64:Buffer.concat([png,Buffer.alloc(26*1024*1024,1)]).toString('base64'),filename:'big.png'},30000);
 line('18.17','image.attach_bytes of 26 MB',`error ${big.error.code}: ${short(big.error.message)}`);
 const imageRow=(await storedMessages(made.stored_session_id)).find(message=>message.role==='user'&&String(message.content).includes(imageMarker));
 line('18.18','the stored row of the turn that carried the image',`content text ${JSON.stringify(imageRow.content.replace(imageMarker,'<marker>').replace(/upload_\w+\.png/g,'upload_<name>.png'))}`);
 // #1761: a path the session does not hold staged lets nothing go and answers the count still staged.
 const kept=await socket.must('image.attach_bytes',{session_id:live,content_base64:png.toString('base64'),filename:'kept.png'});
 const none=await socket.must('image.detach',{session_id:live,path:`${kept.path}.none`});
 await socket.must('image.detach',{session_id:live,path:kept.path});
 line('18.20','image.detach {session_id, path} of a path not staged, with one image staged',`${keys(none)}; detached ${none.detached}, count ${none.count}`);
 await socket.close();
});

// Section 7 of the record (#1488): the cards a Turn leaves. The fake is compared on the lines of 16.1 to 16.3, 16.5 but
// the session's order (the Engine's own Turn that answers the result is played with no Step here) and 16.6 to 16.7; 16.4,
// 16.8 to 16.10 (the Engine's own Turn's words, and compaction) are read from the record by hand.
test('16. a sub-agent and the files a Turn changed answer as the pinned Engine did', async()=>{
 const socket=openSocket(); await socket.ready;
 const keysOf=value=>Object.keys(value??{}).sort().join(', ');
 const kinds=events=>[...new Set(events.map(event=>event.type))].sort().join(', ');
 const a=await create(socket);
 const child=JSON.stringify({goal:'probe child\nCALL skills_list {"category":"none"}\nREPLY child done',context:''});
 await turn(socket,a.session_id,`${mark()}\nCALL delegate_task ${child}\nREPLY parent done`);
 const own=()=>socket.events.filter(event=>event.session_id===a.session_id);
 const firstEnd=own().find(event=>event.type==='message.complete').seq;
 await waitTurn(socket,a.session_id,1);
 const delegated=own().find(event=>event.type==='tool.complete'&&event.payload.name==='delegate_task').payload.result;
 line('16.1','delegate_task on the socket answers at once',`status ${delegated.status}, mode ${delegated.mode}; result holds ${keysOf(delegated)}`);
 const subs=own().filter(event=>event.type.startsWith('subagent.'));
 line('16.2','the sub-agent\'s events on the parent\'s session, by name',kinds(subs));
 line('16.2','those after the dispatching Turn\'s message.complete',kinds(subs.filter(event=>event.seq>firstEnd)));
 line('16.2','every one carries subagent_id, goal and a seq',String(subs.every(event=>!!event.payload.subagent_id&&!!event.payload.goal&&Number.isInteger(event.seq))));
 line('16.2','every one from subagent.start on carries the delegation_id the tool answered',String(subs.filter(event=>event.type!=='subagent.spawn_requested').every(event=>event.payload.delegation_id===delegated.delegation_id)));
 line('16.2','the subagent_ids the tool answered name them',String(subs.every(event=>delegated.subagent_ids.includes(event.payload.subagent_id))));
 const tool=subs.find(event=>event.type==='subagent.tool').payload;
 line('16.3','subagent.tool carries',`tool_name ${tool.tool_name}, tool_preview "${short(tool.tool_preview)}"`);
 line('16.3','subagent.progress carries text',`"${short(subs.find(event=>event.type==='subagent.progress')?.payload.text)}"`);
 const done=subs.find(event=>event.type==='subagent.complete').payload;
 line('16.3','subagent.complete carries',`status ${done.status}, summary "${short(done.summary)}", duration_seconds ${typeof done.duration_seconds}, output_tail of ${done.output_tail?.length} (${keysOf(done.output_tail?.[0])})`);
 const stored=await storedMessages(a.stored_session_id);
 const call=JSON.parse(stored.find(row=>row.role==='tool'&&row.tool_name==='delegate_task').content);
 line('16.5','the stored delegate_task row holds',`status ${call.status}, ${'subagent_ids' in call?'subagent_ids':'no subagent_ids'}, ${'delegation_id' in call?'delegation_id':'no delegation_id'}`);
 const back=stored.find(row=>row.display_kind==='async_delegation_complete');
 line('16.5','the result is stored as',`role ${back.role}, display_kind ${back.display_kind}, display_metadata ${keysOf(back.display_metadata)}; delegation_id the tool's: ${back.display_metadata.delegation_id===delegated.delegation_id}; content starts "${short(back.content).slice(0,34)}"`);
 line('16.5','its display_metadata counts',`task_count ${back.display_metadata.task_count}, completed_count ${back.display_metadata.completed_count}, failed_count ${back.display_metadata.failed_count}, duration_seconds ${typeof back.display_metadata.duration_seconds}`);

 const b=await create(socket);
 const w1=JSON.stringify({path:'/work/probe-cards/plan.md',content:'# Plan\none\ntwo\n'});
 const w2=JSON.stringify({path:'/work/probe-cards/notes.txt',content:'a\nb\nc\n'});
 const w3=JSON.stringify({path:'/work/probe-cards/plan.md',old_string:'one',new_string:'one and a half'});
 await turn(socket,b.session_id,`${mark()}\nCALL write_file ${w1}\nCALL write_file ${w2}\nCALL patch ${w3}\nREPLY wrote two`);
 const ends=socket.events.filter(event=>event.session_id===b.session_id&&event.type==='tool.complete').map(event=>event.payload);
 const plain=text=>String(text).replace(/\u001b\[[0-9;]*m/g,'');
 const changes=record.split('\n').filter(each=>each.startsWith('16.6 tool.complete of '));
 assert.deepEqual(ends.map(each=>`16.6 tool.complete of ${each.name}: inline_diff ${typeof each.inline_diff}, its hunk "${plain(each.inline_diff).split('\n').find(text=>text.startsWith('@@'))}"; result holds ${keysOf(each.result)}`),changes);
 line('16.6','inline_diff\'s lines once its colours are taken out',`"${plain(ends[2].inline_diff).split('\n').slice(0,2).map(short).join(' | ')}"`);
 const rows=(await storedMessages(b.stored_session_id)).filter(row=>row.role==='tool');
 line('16.7','the stored tool rows carry display_metadata.tool_result_metadata.inline_diff',rows.map((row,at)=>`${row.tool_name} ${plain(row.display_metadata?.tool_result_metadata?.inline_diff??'none')===plain(ends[at].inline_diff)?'the same':'not the same'}`).join(', '));
 line('16.7','their content (the tool\'s answer) names the file',rows.map(row=>`${row.tool_name} resolved_path ${JSON.parse(row.content).resolved_path}`).join(', '));
 await socket.close();
});

test('a session from another app is put on the Engine\'s disk through its files route and imported by its handle (#1498)', async()=>{
 const socket=openSocket(); await socket.ready;
 const listedFirst=await socket.must('session.foreign.list',{});
 assert.equal(recorded('14.1','session.foreign.list answers').split(';')[0],Object.keys(listedFirst).join(', '));
 const handleOf=(source,path)=>createHash('sha256').update(`${source}:${path}`).digest('hex');
 const put=async(path,text)=>(await fetch(`${fake.managementAddress}/api/files/upload`,{method:'POST',headers:{authorization:`Bearer ${KEY}`,'content-type':'application/json'},
  body:JSON.stringify({path,data_url:`data:application/octet-stream;base64,${Buffer.from(text).toString('base64')}`,overwrite:false})})).json();
 const lines=rows=>rows.map(row=>JSON.stringify(row)).join('\n')+'\n';
 // The probe's own two logs (probe.mjs section 14).
 const claudeLog=lines([{type:'summary',summary:'Pricing page review'},
  {type:'user',sessionId:'probe-claude-1',cwd:'/Users/someone/site',message:{role:'user',content:'Review the pricing page copy'}},
  {type:'assistant',sessionId:'probe-claude-1',message:{role:'assistant',content:[{type:'text',text:'Here is my review.'},{type:'tool_use',name:'Read',input:{}}]}},
  {type:'user',sessionId:'probe-claude-1',message:{role:'user',content:[{type:'tool_result',content:'…'}]}},
  {type:'assistant',sessionId:'probe-claude-1',message:{role:'assistant',content:'Shorten the headline.'}}]);
 const codexLog=lines([{type:'session_meta',payload:{id:'probe-codex-1',cwd:'/home/someone/app'}},
  {type:'response_item',payload:{type:'message',role:'user',content:[{type:'input_text',text:'Draft a launch email'}]}},
  {type:'response_item',payload:{type:'function_call',name:'shell'}},
  {type:'response_item',payload:{type:'message',role:'assistant',content:[{type:'output_text',text:'Subject: We are live'}]}}]);
 const placed=await put(`.claude/projects/gtmworks-${mark()}/one.jsonl`,claudeLog);
 const handle=handleOf('claude',placed.path);
 const row=(await socket.must('session.foreign.list',{})).sessions.find(one=>one.id===handle);
 line('14.4','session.foreign.list then lists it, by sha256("<source>:<path>")',`${Object.keys(row).join(', ')}; source ${row.source}, title "${row.title}", turn_count ${row.turn_count}`);
 const preview=await socket.must('session.foreign.preview',{id:handle,profile:PROFILE});
 line('14.5','session.foreign.preview {id, profile} answers',`${Object.keys(preview).join(', ')}; ${preview.messages.map(one=>`${one.role} "${short(one.content)}"`).join(', ')}`);
 const imported=await socket.must('session.foreign.import',{id:handle,profile:PROFILE});
 line('14.6','session.foreign.import {id, profile} answers',`${Object.keys(imported).join(', ')}; already_imported ${imported.already_imported}`);
 assert.deepEqual((await storedMessages(imported.session_id)).map(message=>`${message.role} "${short(message.content)}"`),
  recorded('14.7','the imported session, read with the session routes').split('; its messages ')[1].split(/, (?=user|assistant)/));
 const resumed=await socket.must('session.resume',{session_id:imported.session_id,profile:PROFILE});
 const goOn=await turn(socket,resumed.session_id,`${mark()}\nREPLY continued here`);
 line('14.8','session.resume of it, then prompt.submit',`"${goOn.complete.text}"; the session holds ${(await storedMessages(imported.session_id)).map(message=>message.role).join(', ')}`);
 const run=await runOn(imported.session_id,'REPLY by a Run');
 line('14.9','a Run on the imported session',`${run.status} ${(await run.json())?.error?.code??''}`.trim());
 const again=await socket.must('session.foreign.import',{id:handle,profile:PROFILE});
 line('14.10','the same file imported again',`already_imported ${again.already_imported}, the same session: ${again.session_id===imported.session_id}`);
 const elsewhere=await put(`.claude/projects/gtmworks-${mark()}/two.jsonl`,claudeLog);
 const second=await socket.must('session.foreign.import',{id:handleOf('claude',elsewhere.path),profile:PROFILE});
 line('14.11','the same Claude Code session (its own sessionId) from another file, into the same profile',`already_imported ${second.already_imported}, the same session: ${second.session_id===imported.session_id}`);
 const other=await socket.must('session.foreign.import',{id:handle,profile:'default'});
 line('14.12','the same file into another profile',`already_imported ${other.already_imported}, another session: ${other.session_id!==imported.session_id}`);
 const codexPlaced=await put(`imported/codex/sessions/gtmworks-${mark()}/rollout-one.jsonl`,codexLog);
 const codex=await socket.must('session.foreign.import',{id:handleOf('codex',codexPlaced.path),profile:PROFILE});
 assert.equal(codex.already_imported,false);
 const refusedAs=async(label,path,text,source)=>{ const at=await put(path,text); const got=await socket.call('session.foreign.import',{id:handleOf(source,at.path),profile:PROFILE});
  return `${label}: ${got.error?`error ${got.error.code} ${got.error.message}`:'imported'}`; };
 line('14.14','files that are not a session',[
  await refusedAs('a Codex log put where Claude Code logs go',`.claude/projects/gtmworks-${mark()}/codex.jsonl`,codexLog,'claude'),
  await refusedAs('plain text',`.claude/projects/gtmworks-${mark()}/notes.jsonl`,'hello\nnot a session\n','claude'),
  await refusedAs('an empty file',`imported/codex/sessions/gtmworks-${mark()}/rollout-empty.jsonl`,'','codex')].join('; '));
 const unknown=await socket.call('session.foreign.import',{id:'0'.repeat(64),profile:PROFILE});
 line('14.15','a handle of no file',`error ${unknown.error?.code} ${unknown.error?.message}`);
 await socket.close();
});

// Section 15 (#1493): the fake's LIMIT ends the turn at once where the Engine first waits and tries again itself (15.2,
// not compared), and its reset is a second away, not a minute, so the retry is sent once it passed, polled for.
test('15. a rate limit\'s reset ends the turn with it, and the words sent again with the cut run once, as on the pinned Engine', async()=>{
 const limited=openSocket(); await limited.ready;
 const alone=await create(limited); const later=await create(limited);
 await turn(limited,later.session_id,`${mark()}\nREPLY before the limit`);
 const texts=new Map([[alone.session_id,`${mark()} alone\nLIMIT 1\nREPLY after the reset`],[later.session_id,`${mark()} after\nLIMIT 1\nREPLY after the reset`]]);
 const [aloneEnd,afterEnd]=await Promise.all([alone,later].map(each=>turn(limited,each.session_id,texts.get(each.session_id))));
 const surface=afterEnd.complete.error_surface??{};
 line('15.1','a turn whose model calls are all refused 429 with a reset ahead ends with message.complete',
  `status ${afterEnd.complete.status}; error_surface ${Object.keys(surface).join(', ')}; code ${surface.code}, retryable ${surface.retryable}; resets_at in epoch seconds, ahead of the end: ${typeof surface.resets_at==='number'&&surface.resets_at*1000>Date.now()}; the same for the session's first message: ${aloneEnd.complete.status} ${aloneEnd.complete.error_surface?.code}`);
 const failedRows=(await storedMessages(later.stored_session_id)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''}`);
 const failedHistory=(await limited.must('session.history',{session_id:later.session_id})).messages;
 const keptSurface=failedHistory.at(-1)?.display_metadata?.error_surface;
 line('15.3','the session holds afterwards',`${failedRows.join(', ')}; session.history's failed_turn row carries display_metadata.error_surface, code ${keptSurface?.code}, the same resets_at: ${keptSurface?.resets_at===surface.resets_at}; persisted_turn.user_row_id is the person's row: ${afterEnd.complete.persisted_turn?.user_row_id===afterEnd.submitted.user_row_id}`);
 const reset=Math.max(surface.resets_at,aloneEnd.complete.error_surface.resets_at)*1000;
 await until(()=>Date.now()>reset,'the reset');
 const resend=async(session,submitted,extra={})=>{
  const before=completes(limited,session.session_id).length;
  const got=await limited.call('prompt.submit',{session_id:session.session_id,text:texts.get(session.session_id),truncate_before_row_id:submitted.user_row_id,confirm_truncate:true,...extra});
  if(got.error) return {error:got.error};
  return {result:got.result,complete:await waitTurn(limited,session.session_id,before)};
 };
 const again=await resend(later,afterEnd.submitted);
 const againRows=(await storedMessages(later.stored_session_id)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''}`);
 line('15.4','after the reset, prompt.submit {text, truncate_before_row_id: the person\'s row, confirm_truncate: true} answers',
  again.error?`error ${again.error.code} ${short(again.error.message)}`:`${Object.keys(again.result).sort().join(', ')}, status ${again.result.status}; the turn ends "${again.complete.text}"; the session holds ${againRows.join(', ')}`);
 const bare=await resend(alone,aloneEnd.submitted);
 line('15.5','the same on a session whose first message it is',bare.error?`error ${bare.error.code}: ${short(bare.error.message)}`:`status ${bare.result.status}`);
 const empty=await resend(alone,aloneEnd.submitted,{confirm_empty_truncate:true});
 const emptyRows=(await storedMessages(alone.stored_session_id)).map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''}`);
 line('15.5','with confirm_empty_truncate: true as well',empty.error?`error ${empty.error.code} ${short(empty.error.message)}`:`status ${empty.result.status}; the turn ends "${empty.complete.text}"; the session holds ${emptyRows.join(', ')}`);
 const gone=await limited.call('prompt.submit',{session_id:later.session_id,text:'again',truncate_before_row_id:afterEnd.submitted.user_row_id,confirm_truncate:true});
 line('15.6','the same row cut a second time',gone.error?`error ${gone.error.code}: ${short(gone.error.message)}`:`status ${gone.result?.status}`);
 await limited.close();
});

// Part 11 (#1504): regenerate and edit, the cut Hermes Desktop sends (19.x). Not compared: 19.3, which reads the Engine's
// export route and a resumed session, and 19.5's model request, which the fake keeps no record of; the fake's held turn
// (DELAY) waits for the stop where the Engine's slept 20 s.
test('19. regenerate and edit cut the session before the person\'s row and go on from the words sent, as on the pinned Engine', async()=>{
 const socket=openSocket(); await socket.ready;
 const cutTurn=async(session,text,extra)=>{
  const before=completes(socket,session).length;
  const got=await socket.call('prompt.submit',{session_id:session,text,...extra});
  return got.error?{error:got.error}:{result:got.result,complete:await waitTurn(socket,session,before)};
 };
 const rows=async session=>(await socket.must('session.history',{session_id:session})).messages;
 const users=list=>list.filter(row=>row.role==='user');
 const shape=list=>list.filter(row=>row.role==='user'||row.role==='assistant').map(row=>`${row.role} "${short(row.content).replace(/<marker>\s*/,'').replace(/ ?REPLY .*/,'')||short(row.content)}"`).join(', ');
 // The probe's own short (rerun.mjs) does not cut a line at 140 characters.
 const errorOf=got=>`error ${got.error.code}: ${String(got.error.message).replace(/\s+/g,' ').trim()}`;
 const a=await create(socket); const m2=mark();
 await turn(socket,a.session_id,`${mark()} first ask\nREPLY first answer`);
 await turn(socket,a.session_id,`${m2} second ask\nREPLY second answer`);
 const lastRow=users(await rows(a.session_id)).at(-1).row_id;
 line('19.1','the person\'s rows carry row_id in session.history',String(users(await rows(a.session_id)).every(row=>Number.isInteger(row.row_id))));
 const regen=await cutTurn(a.session_id,`${m2} second ask\nREPLY second answer again`,{truncate_before_row_id:lastRow,confirm_truncate:true});
 line('19.1','regenerate: prompt.submit {the last message\'s words, truncate_before_row_id: its row, confirm_truncate: true} answers',`${Object.keys(regen.result).sort().join(', ')}; status ${regen.result.status}; the new row is not the old: ${regen.result.user_row_id!==lastRow}; survivor_user_row_ids ${regen.result.survivor_user_row_ids.length}; the turn ends "${regen.complete.text}"`);
 line('19.2','the session holds after it',shape(await storedMessages(a.stored_session_id)));
 line('19.2','session.history holds after it',(await rows(a.session_id)).map(row=>row.role).join(', '));
 const b=await create(socket);
 for(const [words,reply] of [['one','reply one'],['two','reply two'],['three','reply three']]) await turn(socket,b.session_id,`${mark()} ${words}\nREPLY ${reply}`);
 const rowTwo=users(await rows(b.session_id))[1].row_id;
 const edited=await cutTurn(b.session_id,`${mark()} two, edited\nREPLY reply to the edit`,{truncate_before_row_id:rowTwo,confirm_truncate:true});
 line('19.4','edit of the second of three messages, without confirm_deep_truncate',`status ${edited.result.status}; survivor_user_row_ids ${edited.result.survivor_user_row_ids.length}; the turn ends "${edited.complete.text}"`);
 line('19.5','the session holds after it',shape(await storedMessages(b.stored_session_id)));
 const rowAgain=users(await rows(b.session_id))[1].row_id;
 const deep=await cutTurn(b.session_id,`${mark()} two, edited again\nREPLY reply again`,{truncate_before_row_id:rowAgain,confirm_truncate:true,confirm_deep_truncate:true});
 line('19.6','the same with confirm_deep_truncate: true',`status ${deep.result.status}; the turn ends "${deep.complete.text}"`);
 line('19.7','a cut at a row an earlier cut took',errorOf(await socket.call('prompt.submit',{session_id:b.session_id,text:'stale',truncate_before_row_id:rowTwo,confirm_truncate:true})));
 line('19.7','a cut without confirm_truncate',errorOf(await socket.call('prompt.submit',{session_id:b.session_id,text:'no consent',truncate_before_row_id:rowAgain})));
 const c=await create(socket);
 await turn(socket,c.session_id,`${mark()} before\nREPLY done before`);
 const running=completes(socket,c.session_id).length;
 await socket.must('prompt.submit',{session_id:c.session_id,text:`${mark()} slow\nDELAY 20\nREPLY slow done`});
 await held(c.session_id);
 const rowSlow=users(await rows(c.session_id)).at(-1).row_id;
 const busy=await socket.call('prompt.submit',{session_id:c.session_id,text:`${mark()} slow, edited\nREPLY while running`,truncate_before_row_id:rowSlow,confirm_truncate:true});
 line('19.8','a cut sent while a turn runs',`${errorOf(busy)}; data ${Object.keys(busy.error.data??{}).sort().join(', ')}`);
 line('19.8','the same with queued: true',errorOf(await socket.call('prompt.submit',{session_id:c.session_id,text:`${mark()} slow, queued\nREPLY queued`,queued:true,truncate_before_row_id:rowSlow,confirm_truncate:true})));
 const stopAt=Date.now();
 const interrupted=socket.call('session.interrupt',{session_id:c.session_id});
 const right=await socket.call('prompt.submit',{session_id:c.session_id,text:`${mark()} slow, after the stop\nREPLY after the stop`,truncate_before_row_id:rowSlow,confirm_truncate:true});
 await interrupted;
 line('19.9','session.interrupt, then the cut at once',errorOf(right));
 const stopped=await waitTurn(socket,c.session_id,running);
 line('19.9','the stopped turn ends',`status ${stopped.status}; under 5 s after the stop: ${Date.now()-stopAt<5000}`);
 const after=await cutTurn(c.session_id,`${mark()} slow, after the stop\nREPLY after the stop`,{truncate_before_row_id:rowSlow,confirm_truncate:true});
 line('19.10','sent again once the stopped turn ended',`status ${after.result.status}; refused until the end`);
 line('19.10','the session holds after it',shape(await storedMessages(c.stored_session_id)));
 await socket.close();
});

// #1508, the probe's section 13 (lines 20.x): the shelf above the box, as Hermes Desktop's status stack reads it.
test('20. a background process, the goal and the to-do list answer as the pinned Engine did', async()=>{
 const socket=openSocket(); await socket.ready;
 const made=await create(socket);
 const short=JSON.stringify({command:'sleep 4; echo built; exit 3',background:true,notify_on_complete:true});
 const long=JSON.stringify({command:'sleep 600',background:true});
 const {complete}=await turn(socket,made.session_id,`CALL terminal ${short}\nCALL terminal ${long}\nREPLY started two`);
 assert.equal(complete.text,'started two');
 const spawned=socket.events.filter(event=>event.session_id===made.session_id&&event.type==='tool.complete').map(event=>event.payload.result);
 const listed=(await socket.must('process.list',{session_id:made.session_id})).processes;
 assert.deepEqual(listed.map(row=>[row.command,row.status,row.exit_code,row.notify_on_complete]),[['sleep 4; echo built; exit 3','running',undefined,true],['sleep 600','running',undefined,undefined]],'20.2');
 assert.ok(listed.every(row=>spawned.some(result=>result.session_id===row.session_id)),'20.2: a row is named by the id terminal answered');
 const before=completes(socket,made.session_id).length;
 fake.settings.chat.endProcess('sleep 4; echo built; exit 3',3);
 assert.deepEqual((await socket.must('process.list',{session_id:made.session_id})).processes.map(row=>[row.status,row.exit_code,row.completion_reason]).at(0),['exited',3,'exited'],'20.3');
 await waitTurn(socket,made.session_id,before);
 assert.match(socket.events.find(event=>event.session_id===made.session_id&&event.type==='status.update').payload.text,/^Background Process Failed \(exit 3\)/,'20.4');
 const kill=listed[1].session_id;
 const killed=await socket.must('process.kill',{session_id:made.session_id,process_id:kill});
 assert.deepEqual([killed.status,killed.termination_source],['killed','process.kill'],'20.5');
 assert.deepEqual((await socket.must('process.list',{session_id:made.session_id})).processes.map(row=>[row.status,row.exit_code,row.completion_reason]).at(1),['exited',-15,'killed'],'20.5');
 assert.equal((await socket.must('process.kill',{session_id:made.session_id,process_id:kill})).status,'already_exited','20.5');
 const other=await create(socket);
 assert.equal((await socket.call('process.kill',{session_id:other.session_id,process_id:kill})).error.code,4044,'20.6');
 assert.deepEqual((await socket.must('process.list',{session_id:other.session_id})).processes,[],'20.6');
 assert.equal((await socket.call('process.list',{session_id:'nope'})).error.code,4001,'20.6');

 assert.deepEqual((await socket.must('session.control.read',{session_id:other.session_id})).control.goal,null,'20.8');
 const set=await socket.must('command.dispatch',{session_id:other.session_id,name:'goal',arg:'Write three posts\nverify: three posts saved\nconstraints: no prices'});
 assert.deepEqual([set.type,set.message],['send','Write three posts'],'20.8');
 const goal=(await socket.must('session.control.read',{session_id:other.session_id})).control.goal;
 assert.deepEqual([goal.title,goal.status,goal.turns_used,goal.max_turns,goal.contract],['Write three posts','active',0,250,{outcome:'',verification:'three posts saved',constraints:'no prices',boundaries:'',stop_when:''}],'20.9');
 const paused=await socket.must('session.control',{session_id:other.session_id,action:'goal.pause'});
 assert.deepEqual([paused.control.goal.status,paused.control.goal.paused_reason],['paused','user-paused'],'20.11');
 assert.equal((await socket.must('session.control',{session_id:other.session_id,action:'goal.resume'})).control.goal.status,'active','20.12');
 assert.equal((await socket.call('session.control',{session_id:other.session_id,action:'goal.unknown'})).error.code,4004,'20.13');
 const cleared=await socket.must('session.control',{session_id:other.session_id,action:'goal.clear'});
 assert.deepEqual([cleared.control.goal,cleared.dispatch.output],[null,'✓ Goal cleared.'],'20.13');
 assert.equal(socket.events.filter(event=>event.session_id===other.session_id&&event.type==='session.control.update').at(-1).payload.control.goal,null,'20.13');

 const items=[{id:'1',content:'Draft the posts',status:'completed'},{id:'2',content:'Pick the images',status:'in_progress'},{id:'3',content:'Schedule them',status:'pending'}];
 const listing=await create(socket);
 await turn(socket,listing.session_id,`CALL tool_call ${JSON.stringify({name:'todo_list',arguments:{todos:items}})}\nREPLY planned`);
 const todos=socket.events.filter(event=>event.session_id===listing.session_id&&event.type==='todo.updated').map(event=>event.payload);
 assert.deepEqual(todos,[{todos:items,revision:1}],'20.15');
 const again=openSocket(); await again.ready;
 const resumed=await again.must('session.resume',{session_id:listing.stored_session_id,profile:PROFILE});
 assert.deepEqual(resumed.todo_state,{todos:items,revision:1},'20.17');
 assert.equal((await create(again)).todo_state,undefined,'20.17');
 await again.close(); await socket.close();
});

// #1687: a socket the Engine refuses (a wrong key, so its upgrade answers 401) errs, and calling close() on a socket
// whose handshake failed makes Node's WebSocket err again. The holder does not close it: it lets it go once, and its next
// try waits as a dropped socket's does.
test('a socket the Engine refuses ends once, and its next try waits the dropped socket\'s delay (#1687)',{timeout:10000},async()=>{
 const link=linkOf({address:fake.address,managementAddress:fake.managementAddress,key:'a-wrong-key'});
 // A Conversation of the Engine with a Turn open, so the holder tries the socket again for it. Each time the holder lets
 // a socket go it marks the Conversation detached: the marks count the lets-go.
 let letGo=0;
 link.byLive.set('a-live-session',{turn:{},waiting:[],get attached() { return true; },set attached(value) { if(value===false) letGo++; }});
 try {
  const started=Date.now();
  const opened=ready(link);
  const refused=link.socket;
  let errors=0;
  refused.addEventListener('error',()=>{ errors++; });
  // Node's WebSocket errs on the refusal and never says it closed: the holder is done with it then, as with a drop.
  assert.equal(await opened,false);
  assert.equal(letGo,1,'the refused socket let go once');
  assert.ok(link.timer,'a next try is waiting');
  // The next try is refused too: it comes only after the dropped socket's first wait (500 ms), before its second.
  await until(()=>letGo>=2,'the next try');
  const waited=Date.now()-started;
  assert.ok(waited>=450&&waited<1500,`the next try waited ${waited} ms`);
  assert.equal(link.failures,2,'each refusal told once');
  assert.ok(errors>=1&&errors<=2,`the refused socket erred ${errors} times, not in a loop`);
 } finally { forgetTurns(); }
});
