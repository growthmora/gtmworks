// Probe of #3558: the pinned Engine's `session.resume` of a Conversation whose sub-agent's row lost its `_delegate_from`
// mark, before and after gtmworks's plugin gives that row its mark back (session_reads.py restore_marks, POST
// /api/plugins/gtmworks/session-marks). The resume follows the same walk as the Engine's read (tui_gateway/methods_session.py
// `_resume_follow_tip` calls hermes_state_messages.py `resolve_resume_session_id`), so it lands in the unmarked sub-agent's
// session, which gtmworks refuses to open (lib/engine/turns/open.mjs). Each case's sessions are written with the Engine's
// own store (SessionDB on the profile's state.db), as session-read/probe.mjs writes them; each is resumed on the
// management listener's socket (/api/ws) as gtmworks resumes one, then the plugin's route is asked, then the session is
// resumed on a new socket. The answers are printed without ids or times, so two runs print the same lines.
import {engine,main,fail,must,manage,makeProfile,docker} from '../engine-stack/engine.mjs';
import {engineSocket} from '../../../lib/engine/transport.mjs';

const PROFILE='chat';
const connection={address:engine.run,key:engine.key,managementAddress:engine.manage};
const answer=(id,label,value)=>console.log(`${id} ${label}: ${value}`);
const store=(script,...args)=>JSON.parse(docker('exec','-u','10000',engine.container,'/opt/hermes/.venv/bin/python','-c',`
import json, sys
import sqlite3
from pathlib import Path
from hermes_state import SessionDB
STORE = '/opt/data/profiles/${PROFILE}/state.db'
db = SessionDB(Path(STORE))
def at(session):
    # SessionDB is v1's stand-in, with no way to a row of its own.
    with sqlite3.connect(STORE, timeout=30) as conn:
        conn.execute('UPDATE sessions SET started_at = (SELECT MAX(started_at) + 1 FROM sessions) WHERE id = ?', (session,))
def session(sid, source='tui', parent=None, mark=False, rows=0, label=None):
    db.create_session(sid, source, parent_session_id=parent, model_config={'_delegate_from': parent} if mark else None)
    at(sid)
    for n in range(rows):
        db.append_message(sid, 'user' if n % 2 == 0 else 'assistant', f'{label or sid}-{n:03d}')
    return sid
${script}
`,...args));

// One socket, as message-reactions/probe.mjs opens it: calls answered by id.
function openSocket() {
 const ws=engineSocket(connection,{path:'/api/ws',search:{token:engine.key}});
 const waiting=new Map(); let id=0;
 const ready=new Promise((resolve,reject)=>{
  ws.addEventListener('error',()=>reject(new Error('socket error')));
  ws.addEventListener('message',message=>{
   const frame=JSON.parse(message.data);
   if(frame.method==='event') { if(frame.params?.type==='gateway.ready') resolve(); return; }
   waiting.get(frame.id)?.(frame); waiting.delete(frame.id);
  });
 });
 const call=(method,params={})=>new Promise((resolve,reject)=>{
  const at=++id; waiting.set(at,resolve);
  ws.send(JSON.stringify({jsonrpc:'2.0',id:at,method,params}));
  setTimeout(()=>{ if(waiting.delete(at)) reject(new Error(`${method}: no answer`)); },60000);
 });
 const socket={call,must:async(method,params)=>{ const got=await call(method,params); if(got.error) fail(method,JSON.stringify(got.error)); return got.result; },
  close:()=>new Promise(resolve=>{ ws.addEventListener('close',()=>resolve(),{once:true}); setTimeout(resolve,3000); ws.close(); })};
 socket.ready=ready.then(()=>socket.must('client.capabilities',{server_requests:true}));
 return socket;
}
const resumed=async session=>{
 const socket=openSocket(); await socket.ready;
 try { const got=await socket.must('session.resume',{session_id:session,profile:PROFILE}); return String(got.stored_session_id??got.resumed??''); }
 finally { await socket.close(); }
};
const named=(id,asked)=>id===asked?'the asked session':id.replace(/^[a-z]+-/,'');

await main(async()=>{
 await makeProfile(PROFILE);
 const ids=store(`
cases = {}
session('unmarked-p', rows=6); cases['unmarked'] = 'unmarked-p'; session('unmarked-c', 'subagent', parent='unmarked-p', rows=4, label='CHILD')
session('nested-p', rows=6); cases['nested'] = 'nested-p'; session('nested-k', 'api_server', parent='nested-p', rows=6); session('nested-c', 'subagent', parent='nested-k', rows=4, label='CHILD')
session('sibling-p', rows=6); cases['sibling'] = 'sibling-p'; session('sibling-k', 'api_server', parent='sibling-p', rows=6); session('sibling-c', 'subagent', parent='sibling-p', rows=0)
session('marked-p', rows=6); cases['marked'] = 'marked-p'; session('marked-c', 'subagent', parent='marked-p', mark=True, rows=4, label='CHILD')
print(json.dumps(cases))
`);
 let line=0;
 for(const [name,session] of Object.entries(ids)) {
  const before=await resumed(session);
  const marks=await must(`the plugin's marks for ${name}`,manage('/api/plugins/gtmworks/session-marks',{method:'POST',body:{profile:PROFILE,session}}));
  const after=await resumed(session);
  const configs=store(`
rows = db._conn.execute("SELECT id, model_config FROM sessions WHERE source = 'subagent' AND id LIKE ?", (sys.argv[1] + '-%',)).fetchall()
print(json.dumps({row[0]: json.loads(row[1] or 'null') for row in rows}))
`,name);
  answer(`${++line}`,`${name}: the Engine's session.resume before lands on`,named(before,session));
  answer(`${line}.1`,`${name}: the plugin marks`,marks.marked.map(id=>id.replace(/^[a-z]+-/,'')).join(', ')||'nothing');
  answer(`${line}.2`,`${name}: the plugin says the resume lands on`,named(marks.session_id,session));
  answer(`${line}.3`,`${name}: the Engine's session.resume after lands on`,named(after,session));
  answer(`${line}.4`,`${name}: each sub-agent row's _delegate_from now names`,Object.entries(configs).map(([id,config])=>`${id.replace(/^[a-z]+-/,'')} ${config?._delegate_from?named(config._delegate_from,session):'none'}`).join(', '));
 }
 const missing=await manage('/api/plugins/gtmworks/session-marks',{method:'POST',body:{profile:PROFILE,session:'no-such-session'}});
 answer(`${++line}`,'a session the store does not hold, on the plugin\'s route',`${missing.status} ${JSON.stringify(missing.json)}`);
});
process.exit(0);
