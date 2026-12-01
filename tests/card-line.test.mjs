import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { engineServing } from './engine-records.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { changeCardLine } from '../lib/engine/plugin.mjs';

// #1156 (spec #1050): a Card's Business line is the Engine's `tenant`, and the Engine has no route that changes it.
// gtmworks's plugin does, in one write: the tenant set to a line's slug or to none (Whole Company) and one comment in the
// fixed form `Line changed: <old> -> <new>, by <person>` under the author `gtmworks`, so corrections are counted with a
// plain search. Over the Hermes wire fake through the board's handle, and over the plugin's own Python with a stand-in of
// the Engine's Kanban store, which holds the change and the comment as one step and the form the fake answers with.
const company='10000000-0000-0000-0000-000000001156';
const install=fake=>({address:fake.address,managementAddress:fake.managementAddress,profile:'default',key:'test-only-key'});
const form=/^Line changed: (\S+(?: \S+)*) -> ([a-z0-9-]+), by (.+)$/;

test('a person changes a Card\'s line to a slug and to Whole Company, and each change leaves exactly one counted comment', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.bundledPlugin=true;
  const engine=await companyEngine(company);
  const made=await engine.board.make({title:'January offer',body:'',assignee:null,key:'card-line-1'});
  assert.equal(made.state,'made');
  const card=made.card.id;
  const comments=async()=>(await engine.board.task(card)).card.comments.map(one=>[one.author,one.body]);

  assert.deepEqual(await engine.board.changeLine({card,line:'rs-learning',person:'Omar Abdo'}),{state:'changed',old:null,line:'rs-learning'});
  assert.equal((await engine.board.task(card)).card.tenant,'rs-learning');
  assert.deepEqual(await comments(),[['gtmworks','Line changed: none -> rs-learning, by Omar Abdo']]);

  // The same line again is no change, and leaves no comment, so every comment counted is one real change.
  assert.deepEqual(await engine.board.changeLine({card,line:'rs-learning',person:'Omar Abdo'}),{state:'unchanged',old:'rs-learning',line:'rs-learning'});
  assert.equal((await comments()).length,1);

  assert.deepEqual(await engine.board.changeLine({card,line:null,person:'Mona  Said'}),{state:'changed',old:'rs-learning',line:null});
  assert.equal((await engine.board.task(card)).card.tenant,null);
  assert.deepEqual(await comments(),[['gtmworks','Line changed: none -> rs-learning, by Omar Abdo'],['gtmworks','Line changed: rs-learning -> none, by Mona Said']]);

  // Counting corrections is a plain search of the comments.
  assert.equal((await comments()).filter(([author,body])=>author==='gtmworks'&&body.startsWith('Line changed: ')).length,2);
  for(const [,body] of await comments()) assert.match(body,form);
 } finally { await fake.close(); }
});

test('the route refuses a call with no key or a wrong key, an unknown Card with a clear answer, an archived Card and a line that is no slug', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.bundledPlugin=true;
  const engine=await companyEngine(company);
  const card=(await engine.board.make({title:'Workshop poster',body:'',assignee:null,key:'card-line-2'})).card.id;
  const path=`${fake.managementAddress}/api/plugins/gtmworks/card-lines?profile=default`;
  const post=headers=>fetch(path,{method:'POST',headers:{'Content-Type':'application/json',...headers},body:JSON.stringify({card,line:'rs-learning',person:'Intruder'})});
  assert.equal((await post({})).status,401);
  assert.equal((await post({Authorization:'Bearer wrong-key'})).status,401);
  assert.deepEqual(await changeCardLine({...install(fake),key:'wrong-key'},{card,line:'rs-learning',person:'Intruder'}),{state:'refused'});

  const unknown=await fetch(path,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer test-only-key'},body:JSON.stringify({card:'t_00000000',line:'rs-learning',person:'Omar Abdo'})});
  assert.equal(unknown.status,404);
  assert.deepEqual(await unknown.json(),{detail:'Card t_00000000 not found'});
  assert.deepEqual(await engine.board.changeLine({card:'t_00000000',line:'rs-learning',person:'Omar Abdo'}),{state:'missing'});

  for(const line of ['none','RS Learning','rs--learning','']) assert.deepEqual(await engine.board.changeLine({card,line,person:'Omar Abdo'}),{state:'failed'},line);
  assert.deepEqual(await engine.board.changeLine({card,line:'rs-learning',person:'  '}),{state:'failed'});

  fake.settings.kanban.tasks.find(one=>one.id===card).status='archived';
  assert.deepEqual(await engine.board.changeLine({card,line:'rs-learning',person:'Omar Abdo'}),{state:'archived'});
  assert.equal(fake.settings.kanban.tasks.find(one=>one.id===card).tenant,null);
  assert.equal(fake.settings.kanban.comments.filter(one=>one.task_id===card).length,0,'no refused call left a comment');
 } finally { await fake.close(); }
});

// The plugin's Python, with a stand-in of the Engine's Kanban store (hermes_cli.kanban_db: write_txn, add_comment,
// _append_event, notify_task_updated) on a SQLite file of the test's.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import contextlib, importlib.util, json, pathlib, sqlite3, sys, types

spec = importlib.util.spec_from_file_location('lines', pathlib.Path(sys.argv[1]) / 'lines.py')
lines = importlib.util.module_from_spec(spec)
spec.loader.exec_module(lines)
path = pathlib.Path(sys.argv[2]) / 'kanban.db'

