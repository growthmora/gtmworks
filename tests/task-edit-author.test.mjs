import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { engineServingWithTaskWindow as engineServing } from './engine-records.mjs';
import { changeCompanyCard } from '../lib/company-card-edit.mjs';
import { readCompanyCard } from '../lib/company-card.mjs';

// #2977 (wish #2788, decision 0179 «versions لا ومين عدّل نعم»): the Card window's Activity names who edited a Task's
// title or description. A person's edit goes through gtmworks's plugin, which writes the Engine's own `edited` event with
// the field names and the person's name, never the text (gtmworks-plugin/edits.py); an Agent's edit (the Engine's
// edit_task, `hermes kanban edit`) is named from the Run of the Task open when it was made. No old text is kept anywhere.
const company='10000000-0000-0000-0000-000000002977';
const companyProfile=`co-${company.replaceAll('-','')}`;
const [lead,ads]=['3b000000-0000-0000-0000-000000000001','3b000000-0000-0000-0000-000000000011'];
const profileOf=id=>`ag-${id.replaceAll('-','')}`;
const agents=[{agent:lead,name:'Lead',profile:companyProfile,main:true},{agent:ads,name:'Ads',profile:profileOf(ads),main:false}];
const karim='20000000-0000-0000-0000-000000000077';
// The signed-in person's own session; every write it is asked for is kept, so a test sees gtmworks stored nothing.
function reader({name='Karim Adel'}={}) {
 const writes=/** @type {string[]} */([]);
 const db={writes,rpc:async name=>{
  if(name==='company_engine_target') return {data:[{profile:companyProfile,profiles:[companyProfile,profileOf(ads)]}],error:null};
  if(name==='company_app_agents') return {data:agents,error:null};
  writes.push(`rpc ${name}`);
  return {data:null,error:{message:`unexpected ${name}`}};
 },from:table=>{
  const read={select:()=>read,eq:()=>read,is:()=>read,not:()=>read,
   insert:async()=>{ writes.push(`insert ${table}`); return {error:null}; },update:()=>{ writes.push(`update ${table}`); return read; },
   upsert:async()=>{ writes.push(`upsert ${table}`); return {error:null}; },delete:()=>{ writes.push(`delete ${table}`); return read; },
   then:(done,failed)=>Promise.resolve({data:[],error:null}).then(done,failed),
   maybeSingle:async()=>table==='people'?{data:{name},error:null}:table==='members'?{data:{role:'owner'},error:null}:{data:null,error:null}};
  return read;
 }};
 return db;
}
const edited=read=>read.card.activity.filter(event=>event.kind==='edited').map(({kind,agent,by,what})=>({kind,agent,by:by??null,what:what??null}));

