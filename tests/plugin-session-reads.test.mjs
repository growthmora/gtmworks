import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #3534: gtmworks's plugin reads a Conversation's messages where its next Turn would be written, never in a sub-agent's
// session (session_reads.py). Over the plugin's own Python on a real SQLite file with the Engine's sessions and messages
// columns, with stand-ins of the Engine's two walk steps written as the pinned release writes them but without its JSON
// helpers (docs/engine-probes/session-read.md runs the same module on the pinned Engine's own store and SQL).
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import contextlib, importlib.util, json, pathlib, sqlite3, sys

spec = importlib.util.spec_from_file_location('session_reads', pathlib.Path(sys.argv[1]) / 'session_reads.py')
reads = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reads)
conn = sqlite3.connect(':memory:')
conn.row_factory = sqlite3.Row
conn.execute("CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, parent_session_id TEXT, model_config TEXT, started_at REAL, end_reason TEXT)")
conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT)")
clock = [0]
def session(sid, source='tui', parent=None, mark=False, rows=0, end=None):
    clock[0] += 1
    conn.execute("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?)", (sid, source, parent, json.dumps({'_delegate_from': parent}) if mark else None, clock[0], end))
    for n in range(rows):
        conn.execute("INSERT INTO messages (session_id, role, content) VALUES (?, ?, ?)", (sid, 'user' if n % 2 == 0 else 'assistant', f'{sid}-{n}'))
mark = "json_extract(COALESCE(child.model_config, '{}'), '$._delegate_from') IS NULL"
chain = reads._without_subagents(
    "SELECT child.id FROM sessions parent JOIN sessions child ON child.parent_session_id = parent.id WHERE parent.id = ? "
    f"AND parent.end_reason = 'compression' AND {mark} AND COALESCE(child.source, '') != 'tool' ORDER BY child.started_at DESC LIMIT 1")
child = reads._without_subagents(
    f"SELECT id FROM sessions AS child WHERE child.parent_session_id = ? AND {mark} AND COALESCE(child.source, '') != 'tool' "
    "ORDER BY child.started_at DESC, child.id DESC LIMIT 1")

class Store:
    def get_session(self, sid):
        return conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
    @contextlib.contextmanager
    def _read_ctx(self):
        yield conn
    def get_messages(self, sid, limit, offset, latest, include_compacted, include_ancestors):
        rows = [r['content'] for r in conn.execute("SELECT content FROM messages WHERE session_id = ? ORDER BY id DESC LIMIT ? OFFSET ?", (sid, limit, offset))]
        return {'asked': [limit, offset, latest, include_compacted, include_ancestors], 'rows': rows[::-1]}
db = Store()
def landed(sid):
    return reads.tip(conn, sid, chain, child)

session('alone', rows=4)
session('p', rows=4); session('p-sub', 'subagent', 'p', rows=3)
session('m', rows=4); session('m-sub', 'subagent', 'm', mark=True, rows=3)
session('n', rows=4); session('n-k', 'api_server', 'n', rows=4); session('n-sub', 'subagent', 'n-k', rows=3)
session('s', rows=4); session('s-k', 'api_server', 's', rows=4); session('s-empty', 'subagent', 's', rows=0)
session('h', rows=4); session('h-m', 'api_server', 'h', rows=4); session('h-t', 'api_server', 'h-m', rows=4); session('h-empty', 'subagent', 'h-m')
session('t', rows=4); session('t-tool', 'tool', 't', rows=3)
session('z', rows=4, end='compression'); session('z-sub', 'subagent', 'z', rows=3); session('z-k', 'tui', 'z', rows=2); conn.execute("UPDATE sessions SET started_at = 0 WHERE id = 'z-k'")
session('e'); session('e-k', 'api_server', 'e')
out = {name: landed(name) for name in ('alone', 'p', 'm', 'n', 's', 'h', 't', 'z', 'e')}
out['page'] = reads.page(db, 'n', offset=0, limit=50, include_compacted=True, sql=(chain, child, 1000))
out['missing'] = reads.page(db, 'nobody', offset=0, limit=50, include_compacted=True, sql=(chain, child, 1000))
for name, args in (('session', ('a b', 0, 50)), ('offset', ('n', -1, 50)), ('limit', ('n', 0, 501)), ('zero', ('n', 0, 0)), ('flag', ('n', True, 50))):
    try:
        reads.page(db, args[0], offset=args[1], limit=args[2], include_compacted=True, sql=(chain, child, 1000)); out[name] = 'accepted'
    except ValueError:
        out[name] = 'ValueError'
