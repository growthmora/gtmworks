import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';

// #3194: a Turn its person stopped before it wrote anything is marked as theirs by gtmworks's plugin (stops.py): the bare
// failed-turn boundary the Engine closed it with takes `display_metadata.interrupted`, and nothing else on the session's
// tail is touched. Over the plugin's own Python with a stand-in of the Engine's profile list and shared state.db store,
// whose transaction runs the plugin's SQL on a real SQLite file with the Engine's messages columns.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const agent=`ag-${'a'.repeat(32)}`;
const script=String.raw`
import importlib.util, json, pathlib, sqlite3, sys, types

spec = importlib.util.spec_from_file_location('stops', pathlib.Path(sys.argv[1]) / 'stops.py')
stops = importlib.util.module_from_spec(spec)
spec.loader.exec_module(stops)
root = pathlib.Path(sys.argv[2]); agent = sys.argv[3]
home = root / agent; home.mkdir()
path = home / 'state.db'
conn = sqlite3.connect(str(path))
conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT NOT NULL, role TEXT NOT NULL, content TEXT, "
             "active INTEGER NOT NULL DEFAULT 1, display_kind TEXT, display_metadata TEXT, message_uid TEXT)")
def add(session, role, content, kind=None, meta=None):
    row = conn.execute("INSERT INTO messages (session_id, role, content, display_kind, display_metadata) VALUES (?, ?, ?, ?, ?)", (session, role, content, kind, meta)).lastrowid
    conn.commit()
    return row
notice = "Your request was not processed. Send it again if you still want me to carry it out."
# Each Turn's own message row, which the ask names (#3225: an ask naming no row marks nothing).
asked = {}
asked['s-stopped'] = add('s-stopped', 'user', 'Make the gallery ad'); add('s-stopped', 'assistant', notice, 'failed_turn')
asked['s-failed'] = add('s-failed', 'user', 'Again'); add('s-failed', 'assistant', notice, 'failed_turn', json.dumps({"error": "429"}))
asked['s-replied'] = add('s-replied', 'user', 'Hi'); add('s-replied', 'assistant', 'Hello', None)
add('s-newer', 'user', 'One'); add('s-newer', 'assistant', notice, 'failed_turn'); asked['s-newer'] = add('s-newer', 'user', 'Two')
asked['s-missing'] = 1
# #3225: two Turns closed bare and an ask naming neither (a Team chat Stop whose row was not read): neither is marked.
add('s-unbound', 'user', 'D'); add('s-unbound', 'assistant', notice, 'failed_turn'); add('s-unbound', 'user', 'E'); add('s-unbound', 'assistant', notice, 'failed_turn')
# Two Turns closed bare: the first stopped by its person, the second cut by the Engine; and a Turn that wrote nothing yet.
first = conn.execute("INSERT INTO messages (session_id, role, content) VALUES ('s-two', 'user', 'A')").lastrowid; conn.commit()
add('s-two', 'assistant', notice, 'failed_turn')
second = conn.execute("INSERT INTO messages (session_id, role, content) VALUES ('s-two', 'user', 'B')").lastrowid; conn.commit()
add('s-two', 'assistant', notice, 'failed_turn')
# #4477: the Engine wrote the session's rows again while the Turn ran, a note of a model switch among them, and the ask names
# the message's old row; a later Turn's boundary is never taken for it.
def held(content, uid, active, role='user', kind=None):
    row = conn.execute("INSERT INTO messages (session_id, role, content, display_kind, message_uid, active) VALUES ('s-again', ?, ?, ?, ?, ?)", (role, content, kind, uid, active)).lastrowid
    conn.commit()
    return row
held('Earlier', 'u-0', 0); again = held('Make it', 'u-1', 0)
held('Earlier', 'u-0', 1); held('Make it', 'u-1', 1); held('[System: The active model', 'u-2', 1, kind='model_switch')
held(notice, 'u-3', 1, 'assistant', 'failed_turn'); held('Next', 'u-4', 1); held(notice, 'u-5', 1, 'assistant', 'failed_turn')
open_turn = conn.execute("INSERT INTO messages (session_id, role, content) VALUES ('s-open', 'user', 'C')").lastrowid; conn.commit()
conn.close()

class Store:
    """SessionDB._execute_write: the callback inside BEGIN IMMEDIATE, committed after it."""
    def __init__(self, path): self.path = path
    def _execute_write(self, fn):
        conn = sqlite3.connect(str(self.path), isolation_level=None)
        try:
            conn.execute("BEGIN IMMEDIATE"); out = fn(conn); conn.execute("COMMIT"); return out
        finally:
            conn.close()
acquired, released = [], []
engine = types.SimpleNamespace(profiles=lambda: [types.SimpleNamespace(name=agent, path=home), types.SimpleNamespace(name='ag-' + 'b' * 32, path=root / 'none')],
                               acquire=lambda p: acquired.append(p.parent.name) or Store(p), release=lambda db: released.append(db.path.parent.name))
out = {}
for name in ('s-stopped', 's-stopped', 's-failed', 's-replied', 's-newer', 's-missing'):
    out.setdefault(name, []).append(stops.mark(agent, name, asked[name], engine=engine))
out['first'] = [stops.mark(agent, 's-two', first, engine=engine), stops.mark(agent, 's-two', first, engine=engine)]
out['again'] = [stops.mark(agent, 's-again', again, engine=engine), stops.mark(agent, 's-again', again, engine=engine)]
out['open'] = stops.mark(agent, 's-open', open_turn, engine=engine)
out['no-store'] = stops.mark('ag-' + 'b' * 32, 's-stopped', asked['s-stopped'], engine=engine)
out['unknown'] = stops.mark('ag-' + 'c' * 32, 's-stopped', asked['s-stopped'], engine=engine)
out['unbound'] = stops.mark(agent, 's-unbound', engine=engine)
for name, args in (('default', ('default', 's-stopped')), ('session', (agent, 'a b')), ('empty', (agent, '')), ('zero', (agent, 's-two', 0)), ('text', (agent, 's-two', '3')), ('flag', (agent, 's-two', True))):
    try:
        stops.mark(*args, engine=engine); out[name] = 'accepted'
    except ValueError:
        out[name] = 'ValueError'
conn = sqlite3.connect(str(path))
out['rows'] = conn.execute("SELECT session_id, role, display_metadata FROM messages WHERE active = 1 ORDER BY id").fetchall()
out['acquired'] = acquired; out['released'] = released
print(json.dumps(out))
`;

