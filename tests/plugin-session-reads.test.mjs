import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #3534: gtmworks's plugin reads a Conversation's messages where its next Turn would be written, never in a sub-agent's
// session (session_reads.py). Where that is, the Engine says (session_store.py landing): a stand-in of its walk is `walk` below, and
// docs/engine-probes/session-read and session-resume ask the pinned Engine itself, a sub-agent's row that lost its mark among
// them.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
/** The Engine's own walk to the session a resume lands on, as `lineage.resolve_resume_target` answers it. */
const walk=String.raw`
def walk(conn, sid):
    step = "SELECT id FROM sessions WHERE parent_session_id = ? AND COALESCE(source, '') NOT IN ('subagent', 'tool') ORDER BY rowid DESC LIMIT 1"
    while (child := conn.execute(step, (sid,)).fetchone()):
        sid = child[0]
    return sid
`;
const pages=String.raw`
import importlib.util, json, pathlib, sys
spec = importlib.util.spec_from_file_location('session_reads', pathlib.Path(sys.argv[1]) / 'session_reads.py')
reads = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reads)
class Store:
    def session(self, sid): return {'id': sid} if sid in ('n', 'n-k') else None
    def landing(self, sid): return 'n-k'
    def messages(self, sid, **asked): return [{'of': sid, **asked}]
db = Store()
out = {'page': reads.page(db, 'n', offset=5, limit=50, include_compacted=True), 'missing': reads.page(db, 'nobody', offset=0, limit=50, include_compacted=True),
       'ready': reads.made_ready(db, 'n'), 'nobody': reads.made_ready(db, 'nobody')}
for name, args in (('session', ('a b', 0, 50)), ('offset', ('n', -1, 50)), ('limit', ('n', 0, 501)), ('zero', ('n', 0, 0)), ('flag', ('n', True, 50))):
    try:
        reads.page(db, args[0], offset=args[1], limit=args[2], include_compacted=True); out[name] = 'accepted'
    except ValueError:
        out[name] = 'ValueError'
try:
    reads.made_ready(db, 'a b'); out['named'] = 'accepted'
except ValueError:
    out['named'] = 'ValueError'
print(json.dumps(out))
`;