try:
    reads._without_subagents("SELECT 1 ORDER BY a UNION SELECT 2 ORDER BY b"); out['two'] = 'accepted'
except RuntimeError:
    out['two'] = 'RuntimeError'
print(json.dumps(out))
`;

test('the plugin\'s read lands where the Engine\'s would, but never in a child a sub-agent made, marked or not, holding rows or not',()=>{
 const run=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const out=JSON.parse(run.stdout);
 assert.equal(out.alone,'alone');
 assert.equal(out.p,'p','an unmarked sub-agent child with rows is passed over');
 assert.equal(out.m,'m','a marked one, as the Engine does');
 assert.equal(out.n,'n-k','a continuation is followed, and the sub-agent under it passed over');
 assert.equal(out.s,'s-k','a newer empty sub-agent child does not stop the walk short of the continuation');
 assert.equal(out.h,'h-t','nor two hops down');
 assert.equal(out.t,'t','a tool\'s session is passed over, as the Engine does');
 assert.equal(out.z,'z-k','the compression chain passes over a sub-agent child too, even the newer one');
 assert.equal(out.e,'e','with no rows anywhere, the session asked (the compression chain\'s end), as the Engine answers');
 assert.deepEqual(out.page,['n-k',{asked:[50,0,true,true,true],rows:['n-k-0','n-k-1','n-k-2','n-k-3']}],'the landed session\'s page, newest first with its compression ancestors, as the Engine\'s route reads');
 assert.equal(out.missing,null,'a session the store does not hold is none');
 for(const name of ['session','offset','limit','zero','flag']) assert.equal(out[name],'ValueError',name);
 assert.equal(out.two,'RuntimeError','an Engine step that is not the one the read was written for is refused');
});

// #3558: the Engine's resume walks as its read does, so a Conversation whose sub-agent's row lost its mark resumed into the
// sub-agent's session and could not take a new message. The plugin gives each such row on the walk the mark the Engine
// writes on every sub-agent's row it makes (`_delegate_from`, its parent) with the Engine's own write, and the Engine's
// own walk (its SQL as written, no plugin condition) then lands where the plugin's read does.
const marks=String.raw`
import contextlib, importlib.util, json, pathlib, sqlite3, sys

spec = importlib.util.spec_from_file_location('session_reads', pathlib.Path(sys.argv[1]) / 'session_reads.py')
reads = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reads)
conn = sqlite3.connect(':memory:')
conn.row_factory = sqlite3.Row
conn.execute("CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, parent_session_id TEXT, model_config TEXT, started_at REAL, end_reason TEXT)")
conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT)")
clock = [0]
def session(sid, source='tui', parent=None, config=None, rows=0, end=None):
    clock[0] += 1
    conn.execute("INSERT INTO sessions VALUES (?, ?, ?, ?, ?, ?)", (sid, source, parent, config, clock[0], end))
    for n in range(rows):
        conn.execute("INSERT INTO messages (session_id, role, content) VALUES (?, ?, ?)", (sid, 'user', f'{sid}-{n}'))
mark = "json_extract(COALESCE(child.model_config, '{}'), '$._delegate_from') IS NULL"
engine_chain = ("SELECT child.id FROM sessions parent JOIN sessions child ON child.parent_session_id = parent.id WHERE parent.id = ? "
    f"AND parent.end_reason = 'compression' AND {mark} AND COALESCE(child.source, '') != 'tool' ORDER BY child.started_at DESC LIMIT 1")
