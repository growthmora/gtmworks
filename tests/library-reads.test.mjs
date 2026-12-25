import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { engineServing } from './engine-records.mjs';
import { forgetOlderPlugins } from '../lib/engine/older-plugin.mjs';

// #4814: the Library read every one of a person's Conversations and every Task of every board one by one, so a year of work
// was a wait of 15 seconds or more. gtmworks's plugin says which of them name a file, many in one answer, and only those are
// read; the list is the one it was. Next's own resolution, for the modules a page imports without `.ts`.
const root=pathToFileURL(`${process.cwd()}/`);
const file=(/** @type {URL} */ url)=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(file(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {readLibrary}=await import('../lib/library.ts');
const {messageParts}=await import('../lib/conversation-messages.ts');
const {filesNamed}=await import('../lib/reply-message-files.ts');

const me=randomUUID(), other=randomUUID();
const hex=(/** @type {string} */ id)=>id.replaceAll('-','');
let clock=1700000000;
const said=(/** @type {string} */ role,/** @type {string} */ content)=>({id:++clock,message_uid:`u-${clock}`,role,content,timestamp:clock,...(role==='assistant'?{finish_reason:'stop'}:{})});
/** A Company whose two Agents talked `chats` times each with its reader, two Conversations of each naming a file, and whose
 * board holds as many Tasks, one with a file, and one more in the archive. @param {number} chats */
async function place(chats) {
 const company=randomUUID(), main=`co-${hex(company)}`; const fake=await engineServing(company); const {kanban,sessions,profiles,files}=fake.settings; forgetOlderPlugins();
 const agents=[{agent:randomUUID(),name:'Lead',profile:main,main:true},...['Ads'].map(name=>{ const agent=randomUUID(); return {agent,name,profile:`ag-${hex(agent)}`,main:false}; })];
 const rows=/** @type {any[]} */([]);
 for(const {agent,name,profile} of agents) {
  profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  files.set(`/opt/data/work/${profile}`,[{name:`${name}-1.pdf`,size:7},{name:`${name}-2.pdf`,size:7}]);
  for(let n=0;n<chats;n++) {
   const session=`${name}-${n}`;
   sessions.set(session,{profile,messages:[said('user',`Plan ${n}`),said('assistant',n===1||n===2?`Here it is.\nMEDIA:/work/${profile}/${name}-${n}.pdf`:`Plan ${n} is ready, see [the site](https://example.com/plan.pdf).`)]});
   rows.push({id:randomUUID(),agent_id:agent,agent_name:name,hermes_session_id:session,person_id:me,created_at:'2026-01-01T00:00:00Z',last_message_at:null,pinned_at:null,read_at:null,snoozed_at:null,snoozed_until:null});
  }
 }
 const [,ads]=agents; const card=(/** @type {string} */ title)=>kanban.task({title,status:'done',assignee:ads.profile}).id;
 for(let n=0;n<chats;n++) kanban.run(card(`Task ${n}`),{profile:ads.profile,status:'done',outcome:'completed',ended_at:1797000000+n,summary:n===2?`Done.\nMEDIA:/work/${ads.profile}/week.md`:'Done, nothing to attach.'});
 // The same words from a comment, in the archive.
 const old=card('Old'); kanban.comment(old,ads.profile,`Draft: /work/${ads.profile}/draft.md`); kanban.status(old,'archived');
 const answers=/** @type {Record<string,any[]>} */({conversations:rows,members:[{person_id:me,role:'owner',people:{name:'Mona'}}],kanban_cards:[]});
 const asked=/** @type {string[]} */([]);
 const db=/** @type {any} */({rpc:async(/** @type {string} */ name)=>{ asked.push(name); return name==='company_app_agents'?{data:agents,error:null}
   :name==='company_engine_target'?{data:[{profile:main,profiles:agents.map(one=>one.profile)}],error:null}:{data:null,error:{message:name}}; },
  from:(/** @type {string} */ table)=>{ asked.push(table); let page=[0,Infinity]; const query=/** @type {any} */({});
   for(const step of ['select','eq','not','is','in','order']) query[step]=()=>query;
   query.range=(/** @type {number} */ from,/** @type {number} */ to)=>{ page=[from,to+1]; return query; };
   query.maybeSingle=async()=>({data:answers[table]?.[0]??null,error:null});
   query.then=(/** @type {(value:unknown)=>unknown} */ done)=>done(answers[table]?{data:answers[table].slice(...page),error:null}:{data:null,error:{message:table}});
   return query; }});
 const read=async()=>{
  asked.length=0; const before=fake.settings.managementRequests.length;
  const library=await readLibrary(db,{company,person:me},key=>key);
  const paths=fake.settings.managementRequests.slice(before).map((/** @type {any} */ one)=>String(one.path).split('?')[0]);
  const count=(/** @type {string} */ path)=>paths.filter(one=>one.startsWith(path)).length;
  assert.equal(library.state,'found');
  return {library:/** @type {any} */(library),asked:[...asked],sessions:count('/api/plugins/gtmworks/session-files'),folders:count('/api/files'),tasks:count('/api/plugins/kanban/tasks/'),
   told:[count('/api/plugins/gtmworks/sessions-with-files'),count('/api/plugins/gtmworks/cards-with-files')]};
 };
 return {fake,read};
}

test('of many Conversations and Tasks only those that name a file are read, and the list is the one every read made',async()=>{
 const {fake,read}=await place(230);
 try {
  const now=await read();
  assert.deepEqual([now.sessions,now.folders,now.tasks],[4,2,2],'two Conversations of each Agent, its folder once, and the two Tasks that hold a file');
  assert.deepEqual(now.told,[4,1],'200 Conversations of an Agent to an ask, and a board in one');
  assert.equal(now.library.partial,false);
  assert.deepEqual(now.library.files.map((/** @type {any} */ one)=>[one.name,one.agent.name,one.origin.type,one.archived]).sort(),
   [...['Ads','Lead'].flatMap(name=>[1,2].map(n=>[`${name}-${n}.pdf`,name,'conversation',false])),['draft.md','Ads','task',true],['week.md','Ads','task',false]]);
  // The database is not asked of each Conversation again: its rows were read as the reader's own.
  assert.ok(now.asked.filter(name=>name==='conversations').length<=1,now.asked.join());
  fake.settings.earlierPlugin={revision:'0123456789ab',lacks:['POST /sessions-with-files','GET /cards-with-files']}; forgetOlderPlugins();
  const before=await read();
  assert.deepEqual([before.sessions,before.tasks],[460,231],'an Engine whose plugin cannot say it has each read, as before');
  assert.deepEqual(before.library,now.library);
 } finally { await fake.close(); }
});

test('an Engine that cannot say which name a file leaves the list told as partial, never as whole',async()=>{
 const {fake,read}=await place(3);
 try {
  fake.settings.managedFail=(/** @type {string} */ _method,/** @type {string} */ path)=>path.startsWith('/api/plugins/gtmworks/sessions-with-files')?500:null;
  const chats=await read();
  assert.deepEqual([chats.library.partial,chats.sessions,chats.library.files.length],[true,0,2],'the Tasks\' files alone');
  fake.settings.managedFail=(/** @type {string} */ _method,/** @type {string} */ path)=>path.startsWith('/api/plugins/gtmworks/cards-with-files')?500:null;
  const tasks=await read();
  assert.deepEqual([tasks.library.partial,tasks.tasks,tasks.library.files.length],[true,0,4],'the Conversations\' files alone');
 } finally { await fake.close(); }
});

// The plugin's own part, over its Python on a SQLite file with the Engine's columns.
const plugin='lib/engine/gtmworks-plugin', profile=`ag-${hex(other)}`, work=`/work/${profile}`, made=`/opt/data/profiles/${profile}/cache/generated/images`;
const python=(/** @type {string} */ script,/** @type {unknown} */ input)=>{
 const ran=spawnSync('python3',['-c',String.raw`
import contextlib, importlib.util, json, sqlite3, sys, types
def beside(name):
    spec = importlib.util.spec_from_file_location(name, f'{sys.argv[1]}/{name}.py'); module = importlib.util.module_from_spec(spec); spec.loader.exec_module(module); return module
reads, cards = beside('session_reads'), beside('cards')
given = json.load(sys.stdin)
conn = sqlite3.connect(':memory:'); conn.row_factory = sqlite3.Row
`+script,plugin],{encoding:'utf8',input:JSON.stringify(input)});
 assert.equal(ran.status,0,ran.stderr);
 return JSON.parse(ran.stdout);
};

test('every way an Agent names a file that opens is one the plugin finds, and a link to the web is none',()=>{
 const naming=[`Here.\nMEDIA:${work}/plan.pdf`,'MEDIA:plan.pdf',`media: \`${work}/plan.pdf\``,`**MEDIA:** done, see ${work}/out/one.csv`,`/opt/data${work}/plan.pdf`,`file://${work}/plan.pdf`,`sandbox:${work}/plan.pdf`,
  '![The chart](chart.png)','![The chart]( <chart one.png> )','[The report](report.pdf)','<img src="chart.png">','<VIDEO controls src="clip.mp4"></VIDEO>',`${made}/a1.png`,`Look: ![a](${made}/a1.png)`,`[x](%2Fwork%2F${profile}%2Fplan.pdf)`,
  `/work/cs-${'c'.repeat(32)}/marketing/plan.md`];
 const none=['Done.','See [the site](https://example.com/plan.pdf) and ![logo]( <HTTPS://example.com/logo.png>).','Social media is up, work/life too.'];
 for(const words of naming) {
  const {paths,beside}=messageParts(/** @type {any} */({role:'assistant',content:words}),profile);
  assert.equal(filesNamed(1,{paths,beside},{profile}).files.length,1,`gtmworks lists a file of: ${words}`);
 }
 assert.deepEqual(python('print(json.dumps([[reads.names_file(words) for words in each] for each in given]))',[naming,none]),[naming.map(()=>true),none.map(()=>false)]);
});

test('the plugin tells the sessions that name a file where the Files list reads them, and no sub-agent\'s',()=>{
 const out=python(String.raw`
conn.execute("CREATE TABLE sessions (id TEXT PRIMARY KEY, source TEXT, parent TEXT)")
conn.execute("CREATE TABLE messages (session_id TEXT, role TEXT, content TEXT, active INTEGER, compacted INTEGER)")
def session(sid, *rows, source='tui', parent=None):
    conn.execute("INSERT INTO sessions VALUES (?, ?, ?)", (sid, source, parent))
    for role, content, active, compacted in rows: conn.execute("INSERT INTO messages VALUES (?, ?, ?, ?, ?)", (sid, role, content, active, compacted))
tag = 'MEDIA:/work/ag-a/plan.pdf'
session('names', ('assistant', tag, 1, 0)); session('none', ('assistant', 'Done.', 1, 0))
session('person', ('user', tag, 1, 0)); session('tool', ('tool', tag, 1, 0))
session('parts', ('assistant', '\x00json:' + json.dumps([{'type': 'text', 'text': tag}]), 1, 0)); session('empty', ('assistant', None, 1, 0))
session('rewound', ('assistant', tag, 0, 0)); session('compacted', ('assistant', tag, 0, 1))
session('carried', ('assistant', tag, 1, 0)); session('carried-on', ('assistant', 'Done.', 1, 0), parent='carried')
session('damaged', ('assistant', 'Done.', 1, 0))
session('helped', ('assistant', 'Done.', 1, 0)); session('helped-sub', ('assistant', tag, 1, 0), source='subagent', parent='helped')
class Store:
    session = staticmethod(lambda sid: conn.execute('SELECT id FROM sessions WHERE id = ?', (sid,)).fetchone())
    @staticmethod
    def landing(sid):
        # As the Engine's resume does, never a sub-agent's.
        child = conn.execute("SELECT id FROM sessions WHERE parent = ? AND COALESCE(source, '') != 'subagent'", (sid,)).fetchone()
        return child[0] if child else sid
    @staticmethod
    def lineage(sid):
        if sid == 'damaged': raise sqlite3.DatabaseError('database disk image is malformed')
        return ['carried', sid] if sid == 'carried-on' else [sid]
    @contextlib.contextmanager
    def reading(self): yield conn
def refused(asked):
    try: reads.with_files(Store(), asked)
    except ValueError: return True
print(json.dumps([reads.with_files(Store(), [r[0] for r in conn.execute("SELECT id FROM sessions WHERE parent IS NULL")] + ['names', 'nobody']), refused(['a b']), refused(['s'] * 201), refused('names')]))
`,null);
 assert.deepEqual(out,[['names','parts','compacted','carried','damaged'],true,true,true],'one the store fails on is read by itself, not lost with the rest');
});

test('the plugin tells the Tasks of a board an Agent\'s file may be on, and nothing of a board that is gone',()=>{
 const out=python(String.raw`
conn.executescript("""CREATE TABLE task_runs (task_id TEXT, summary TEXT); CREATE TABLE task_comments (task_id TEXT, body TEXT);
CREATE TABLE task_events (task_id TEXT, kind TEXT, payload TEXT); CREATE TABLE task_attachments (task_id TEXT, uploaded_by TEXT);""")
def put(table, *row): conn.execute(f"INSERT INTO {table} VALUES ({','.join('?' * len(row))})", row)
put('task_runs', 't_run', 'MEDIA:plan.pdf'); put('task_runs', 't_run', 'Again: MEDIA:plan.pdf'); put('task_runs', 't_none', 'Done.'); put('task_runs', 't_none', None)
put('task_comments', 't_comment', 'See /work/ag-a/plan.pdf'); put('task_comments', 't_none', 'Good.')
put('task_events', 't_handed', 'completed', json.dumps({'artifacts': ['/work/t_handed/plan.pdf']})); put('task_events', 't_review', 'review_requested', json.dumps({'artifacts': ['/work/t_review/page.html']})); put('task_events', 't_none', 'completed', json.dumps({'summary': 'Done.'})); put('task_events', 't_none', 'edited', json.dumps({'artifacts': []}))
put('task_attachments', 't_added', 'ag-a'); put('task_attachments', 't_brief', 'Mona Adel'); put('task_attachments', 't_brief', 'dashboard'); put('task_attachments', 't_brief', None)
opened = []
db = types.SimpleNamespace(board_exists=lambda board: board != 'gone', read_board_metadata=lambda board: {'archived': board == 'old'}, init_db=lambda board: opened.append(board))
kanban = types.SimpleNamespace(db=db, connect=lambda board: conn)
gone = [cards.with_files(board, reads.names_file, kanban) for board in ('gone', 'old')]
print(json.dumps([cards.with_files('default', reads.names_file, kanban), gone, opened]))
`,null);
 assert.deepEqual(out,[['t_added','t_comment','t_handed','t_review','t_run'],[null,null],['default']]);
});
