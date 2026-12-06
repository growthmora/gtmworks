// Probe of #1505: how the pinned Engine takes a Conversation linked in a message. Hermes Desktop links a chat dropped on
// its composer as an `@session:<profile>/<stored id>` reference in the message's words (v0.23.0
// apps/desktop/src/app/chat/composer/inline-refs.ts `sessionInlineRef`); the Engine does not expand that reference
// itself (agent/context_references.py has no `session` kind), and the Agent reads the session with its `session_search`
// tool, which splits the link into a profile and an id and opens that profile's store read-only
// (tools/session_search_tool.py). On this Engine `session_search` is one of the deferred tools a turn reaches through
// `tool_call` (it is not in the turn's own tool list), so the fake model calls it that way. This probe runs it over the socket, as gtmworks drives a Conversation, on a throwaway
// Engine of the pinned image with the fake model, which makes the tool call the message names (`CALL`). Run it through
// link-chat.sh beside it. It prints one line per answer, with no ids and no times, so two runs print the same lines.
import {randomUUID} from 'node:crypto';
import {engine,main,fail,must,manage,makeProfile,startRun,waitRun} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='chat';
const OTHER='chat-two';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const say=line=>console.log(line);
const answer=(id,label,value)=>say(`${id} ${label}: ${value}`);

function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(); const events=[]; let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('close',event=>reject(new Error(`socket closed ${event.code}`)));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { events.push(frame.params); if(frame.params?.type==='gateway.ready') resolve(frame.params); return; }
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const call=(method,params={},timeout=60000)=>new Promise((resolve,reject)=>{
  const at=++id; waiting.set(at,resolve);
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
  setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer in ${timeout/1000} s`)); },timeout);
 });
 const must=async(method,params,timeout)=>{ const got=await call(method,params,timeout); if(got.error) fail(method,JSON.stringify(got.error)); return got.result; };
 const close=()=>new Promise(resolve=>{ ws.addEventListener('close',()=>resolve(),{once:true}); setTimeout(resolve,3000); ws.close(); });
 return {ready,call,must,events,close};
}

await main(async()=>{
 say(`engine ${engine.image}`);
 const have=await must('list profiles',manage('/api/profiles'));
 for(const name of [PROFILE,OTHER]) if(!(Array.isArray(have)?have:have.profiles).some(row=>row.name===name)) await makeProfile(name);
 const socket=openSocket();
 await socket.ready;
 await socket.must('client.capabilities',{server_requests:true});
 const turn=async(profile,text)=>{
  const session=await socket.must('session.create',{profile,idempotency_key:`probe:${randomUUID()}`});
  const before=socket.events.filter(event=>event.session_id===session.session_id&&event.type==='message.complete').length;
  await socket.must('prompt.submit',{session_id:session.session_id,text});
  for(let until=Date.now()+120000;;) {
   if(socket.events.filter(event=>event.session_id===session.session_id&&event.type==='message.complete').length>before) break;
   if(Date.now()>until) fail('a Turn ends','no message.complete');
   await new Promise(resolve=>setTimeout(resolve,100));
  }
  const rows=await must('read the session',manage(`/api/sessions/${encodeURIComponent(session.stored_session_id)}/messages?profile=${profile}`));
  return {session,rows:Array.isArray(rows)?rows:rows.messages};
 };
 const content=row=>typeof row?.content==='string'?row.content:JSON.stringify(row?.content??'');
 const toolSaid=rows=>content(rows.find(row=>row.role==='tool'));
 const holds=(text,word)=>JSON.stringify(text.includes(word));
 // A tool's answer as a line: no ids, no times, at most 300 characters.
 const plain=text=>text.replace(/[0-9]{8}_[0-9]{6}_[0-9a-f]+/g,'<id>').replace(/[0-9a-f]{8}-[0-9a-f-]{27}/g,'<id>').replace(/\d{4}-\d\d-\d\dT[\d:.]+Z?/g,'<time>').replace(/\s+/g,' ').slice(0,1500);
 const mode=text=>{ try { const read=JSON.parse(text); return JSON.stringify({success:read.success??null,mode:read.mode??null}); } catch { return plain(text); } };

 // 1. Two Conversations to link: one of the profile's own, one of another profile's.
 const own=await turn(PROFILE,'The launch codeword is MARIGOLD-SEVEN.\nREPLY Noted.');
 const other=await turn(OTHER,'The other codeword is HERON-NINE.\nREPLY Noted.');

 // 2. Linked in the same profile, as Desktop writes it: the reference first, then the words.
 const ownLink=`@session:${PROFILE}/${own.session.stored_session_id}`;
 const linked=await turn(PROFILE,`${ownLink}\n\nWhat was the codeword?\nCALL tool_call ${JSON.stringify({name:'session_search',arguments:{session_id:`${PROFILE}/${own.session.stored_session_id}`}})}\nREPLY The codeword was in it.`);
 const sent=linked.rows.find(row=>row.role==='user');
 answer(2,'the stored message keeps the reference as written',JSON.stringify(content(sent).startsWith(ownLink)));
 answer(2,'the Engine expanded nothing into the message',JSON.stringify(!content(sent).includes('MARIGOLD-SEVEN')));
 answer(2,'session_search with the link: the answer holds what was said there',holds(toolSaid(linked.rows),'MARIGOLD-SEVEN'));
 answer(2,'session_search with the link: the answer',mode(toolSaid(linked.rows)));

 // 3. Linked across profiles: another Agent's Conversation, read from this profile's session.
 const otherLink=`${OTHER}/${other.session.stored_session_id}`;
 const across=await turn(PROFILE,`@session:${otherLink}\n\nWhat was the codeword?\nCALL tool_call ${JSON.stringify({name:'session_search',arguments:{session_id:otherLink}})}\nREPLY The codeword was in it.`);
 answer(3,"session_search with another profile's link: the answer holds what was said there",holds(toolSaid(across.rows),'HERON-NINE'));
 answer(3,"session_search with another profile's link: the answer",mode(toolSaid(across.rows)));
 const bare=await turn(PROFILE,`What was the codeword?\nCALL tool_call ${JSON.stringify({name:'session_search',arguments:{session_id:other.session.stored_session_id}})}\nREPLY Looked.`);
 answer(3,"session_search with another profile's bare id",mode(toolSaid(bare.rows))+' '+holds(toolSaid(bare.rows),'HERON-NINE'));
 await socket.close();

 // 4. The same link in a Run of the same profile (the Run API's platform), for the tools a Run is given beside a socket Turn's.
 const runSession=`probe-link-${randomUUID()}`;
 const run=await startRun(PROFILE,`${ownLink}\n\nWhat was the codeword?\nCALL tool_call ${JSON.stringify({name:'session_search',arguments:{session_id:`${PROFILE}/${own.session.stored_session_id}`}})}\nREPLY The codeword was in it.`,{session_id:runSession});
 await waitRun(PROFILE,run.run_id);
 const runRows=await must('read the Run session',manage(`/api/sessions/${encodeURIComponent(runSession)}/messages?profile=${PROFILE}`));
 const rows=Array.isArray(runRows)?runRows:runRows.messages;
 answer(4,'a Run: session_search with the link: the answer holds what was said there',holds(toolSaid(rows),'MARIGOLD-SEVEN'));
 answer(4,'a Run: session_search with the link: the answer',mode(toolSaid(rows)));
});