engine_child = (f"SELECT id FROM sessions AS child WHERE child.parent_session_id = ? AND {mark} AND COALESCE(child.source, '') != 'tool' "
    "ORDER BY child.started_at DESC, child.id DESC LIMIT 1")
sql = (reads._without_subagents(engine_chain), reads._without_subagents(engine_child), 1000)
writes = []
class Store:
    def get_session(self, sid):
        return conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
    @contextlib.contextmanager
    def _read_ctx(self):
        yield conn
    def patch_session_model_config(self, sid, patch):
        writes.append([sid, patch])
        row = conn.execute("SELECT model_config FROM sessions WHERE id = ?", (sid,)).fetchone()
        try:
            config = json.loads(row[0]) if row[0] else {}
        except ValueError:
            config = {}
        config.update(patch)
        conn.execute("UPDATE sessions SET model_config = ? WHERE id = ?", (json.dumps(config), sid))
db = Store()
def engine_resume(sid):
    return reads.tip(conn, sid, engine_chain, engine_child)

session('c', rows=4); session('c-sub', 'subagent', 'c', config=json.dumps({'model': 'kept'}), rows=3)
session('n', rows=4); session('n-k', 'api_server', 'n', rows=4); session('n-sub', 'subagent', 'n-k', rows=3);
session('m', rows=4); session('m-sub', 'subagent', 'm', config=json.dumps({'_delegate_from': 'm'}), rows=3)
session('o', rows=4); session('o-k', 'tui', 'o', rows=2)
session('x', rows=4); session('x-other', 'tui', 'elsewhere'); session('x-far', 'subagent', 'x-other', rows=3)
out = {'before': {name: engine_resume(name) for name in ('c', 'n', 'm', 'o')}}
out['c'] = reads.restore_marks(db, 'c', sql=sql)
out['n'] = reads.restore_marks(db, 'n', sql=sql)
out['m'] = reads.restore_marks(db, 'm', sql=sql)
out['o'] = reads.restore_marks(db, 'o', sql=sql)
out['missing'] = reads.restore_marks(db, 'nobody', sql=sql)
out['after'] = {name: engine_resume(name) for name in ('c', 'n', 'm', 'o')}
out['configs'] = {sid: json.loads(conn.execute("SELECT model_config FROM sessions WHERE id = ?", (sid,)).fetchone()[0] or 'null') for sid in ('c-sub', 'n-sub', 'x-far')}
out['writes'] = writes
try:
    reads.restore_marks(db, 'a b', sql=sql); out['named'] = 'accepted'
except ValueError:
    out['named'] = 'ValueError'
