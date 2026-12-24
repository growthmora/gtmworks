// Probe of #1694: how a branch's Engine copy is told from another child session, on the pinned Engine. A branch names its
// parent (`parent_session_id`) and carries the Engine's own branch mark, `model_config._branched_from`
// (tui_gateway/methods_session.py _persist_branch, hermes_state_sessions.py _is_explicit_branch_session). A compression
// continuation also names its parent but carries no such mark, and the profile's session list (the read
// lib/engine/sessions.mjs makes) leaves it out as a child. The answers are printed without ids or times, so two runs print
// the same lines.
import {randomUUID} from 'node:crypto';
import {engine,main,must,manage,makeProfile,sleep,docker} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='chat';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const answer=(id,label,value)=>console.log(`${id} ${label}: ${value}`);

// The management listener's own chat socket, as lib/engine/transport.mjs opens it for the Screen.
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
 const socket={events,call,
  must:async(method,params,timeout)=>{ const got=await call(method,params,timeout); if(got.error) throw new Error(`${method}: ${JSON.stringify(got.error)}`); return got.result; },
  close:()=>new Promise(resolve=>{ if(ws.readyState===WebSocket.CLOSED) return resolve(); ws.addEventListener('close',()=>resolve(),{once:true}); setTimeout(resolve,3000); ws.close(); })};
 socket.ready=ready.then(()=>socket.must('client.capabilities',{server_requests:true}));
 return socket;
}
async function waitTurn(socket,session,before,{timeout=120000}={}) {
 const until=Date.now()+timeout;
 for(;;) {
  const done=socket.events.filter(event=>event.session_id===session&&event.type==='message.complete');
  if(done.length>before) return done[before].payload;
  if(Date.now()>until) throw new Error(`a turn of ${session} did not end in ${timeout/1000} s`);
  await sleep(100);
 }
}
async function turn(socket,session,text) {
 const before=socket.events.filter(event=>event.session_id===session&&event.type==='message.complete').length;
 await socket.must('prompt.submit',{session_id:session,text});
 return waitTurn(socket,session,before);
}
const create=socket=>socket.must('session.create',{profile:PROFILE});
const storedRow=session=>must(`read session ${session}`,manage(`/api/sessions/${encodeURIComponent(session)}?profile=${PROFILE}`));
const listed=()=>must('list the profile\'s sessions',manage(`/api/sessions?profile=${PROFILE}&order=recent&limit=100`));

await main(async()=>{
 await makeProfile(PROFILE);
 const socket=openSocket(); await socket.ready;
 const parent=await create(socket);
 for(const reply of ['the first reply','the second reply','the third reply']) await turn(socket,parent.session_id,`REPLY ${reply}`);
 const branched=await socket.must('session.branch',{session_id:parent.session_id,count:4,name:'Probe · branch',idempotency_key:`probe-${randomUUID()}`});
 const branchRow=await storedRow(branched.stored_session_id);
 const branchList=await listed();
 const listedBranch=branchList.sessions.find(one=>one.id===branched.stored_session_id);
 answer('1','a branch child\'s stored row',`parent_session_id is the parent\'s: ${branchRow.parent_session_id===parent.stored_session_id}; _branched_from is the parent\'s: ${branchRow._branched_from===parent.stored_session_id}; the profile\'s list row\'s _branched_from is the parent\'s: ${listedBranch?._branched_from===parent.stored_session_id}`);
 await socket.close();

 // A compression continuation: the Engine's own publish_compression_child (hermes_state_compression.py, the call
 // agent/conversation_compression.py _publish_rotated_compaction makes) publishes a child of the parent with a handoff.
 // The pinned Engine compresses in place by default, so the probe calls that one function directly, as the rotation path
 // does, on the same profile's store; it writes nothing gtmworks keeps.
 const continuationId=`probe-compression-${randomUUID().slice(0,8)}`;
 docker('exec','-u','10000',engine.container,'/opt/hermes/.venv/bin/python','-c',`
import json, sys
from pathlib import Path
from hermes_state import SessionDB
parent, child = sys.argv[1], sys.argv[2]
db = SessionDB(Path('/opt/data/profiles/chat/state.db'))
from persistence.sqlite.conversation._store.compression import publish_compression_child
from persistence_assembly import open_persistence, profile_scope
store = open_persistence(profile_scope(home=Path('/opt/data/profiles/chat')), eager=True)
publish_compression_child(store._bound_store().holder(), parent_session_id=parent, child_session_id=child, source='tui',
 messages=[{'role':'user','content':'[CONTEXT COMPACTION] the probe\\'s handoff'},{'role':'user','content':'the tail'}],
 require_compression_lease=False)
row = db.get_session(child) or {}
print(json.dumps({'parent':row.get('parent_session_id'),'branched_from':row.get('_branched_from')}))
`,parent.stored_session_id,continuationId);
 const continuation=await storedRow(continuationId);
 const afterList=await listed();
 answer('2','a compression continuation\'s stored row',`parent_session_id is the parent\'s: ${continuation.parent_session_id===parent.stored_session_id}; _branched_from: ${continuation._branched_from??'none'}; the profile\'s list holds it: ${afterList.sessions.some(one=>one.id===continuationId)}`);
});
process.exit(0);
