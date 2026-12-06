// Probe of #1485: what a Conversation's Turn on the socket feeds besides its reply, on a throwaway Engine of the pinned
// image with the fake model. Run it through feeds.sh beside it. The socket is opened with gtmworks's own engineSocket, as
// probe.mjs opens it. It prints one line per answer, with nothing in it that changes from one run to the next.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,api,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='feeds';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const modelAddress=process.env.MODEL_ADDRESS;
const answer=(id,label,value)=>console.log(`${id} ${label}: ${value}`);
const mark=()=>`m-${randomUUID().slice(0,8)}`;

function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(); const events=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(); return; }
   if(frame.method) return;
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const must=(method,params={})=>new Promise((resolve,reject)=>{
  const at=++id; waiting.set(at,frame=>frame.error?reject(new Error(`${method}: ${JSON.stringify(frame.error)}`)):resolve(frame.result));
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
  setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer`)); },60000);
 });
 return {events,must,ready:ready.then(()=>must('client.capabilities',{server_requests:true})),close:()=>ws.close()};
}
const own=(socket,session)=>socket.events.filter(event=>event.session_id===session);
// A turn to its end, and then until the session.info the Engine sends once it settles (or 10 s): every event of it.
async function turn(socket,session,text) {
 const from=own(socket,session).length;
 await socket.must('prompt.submit',{session_id:session,text});
 const until=Date.now()+120000;
 for(;;) {
  const events=own(socket,session).slice(from);
  const end=events.findIndex(event=>event.type==='message.complete');
  if(end>=0&&(events.slice(end).some(event=>event.type==='session.info')||Date.now()>until)) return events;
  if(Date.now()>until) fail(`a turn of ${session} ends`,'no message.complete in 120 s');
  await sleep(100);
 }
}
const pairOf=info=>info?`${info.provider??'(none)'}/${info.model??'(none)'}`:'(none)';
const asked=async()=>(await (await fetch(`${modelAddress}/requests`)).json());
const storedRow=session=>must(`read session ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}?profile=${PROFILE}`));

await main(async()=>{
 console.log(`engine ${engine.image}`);
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===PROFILE)) await makeProfile(PROFILE);
 const socket=openSocket();
 await socket.ready;

 // --- 10.1 The model that served a Turn the fallback chain moved ---------------------------------------------------------
 console.log('--- 10.1 the model that served a Turn');
 const chat=await socket.must('session.create',{profile:PROFILE});
 const plain=await turn(socket,chat.session_id,`${mark()}\nREPLY plain`);
 const plainEnd=plain.findIndex(event=>event.type==='message.complete');
 const settled=plain.slice(plainEnd).find(event=>event.type==='session.info')?.payload;
 answer('10.1','after a Turn on the chosen model, the session.info after message.complete',
  settled?`running ${settled.running}, ${pairOf(settled)}`:'none within 10 s');
 // The profile's fallback chain as gtmworks writes it (lib/engine/models.mjs): provider and model only.
 await must('write the fallback chain',manage(`/api/config?profile=${PROFILE}`,{method:'PUT',body:{config:{fallback_providers:[{provider:'custom',model:'fake-model-b'}]}}}));
 const moved=await socket.must('session.create',{profile:PROFILE});
 const before=(await asked()).length;
 const refused=await turn(socket,moved.session_id,`${mark()}\nREFUSE fake-model\nREPLY moved`);
 const models=(await asked()).slice(before).filter(request=>request.model).map(request=>`${request.model}${request.refused?' (refused)':''}`);
 const end=refused.findIndex(event=>event.type==='message.complete');
 const infos=refused.filter(event=>event.type==='session.info');
 answer('10.2','a Turn whose chosen model answers 429 insufficient_quota: the model calls',models.join(', ')||'none');
 answer('10.3','its message.complete',`status ${refused[end]?.payload?.status}, text "${refused[end]?.payload?.text}"`);
 answer('10.4','its session.info events, in order (running, provider/model; the last after message.complete)',
  infos.map(event=>`${event.payload?.running} ${pairOf(event.payload)}`).join('; ')||'none');
 const next=await turn(socket,moved.session_id,`${mark()}\nREPLY next`);
 const nextModels=(await asked()).filter(request=>request.users?.some(text=>text.includes('REPLY next'))).map(request=>request.model);
 answer('10.5','the session\'s next Turn, nothing refused: its model calls, and the settled session.info',
  `${[...new Set(nextModels)].join(', ')}; ${pairOf(next.findLast(event=>event.type==='session.info')?.payload)}`);

 // --- 10.6 A delete while a Turn runs ------------------------------------------------------------------------------------
 console.log('--- 10.6 a delete while a Turn runs');
 const held=await socket.must('session.create',{profile:PROFILE});
 const from=own(socket,held.session_id).length;
 await socket.must('prompt.submit',{session_id:held.session_id,text:`${mark()}\nDELAY 6\nREPLY held`});
 await sleep(2000);
 const path=`/p/${PROFILE}/api/sessions/${encodeURIComponent(held.stored_session_id)}`;
 const during=await api(path,{method:'DELETE'});
 answer('10.6','DELETE /p/<profile>/api/sessions/<stored id> while the socket\'s Turn runs',`${during.status} ${during.json?.error?.code??during.text.slice(0,80)}`);
 for(const until=Date.now()+60000;!own(socket,held.session_id).slice(from).some(event=>event.type==='message.complete');) { if(Date.now()>until) fail('the held Turn ends','no message.complete'); await sleep(200); }
 await sleep(1500);
 const after=await api(path,{method:'DELETE'});
 answer('10.7','the same DELETE once the Turn ended',`${after.status} ${after.json?.object??after.text.slice(0,80)}`);

 // --- 10.8 The usage the stored row keeps --------------------------------------------------------------------------------
 console.log('--- 10.8 the stored row\'s usage');
 const counted=await socket.must('session.create',{profile:PROFILE});
 await turn(socket,counted.session_id,`${mark()}\nCALL skills_list {"category":"none"}\nREPLY counted`);
 const row=await storedRow(counted.stored_session_id);
 const keys=Object.keys(row).filter(key=>/tokens/.test(key)).sort();
 answer('10.8','the stored row of a socket session after a Turn of two model calls, its token fields',keys.join(', '));
 answer('10.9','input_tokens and output_tokens are counted (above 0)',`${Number(row.input_tokens)>0}, ${Number(row.output_tokens)>0}`);
 const usage=own(socket,counted.session_id).findLast(event=>event.type==='message.complete')?.payload?.usage;
 answer('10.10','message.complete\'s usage input and output equal the stored row\'s',`${usage?.input===row.input_tokens}, ${usage?.output===row.output_tokens}`);
 socket.close();
});