print(json.dumps(out))
`;

test('a sub-agent\'s row that lost its mark is given it back, and the Engine\'s own resume then lands on the Conversation\'s session',()=>{
 const run=spawnSync('python3',['-c',marks,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const out=JSON.parse(run.stdout);
 assert.deepEqual(out.before,{c:'c-sub',n:'n-sub',m:'m',o:'o-k'},'the Engine\'s walk lands in an unmarked sub-agent\'s session');
 assert.deepEqual(out.c,['c',['c-sub']]);
 assert.deepEqual(out.n,['n-k',['n-sub']],'the sub-agent under a continuation');
 assert.deepEqual(out.m,['m',[]],'a marked row is left as it is');
 assert.deepEqual(out.o,['o-k',[]],'a session no sub-agent ran under is left as it is');
 assert.equal(out.missing,null);
 assert.deepEqual(out.after,{c:'c',n:'n-k',m:'m',o:'o-k'},'the Engine\'s own walk now lands where the plugin\'s read does');
 assert.deepEqual(out.configs,{'c-sub':{model:'kept',_delegate_from:'c'},'n-sub':{_delegate_from:'n-k'},'x-far':null},'the mark names the parent, the rest of the config kept; a row off the walk is not touched');
 assert.deepEqual(out.writes.map(([sid])=>sid),['c-sub','n-sub'],'only the Engine\'s own write is used, once a row');
 assert.equal(out.named,'ValueError');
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
conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, content TEXT, timestamp REAL, active INTEGER NOT NULL DEFAULT 1, display_kind TEXT, display_metadata TEXT, message_uid TEXT)")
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
mark = "json_extract(COALESCE(child.model_config, '{}'), '$._delegate_from') IS NULL"
chain = reads._without_subagents(
    "SELECT child.id FROM sessions parent JOIN sessions child ON child.parent_session_id = parent.id WHERE parent.id = ? "
    f"AND parent.end_reason = 'compression' AND {mark} AND COALESCE(child.source, '') != 'tool' ORDER BY child.started_at DESC LIMIT 1")
child = reads._without_subagents(
    f"SELECT id FROM sessions AS child WHERE child.parent_session_id = ? AND {mark} AND COALESCE(child.source, '') != 'tool' "
    "ORDER BY child.started_at DESC, child.id DESC LIMIT 1")
ran = []
class Store:
    @contextlib.contextmanager
    def _read_ctx(self):
        yield conn
    @staticmethod
    def _decode_content(content):
        return json.loads(content[6:]) if isinstance(content, str) and content.startswith('\x00json:') else content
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
session('parts', ask, ('assistant', '\x00json:' + json.dumps([{'type': 'text', 'text': 'Here is the picture. '}, {'type': 'image_url'}, {'type': 'text', 'text': 'Is it right?'}])))
session('carried', ask, ('assistant', 'Working on it.'), end='compression')
session('carried-on', ('user', '[CONTEXT COMPACTION] what was said'), ('assistant', 'Which one first?'), parent='carried')
session('helped', ask, ('assistant', 'It is done.'))
session('helped-sub', ask, ('assistant', 'Which file?'), source='subagent', parent='helped')
session('silent', ask)
session('long', *[('user' if n % 2 == 0 else 'assistant', f'Line {n}.') for n in range(1500)], ('assistant', 'Shall I go on?' + ' ' * 2))
session('wordy', ask, ('assistant', 'word ' * 2000 + 'ready?'))
names = [r[0] for r in conn.execute("SELECT id FROM sessions WHERE id NOT IN ('carried-on', 'helped-sub')")]
# The Engine's own display read of a row it folded a summary into: the words the row holds in display_content.
def project(rows, **how):
    return [{**row, 'display_content': row['content'].split(']\n', 1)[1].split('\n\n[END', 1)[0]} if str(row['content']).startswith('[PRIOR CONTEXT') else row for row in rows]
out = {'read': reads.last_words(db, names + ['nobody'], project, sql=(chain, child, 1000))}
conn.set_trace_callback(ran.append)
reads.last_words(db, ['long'], project, sql=(chain, child, 1000))
conn.set_trace_callback(None)
steps = [0]
def tick():
    steps[0] += 1
conn.set_progress_handler(tick, 1)
reads.last_words(db, ['long'], project, sql=(chain, child, 1000))
long_steps, steps[0] = steps[0], 0
reads.last_words(db, ['english'], project, sql=(chain, child, 1000))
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
rows = lambda sid, asked: reads.rows_now(db, sid, asked, sql=(chain, child, 1000))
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
        reads.last_words(db, asked, project, sql=(chain, child, 1000)); out[name] = 'accepted'
    except ValueError:
        out[name] = 'ValueError'
# #4624: the Engine's display read takes the kind off a row it folded a summary into; the plugin keeps the row's own.
told = lambda rows, **how: [{**{k: v for k, v in row.items() if k != 'display_kind'}, 'display_content': 'live', 'how': how} if row.get('carrier') else row for row in rows]
out['shown'] = reads.shown(told, [{'carrier': 1, 'display_kind': 'process_complete'}, {'carrier': 1, 'display_kind': 'hidden'}, {'carrier': 1}, {'display_kind': 'hidden'}, {'role': 'user'}], home='h')
print(json.dumps(out))
`;

