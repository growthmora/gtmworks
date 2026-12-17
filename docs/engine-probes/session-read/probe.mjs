// Probe of #3534: a Conversation's own messages read by gtmworks's plugin (session_reads.py) where its next Turn would be
// written, never in a sub-agent's session, on the pinned Engine. The Engine's own read (GET /api/sessions/<id>/messages)
// resolves a session forward to its newest child holding messages and passes over a sub-agent's child only by its
// `_delegate_from` mark (hermes_state_messages.py resolve_resume_session_id); a live sub-agent row was seen without it
// (#3400). Each case's sessions are written with the Engine's own store (SessionDB, on the profile's state.db, as the
// rotation path and the delegate tool write them); its two pages are read with the Engine's route first, before any
// sub-agent child exists, as the truth; then the sub-agent children are added, the plugin's first page is read, one more
// empty sub-agent child is added newer than every other, and the plugin's second page is read. The answers are printed
// without ids or times, so two runs print the same lines.
import {engine,main,must,manage,makeProfile,docker} from '../engine-stack/engine.mjs';

const PROFILE='chat';
const answer=(id,label,value)=>console.log(`${id} ${label}: ${value}`);
const store=(script,...args)=>JSON.parse(docker('exec','-u','10000',engine.container,'/opt/hermes/.venv/bin/python','-c',`
import json, sys, time
from pathlib import Path
from hermes_state import SessionDB
db = SessionDB(Path('/opt/data/profiles/${PROFILE}/state.db'))
def at(session):
    # Each session made starts after every one before it, across the probe's phases.
    db._execute_write(lambda conn: conn.execute('UPDATE sessions SET started_at = (SELECT MAX(started_at) + 1 FROM sessions) WHERE id = ?', (session,)))
def session(sid, source='tui', parent=None, mark=False, rows=0, label=None):
    db.create_session(sid, source, parent_session_id=parent, model_config={'_delegate_from': parent} if mark else None)
    at(sid)
    for n in range(rows):
        db.append_message(sid, 'user' if n % 2 == 0 else 'assistant', f'{label or sid}-{n:03d}')
    return sid
${script}
`,...args));
const pagePath=(route,session,offset)=>route==='engine'
 ?`/api/sessions/${encodeURIComponent(session)}/messages?profile=${PROFILE}&order=latest&limit=50&offset=${offset}&include_compacted=true&inline_images=false`
 :`/api/plugins/gtmworks/session-messages?profile=${PROFILE}&session=${encodeURIComponent(session)}&limit=50&offset=${offset}&include_compacted=true&inline_images=false`;
const read=(route,session,offset)=>must(`read ${session} at ${offset} on the ${route}'s route`,manage(pagePath(route,session,offset)));
// The words of two pages, oldest first, as a page reads them.
const words=pages=>[...pages].reverse().flatMap(page=>page.messages.map(message=>String(message.content)));

await main(async()=>{
 await makeProfile(PROFILE);
 // Phase 1: each case's own sessions, no sub-agent child yet. Every session holds 98 rows (two pages of 50) with its own
 // words, so a row of another session is seen at once.
 const ids=store(`
cases = {}
cases['alone'] = session('alone-p', rows=98)
cases['unmarked'] = session('unmarked-p', rows=98)
cases['marked'] = session('marked-p', rows=98)
session('nested-p', rows=98); cases['nested'] = 'nested-p'; session('nested-k', 'api_server', parent='nested-p', rows=98)
session('sibling-p', rows=98); cases['sibling'] = 'sibling-p'; session('sibling-k', 'api_server', parent='sibling-p', rows=98)
session('hop-r', rows=98); cases['hop'] = 'hop-r'; session('hop-m', 'api_server', parent='hop-r', rows=98); session('hop-t', 'api_server', parent='hop-m', rows=98)
session('squeezed-r', rows=60); cases['squeezed'] = 'squeezed-r'
db.publish_compression_child(parent_session_id='squeezed-r', child_session_id='squeezed-t', source='tui',
    messages=[{'role': 'user', 'content': '[CONTEXT COMPACTION] the probe\\'s handoff'}] + [{'role': 'user' if n % 2 == 0 else 'assistant', 'content': f'squeezed-t-{n:03d}'} for n in range(60)],
    require_compression_lease=False)
print(json.dumps(cases))
`);
 const truth={};
 for(const [name,session] of Object.entries(ids)) truth[name]=words([await read('engine',session,0),await read('engine',session,50)]);
 const landedTruth={};
 for(const [name,session] of Object.entries(ids)) landedTruth[name]=(await read('engine',session,0)).session_id;
 // Phase 2: the sub-agent children, as the delegate tool makes them but for `unmarked` ones, whose row lost the mark.
 store(`
session('unmarked-c', 'subagent', parent='unmarked-p', rows=7, label='CHILD')
session('marked-c', 'subagent', parent='marked-p', mark=True, rows=7, label='CHILD')
session('nested-c', 'subagent', parent='nested-k', rows=7, label='CHILD')
session('sibling-c', 'subagent', parent='sibling-p', rows=0)
session('hop-c', 'subagent', parent='hop-m', rows=0)
session('squeezed-c', 'subagent', parent='squeezed-t', rows=7, label='CHILD')
print('{}')
`);
 const first={}, engineNow={};
 for(const [name,session] of Object.entries(ids)) { first[name]=await read('plugin',session,0); engineNow[name]=(await read('engine',session,0)).session_id; }
 // With no sub-agent anywhere, the plugin's page is the Engine's own, every field of every row: read before any late
 // child is put under the control, so it stays child-free.
 const [engineFirst,pluginFirst]=[await read('engine',ids.alone,0),await read('plugin',ids.alone,0)];
 const aloneEqual=JSON.stringify(engineFirst.messages)===JSON.stringify(pluginFirst.messages);
 // Between the two pages: a newer empty sub-agent child under the session each read landed on.
 store(`
for name, landed in json.loads(sys.argv[1]).items():
    if name != 'alone':
        session(f'late-{name}', 'subagent', parent=landed, rows=0)
print('{}')
`,JSON.stringify(Object.fromEntries(Object.entries(first).map(([name,page])=>[name,page.session_id]))));
 let line=0;
 for(const [name,session] of Object.entries(ids)) {
  const second=await read('plugin',session,50);
  const read2=words([first[name],second]);
  const same=read2.length===truth[name].length&&read2.every((word,at)=>word===truth[name][at]);
  answer(`${++line}`,`${name}: the Engine's read before any sub-agent child landed on`,landedTruth[name]===session?'the asked session':landedTruth[name].replace(/^[a-z]+-/,''));
  answer(`${line}.1`,`${name}: the Engine's read now lands on`,engineNow[name]===session?'the asked session':engineNow[name].replace(/^[a-z]+-/,''));
  answer(`${line}.2`,`${name}: the plugin's two pages land on`,[first[name].session_id,second.session_id].map(id=>id===session?'the asked session':id.replace(/^[a-z]+-/,'')).join(', '));
  answer(`${line}.3`,`${name}: the plugin's two pages are the Engine's first read, row for row, in order`,`${same} (${read2.length} rows; a sub-agent's row among them: ${read2.some(word=>word.startsWith('CHILD'))})`);
 }
 answer(`${++line}`,'alone: the plugin\'s first page and the Engine\'s, every field of every row, equal',aloneEqual);
 const missing=await manage(pagePath('plugin','no-such-session',0));
 answer(`${++line}`,'a session the store does not hold, on the plugin\'s route',`${missing.status} ${JSON.stringify(missing.json)}`);
});
process.exit(0);
