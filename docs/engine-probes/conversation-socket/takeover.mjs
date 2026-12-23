// Probe of #4494: a session with a running turn that two sockets hold, as an old and a new process of gtmworks do while
// one takes over from the other. Run it through takeover.sh beside it. It prints part 23 of
// docs/engine-probes/conversation-socket.md: one line per answer, with no ids and no times, so two runs print the same.
import {engine,main,fail,must,manage,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='takeover';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const answer=(id,label,value)=>console.log(`${id} ${label}: ${value}`);
const short=text=>String(text??'').replace(/\s+/g,' ').trim().slice(0,160);

function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(); const events=[]; const requests=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(); return; }
   if(frame.method&&frame.id!==undefined) { requests.push(frame); return; }
   const pending=waiting.get(frame.id); waiting.delete(frame.id);
   if(pending) { clearTimeout(pending.timer); pending.resolve(frame); }
  });
 });
 const call=(method,params={},timeout=60000)=>new Promise((resolve,reject)=>{
  const at=++id;
  const timer=setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer`)); },timeout);
  waiting.set(at,{resolve,timer});
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
 });
 const ask=async(method,params)=>{ const got=await call(method,params); if(got.error) fail(method,JSON.stringify(got.error)); return got.result; };
 const closed=new Promise(resolve=>ws.addEventListener('close',resolve));
 return {ws,events,requests,call,ask,close:async()=>{ ws.close(); await closed; },ready:ready.then(()=>ask('client.capabilities',{server_requests:true}))};
}
const sockets=async()=>{ const both=[openSocket(),openSocket()]; await Promise.all(both.map(one=>one.ready)); return both; };
const until=async(check,what)=>{ for(const ends=Date.now()+60000;;await sleep(50)) { const got=await check(); if(got) return got; if(Date.now()>ends) fail(what,'nothing within a minute'); } };
const of=(socket,live,type)=>socket.events.filter(event=>event.session_id===live&&(!type||event.type===type));
const complete=(socket,live,count=1)=>until(()=>of(socket,live,'message.complete').length>=count,'the turn to end');
const made=async(socket)=>{ const got=await socket.ask('session.create',{profile:PROFILE}); return {live:got.session_id,stored:got.stored_session_id}; };
const stored=async session=>(await must('read',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${PROFILE}&order=oldest&limit=200`))).messages;
const rows=async session=>(await stored(session)).filter(row=>row.role!=='session_meta').map(row=>`${row.role}${row.display_kind?`(${row.display_kind})`:''}${row.tool_calls?.length?' (tool call)':''}`).join(', ');
const guardedCall='CALL tool_call {"calls":[{"name":"probe_guarded","arguments":{}}]}';
// The second socket takes the session as a new process does: which sessions run, resume, and what was missed from the start.
const take=async(socket,session)=>{
 const listed=(await socket.ask('session.active_list',{})).sessions.find(row=>row.session_key===session.stored);
 const resumed=await socket.ask('session.resume',{session_id:session.stored,profile:PROFILE});
 const since=await socket.ask('session.events.since',{session_id:resumed.session_id,last_seen:0});
 return {listed,resumed,since};
};