test('the plugin says which sessions ended with a question nobody answered, and the Agent\'s last words, one row a session by the index',()=>{
 const run=spawnSync('python3',['-c',words,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr);
 const out=JSON.parse(run.stdout);
 const asks=Object.fromEntries(Object.entries(out.read).map(([name,read])=>[name,read.asks]));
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
  worked:false,rewound:false,failed:false,parts:true,
  // Read where the next Turn is written: past a compression, never in a sub-agent's session.
  carried:true,helped:false,
  silent:false,long:true,wordy:true});
 assert.deepEqual(out.shown.map(row=>({...row,how:undefined})),[{carrier:1,display_content:'live',display_kind:'process_complete'},{carrier:1,display_content:'live'},{carrier:1,display_content:'live'},{display_kind:'hidden'},{role:'user'}].map(row=>({...row,how:undefined})));
 assert.deepEqual(out.shown[0].how,{home:'h'});
 assert.equal('nobody' in out.read,false,'a session the store does not hold is left out');
 assert.equal(out.read.folded.words,'Which one first?','without the summary folded behind it');
 assert.equal(out.read.said.words,'Which one? The second is my pick.');
 assert.equal(out.read.answered.words,'Which one first?','the last words stay once answered');
 assert.equal(out.read.parts.words,'Here is the picture. Is it right?');
 assert.equal(out.read.failed.words,'','a failed Turn\'s own line is the Engine\'s, not the Agent\'s');
 assert.equal(out.read.silent.words,'');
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
chain = reads._without_subagents("SELECT child.id FROM sessions parent JOIN sessions child ON child.parent_session_id = parent.id WHERE parent.id = ? AND parent.end_reason = 'compression' ORDER BY child.id DESC LIMIT 1")
child = reads._without_subagents("SELECT id FROM sessions AS child WHERE child.parent_session_id = ? ORDER BY child.id DESC LIMIT 1")
asked = []
class Store:
    def get_session(self, sid):
        return conn.execute("SELECT * FROM sessions WHERE id = ?", (sid,)).fetchone()
    @contextlib.contextmanager
    def _read_ctx(self):
        yield conn
    def _resume_lineage_ids(self, sid):
        parent = conn.execute("SELECT parent.id FROM sessions AS child JOIN sessions AS parent ON parent.id = child.parent_session_id AND parent.end_reason = 'compression' WHERE child.id = ?", (sid,)).fetchone()
        return [parent[0], sid] if parent else [sid]
    def get_messages(self, sid, limit, offset, latest, include_compacted, include_ancestors):
        asked.append([limit, offset]); assert latest and include_compacted and include_ancestors
        ids = self._resume_lineage_ids(sid)
        rows = conn.execute(f"SELECT id, content, message_uid FROM messages WHERE session_id IN ({','.join('?' * len(ids))}) AND (active = 1 OR compacted = 1) ORDER BY id DESC LIMIT ? OFFSET ?", (*ids, -1 if limit is None else limit, offset)).fetchall()
        return [{'id': row[0], 'content': row[1], 'message_uid': row[2]} for row in reversed(rows)]
db = Store()
session('long', [('old', 'uid-old'), ('no uid', None), ('undone', 'uid-undone', 0, 0), ('original', 'uid-tool', 0, 1)] + [(f'newer {n}', f'uid-{n}') for n in range(1100)] + [('pruned', 'uid-tool')])
session('squeezed', [('first', 'uid-first')], end='compression'); session('squeezed-on', [('after', 'uid-after')], parent='squeezed')
session('helped', [('own', 'uid-own')]); session('helped-sub', [('its', 'uid-its')], source='subagent', parent='helped')
def ask(sid, **named):
    asked.clear()
    told = reads.find(db, sid, sql=(chain, child, 1000), **named)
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
 const run=spawnSync('python3',['-c',finding,plugin],{encoding:'utf8'});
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
