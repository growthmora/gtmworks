// Probe of #1504: Regenerate and edit-and-rerun on the Engine's socket (/api/ws), driven as Hermes Desktop's chat drives
// them (apps/desktop/src/app/session/hooks/use-prompt-actions/rewind.ts: a prompt.submit that cuts the session before a
// person's row and sends words as a new turn), on a throwaway Engine of the pinned image with the fake model. Run it
// through rerun.sh beside it. It prints part 11 of docs/engine-probes/conversation-socket.md: one line per answer,
// with no ids and no times, so two runs print the same lines.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,sleep} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='rerun';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const modelAddress=process.env.MODEL_ADDRESS;
const say=line=>console.log(line);
const answer=(id,label,value)=>say(`${id} ${label}: ${value}`);
const mark=()=>`m-${randomUUID().slice(0,8)}`;
const short=text=>String(text??'').replace(/\s+/g,' ').trim();
const keysOf=value=>Object.keys(value??{}).sort().join(', ');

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
const completes=(socket,session)=>socket.events.filter(event=>event.session_id===session&&event.type==='message.complete');
async function ends(socket,session,before) {
 const until=Date.now()+180000;
 for(;;) {
  const done=completes(socket,session);
  if(done.length>before) return done[before].payload;
  if(Date.now()>until) fail('turn','no end');
  await sleep(100);
 }
}
// A turn sent and followed to its end; `extra` are prompt.submit's own parameters (a cut).
async function turn(socket,session,text,extra={}) {
 const before=completes(socket,session).length;
 const sent=await socket.call('prompt.submit',{session_id:session,text,...extra});
 if(sent.error) return {error:sent.error};
 return {result:sent.result,complete:await ends(socket,session,before)};
}
const messages=async session=>(await must('read',manage(`/api/sessions/${encodeURIComponent(session)}/messages?profile=${PROFILE}&order=oldest&limit=200`))).messages;
const exported=async session=>(await must('export',manage(`/api/sessions/${encodeURIComponent(session)}/export?profile=${PROFILE}`))).messages;
const shape=rows=>rows.filter(row=>row.role==='user'||row.role==='assistant').map(row=>`${row.role} "${short(row.content).replace(/m-[0-9a-f]{8}\s*/,'').replace(/REPLY .*/,'').trim()||short(row.content).replace(/m-[0-9a-f]{8}\s*/,'')}"`).join(', ');
const history=async(socket,session)=>(await socket.must('session.history',{session_id:session})).messages;
const userRows=list=>list.filter(row=>row.role==='user');
// What the fake model was asked last for a turn that holds `marker`: the person's messages it saw.
async function seen(marker) {
 const kept=await (await fetch(`${modelAddress}/requests`)).json();
 const found=kept.filter(request=>request.tools.length&&request.users.some(text=>text.includes(marker))).at(-1);
 if(!found) fail(`the fake model was asked for ${marker}`,'no request holds it');
 return found.users.map(text=>`"${short(text).replace(/m-[0-9a-f]{8}\s*/,'').replace(/ ?REPLY .*/,'')}"`).join(', ');
}
const errorOf=got=>`error ${got.error.code}: ${short(got.error.message)}`;