def connect():
    conn = sqlite3.connect(str(path), isolation_level=None)
    conn.execute("CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, tenant TEXT, status TEXT)")
    conn.execute("CREATE TABLE IF NOT EXISTS task_comments (id INTEGER PRIMARY KEY, task_id TEXT, author TEXT, body TEXT)")
    conn.execute("CREATE TABLE IF NOT EXISTS task_events (id INTEGER PRIMARY KEY, task_id TEXT, kind TEXT, payload TEXT)")
    return conn

@contextlib.contextmanager
def write_txn(conn):
    conn.execute("BEGIN IMMEDIATE")
    try:
        yield conn
    except Exception:
        conn.execute("ROLLBACK")
        raise
    conn.execute("COMMIT")

failing = {'comment': False}
notified = []
def add_comment(conn, task, author, body):
    if failing['comment']:
        raise RuntimeError('disk full')
    conn.execute("INSERT INTO task_comments (task_id, author, body) VALUES (?, ?, ?)", (task, author, body))
    return conn.execute("SELECT last_insert_rowid()").fetchone()[0]
def append_event(conn, task, kind, payload=None):
    conn.execute("INSERT INTO task_events (task_id, kind, payload) VALUES (?, ?, ?)", (task, kind, json.dumps(payload)))
kanban = types.SimpleNamespace(connect=connect, write_txn=write_txn, add_comment=add_comment, _append_event=append_event,
                               notify_task_updated=lambda conn, task, fields: notified.append([task, list(fields)]))

conn = connect()
conn.execute("INSERT INTO tasks VALUES ('t_a', NULL, 'todo'), ('t_old', 'RS Learning Q1', 'todo'), ('t_gone', 'x', 'archived')")
out = {}
out['to_slug'] = lines.change('t_a', 'rs-learning', 'Omar Abdo', kanban=kanban)
out['same'] = lines.change('t_a', 'rs-learning', 'Omar Abdo', kanban=kanban)
out['to_none'] = lines.change('t_a', None, 'Mona\n Said', kanban=kanban)
out['from_old_name'] = lines.change('t_old', 'rs-learning', 'Omar Abdo', kanban=kanban)
failing['comment'] = True
try:
    lines.change('t_a', 'workshops', 'Omar Abdo', kanban=kanban)
except RuntimeError as error:
    out['comment_failed'] = str(error)
failing['comment'] = False
for name, call in (('unknown', lambda: lines.change('t_nope', 'rs-learning', 'Omar', kanban=kanban)),
                   ('archived', lambda: lines.change('t_gone', 'rs-learning', 'Omar', kanban=kanban)),
                   ('none_slug', lambda: lines.change('t_a', 'none', 'Omar', kanban=kanban)),
                   ('bad_slug', lambda: lines.change('t_a', 'RS Learning', 'Omar', kanban=kanban)),
                   ('no_person', lambda: lines.change('t_a', 'rs-learning', ' ', kanban=kanban))):
    try:
        call()
        out[name] = 'accepted'
    except Exception as error:
        out[name] = type(error).__name__
out['tenants'] = dict(conn.execute("SELECT id, tenant FROM tasks").fetchall())
out['comments'] = conn.execute("SELECT task_id, author, body FROM task_comments ORDER BY id").fetchall()
out['events'] = conn.execute("SELECT task_id, kind FROM task_events ORDER BY id").fetchall()
out['notified'] = notified
print(json.dumps(out))
`;

test('the plugin sets the tenant and adds the comment in one step, in the form the fake answers with', () => {
 const folder=mkdtempSync(join(tmpdir(),'card-line-'));
 try {
  const ran=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  const out=JSON.parse(ran.stdout);
  assert.deepEqual(out.to_slug,{card:'t_a',old:null,new:'rs-learning',changed:true,comment:{id:1,author:'gtmworks',body:'Line changed: none -> rs-learning, by Omar Abdo'}});
  assert.deepEqual(out.same,{card:'t_a',old:'rs-learning',new:'rs-learning',changed:false,comment:null});
  assert.equal(out.to_none.comment.body,'Line changed: rs-learning -> none, by Mona Said');
  // A Card that carried a name from before lines names it as it was.
  assert.equal(out.from_old_name.comment.body,'Line changed: RS Learning Q1 -> rs-learning, by Omar Abdo');
  // A comment that cannot be written leaves the line as it was: the two are one step.
  assert.equal(out.comment_failed,'disk full');
  assert.deepEqual(out.tenants,{t_a:null,t_old:'rs-learning',t_gone:'x'});
  assert.deepEqual([out.unknown,out.archived,out.none_slug,out.bad_slug,out.no_person],['Unknown','Archived','ValueError','ValueError','ValueError']);
  assert.deepEqual(out.comments.map(([,author])=>author),['gtmworks','gtmworks','gtmworks']);
  for(const [,,body] of out.comments) assert.match(body,form);
  assert.deepEqual(out.events,[['t_a','edited'],['t_a','edited'],['t_old','edited']]);
  assert.deepEqual(out.notified,[['t_a',['tenant']],['t_a',['tenant']],['t_old',['tenant']]]);
 } finally { rmSync(folder,{recursive:true,force:true}); }
});