test('a person\'s edit of a Task\'s title or description reads with their name in its Activity', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.bundledPlugin=true;
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ads',body:'Three ads.',status:'todo',assignee:profileOf(ads)}).id;
  const db=reader();
  assert.deepEqual(await changeCompanyCard(db,{company,person:karim,card:id,change:{title:'December ad copy',was:'December ads'}}),{state:'changed'});
  assert.deepEqual(await changeCompanyCard(db,{company,person:karim,card:id,change:{description:'Three ads for the course.',was:'Three ads.'}}),{state:'changed'});
  assert.deepEqual(await changeCompanyCard(db,{company,person:karim,card:id,change:{description:'- [ ] Draft\n',was:'Three ads for the course.'}}),{state:'changed'});
  assert.deepEqual(await changeCompanyCard(db,{company,person:karim,card:id,change:{tick:{index:0,text:'Draft',done:true}}}),{state:'changed'});
  assert.equal(kanban.tasks[0].title,'December ad copy');
  assert.equal(kanban.tasks[0].body,'- [x] Draft\n');
  // Through gtmworks's plugin, never the Engine's own PATCH, which records no one.
  assert.deepEqual(fake.settings.managementRequests.filter(request=>request.method==='PATCH'),[]);
  // A Task on a named board (#2162) is edited on that board, as the plugin opens it (#2984).
  kanban.makeBoard({slug:'launch',name:'Launch'}); const named=kanban.on('launch');
  const there=named.task({title:'Launch plan',body:'',status:'todo',assignee:profileOf(ads)}).id;
  assert.deepEqual(await changeCompanyCard(db,{company,person:karim,card:there,change:{title:'Launch plan v2',was:'Launch plan'},board:'launch'}),{state:'changed'});
  assert.equal(named.tasks[0].title,'Launch plan v2');
  assert.deepEqual(named.events.filter(event=>event.kind==='edited').map(event=>event.payload),[{fields:['title'],by:'Karim Adel'}]);
  // Read by anyone, the edits name Karim and the field each changed.
  const read=await readCompanyCard(reader({name:'Someone else'}),{company,card:id});
  assert.deepEqual(edited(read),[
   {kind:'edited',agent:null,by:'Karim Adel',what:'title'},
   {kind:'edited',agent:null,by:'Karim Adel',what:'description'},
   {kind:'edited',agent:null,by:'Karim Adel',what:'description'},
   {kind:'edited',agent:null,by:'Karim Adel',what:'description'}]);
  // A save over text changed since it was read is still refused, and records nothing.
  const before=kanban.events.length;
  assert.deepEqual(await changeCompanyCard(db,{company,person:karim,card:id,change:{title:'Ads',was:'December ads'}}),{state:'stale'});
  assert.equal(kanban.events.length,before);
 } finally { await fake.close(); }
});

test('an Agent\'s edit reads with the Agent\'s name; an edit with no one the Engine can name reads as before', async () => {
 const fake=await engineServing(company);
 try {
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'Meta campaign',body:'Plan it.',status:'running',assignee:profileOf(ads)}).id;
  // The Engine's edit_task, as `hermes kanban edit` in the Agent's Run calls it: the field names, no run, no author.
  kanban.run(id,{profile:profileOf(ads)});
  kanban.event(id,'edited',{fields:['body']});
  kanban.event(id,'edited',{fields:['title','body']});
  // The Engine's own dashboard PATCH (no payload) names no one, Run or not.
  kanban.event(id,'edited',null);
  const read=await readCompanyCard(reader(),{company,card:id});
  assert.deepEqual(edited(read),[
   {kind:'edited',agent:{id:ads,name:'Ads'},by:null,what:'description'},
   {kind:'edited',agent:{id:ads,name:'Ads'},by:null,what:'both'},
   {kind:'edited',agent:null,by:null,what:null}]);
  // A Business line change (lines.py: `tenant`, no author) made during the Run is a person's, never the Agent's (#2984).
  kanban.event(id,'edited',{fields:['tenant']});
  assert.deepEqual(edited(await readCompanyCard(reader(),{company,card:id})).at(-1),{kind:'edited',agent:null,by:null,what:null});
  // With no Run open when it was made, an edit_task names no one either.
  const idle=kanban.task({title:'Weekly report',status:'todo',assignee:profileOf(ads)}).id;
  kanban.run(idle,{profile:profileOf(ads),status:'done',outcome:'completed',ended_at:1});
  kanban.event(idle,'edited',{fields:['title']});
  assert.deepEqual(edited(await readCompanyCard(reader(),{company,card:idle})),[{kind:'edited',agent:null,by:null,what:'title'}]);
 } finally { await fake.close(); }
});

test('no text of an edit is stored: gtmworks writes nothing, and the Engine\'s event holds the field names and the person only', async () => {
 const fake=await engineServing(company);
 try {
  fake.settings.bundledPlugin=true;
  const kanban=fake.settings.kanban;
  const id=kanban.task({title:'December ads',body:'Three ads.',status:'todo',assignee:profileOf(ads)}).id;
  const db=reader();
  assert.deepEqual(await changeCompanyCard(db,{company,person:karim,card:id,change:{description:'Two ads.',was:'Three ads.'}}),{state:'changed'});
  assert.deepEqual(db.writes,[]);
  assert.deepEqual(kanban.events.filter(event=>event.kind==='edited').map(event=>event.payload),[{fields:['body'],by:'Karim Adel'}]);
  assert.ok(!JSON.stringify(kanban.events).includes('Three ads.'),'the old text is in no event');
 } finally { await fake.close(); }
});