test('the plugin marks a bare boundary on the session\'s tail as its person\'s stop, once, and leaves every other row alone', () => {
 const folder=mkdtempSync(join(tmpdir(),'turn-stops-'));
 try {
  const ran=spawnSync('python3',['-c',script,plugin,folder,agent],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  const out=JSON.parse(ran.stdout);
  assert.deepEqual(out['s-stopped'],[true,false],'marked once; asked again it is already marked');
  assert.deepEqual([out['s-failed'],out['s-replied'],out['s-newer'],out['s-missing']],[[false],[false],[false],[false]]);
  assert.equal(out['no-store'],false,'a profile with no state.db yet holds no session');
  assert.equal(out.unknown,false,'a profile the Engine does not have');
  assert.deepEqual([out.default,out.session,out.empty,out.zero,out.text,out.flag],Array(6).fill('ValueError'));
  // Bound to the stopped Turn by the row it answered: its own boundary is marked, never the later Turn's (#3194 review).
  assert.deepEqual(out.first,[true,false]);
  assert.deepEqual(out.again,[true,false],'found on the row that holds the message now');
  assert.equal(out.open,false,'a Turn that wrote nothing after its message has no boundary to mark');
  // #3225: an ask that names no row marks nothing, though the session's newest row is a bare boundary: a delayed ask could
  // otherwise take a later Turn's boundary for the stopped one.
  assert.equal(out.unbound,false);
  assert.deepEqual(out.rows,[
   ['s-stopped','user',null],['s-stopped','assistant','{"interrupted": true}'],
   ['s-failed','user',null],['s-failed','assistant','{"error": "429"}'],
   ['s-replied','user',null],['s-replied','assistant',null],
   ['s-newer','user',null],['s-newer','assistant',null],['s-newer','user',null],
   ['s-unbound','user',null],['s-unbound','assistant',null],['s-unbound','user',null],['s-unbound','assistant',null],
   ['s-two','user',null],['s-two','assistant','{"interrupted": true}'],['s-two','user',null],['s-two','assistant',null],
   ['s-again','user',null],['s-again','user',null],['s-again','user',null],['s-again','assistant','{"interrupted": true}'],['s-again','user',null],['s-again','assistant',null],
   ['s-open','user',null],
  ]);
  assert.deepEqual(out.released,out.acquired,'each shared store borrowed is given back');
 } finally { rmSync(folder,{recursive:true,force:true}); }
});
