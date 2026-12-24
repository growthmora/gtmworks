// Probe of #3534: a Conversation's own messages read by gtmworks's plugin (session_reads.py) where its next Turn would be
// written, never in a sub-agent's session, on the pinned Engine. The Engine's own read (GET /api/sessions/<id>/messages)
// resolves a session forward to its newest child holding messages and passes over a sub-agent's child only by its
// `_delegate_from` mark (hermes_state_messages.py resolve_resume_session_id); a live sub-agent row was seen without it
// (#3400). Each case's sessions are written with the Engine's own store (SessionDB, on the profile's state.db, as the
// rotation path and the delegate tool write them); its two pages are read with the Engine's route first, before any
// sub-agent child exists, as the truth; then the sub-agent children are added, the plugin's first page is read, one more
// empty sub-agent child is added newer than every other, and the plugin's second page is read. The answers are printed
// without ids or times, so two runs print the same lines.
import {createHash} from 'node:crypto';
import {engine,main,must,manage,makeProfile,docker,sleep} from '../engine-stack/engine.mjs';

const PROFILE='chat';
const answer=(id,label,value)=>console.log(`${id} ${label}: ${value}`);
const store=(script,...args)=>JSON.parse(docker('exec','-u','10000',engine.container,'/opt/hermes/.venv/bin/python','-c',`
import json, sys, time
import sqlite3
from pathlib import Path
from hermes_state import SessionDB
STORE = '/opt/data/profiles/${PROFILE}/state.db'
db = SessionDB(Path(STORE))
def at(session):
    # Each session made starts after every one before it, across the probe's phases.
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

 // Phase 3 (#4434): which sessions ended with a question to the person, for the side panel (session_reads.py last_words).
 // Twenty sessions of the profile, one of 1,501 messages, on the Engine's own store and through the plugin's route.
 const asked=store(`
def say(sid, *rows, **kw):
    session(sid, **kw)
    for role, content, *kind in rows:
        db.append_message(sid, role, content, **({'display_kind': kind[0]} if kind else {}))
    return sid
hi = ('user', 'Plan it')
names = [
    say('ask-english', hi, ('assistant', 'Which one first?')), say('ask-arabic', hi, ('assistant', 'أبدأ بأنهي واحد؟')),
    say('ask-bold', hi, ('assistant', '**Which one first?**')), say('ask-bracket', hi, ('assistant', 'Ready (shall I send it?)')),
    say('ask-parts', hi, ('assistant', [{'type': 'text', 'text': 'Is it right?'}])),
    say('ask-said', hi, ('assistant', 'Which one? The second.')), say('ask-answered', hi, ('assistant', 'Which one?'), ('user', 'The second')),
    say('ask-noted', hi, ('assistant', 'Which one?'), ('user', 'a nudge', 'hidden')), say('ask-silent', hi)]
db.create_session('ask-long', 'tui'); at('ask-long')
db.append_messages_batch('ask-long', [{'role': 'user' if n % 2 == 0 else 'assistant', 'content': f'Line {n}. ' * 40} for n in range(1500)] + [{'role': 'assistant', 'content': 'Shall I go on?'}])
say('ask-carried', hi, ('assistant', 'Working on it.'))
db.publish_compression_child(parent_session_id='ask-carried', child_session_id='ask-carried-t', source='tui',
    messages=[{'role': 'user', 'content': '[CONTEXT COMPACTION] the handoff'}, {'role': 'assistant', 'content': 'Which one first?'}], require_compression_lease=False)
say('ask-helped', hi, ('assistant', 'It is done.')); say('ask-helped-c', ('assistant', 'Which file?'), source='subagent', parent='ask-helped')
names += ['ask-long', 'ask-carried', 'ask-helped'] + [say(f'ask-more-{n}', hi, ('assistant', 'Done.')) for n in range(8)]
print(json.dumps(names))
`);
 const last=body=>manage('/api/plugins/gtmworks/session-words',{method:'POST',body:{profile:PROFILE,...body}});
 const told=await must('the last words',last({sessions:[...asked,'no-such-session']}));
 for(const name of asked.filter(name=>!name.startsWith('ask-more'))) answer(`${line+1}`,`${name.slice(4)}: it ended with a question nobody answered`,told.sessions[name]?.asks);
 answer(`${line+2}`,'a session the store does not hold is told of',Object.hasOwn(told.sessions,'no-such-session'));
 const before=(await must('the list',manage(`/api/plugins/gtmworks/session-list?profile=${PROFILE}`))).mark;
 await must('again',last({sessions:asked}));
 answer(`${line+3}`,'the store is as it was before the read, by the mark the session list gives it',(await must('the list again',manage(`/api/plugins/gtmworks/session-list?profile=${PROFILE}&mark=${before}`))).unchanged===true);
 const plans=store(`
import importlib.util
spec = importlib.util.spec_from_file_location('session_reads', '/opt/hermes/plugins/gtmworks/session_reads.py')
reads = importlib.util.module_from_spec(spec); spec.loader.exec_module(reads)
with db._read_ctx() as conn:
    print(json.dumps([row[3] for row in conn.execute('EXPLAIN QUERY PLAN ' + reads.LAST, ('ask-long',))]))
`);
 answer(`${line+4}`,'how SQLite reads the last words',plans.join('; '));
 // The one line two runs do not share.
 const times=[]; for(let n=0;n<50;n++) { const from=performance.now(); await must('timed',last({sessions:asked})); times.push(performance.now()-from); }
 times.sort((a,b)=>a-b);
 answer('time',`the read of ${asked.length} sessions over HTTP, one of 1,501 messages, 50 times`,`median ${times[25].toFixed(1)} ms, slowest ${times[49].toFixed(1)} ms`);

 // Phase 4 (#4414): one message by the number gtmworks draws it under, or by its row (session_reads.py find), against the pages
 // the same plugin serves: a session of 10,000 messages, one compressed after 3,000 whose tail its child holds too, and the
 // cases of phase 1 whose newest child is a sub-agent's.
 store(`
db.create_session('find-long', 'tui'); at('find-long')
db.append_messages_batch('find-long', [{'role': 'user' if n % 2 == 0 else 'assistant', 'content': f'Line {n}. ' * 40} for n in range(10000)])
db.create_session('find-carried', 'tui'); at('find-carried')
db.append_messages_batch('find-carried', [{'role': 'user' if n % 2 == 0 else 'assistant', 'content': f'Old {n}. ' * 40} for n in range(3000)])
tail = [{key: each[key] for key in ('role', 'content', 'timestamp', 'message_uid')} for each in db.get_messages('find-carried', limit=4, latest=True)]
db.publish_compression_child(parent_session_id='find-carried', child_session_id='find-carried-t', source='tui',
    messages=[{'role': 'user', 'content': '[CONTEXT COMPACTION] the handoff'}] + tail + [{'role': 'user', 'content': 'After it'}, {'role': 'assistant', 'content': 'Done.'}], require_compression_lease=False)
print('{}')
`);
 const numberOf=message=>Number.parseInt(createHash('sha1').update(String(message.message_uid??message.id)).digest('hex').slice(0,10),16);
 const find=(session,named)=>must(`one message of ${session}`,manage(`/api/plugins/gtmworks/session-message?profile=${PROFILE}&session=${encodeURIComponent(session)}&${named}&inline_images=false`));
 for(const session of ['find-long','find-carried',ids.nested,ids.sibling,ids.squeezed]) {
  // Every page of the session, 500 at a time, newest first: where each message is on the screen.
  const rows=[];
  for(let offset=0;;offset+=500) {
   const page=await must(`a page of ${session}`,manage(`/api/plugins/gtmworks/session-messages?profile=${PROFILE}&session=${encodeURIComponent(session)}&limit=500&offset=${offset}&include_compacted=true&inline_images=false`));
   rows.push(...page.messages.toReversed()); if(page.messages.length<500) break;
  }
  const picked=[...new Set([0,1,3,5,49,50,Math.floor(rows.length/2),rows.length-2,rows.length-1])].filter(at=>at<rows.length);
  let same=0;
  for(const at of picked) for(const named of [`message=${numberOf(rows[at])}`,`message=${numberOf(rows[at])+7}&below=49`,`row=${rows[at].id}`]) {
   const {found}=await find(session,named); if(found.some(each=>each.offset===at&&JSON.stringify(each.message)===JSON.stringify(rows[at]))) same++;
  }
  answer(`${line+5}`,`${session.replace(/-[a-z]$/,'')}: ${rows.length} messages; each of ${picked.length}, by its number, by one drawn after it and by its row, is found as its page shows it, with its place`,same===picked.length*3);
 }
 answer(`${line+6}`,'a number no message has',JSON.stringify((await find('find-long','message=5')).found));
 const none=await manage(`/api/plugins/gtmworks/session-message?profile=${PROFILE}&session=no-such-session&row=1`);
 answer(`${line+6}`,'a session the store does not hold',`${none.status} ${JSON.stringify(none.json)}`);
 answer(`${line+6}`,'no message named, and one named twice',(await Promise.all(['below=1','row=1&message=1'].map(named=>manage(`/api/plugins/gtmworks/session-message?profile=${PROFILE}&session=find-long&${named}`)))).map(each=>each.status).join(', '));
 const [oldest]=(await must('the oldest',manage(`/api/plugins/gtmworks/session-messages?profile=${PROFILE}&session=find-long&limit=1&offset=9999&include_compacted=true&inline_images=false`))).messages;
 const [first3000]=(await must('the oldest carried',manage(`/api/plugins/gtmworks/session-messages?profile=${PROFILE}&session=find-carried&limit=1&offset=3000&include_compacted=true&inline_images=false`))).messages;
 for(const [label,session,message] of [['the oldest of 10,000','find-long',oldest],['one before a compression of 3,000','find-carried',first3000]]) {
  const took=[]; for(let n=0;n<15;n++) { const from=performance.now(); await find(session,`message=${numberOf(message)}`); took.push(performance.now()-from); }
  took.sort((a,b)=>a-b); answer('time',`${label}, found over HTTP, 15 times`,`median ${took[7].toFixed(0)} ms, slowest ${took[14].toFixed(0)} ms`);
 }

 // Phase 5 (#4482): the rows a session's files are listed from (session_reads.py files), against the pages the same plugin
 // serves: a session of 10,000 messages, one compressed after 3,000, and one of long messages.
 store(`
def made(sid, count, words=40):
    db.create_session(sid, 'tui'); at(sid)
    rows = []
    for n in range(count // 4):
        call = {'id': f'call-{n}', 'type': 'function', 'function': {'name': 'terminal', 'arguments': json.dumps({'command': 'make ' * 50})}}
        named = n % 25 == 0
        rows += [{'role': 'user', 'content': f'Ask {n}. ' * words + (f'\\n@image:/opt/data/profiles/${PROFILE}/images/upload_20261223_101010_{n:08x}.png' if named else '')},
                 {'role': 'assistant', 'content': f'Look {n}. ' * words + (f' MEDIA:/work/${PROFILE}/beside-{n}.md' if n % 25 == 1 else ''), 'tool_calls': [call], 'finish_reason': 'tool_calls'},
                 {'role': 'tool', 'content': json.dumps({'output': 'made ' * 400}), 'tool_call_id': f'call-{n}', 'tool_name': 'terminal'},
                 {'role': 'assistant', 'content': f'Done {n}. ' * words + (f'\\nMEDIA:/work/${PROFILE}/file-{n}.pdf' if named else ''), 'finish_reason': 'stop'}]
    db.append_messages_batch(sid, rows)
made('files-long', 10000)
made('files-heavy', 2000, 12000 // 25)
made('files-carried', 3000)
tail = [{key: each[key] for key in ('role', 'content', 'timestamp', 'message_uid')} for each in db.get_messages('files-carried', limit=1, latest=True)]
db.publish_compression_child(parent_session_id='files-carried', child_session_id='files-carried-t', source='tui',
    messages=[{'role': 'user', 'content': '[CONTEXT COMPACTION] the handoff'}] + tail + [{'role': 'user', 'content': 'After it'}, {'role': 'assistant', 'content': 'MEDIA:/work/${PROFILE}/after.pdf'}], require_compression_lease=False)
print('{}')
`);
 // A store that takes seconds holds Node: a moment for it to see the sockets the Engine closed meanwhile, or the next read
 // goes out on one and fails.
 await sleep(50);
 const filesOf=async session=>{
  let rows=[]; let answers=0; let most=0;
  for(;;) {
   const answer=await must(`the files' rows of ${session}`,manage(`/api/plugins/gtmworks/session-files?profile=${PROFILE}&session=${encodeURIComponent(session)}&skip=${rows.length}`));
   rows=[...answer.messages,...rows]; answers++; most=Math.max(most,Buffer.byteLength(JSON.stringify(answer)));
   if(!answer.more) return {rows,answers,most};
  }
 };
 const names=row=>/MEDIA:|\/work\/|@image:/.test(String(row.content));
 for(const session of ['files-long','files-heavy','files-carried']) {
  const shown=[];
  for(let offset=0;;offset+=500) {
   const page=await must(`a page of ${session}`,manage(`/api/plugins/gtmworks/session-messages?profile=${PROFILE}&session=${session}&limit=500&offset=${offset}&include_compacted=true&inline_images=false`));
   shown.unshift(...page.messages); if(page.messages.length<500) break;
  }
  const {rows,answers,most}=await filesOf(session);
  const key=row=>`${row.id} ${row.role} ${row.message_uid} ${row.timestamp} ${row.content}`;
  const beside=new Set(shown.filter(row=>row.role==='assistant'&&names(row)).flatMap(row=>(row.tool_calls??[]).map(call=>call.id)));
  const wanted=shown.filter(row=>names(row)||row.role==='tool'&&beside.has(row.tool_call_id)); const got=new Map(rows.map(row=>[row.id,row]));
  answer(`${line+7}`,`${session}: ${shown.length} messages; each of the ${wanted.length} that name a file, or answered a call beside one, is told as its page shows it, in order, and every message of the person's with them`,
   wanted.length>0&&wanted.every(row=>got.has(row.id)&&key(got.get(row.id))===key(row))&&shown.filter(row=>row.role==='user').every(row=>got.has(row.id))
   &&JSON.stringify(rows.map(row=>row.id))===JSON.stringify(shown.filter(row=>got.has(row.id)).map(row=>row.id)));
  answer(`${line+7}`,`${session}: told in answers`,`${answers}, the largest ${(most/1024/1024).toFixed(1)} MB`);
 }
 const lost=await manage(`/api/plugins/gtmworks/session-files?profile=${PROFILE}&session=no-such-session`);
 answer(`${line+8}`,'the files of a session the store does not hold',`${lost.status} ${JSON.stringify(lost.json)}`);
 const drawn=[]; for(let n=0;n<10;n++) { const from=performance.now(); await filesOf('files-long'); drawn.push(performance.now()-from); }
 drawn.sort((a,b)=>a-b); answer('time','the rows of the files of 10,000 messages over HTTP, 10 times',`median ${drawn[5].toFixed(0)} ms, slowest ${drawn[9].toFixed(0)} ms`);

 // Phase 6 (#4814): which of many sessions name a file (session_reads.py with_files): 200 of 40 messages, every fiftieth of
 // which names one, and the ones above, a compressed session's own among them.
 store(`
for each in range(200):
    db.create_session(f'year-{each}', 'tui'); at(f'year-{each}')
    db.append_messages_batch(f'year-{each}', [{'role': 'user' if n % 2 == 0 else 'assistant', 'content': f'Line {n}. ' * 60 + (f'MEDIA:/work/${PROFILE}/year-{each}.pdf' if each % 50 == 7 and n == 21 else '')} for n in range(40)])
print('{}')
`);
 await sleep(50);
 const withFiles=async sessions=>(await must('which name a file',manage('/api/plugins/gtmworks/sessions-with-files',{method:'POST',body:{profile:PROFILE,sessions}}))).sessions;
 const year=Array.from({length:200},(_,n)=>`year-${n}`);
 answer(`${line+9}`,'of 200 sessions, those that name a file',(await withFiles(year)).join(', '));
 answer(`${line+9}`,'of the ones above',(await withFiles(['alone-p','nested-p','files-long','files-heavy','files-carried','no-such-session'])).join(', '));
 const looked=[]; for(let n=0;n<20;n++) { const from=performance.now(); await withFiles(year); looked.push(performance.now()-from); }
 looked.sort((a,b)=>a-b); answer('time','which of 200 sessions of 40 messages name a file over HTTP, 20 times',`median ${looked[10].toFixed(0)} ms, slowest ${looked[19].toFixed(0)} ms`);
});
process.exit(0);