// The plugin's Python, with a stand-in of the Engine's Kanban store (hermes_cli.kanban_db: write_txn, _append_event,
// notify_task_updated) on a SQLite file of the test's: the text and the event in one write, the old text nowhere.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import contextlib, importlib.util, json, pathlib, sqlite3, sys, types

spec = importlib.util.spec_from_file_location('edits', pathlib.Path(sys.argv[1]) / 'edits.py')
edits = importlib.util.module_from_spec(spec)
spec.loader.exec_module(edits)
path = pathlib.Path(sys.argv[2]) / 'kanban.db'

def connect():
    conn = sqlite3.connect(str(path), isolation_level=None)
    conn.execute("CREATE TABLE IF NOT EXISTS tasks (id TEXT PRIMARY KEY, title TEXT, body TEXT, status TEXT)")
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

notified = []
def append_event(conn, task, kind, payload=None):
    conn.execute("INSERT INTO task_events (task_id, kind, payload) VALUES (?, ?, ?)", (task, kind, json.dumps(payload)))
kanban = types.SimpleNamespace(connect=connect, write_txn=write_txn, _append_event=append_event,
                               notify_task_updated=lambda conn, task, fields, board=None: notified.append([task, list(fields)]))

conn = connect()
conn.execute("INSERT INTO tasks VALUES ('t_a', 'December ads', 'Three ads.', 'todo')")
out = {}
out['title'] = edits.edit('t_a', 'Karim\n  Adel', title='  December ad copy ', was='December ads', kanban=kanban)
out['body'] = edits.edit('t_a', 'Karim Adel', body='Two ads.', was='Three ads.', kanban=kanban)
for name, call in (('stale', lambda: edits.edit('t_a', 'Karim', title='Ads', was='December ads', kanban=kanban)),
                   ('unknown', lambda: edits.edit('t_nope', 'Karim', title='Ads', was='x', kanban=kanban)),
                   ('empty_title', lambda: edits.edit('t_a', 'Karim', title='  ', was='December ad copy', kanban=kanban)),
                   ('both', lambda: edits.edit('t_a', 'Karim', title='A', body='B', was='x', kanban=kanban)),
                   ('neither', lambda: edits.edit('t_a', 'Karim', was='x', kanban=kanban)),
                   ('no_person', lambda: edits.edit('t_a', ' ', title='Ads', was='December ad copy', kanban=kanban))):
    try:
        call()
        out[name] = 'accepted'
    except Exception as error:
        out[name] = type(error).__name__
out['task'] = list(conn.execute("SELECT title, body FROM tasks").fetchone())
out['events'] = [[kind, json.loads(payload)] for kind, payload in conn.execute("SELECT kind, payload FROM task_events ORDER BY id")]
out['notified'] = notified
print(json.dumps(out))
`;

test('the plugin edits a Task\'s title or body and records who in the same write, refusing a stale save', () => {
 const dir=mkdtempSync(join(tmpdir(),'task-edit-author-'));
 try {
  const run=spawnSync('python3',['-c',script,plugin,dir],{encoding:'utf8'});
  assert.equal(run.status,0,run.stderr);
  const out=JSON.parse(run.stdout);
  assert.deepEqual(out.title,{card:'t_a',fields:['title'],by:'Karim Adel'});
  assert.deepEqual(out.body,{card:'t_a',fields:['body'],by:'Karim Adel'});
  assert.equal(out.stale,'Stale');
  assert.equal(out.unknown,'Unknown');
  for(const name of ['empty_title','both','neither','no_person']) assert.equal(out[name],'ValueError',name);
  assert.deepEqual(out.task,['December ad copy','Two ads.']);
  assert.deepEqual(out.events,[['edited',{fields:['title'],by:'Karim Adel'}],['edited',{fields:['body'],by:'Karim Adel'}]]);
  assert.deepEqual(out.notified,[['t_a',['title']],['t_a',['body']]]);
 } finally { rmSync(dir,{recursive:true,force:true}); }
});