test('a page is read of the session the Engine\'s resume lands on, which is also what a resume is held to',()=>{
 const run=spawnSync('python3',['-c',pages,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const out=JSON.parse(run.stdout);
 assert.deepEqual(out.page,['n-k',[{of:'n-k',limit:50,offset:5,compacted:true}]]);
 assert.equal(out.missing,null,'a session the store does not hold is none');
 assert.equal(out.ready,'n-k');
 assert.equal(out.nobody,null);
 for(const name of ['session','offset','limit','zero','flag','named']) assert.equal(out[name],'ValueError',name);
});

// #4434: the side panel is told which of its Conversations ended with a question to the person. The plugin reads each
// session's newest message of the Agent's, where its next Turn would be written, and says whether it ends with a question
// mark and nobody has answered it; one row a session, by the Engine's own index on (session_id, id).
const words=String.raw`
import contextlib, importlib.util, json, pathlib, sqlite3, sys

spec = importlib.util.spec_from_file_location('session_reads', pathlib.Path(sys.argv[1]) / 'session_reads.py')
reads = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reads)
conn = sqlite3.connect(':memory:')
conn.row_factory = sqlite3.Row
conn.execute("CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, parent_session_id TEXT, model_config TEXT, started_at REAL, end_reason TEXT)")
conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT, timestamp REAL, active INTEGER NOT NULL DEFAULT 1, display_kind TEXT, display_metadata TEXT, message_uid TEXT, tool_calls TEXT, finish_reason TEXT)")
# The indexes of the pinned release a planner could choose from (hermes_state_common.py).
conn.execute("CREATE INDEX idx_sessions_parent ON sessions(parent_session_id)")
conn.execute("CREATE INDEX idx_messages_session ON messages(session_id, timestamp)")
conn.execute("CREATE INDEX idx_messages_session_id ON messages(session_id, id)")
conn.execute("CREATE INDEX idx_messages_session_active ON messages(session_id, active, timestamp)")
conn.execute("CREATE INDEX idx_messages_session_uid ON messages(session_id, message_uid) WHERE message_uid IS NOT NULL")
clock = [0]
def session(sid, *rows, source='tui', parent=None, end=None):
    clock[0] += 1
    conn.execute("INSERT INTO sessions VALUES (?, ?, ?, NULL, ?, ?)", (sid, source, parent, clock[0], end))
    for role, content, *more in rows:
        kind, active = (more + [None, 1][len(more):])[:2]
        conn.execute("INSERT INTO messages (session_id, role, content, timestamp, active, display_kind) VALUES (?, ?, ?, ?, ?, ?)", (sid, role, content, clock[0], active, kind))
ran = []
class Store:
    @contextlib.contextmanager
    def reading(self):
        yield conn
    def landing(self, sid):
        return walk(conn, sid)
db = Store()
ask = ('user', 'Plan it')
session('english', ask, ('assistant', 'Two are ready. Which one first?'))
session('arabic', ask, ('assistant', 'أبدأ بأنهي واحد؟'))
session('bold', ask, ('assistant', '**Which one first?**\n'))
session('bracket', ask, ('assistant', 'It is ready (shall I send it?)'))
session('handed', ask, ('assistant', 'Shall I send it?\n\nMEDIA:/work/report.pdf'))
session('said', ask, ('assistant', 'Which one? The second is my pick.'))
session('answered', ask, ('assistant', 'Which one first?'), ('user', 'The second'))
session('skill', ask, ('assistant', 'Which one first?'), ('user', '/plan', 'skill_invocation'))
session('noted', ask, ('assistant', 'Which one first?'), ('user', 'model changed', 'model_switch'), ('user', 'a nudge', 'hidden'))
session('squeezed', ask, ('assistant', 'Which one first?'), ('user', '[CONTEXT COMPACTION] what was said'))
end = '--- END OF CONTEXT SUMMARY — respond to the message below, not the summary above ---'
session('carrying', ask, ('assistant', 'Which one first?'), ('user', f'[CONTEXT COMPACTION] what was said\n\n{end}\n\nThe second'))
session('ended', ask, ('assistant', 'Which one first?'), ('user', f'[CONTEXT COMPACTION] what was said\n\n{end}\n\n'))
again = '[STILL IN PROGRESS — this is the active request, restated after the compaction boundary because it was not finished yet. Continue it; do not start over.]'
session('restated', ask, ('assistant', 'Which one first?'), ('user', f'[CONTEXT COMPACTION] what was said\n\n{end}\n\n{again}\nPlan it'))
session('restated-alone', ask, ('assistant', 'Which one first?'), ('user', f'[CONTEXT COMPACTION] what was said\n\n{end}', 'hidden'), ('user', f'{again}\nPlan it'))
conn.execute("UPDATE messages SET display_metadata = ? WHERE session_id = 'restated-alone' AND content LIKE '[STILL%'", (json.dumps({'compaction_inflight_task_restatement': True}),))
session('quoted', ask, ('assistant', 'Which one first?'), ('user', f'{again} what is this?'))
session('quoting', ask, ('assistant', f'{again} Did you mean this?'))
session('folded', ask, ('assistant', f'[PRIOR CONTEXT — for reference only; not a new message]\nWhich one first?\n\n[END OF PRIOR CONTEXT — COMPACTION SUMMARY BELOW]\n\n[CONTEXT COMPACTION] what was said\n\n{end}'))
session('worked', ask, ('assistant', 'Shall I look?'), ('tool', '{}'), ('assistant', ''), ('tool', 'done?'), ('assistant', 'Looked. All is well.'))
session('rewound', ask, ('assistant', 'All is well.'), ('assistant', 'Which one first?', None, 0))
session('failed', ask, ('assistant', 'Your request was not processed. Try again?', 'failed_turn'))
# #5385: which of them left the person's message with no answer.
def closed(sid, meta, *rows):
    session(sid, ask, ('assistant', 'Your request was not processed.', 'failed_turn'), *rows)
    conn.execute("UPDATE messages SET display_metadata = ? WHERE session_id = ? AND display_kind = 'failed_turn'", (meta, sid))
closed('refused', json.dumps({'error': '402', 'error_surface': {'code': 'billing'}}))
closed('refused-noted', json.dumps({'error': '402'}), ('user', 'model changed', 'model_switch'))
closed('stopped', json.dumps({'interrupted': True}))
closed('asked-again', json.dumps({'error': '402'}), ('user', 'And now?'))
closed('answered-later', json.dumps({'error': '402'}), ('user', 'And now?'), ('assistant', 'Two are ready.'))
closed('spoke-since', json.dumps({'error': '402'}), ('user', 'a process ended', 'process_complete'), ('assistant', 'NO_REPLY'))
closed('unreadable', '{')
session('worked-failed', ask, ('assistant', 'I look first.'), ('tool', '{}'), ('assistant', 'This turn did not complete.', 'failed_turn'))
session('parts', ask, ('assistant', '\x00json:' + json.dumps([{'type': 'text', 'text': 'Here is the picture. '}, {'type': 'image_url'}, {'type': 'text', 'text': 'Is it right?'}])))
session('carried', ask, ('assistant', 'Working on it.'), end='compression')
session('carried-on', ('user', '[CONTEXT COMPACTION] what was said'), ('assistant', 'Which one first?'), parent='carried')
session('helped', ask, ('assistant', 'It is done.'))
session('helped-sub', ask, ('assistant', 'Which file?'), source='subagent', parent='helped')
session('silent', ask)
session('reacted', ask, ('assistant', 'Which one first?'), ('user', 'The second, thanks'), ('assistant', 'NO_REPLY'))
session('reacted-only', ask, ('assistant', 'NO_REPLY'))
session('closed-silent', ask, ('assistant', 'Shall I send it?\n\nNO_REPLY'))
session('reacted-twice', ask, ('assistant', 'It is live.'), ('user', 'Thanks'), ('assistant', 'NO_REPLY'), ('user', 'Great'), ('assistant', 'NO_REPLY'))
session('long', *[('user' if n % 2 == 0 else 'assistant', f'Line {n}.') for n in range(1500)], ('assistant', 'Shall I go on?' + ' ' * 2))
session('wordy', ask, ('assistant', 'word ' * 2000 + 'ready?'))
# #5560: the reply that ended on a question, for the Inbox: only one the Agent finished.
def replied(sid, content, tool_calls=None, finish=None, meta=None):
    session(sid, ask, ('assistant', content))
    conn.execute("UPDATE messages SET message_uid = ?, timestamp = 1700000000.5, tool_calls = ?, finish_reason = ?, display_metadata = ? WHERE session_id = ? AND role = 'assistant'", (f'uid-{sid}', tool_calls, finish, meta, sid))
replied('left', 'I read both. The first is ready.\n\n**Which one first?**', None, 'stop')
replied('left-arabic', 'قريت الاتنين. أبدأ بأنهي واحد؟', '[]', 'stop')
replied('left-path', 'Is this the one? Shall I send it?\n\n- **/work/co-1/my report.pdf**\n[the sheet](/work/co-1/a.xlsx)', None, 'stop')
replied('left-for-example', 'Ready. Do you want a page, e.g. a menu?')
replied('left-short-form', 'Both ran. Do we compare Meta vs. Google with Dr. Ali?')
replied('beside-a-call', 'Shall I look?', '[{"id": "c1"}]', 'tool_calls')
replied('cut-short', 'Shall I look?', None, None, json.dumps({'interrupted': True}))
replied('web-link', 'Shall I read it?\n[the page](https://example.com/a.html)', None, 'stop')
names = [r[0] for r in conn.execute("SELECT id FROM sessions WHERE id NOT IN ('carried-on', 'helped-sub')")]
# The Engine's own display read of a row it folded a summary into: the words the row holds in display_content.
def project(rows, **how):
    return [{**row, 'display_content': row['content'].split(']\n', 1)[1].split('\n\n[END', 1)[0]} if str(row['content']).startswith('[PRIOR CONTEXT') else row for row in rows]
# The Engine's own rule, whose two functions the route hands over (gateway/response_filters.py), in the one marker used here.
class Silence:
    is_intentional_silence_response = staticmethod(lambda text: text.strip() == 'NO_REPLY')
    strip_trailing_silence_marker = staticmethod(lambda text: text.rstrip().removesuffix('\nNO_REPLY').rstrip() if text.rstrip().endswith('\nNO_REPLY') else text)
out = {'read': reads.last_words(db, names + ['nobody'], project, Silence)}
conn.set_trace_callback(ran.append)
reads.last_words(db, ['long'], project, Silence)
conn.set_trace_callback(None)
steps = [0]
def tick():
    steps[0] += 1
conn.set_progress_handler(tick, 1)
reads.last_words(db, ['long'], project, Silence)
long_steps, steps[0] = steps[0], 0
reads.last_words(db, ['english'], project, Silence)
out['steps'] = [long_steps, steps[0]]
conn.set_progress_handler(None, 0)
out['plan'] = [row['detail'] for sql in ran if 'messages' in sql for row in conn.execute('EXPLAIN QUERY PLAN ' + sql)]
out['writes'] = [sql for sql in ran if not sql.lstrip().upper().startswith('SELECT')]
# #4477: the Engine wrote the session's rows again in the middle of a Turn: the old rows inactive, new ones with the same uids.
def written(sid, uid, active=1):
    return conn.execute("INSERT INTO messages (session_id, role, content, timestamp, active, message_uid) VALUES (?, 'user', 'Yes', 1, ?, ?)", (sid, active, uid)).lastrowid
session('rewritten')
was = [written('rewritten', 'u-1', 0), written('rewritten', 'u-2', 0), written('rewritten', 'u-cut', 0)]
bare = written('rewritten', None)
now = [written('rewritten', 'u-1'), written('rewritten', 'u-2')]
session('other'); foreign = written('other', 'u-3')
rows = lambda sid, asked: reads.rows_now(db, sid, asked)
out['ids'] = {'was': was, 'now': now, 'bare': bare, 'foreign': foreign}
conn.set_trace_callback(ran.clear() or ran.append)
out['rows'] = rows('rewritten', [*was, *now, bare, foreign, 10 ** 9])
conn.set_trace_callback(None)
out['rows_plan'] = [row['detail'] for sql in ran if 'messages' in sql for row in conn.execute('EXPLAIN QUERY PLAN ' + sql)]
out['rows_nobody'] = rows('nobody', [1])
for name, sid, asked in (('rows_none', 'rewritten', []), ('rows_flag', 'rewritten', [True]), ('rows_zero', 'rewritten', [0]), ('rows_many', 'rewritten', list(range(1, 60))), ('rows_session', 'a b', [1])):
    try:
        rows(sid, asked); out[name] = 'accepted'
    except ValueError:
        out[name] = 'ValueError'
for name, asked in (('named', ['a b']), ('many', ['english'] * 201), ('text', 'english')):
    try:
        reads.last_words(db, asked, project, Silence); out[name] = 'accepted'
    except ValueError:
        out[name] = 'ValueError'
# #4624: the Engine's display read takes the kind off a row it folded a summary into; the plugin keeps the row's own.
told = lambda rows, **how: [{**{k: v for k, v in row.items() if k != 'display_kind'}, 'display_content': 'live', 'how': how} if row.get('carrier') else row for row in rows]
out['shown'] = reads.shown(told, [{'carrier': 1, 'display_kind': 'process_complete'}, {'carrier': 1, 'display_kind': 'hidden'}, {'carrier': 1}, {'display_kind': 'hidden'}, {'role': 'user'}], home='h')
print(json.dumps(out))
`;

test('the plugin says which sessions ended with a question nobody answered, and the Agent\'s last words, one row a session by the index',()=>{
 const run=spawnSync('python3',['-c',walk+words,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const out=JSON.parse(run.stdout);
 const asks=Object.fromEntries(Object.entries(out.read).map(([name,read])=>[name,read.asks]));
 // #5385: a Turn the Engine closed as failed left no answer, unless its person stopped it, wrote again, or the Agent spoke since.
 assert.deepEqual(Object.keys(out.read).filter(name=>out.read[name].unanswered).sort(),['failed','refused','refused-noted','unreadable','worked-failed']);
 assert.deepEqual(asks,{
  english:true,arabic:true,bold:true,bracket:true,handed:true,said:false,answered:false,skill:false,
  // A note the Engine writes as the person's (a model changed, a nudge, a compaction's summary) is no answer.
  noted:true,squeezed:true,
  // The person's own message carried after the summary (#4624) is one.
  carrying:false,ended:true,
  // A request the Engine wrote again after the summary is the old one, never an answer; a question it folded is still asked.
  restated:true,'restated-alone':true,folded:true,
  // The same words from a person, or from the Agent, are their own.
  quoted:false,quoting:true,
  worked:false,rewound:false,failed:false,refused:false,'refused-noted':false,stopped:false,'asked-again':false,'answered-later':false,'spoke-since':false,unreadable:false,'worked-failed':false,parts:true,
  // Read where the next Turn is written: past a compression, never in a sub-agent's session.
  carried:true,helped:false,
  silent:false,long:true,wordy:true,
  // #4679: a reply that says it has nothing to say is looked past, to the words before it, which the person answered.
  reacted:false,'reacted-only':false,'closed-silent':true,'reacted-twice':false,
  left:true,'left-arabic':true,'left-path':true,'left-for-example':true,'left-short-form':true,'beside-a-call':true,'cut-short':true,'web-link':false});
 // #5560: of a finished reply that asks, its last sentence, the number the chat draws it under and its time; of any other, none.
 const question=(/** @type {string} */ name)=>out.read[name].question;
 assert.deepEqual(question('left'),{words:'**Which one first?**',message:parseInt(createHash('sha1').update('uid-left').digest('hex').slice(0,10),16),at:1700000000.5});
 assert.deepEqual(['english','left-arabic','handed','left-path','left-for-example','left-short-form','bracket','carried','closed-silent'].map(name=>question(name).words),
  ['Which one first?','أبدأ بأنهي واحد؟','Shall I send it?','Shall I send it?','Do you want a page, e.g. a menu?','Do we compare Meta vs. Google with Dr. Ali?','It is ready (shall I send it?)','Which one first?','Shall I send it?']);
 assert.equal(question('wordy').words.length,400);
 for(const name of ['said','answered','helped','failed','silent','reacted','web-link','beside-a-call','cut-short']) assert.equal(question(name),null,name);
 assert.deepEqual(out.shown.map(row=>({...row,how:undefined})),[{carrier:1,display_content:'live',display_kind:'process_complete'},{carrier:1,display_content:'live'},{carrier:1,display_content:'live'},{display_kind:'hidden'},{role:'user'}].map(row=>({...row,how:undefined})));
 assert.deepEqual(out.shown[0].how,{home:'h'});
 assert.equal('nobody' in out.read,false,'a session the store does not hold is left out');
 assert.equal(out.read.folded.words,'Which one first?','without the summary folded behind it');
 assert.equal(out.read.said.words,'Which one? The second is my pick.');
 assert.equal(out.read.answered.words,'Which one first?','the last words stay once answered');
 assert.equal(out.read.parts.words,'Here is the picture. Is it right?');
 assert.equal(out.read.failed.words,'','a failed Turn\'s own line is the Engine\'s, not the Agent\'s');
 assert.equal(out.read.silent.words,'');
 assert.equal(out.read.reacted.words,'Which one first?');
 assert.equal(out.read['reacted-only'].words,'');
 assert.equal(out.read['closed-silent'].words,'Shall I send it?');
 assert.equal(out.read['reacted-twice'].words,'It is live.');
 assert.equal(out.read.wordy.words.length,400,'an excerpt, never the whole message');
 assert.deepEqual(out.writes,[],'read-only');
 assert.ok(out.plan.length&&out.plan.every((/** @type {string} */ step)=>!/^SCAN|TEMP B-TREE/.test(step)),`by the index, with no scan and no sort: ${out.plan.join('; ')}`);
 assert.ok(out.steps[0]<out.steps[1]*1.5,`a session of 1,501 messages costs what one of two does: ${out.steps}`);
 for(const name of ['named','many','text']) assert.equal(out[name],'ValueError',name);
 // #4477: each row's own uid, and the row that holds that message now: one the Engine wrote again on another row, null for one
 // a cut took or another session's; a row with no uid, or not in the store, is left out.
 const {was,now,foreign}=out.ids;
 assert.deepEqual(out.rows,{[was[0]]:{uid:'u-1',row:now[0]},[was[1]]:{uid:'u-2',row:now[1]},[was[2]]:{uid:'u-cut',row:null},
  [now[0]]:{uid:'u-1',row:now[0]},[now[1]]:{uid:'u-2',row:now[1]},[foreign]:{uid:'u-3',row:null}});
 assert.equal(out.rows_nobody,null);
 assert.ok(out.rows_plan.length&&out.rows_plan.every((/** @type {string} */ step)=>!/^SCAN|TEMP B-TREE/.test(step)),`by the index: ${out.rows_plan.join('; ')}`);
 for(const name of ['rows_none','rows_flag','rows_zero','rows_many','rows_session']) assert.equal(out[name],'ValueError',name);
});

// #4414: a file a message names is opened by the message's number, however long ago it was written. The plugin answers the
// messages a page shows that have it, or the one of a row, with how many are newer, as a walk of the pages would find them.
const finding=String.raw`
import contextlib, importlib.util, json, pathlib, sqlite3, sys

spec = importlib.util.spec_from_file_location('session_reads', pathlib.Path(sys.argv[1]) / 'session_reads.py')
reads = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reads)
conn = sqlite3.connect(':memory:')
conn.execute("CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, parent_session_id TEXT, end_reason TEXT)")
conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, content TEXT, message_uid TEXT, active INTEGER DEFAULT 1, compacted INTEGER DEFAULT 0)")
def session(sid, rows, source='tui', parent=None, end=None):
    conn.execute("INSERT INTO sessions VALUES (?, ?, ?, ?)", (sid, source, parent, end))
    conn.executemany("INSERT INTO messages (session_id, content, message_uid, active, compacted) VALUES (?, ?, ?, ?, ?)", [(sid, *(list(row) + [1, 0][len(row) - 2:])) for row in rows])
asked = []
class Store:
    def session(self, sid):
        return conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
    @contextlib.contextmanager
    def reading(self):
        yield conn
    def landing(self, sid):
        return walk(conn, sid)
    def lineage(self, sid):
        parent = conn.execute("SELECT parent.id FROM sessions AS child JOIN sessions AS parent ON parent.id = child.parent_session_id AND parent.end_reason = 'compression' WHERE child.id = ?", (sid,)).fetchone()
        return [parent[0], sid] if parent else [sid]
    def messages(self, sid, limit, offset):
        asked.append([limit, offset])
        ids = self.lineage(sid)
        rows = conn.execute(f"SELECT id, content, message_uid FROM messages WHERE session_id IN ({','.join('?' * len(ids))}) AND (active = 1 OR compacted = 1) ORDER BY id DESC LIMIT ? OFFSET ?", (*ids, -1 if limit is None else limit, offset)).fetchall()
        return [{'id': row[0], 'content': row[1], 'message_uid': row[2]} for row in reversed(rows)]
db = Store()
session('long', [('old', 'uid-old'), ('no uid', None), ('undone', 'uid-undone', 0, 0), ('original', 'uid-tool', 0, 1)] + [(f'newer {n}', f'uid-{n}') for n in range(1100)] + [('pruned', 'uid-tool')])
session('squeezed', [('first', 'uid-first')], end='compression'); session('squeezed-on', [('after', 'uid-after')], parent='squeezed')
session('helped', [('own', 'uid-own')]); session('helped-sub', [('its', 'uid-its')], source='subagent', parent='helped')
def ask(sid, **named):
    asked.clear()
    told = reads.find(db, sid, **named)
    return None if told is None else [told[0], [[offset, each['content']] for offset, each in told[1]], len(asked)]
n = lambda uid, row=0: reads.number(row, uid)
out = {
  'number': n('uid-old'), 'old': ask('long', message=n('uid-old')), 'row numbered': ask('long', message=n(None, 2)), 'undone': ask('long', message=n('uid-undone')),
  'copies': ask('long', message=n('uid-tool')), 'newest': ask('long', message=n('uid-1099')), 'nobody': ask('long', message=5),
  'above': ask('long', message=n('uid-old') + 49, below=49), 'far above': ask('long', message=n('uid-old') + 49, below=48), 'under': ask('long', message=n('uid-old') - 1, below=49),
  'row': ask('long', row=1), 'no row': ask('long', row=99999), 'row elsewhere': ask('helped', row=1),
  'squeezed': ask('squeezed', message=n('uid-first')), 'helped': ask('helped', message=n('uid-its')), 'missing': ask('nobody', row=1)}
for name, named in (('neither', {}), ('both', {'message': 1, 'row': 1}), ('below', {'message': 1, 'below': 50}), ('minus', {'message': 1, 'below': -1})):
    try:
        ask('long', **named); out[name] = 'accepted'
    except ValueError:
        out[name] = 'ValueError'
try:
    ask('a b', row=1); out['named'] = 'accepted'
except ValueError:
    out['named'] = 'ValueError'
print(json.dumps(out))
`;

test('the plugin finds the message of a number or a row however long ago it was written, with how many are newer',()=>{
 const run=spawnSync('python3',['-c',walk+finding,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const out=JSON.parse(run.stdout);
 assert.equal(out.number,Number.parseInt(createHash('sha1').update('uid-old').digest('hex').slice(0,10),16),'the number the page draws it under');
 assert.deepEqual(out.old,['long',[[1103,'old']],3]);
 assert.deepEqual(out['row numbered'].slice(0,2),['long',[[1102,'no uid']]],'a row with no uid is numbered by its row');
 assert.deepEqual(out.undone,['long',[],0],'a message taken back is on no page');
 assert.deepEqual(out.copies.slice(0,2),['long',[[0,'pruned'],[1101,'original']]],'rows of one message a page shows apart, newest first');
 assert.deepEqual(out.newest,['long',[[1,'newer 1099']],1],'one page is read for a new one');
 assert.deepEqual(out.nobody,['long',[],0],'no message is read for a number none has');
 assert.deepEqual([out.above[1],out['far above'][1],out.under[1]],[[[1103,'old']],[],[]]);
 assert.deepEqual([out.row[1],out['no row'][1],out['row elsewhere'][1]],[[[1103,'old']],[],[]]);
 assert.deepEqual(out.squeezed,['squeezed-on',[[1,'first']],1],'past a compression, whose lineage is read once');
 assert.deepEqual(out.helped,['helped',[],0],'never in a sub-agent\'s session');
 assert.equal(out.missing,null);
 for(const name of ['neither','both','below','minus','named']) assert.equal(out[name],'ValueError',name);
});

// #5505: a compaction writes a person's message again without the delivery it came by, by which the page names who wrote it, and
// restates the one being worked on behind its summary, in a row with a uid and no kind of its own.
const sent=String.raw`
import contextlib, importlib.util, json, pathlib, sqlite3, sys
spec = importlib.util.spec_from_file_location('session_reads', pathlib.Path(sys.argv[1]) / 'session_reads.py')
reads = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reads)
conn = sqlite3.connect(':memory:')
conn.row_factory = sqlite3.Row
conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY, session_id TEXT, role TEXT, content TEXT, message_uid TEXT, platform_message_id TEXT, display_kind TEXT, absorbed_message_uids TEXT, active INTEGER, compacted INTEGER GENERATED ALWAYS AS (1 - active))")
note = 'internal_notification'
for row in [(1, 's', 'user', 'A', 'a', 'bot:a', note, None, 0), (2, 's', 'assistant', 'done', 'x', None, None, None, 0), (3, 's', 'user', 'B', 'b', 'bot:b', note, None, 0),
            (4, 's', 'user', 'a result', 'c', None, 'async_delegation_complete', None, 0), (5, 'other', 'user', 'theirs', 'd', 'bot:d', note, None, 0),
            (6, 's', 'user', 'A', 'a', None, None, None, 1), (7, 's', 'user', 'SUMMARY B', 'k', None, None, '["a", "b"]', 1),
            (8, 's', 'user', 'SUMMARY a result', 'l', None, None, '["c"]', 1), (9, 's', 'user', 'typed', 'd', None, None, 'no list', 1),
            (10, 's', 'user', 'C', 'e', 'bot:e', note, None, 1), (11, 's', 'user', 'noted', 'f', None, 'model_switch', None, 0), (12, 's', 'user', 'noted', 'f', None, None, None, 1)]:
    conn.execute('INSERT INTO messages VALUES (?,?,?,?,?,?,?,?,?)', row)
class Store:
    opened = 0
    def session(self, sid): return {'id': sid}
    def landing(self, sid): return sid
    def lineage(self, sid): return [sid]
    def messages(self, sid, **asked): return [dict(row) for row in conn.execute('SELECT * FROM messages WHERE session_id = ? AND active = 1 ORDER BY id', (sid,))]
    @contextlib.contextmanager
    def reading(self):
        self.opened += 1
        yield conn
# The Engine's own projection: the words behind a summary apart, and the row's kind off with it.
def project(rows, **how):
    assert not any('sent_kind' in row for row in rows)
    return [{**{key: value for key, value in row.items() if key != 'display_kind'}, 'display_content': row['content'][8:]} if row['content'].startswith('SUMMARY ') else dict(row) for row in rows]
db = Store()
_, rows = reads.page(db, 's', offset=0, limit=50, include_compacted=True)
whole = reads.as_sent(db, 's', [row for row in rows if row['id'] == 10])
print(json.dumps({'rows': [[row['id'], row['platform_message_id'], row.get('display_kind'), 'sent_kind' in row] for row in reads.shown(project, rows)], 'opened': db.opened, 'whole': len(whole),
                  'found': [row['platform_message_id'] for _, row in reads.find(db, 's', row=7)[1]]}))
`;
test('a message a compaction wrote again keeps the delivery it came by and the kind it was written with',()=>{
 const run=spawnSync('python3',['-c',sent,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const out=JSON.parse(run.stdout);
 assert.deepEqual(out.rows,[
  [6,'bot:a','internal_notification',false],
  [7,'bot:b','internal_notification',false],
  [8,null,'async_delegation_complete',false],
  [9,null,null,false],
  [10,'bot:e','internal_notification',false],
  [12,null,null,false],
 ],'the message restated is the last the summary\'s row absorbed, and another session\'s row of the same uid is never it');
 assert.deepEqual([out.opened,out.whole],[1,1],'a row that has both is not looked up');
 assert.deepEqual(out.found,['bot:b'],'one message found is as its page shows it');
});
