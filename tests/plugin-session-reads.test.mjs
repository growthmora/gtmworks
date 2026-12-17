import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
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