await main(async()=>{
 say(`engine ${engine.image}`);
 const have=await must('list profiles',manage('/api/profiles'));
 if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===PROFILE)) await makeProfile(PROFILE);
 const socket=openSocket(); await socket.ready;
 say('--- 19. regenerate and edit');

 // --- Regenerate: the last reply asked for again --------------------------------------------------------------------
 const a=await socket.must('session.create',{profile:PROFILE});
 const m1=mark(); const m2=mark();
 await turn(socket,a.session_id,`${m1} first ask\nREPLY first answer`);
 const second=await turn(socket,a.session_id,`${m2} second ask\nREPLY second answer`);
 const before=await history(socket,a.session_id);
 const lastRow=userRows(before).at(-1).row_id;
 answer('19.1','the person\'s rows carry row_id in session.history',userRows(before).every(row=>Number.isInteger(row.row_id)));
 const regen=await turn(socket,a.session_id,`${m2} second ask\nREPLY second answer again`,{truncate_before_row_id:lastRow,confirm_truncate:true});
 answer('19.1','regenerate: prompt.submit {the last message\'s words, truncate_before_row_id: its row, confirm_truncate: true} answers',`${keysOf(regen.result)}; status ${regen.result.status}; the new row is not the old: ${regen.result.user_row_id!==lastRow}; survivor_user_row_ids ${regen.result.survivor_user_row_ids.length}; the turn ends "${regen.complete.text}"`);
 answer('19.2','the session holds after it',shape(await messages(a.stored_session_id)));
 answer('19.2','session.history holds after it',`${(await history(socket,a.session_id)).map(row=>row.role).join(', ')}`);
 const kept=await exported(a.stored_session_id);
 const dropped=kept.filter(row=>row.active===0||row.active===false);
 answer('19.3','the export route holds the cut rows, not active',`${dropped.length} rows, roles ${[...new Set(dropped.map(row=>row.role))].sort().join(', ')}; the old reply's words among them: ${dropped.some(row=>short(row.content)==='second answer')}`);
 answer('19.3','the messages route and session.history leave them out',`${!(await messages(a.stored_session_id)).some(row=>short(row.content)==='second answer')} and ${!(await history(socket,a.session_id)).some(row=>short(row.text??row.content)==='second answer')}`);
 const resumed=await socket.must('session.resume',{session_id:a.stored_session_id,profile:PROFILE});
 answer('19.3','a session resumed holds',`${(await history(socket,resumed.session_id)).map(row=>row.role).join(', ')}`);
 void second;

 // --- Edit an earlier message: the Conversation goes on from the new words ------------------------------------------
 const b=await socket.must('session.create',{profile:PROFILE});
 const e1=mark(); const e2=mark(); const e3=mark(); const e4=mark();
 await turn(socket,b.session_id,`${e1} one\nREPLY reply one`);
 await turn(socket,b.session_id,`${e2} two\nREPLY reply two`);
 await turn(socket,b.session_id,`${e3} three\nREPLY reply three`);
 const rowTwo=userRows(await history(socket,b.session_id))[1].row_id;
 const edited=await turn(socket,b.session_id,`${e4} two, edited\nREPLY reply to the edit`,{truncate_before_row_id:rowTwo,confirm_truncate:true});
 answer('19.4','edit of the second of three messages, without confirm_deep_truncate',edited.error?errorOf(edited):`status ${edited.result.status}; survivor_user_row_ids ${edited.result.survivor_user_row_ids.length}; the turn ends "${edited.complete.text}"`);
 answer('19.5','the session holds after it',shape(await messages(b.stored_session_id)));
 answer('19.5','the model was asked with the person\'s messages',await seen(e4));
 const rowAgain=userRows(await history(socket,b.session_id))[1].row_id;
 const deep=await turn(socket,b.session_id,`${mark()} two, edited again\nREPLY reply again`,{truncate_before_row_id:rowAgain,confirm_truncate:true,confirm_deep_truncate:true});
 answer('19.6','the same with confirm_deep_truncate: true',deep.error?errorOf(deep):`status ${deep.result.status}; the turn ends "${deep.complete.text}"`);
 const gone=await socket.call('prompt.submit',{session_id:b.session_id,text:'stale',truncate_before_row_id:rowTwo,confirm_truncate:true});
 answer('19.7','a cut at a row an earlier cut took',gone.error?errorOf(gone):`status ${gone.result.status}`);
 const bare=await socket.call('prompt.submit',{session_id:b.session_id,text:'no consent',truncate_before_row_id:rowAgain});
 answer('19.7','a cut without confirm_truncate',bare.error?errorOf(bare):`status ${bare.result.status}`);

 // --- While a turn runs ----------------------------------------------------------------------------------------------
 const c=await socket.must('session.create',{profile:PROFILE});
 const r1=mark(); const r2=mark();
 await turn(socket,c.session_id,`${r1} before\nREPLY done before`);
 const runningBefore=completes(socket,c.session_id).length;
 await socket.must('prompt.submit',{session_id:c.session_id,text:`${r2} slow\nDELAY 20\nREPLY slow done`});
 await sleep(1500);
 const rowSlow=userRows(await history(socket,c.session_id)).at(-1).row_id;
 const busy=await socket.call('prompt.submit',{session_id:c.session_id,text:`${mark()} slow, edited\nREPLY while running`,truncate_before_row_id:rowSlow,confirm_truncate:true});
 answer('19.8','a cut sent while a turn runs',busy.error?`${errorOf(busy)}; data ${keysOf(busy.error.data)}`:`status ${busy.result.status}`);
 const queued=await socket.call('prompt.submit',{session_id:c.session_id,text:`${mark()} slow, queued\nREPLY queued`,queued:true,truncate_before_row_id:rowSlow,confirm_truncate:true});
 answer('19.8','the same with queued: true',queued.error?`${errorOf(queued)}`:`status ${queued.result.status}`);
 const stopAt=Date.now();
 await socket.must('session.interrupt',{session_id:c.session_id});
 const right=await socket.call('prompt.submit',{session_id:c.session_id,text:`${mark()} slow, after the stop\nREPLY after the stop`,truncate_before_row_id:rowSlow,confirm_truncate:true});
 answer('19.9','session.interrupt, then the cut at once',right.error?`${errorOf(right)}`:`status ${right.result.status}`);
 const stopped=await ends(socket,c.session_id,runningBefore);
 answer('19.9','the stopped turn ends',`status ${stopped.status}; under 5 s after the stop: ${Date.now()-stopAt<5000}`);
 let tries=0; let after=right;
 while(after.error&&tries<40) { await sleep(250); tries++; after=await socket.call('prompt.submit',{session_id:c.session_id,text:`${mark()} slow, after the stop\nREPLY after the stop`,truncate_before_row_id:rowSlow,confirm_truncate:true}); }
 answer('19.10','sent again once the stopped turn ended',after.error?errorOf(after):`status ${after.result.status}; refused ${tries>0?'until the end':'never'}`);
 if(!after.error) await ends(socket,c.session_id,runningBefore+1);
 answer('19.10','the session holds after it',shape(await messages(c.stored_session_id)));
 socket.ws.close();
});