await main(async()=>{
 console.log(`engine ${engine.image}`);
 console.log('--- 23. a session two sockets hold, and the first closes');
 await makeProfile(PROFILE);

 {
  const [a,b]=await sockets(); const s=await made(a);
  await a.ask('prompt.submit',{session_id:s.live,text:'m-one\nDELAY 3\nREPLY one two three four five',queued:true});
  await until(()=>of(a,s.live,'message.start').length,'the turn to start');
  const {listed,resumed,since}=await take(b,s);
  answer('23.1','a second socket reads the running session',`active_list status ${listed?.status}; session.resume answers the same live session: ${resumed.session_id===s.live}, info.running ${resumed.info?.running}`);
  answer('23.1','session.events.since 0 there holds the turn from its start',`message.start ${since.events.filter(event=>event.type==='message.start').length}, truncated ${since.truncated}, open_requests ${since.open_requests.length}`);
  await complete(a,s.live); await complete(b,s.live); await sleep(300);
  const from=Math.max(...since.events.map(event=>event.seq));
  const tail=socket=>of(socket,s.live).filter(event=>event.seq>from).map(event=>`${event.seq} ${event.type}`).join('|');
  answer('23.2','with both sockets attached, each event after it goes to',tail(a)===tail(b)&&tail(a)?'both, with the same seq':'not the same on both');
  await a.close(); await b.close();
 }
 {
  const [a,b]=await sockets(); const s=await made(a);
  await a.ask('prompt.submit',{session_id:s.live,text:'m-two\nDELAY 3\nREPLY one two three four five',queued:true});
  await until(()=>of(a,s.live,'message.start').length,'the turn to start');
  const {since}=await take(b,s); await a.close();
  await complete(b,s.live); await sleep(300);
  const all=[...since.events,...of(b,s.live).filter(event=>event.seq>Math.max(...since.events.map(each=>each.seq)))];
  answer('23.3','the first socket closes mid-turn: the second reads',`"${all.filter(event=>event.type==='message.delta').map(event=>event.payload.text).join('')}", message.complete ${all.filter(event=>event.type==='message.complete').length}, status ${all.findLast(event=>event.type==='message.complete').payload.status}`);
  answer('23.3','the session holds',await rows(s.stored));
  await b.close();
 }
 for(const [part,kind,call] of [['23.4','approval',guardedCall],['23.6','clarify','CALL clarify {"questions":[{"question":"Which channel?","choices":["Email","LinkedIn"]}]}']]) {
  const [a,b]=await sockets(); const s=await made(a);
  await a.ask('prompt.submit',{session_id:s.live,text:`m-${kind}\n${call}\nREPLY after it`,queued:true});
  const request=await until(()=>a.requests.find(frame=>frame.method===kind&&frame.params.session_id===s.live),`the ${kind}`);
  const {listed,resumed,since}=await take(b,s); await sleep(500);
  answer(part,`${kind} open, a second socket resumes the session`,`active_list status ${listed?.status}; the request is sent to it as a frame: ${b.requests.length>0}; in session.resume's open_requests: ${(resumed.open_requests??[]).some(each=>each.id===request.id)}; in session.events.since's: ${since.open_requests.some(each=>each.id===request.id)}, the same params: ${JSON.stringify(since.open_requests[0]?.params)===JSON.stringify(request.params)}`);
  await a.close(); await sleep(1500);
  const after=await b.ask('session.events.since',{session_id:s.live,last_seen:0});
  answer(part,'then the first socket closes',`request.cancel: ${of(b,s.live,'request.cancel').length}; still in open_requests: ${after.open_requests.some(each=>each.id===request.id)}`);
  const give=()=>kind==='approval'?b.ask('approval.respond',{session_id:s.live,request_id:request.params.request_id,choice:'once'}):b.ask('clarify.lock',{request_id:request.id,question_id:request.params.questions[0].qid,answer:'LinkedIn'});
  const first=await give(); const again=await give();
  answer(part.replace(/\d$/,digit=>String(Number(digit)+1)),'answered on the second socket, then answered again',`${JSON.stringify(first)}; ${JSON.stringify(again)}`);
  await complete(b,s.live); await sleep(300);
  const tools=(await stored(s.stored)).filter(row=>row.role==='tool');
  answer(part.replace(/\d$/,digit=>String(Number(digit)+1)),'the tool ran',`${tools.length} time(s): ${short(tools[0]?.content).replace(/[0-9a-f]{8,}[\w-]*/g,'<id>')}`);
  await b.close();
 }
 {
  const [a,b]=await sockets(); const s=await made(a);
  await a.ask('prompt.submit',{session_id:s.live,text:`m-gap\n${guardedCall}\nREPLY after it`,queued:true});
  const request=await until(()=>a.requests.find(frame=>frame.method==='approval'),'the approval');
  await a.close(); await sleep(5000);
  const {since}=await take(b,s);
  answer('23.8','the first socket closes 5 s before the second resumes',`request.cancel ${since.events.filter(event=>event.type==='request.cancel').length}; still in open_requests: ${since.open_requests.some(each=>each.id===request.id)}`);
  await b.ask('approval.respond',{session_id:s.live,request_id:request.params.request_id,choice:'once'});
  await complete(b,s.live);
  await b.close();
 }
 {
  const [a,b]=await sockets(); const s=await made(a);
  await a.ask('prompt.submit',{session_id:s.live,text:`m-both\n${guardedCall}\nREPLY after it`,queued:true});
  const request=await until(()=>a.requests.find(frame=>frame.method==='approval'),'the approval');
  await take(b,s);
  const both=await Promise.all([a,b].map(socket=>socket.ask('approval.respond',{session_id:s.live,request_id:request.params.request_id,choice:'once'})));
  await complete(b,s.live); await sleep(300);
  answer('23.9','both sockets answer one approval at once',`resolved ${both.map(each=>each.resolved).sort().join(' and ')}; the tool ran ${(await stored(s.stored)).filter(row=>row.role==='tool').length} time(s); request.cancel reaches ${[a,b].filter(socket=>of(socket,s.live,'request.cancel').length).length} sockets, reason ${of(b,s.live,'request.cancel')[0]?.payload.reason}`);
  await a.close(); await b.close();
 }
 {
  const [a,b]=await sockets(); const s=await made(a);
  await a.ask('prompt.submit',{session_id:s.live,text:'m-steer\nDELAY 3\nCALL skills_list {"category":"none"}\nREPLY after it',queued:true});
  await until(()=>of(a,s.live,'message.start').length,'the turn to start');
  await take(b,s); await a.close();
  answer('23.10','the second socket steers a turn the first one started',JSON.stringify(await b.ask('session.steer',{session_id:s.live,text:'REPLY steered'})));
  await complete(b,s.live); await sleep(300);
  answer('23.10','the session holds',await rows(s.stored));
  const before=of(b,s.live,'message.start').length;
  await b.ask('prompt.submit',{session_id:s.live,text:'m-stop\nDELAY 30\nREPLY never',queued:true});
  await until(()=>of(b,s.live,'message.start').length>before,'the next turn to start');
  const c=openSocket(); await c.ready; await take(c,s); await b.close();
  answer('23.11','a second socket stops a turn the first one started',`${JSON.stringify(await c.ask('session.interrupt',{session_id:s.live}))}; the turn ends ${(await complete(c,s.live),of(c,s.live,'message.complete').at(-1).payload.status)}`);
  await c.close();
 }
 {
  const [a,b]=await sockets(); const s=await made(a);
  await a.ask('prompt.submit',{session_id:s.live,text:'m-first\nDELAY 3\nREPLY first',queued:true});
  await until(()=>of(a,s.live,'message.start').length,'the turn to start');
  const queued=await a.ask('prompt.submit',{session_id:s.live,text:'m-second\nREPLY second',queued:true});
  await take(b,s); await a.close();
  await complete(b,s.live,2); await sleep(1000);
  answer('23.12','a message the first socket queued behind the turn, the first closed',`${JSON.stringify(queued)}; turns ended on the second ${of(b,s.live,'message.complete').length}: ${of(b,s.live,'message.complete').map(event=>`"${event.payload.text}"`).join(', ')}`);
  answer('23.12','the session holds',await rows(s.stored));
  await b.close();
 }
});
