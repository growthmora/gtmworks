import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { fakeHermes } from './fake-hermes.mjs';
import { startRun, readRun, usageOf } from '../lib/engine/runs.mjs';
import { readUsage, usageKindOf } from '../lib/engine/sessions.mjs';

const connection=fake=>({address:fake.address,profile:'writer',key:'test-only-key'});
const hoursOf=(...times)=>{ const hours=Array(24).fill(0); for(const at of times) hours[new Date(at*1000).getUTCHours()]++; return hours; };
const started=async fake=>({...connection(fake),run:await startRun({...connection(fake),input:'Hello',sessionKey:'s',idempotencyKey:'k'})});

test('a stopped run keeps what Hermes reported, and a run with no report has unknown usage, not zero',async()=>{
 const fake=await fakeHermes(); fake.settings.ending='cancelled'; fake.settings.usage={input_tokens:900,output_tokens:7};
 try {
  const run=await started(fake);
  assert.deepEqual(await readRun(run),{status:'cancelled',output:null,session:'s',usage:{input:900,output:7}});
  fake.settings.usage=undefined;
  assert.deepEqual(await readRun(run),{status:'cancelled',output:null,session:'s',usage:null});
  fake.settings.usage={input_tokens:'many',output_tokens:-1};
  assert.equal((await readRun(run)).usage,null);
 } finally { await fake.close(); }
});


// #2143: what the provider served from its cache and wrote to it is input the Agent read, and the part read from the
// cache is named beside it; a report without the cache fields counts as it did.
test('a usage report with cache tokens counts them as input and names the cache read, and one without them counts as before',()=>{
 assert.deepEqual(usageOf({input_tokens:29000,output_tokens:32}),{input:29000,output:32});
 assert.deepEqual(usageOf({input_tokens:286,cache_read_tokens:30514502,cache_write_tokens:3364187,output_tokens:626363}),{input:33878975,output:626363,cached:30514502});
});

// #347: an Agent's token use is its Hermes profile's own (the management listener's usage analytics over the last days,
// hermes_cli/web_routers/analytics.py get_usage_analytics); gtmworks keeps no count. Another profile's sessions and a
// session older than the period are not counted. #3369: the Engine's estimated and actual cost are kept, in total, per
// day and per model; its by_model rows merge auxiliary usage, so they are each model's own count, never a second total.
test('a profile\'s token use and cost over the last days are read from Hermes with its per-day and per-model rows, and are unknown when Hermes cannot be asked',async()=>{
 const fake=await fakeHermes();
 try {
  const now=Date.now()/1000; const management={address:fake.address,managementAddress:fake.managementAddress,profile:'co-usage',key:fake.settings.key};
  const day=(at)=>new Date(at*1000).toISOString().slice(0,10);
  fake.settings.sessions.set('a',{profile:'co-usage',messages:[],input_tokens:1200,output_tokens:34,model:'anthropic/claude-opus-4.6',started_at:now-3600,actual_cost:0.6});
  fake.settings.sessions.set('b',{profile:'co-usage',messages:[],input_tokens:800,output_tokens:6,model:'anthropic/claude-opus-4.6',started_at:now-5*86400});
  fake.settings.sessions.set('c',{profile:'co-usage',messages:[],input_tokens:70,output_tokens:3,model:'openai/gpt-5.5',started_at:now-3600,actual_cost:0.1});
  fake.settings.sessions.set('d',{profile:'co-other',messages:[],input_tokens:5000,output_tokens:60,model:'openai/gpt-5.5',started_at:now-3600});
  const none={conversations:0,teamChat:0,tasks:0,routines:0,other:0};
  const week=await readUsage(management,7);
  assert.deepEqual(week,{state:'found',input:2070,output:43,sessions:3,cost:1.32,actual:0.7,apiCalls:0,daily:[
   {day:day(now-3600),sessions:2,cost:0.82,input:1270,output:37,apiCalls:0},
   {day:day(now-5*86400),sessions:1,cost:0.5,input:800,output:6,apiCalls:0}],models:[
   {model:'anthropic/claude-opus-4.6',input:2000,output:40,sessions:2,cost:1.27},
   {model:'openai/gpt-5.5',input:70,output:3,sessions:1,cost:0.05}],skills:[],tools:[],byKind:{...none,conversations:2113},
   hours:hoursOf(now-3600,now-3600,now-5*86400),streak:null,failedRun:false});
  assert.deepEqual(await readUsage(management,1),{state:'found',input:1270,output:37,sessions:2,cost:0.82,actual:0.7,apiCalls:0,daily:[
   {day:day(now-3600),sessions:2,cost:0.82,input:1270,output:37,apiCalls:0}],models:[
   {model:'anthropic/claude-opus-4.6',input:1200,output:34,sessions:1,cost:0.77},
   {model:'openai/gpt-5.5',input:70,output:3,sessions:1,cost:0.05}],skills:[],tools:[],byKind:{...none,conversations:1307},
   hours:hoursOf(now-3600,now-3600),streak:null,failedRun:false});
  assert.deepEqual(await readUsage({...management,profile:'co-none'},7),{state:'found',input:0,output:0,sessions:0,cost:0,actual:0,apiCalls:0,daily:[],models:[],skills:[],tools:[],byKind:none,hours:Array(24).fill(0),streak:null,failedRun:false});
  assert.ok(fake.settings.managementRequests.some(request=>request.path==='/api/analytics/usage?profile=co-usage&days=7'));
  const nothing={state:'refused',input:null,output:null,sessions:null,cost:null,actual:null,apiCalls:null,daily:null,models:null,skills:null,tools:null,byKind:null,hours:null,streak:null,failedRun:null};
  assert.deepEqual(await readUsage({...management,key:'wrong'},7),nothing);
  assert.deepEqual(await readUsage({...management,address:'http://8.8.8.8:1',managementAddress:'http://8.8.8.8:2'},7),{...nothing,state:'unreachable'});
 } finally { await fake.close(); }
});

// #3369 (the played-user round of 2026-12-15): the Engine sums a session it could not price as $0
// (COALESCE(SUM(estimated_cost_usd), 0)) and drops its `cost_status`, so a period holding one has no known cost: the
// total, the actual cost and each day's cost are unknown, and so is the model it ran on, never "$0.00" for paid tokens.
// A model whose sessions were all priced keeps its estimate, and a session list that cannot be read leaves the money
// unknown too.
test('a period holding a session the Engine could not price has an unknown cost, never zero',async()=>{
 const fake=await fakeHermes();
 try {
  const now=Date.now()/1000; const management={address:fake.address,managementAddress:fake.managementAddress,profile:'co-unpriced',key:fake.settings.key};
  const day=(at)=>new Date(at*1000).toISOString().slice(0,10);
  fake.settings.sessions.set('u',{profile:'co-unpriced',messages:[],input_tokens:7000000,output_tokens:637502,model:'opencode-go/deepseek-v4.1-flash',started_at:now-3600,cost_status:'unknown'});
  fake.settings.sessions.set('p',{profile:'co-unpriced',messages:[],input_tokens:70,output_tokens:3,model:'openai/gpt-5.5',started_at:now-3600});
  fake.settings.sessions.set('old',{profile:'co-unpriced',messages:[],input_tokens:10,output_tokens:1,model:'openai/gpt-5.5',started_at:now-40*86400,cost_status:'unknown'});
  assert.deepEqual(await readUsage(management,7),{state:'found',input:7000070,output:637505,sessions:2,cost:null,actual:null,apiCalls:0,
   daily:[{day:day(now-3600),sessions:2,cost:null,input:7000070,output:637505,apiCalls:0}],models:[
   {model:'opencode-go/deepseek-v4.1-flash',input:7000000,output:637502,sessions:1,cost:null},
   {model:'openai/gpt-5.5',input:70,output:3,sessions:1,cost:0.05}],skills:[],tools:[],
   byKind:{conversations:7637575,teamChat:0,tasks:0,routines:0,other:0},hours:hoursOf(now-3600,now-3600),streak:null,failedRun:false});
  fake.settings.sessions.delete('u');
  assert.equal((await readUsage(management,7)).cost,0.05,'the session older than the period is not counted');
  fake.settings.sessions.set('u',{profile:'co-unpriced',messages:[],input_tokens:9,output_tokens:1,started_at:now-3600,cost_status:'unknown'});
  assert.deepEqual((await readUsage(management,7)).models.map(model=>model.cost),[null],'an unpriced session naming no model leaves every model unknown');
  fake.settings.sessions.delete('u');
  fake.settings.sessionListStatus=503;
  const unlisted=await readUsage(management,7);
  assert.equal(unlisted.cost,null); assert.equal(unlisted.input,70); assert.equal(unlisted.byKind,null,'an unread session list leaves the split unknown, never guessed');
  assert.equal(unlisted.hours,null,'an unread session list leaves the hours unknown, never guessed');
 } finally { await fake.close(); }
});


// #3996: the Engine's own session source tells what kind of work spent the tokens; its daily row carries tokens and API
// calls, and its analytics answer carries the Skills and tools used. A source it does not name as one of the four stays
// other, never guessed, and the imported conversations stay private Conversations.
test('usage splits tokens by kind of work from the session source and carries API calls, Skills and tools',async()=>{
 const fake=await fakeHermes();
 try {
  const now=Date.now()/1000; const management={address:fake.address,managementAddress:fake.managementAddress,profile:'co-kind',key:fake.settings.key};
  const at=now-3600;
  const toolCall=(name,args,timestamp)=>({role:'assistant',content:'',timestamp,tool_calls:[{function:{name,arguments:JSON.stringify(args)}}]});
  const put=(id,fields)=>fake.settings.sessions.set(id,{profile:'co-kind',started_at:at,messages:[],...fields});
  put('conv',{source:'tui',input_tokens:100,output_tokens:10,api_call_count:2,messages:[toolCall('skill_view',{name:'Research'},at),toolCall('web_search',{},at+1)]});
  put('conv2',{source:'local',created_source:'tui',input_tokens:20,output_tokens:2,api_call_count:1});
  put('task',{source:'kanban',input_tokens:30,output_tokens:3,api_call_count:4,messages:[toolCall('skill_manage',{name:'Brand'},at+2),toolCall('read_file',{},at+3)]});
  put('routine',{source:'cron',input_tokens:40,output_tokens:4,api_call_count:5});
  put('team',{source:'cli',title:'Bot Chat',input_tokens:50,output_tokens:5,api_call_count:6,messages:[toolCall('skill_view',{name:'Research'},at+4)]});
  put('room',{source:'bot_room',input_tokens:60,output_tokens:6,api_call_count:7});
  put('other',{source:'cli',input_tokens:70,output_tokens:7,api_call_count:8});
  put('claude',{source:'claude-code',input_tokens:80,output_tokens:8,api_call_count:9});
  put('codex',{source:'codex-cli',input_tokens:90,output_tokens:9,api_call_count:10});
  const read=await readUsage(management,7);
  assert.equal(read.state,'found');
  assert.equal(read.apiCalls,52);
  assert.deepEqual(read.byKind,{conversations:110+22+88+99,teamChat:55+66,tasks:33,routines:44,other:77});
  assert.equal(read.daily.length,1);
  assert.deepEqual({input:read.daily[0].input,output:read.daily[0].output,apiCalls:read.daily[0].apiCalls},{input:540,output:54,apiCalls:52});
  assert.deepEqual(read.skills,[
   {skill:'Brand',views:0,edits:1,total:1,lastUsed:new Date((at+2)*1000).toISOString()},
   {skill:'Research',views:2,edits:0,total:2,lastUsed:new Date((at+4)*1000).toISOString()}].sort((a,b)=>b.total-a.total||a.skill.localeCompare(b.skill)));
  assert.deepEqual(read.tools.map(tool=>[tool.tool,tool.count]),[['read_file',1],['skill_manage',1],['skill_view',2],['web_search',1]].sort((a,b)=>b[1]-a[1]||a[0].localeCompare(b[0])));
  assert.deepEqual(read.tools.map(tool=>[tool.tool,tool.percentage]),[['skill_view',40],['read_file',20],['skill_manage',20],['web_search',20]],'each tool\'s share of the five tool calls');
  assert.equal(usageKindOf({source:'kanban'}),'tasks');
  assert.equal(usageKindOf({source:'cron'}),'routines');
  assert.equal(usageKindOf({source:'tui'}),'conversations');
  assert.equal(usageKindOf({source:'local',created_source:'tui'}),'conversations');
  assert.equal(usageKindOf({source:'claude-code'}),'conversations');
  assert.equal(usageKindOf({source:'bot_room'}),'teamChat');
  assert.equal(usageKindOf({source:'cli',title:'Bot Chat'}),'teamChat');
  assert.equal(usageKindOf({source:'cli'}),'other');
  assert.equal(usageKindOf({source:'telegram'}),'other');
 } finally { await fake.close(); }
});


// #4041: the period's sessions give the hours of the day their starts fall in, and the Engine's own failed-turn
// boundaries give the days since the latest failed run; a turn its person stopped is never a failed run. A plugin
// route that does not answer leaves the streak unknown, never "no failed run", while the hours stay read.
test('usage reads the hours sessions started in and the days since the latest failed turn, and leaves both unknown when they cannot be read',async()=>{
 const fake=await fakeHermes();
 try {
  const now=Date.now()/1000; const management={address:fake.address,managementAddress:fake.managementAddress,profile:'co-insight',key:fake.settings.key};
  const hourStart=Math.floor(now/3600)*3600; const today=Math.floor(now/86400);
  const failed=(today-9)*86400; const stopped=(today-1)*86400;
  const failedTurn=(timestamp,extra={})=>({role:'assistant',content:'Your request was not processed. Send it again if you still want me to carry it out.',display_kind:'failed_turn',display_metadata:{error:'429'},timestamp,...extra});
  fake.settings.sessions.set('h1',{profile:'co-insight',started_at:hourStart,input_tokens:10,output_tokens:1,model:'openai/gpt-5.5',messages:[failedTurn(failed),failedTurn(stopped,{display_metadata:{interrupted:true}})]});
  fake.settings.sessions.set('h2',{profile:'co-insight',started_at:hourStart,input_tokens:10,output_tokens:1,model:'openai/gpt-5.5',messages:[]});
  fake.settings.sessions.set('h3',{profile:'co-insight',started_at:hourStart-3600,input_tokens:10,output_tokens:1,model:'openai/gpt-5.5',messages:[]});
  const read=await readUsage(management,7);
  assert.equal(read.state,'found');
  assert.deepEqual(read.hours,hoursOf(hourStart,hourStart,hourStart-3600),'each session is counted in the UTC hour it started in');
  assert.equal(read.failedRun,true);
  assert.equal(read.streak,9,'the latest failed turn is nine days ago; the stopped turn a day ago is not a failure');
  assert.equal(read.hours.reduce((sum,count)=>sum+count,0),3);
  fake.settings.pluginRouteGone=true;
  const gone=await readUsage(management,7);
  assert.equal(gone.state,'found');
  assert.equal(gone.failedRun,null,'a failed-turn read that did not answer leaves the streak unknown');
  assert.equal(gone.streak,null);
  assert.equal(gone.hours,null,'and the sessions of the period that did not answer leave the hours unknown');
  assert.equal(gone.input,30,'the Engine\'s own totals stand');
 } finally { await fake.close(); }
});

// #4041: gtmworks's plugin reads the latest failed-turn boundary from the profile's own store: an error boundary counts,
// a stop's interrupted boundary and a future row do not, a missing timestamp falls back to the session's start, and an
// older store without the messages columns answers null rather than failing the read.
test('the plugin reads the latest failed-turn outcome from the profile store, ignoring a stop and a future row',()=>{
 const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
 const script=String.raw`
import contextlib, importlib.util, json, pathlib, sqlite3, sys

spec = importlib.util.spec_from_file_location('usage_outcomes', pathlib.Path(sys.argv[1]) / 'usage_outcomes.py')
outcomes = importlib.util.module_from_spec(spec)
spec.loader.exec_module(outcomes)

def store(setup):
    conn = sqlite3.connect(':memory:')
    conn.row_factory = sqlite3.Row
    conn.execute("CREATE TABLE sessions (id TEXT PRIMARY KEY, started_at REAL)")
    conn.execute("CREATE TABLE messages (id INTEGER PRIMARY KEY AUTOINCREMENT, session_id TEXT, role TEXT, timestamp REAL, display_kind TEXT, display_metadata TEXT)")
    setup(conn)
    class Store:
        @contextlib.contextmanager
        def _read_ctx(self):
            yield conn
    return Store()

def rows(conn, *items):
    for session, started in (('s1', 100), ('s2', 900)):
        conn.execute("INSERT INTO sessions VALUES (?, ?)", (session, started))
    for session, role, timestamp, kind, meta in items:
        conn.execute("INSERT INTO messages (session_id, role, timestamp, display_kind, display_metadata) VALUES (?, ?, ?, ?, ?)",
                     (session, role, timestamp, kind, json.dumps(meta) if isinstance(meta, dict) else meta))

out = {}
out['latest'] = outcomes.read(store(lambda conn: rows(conn,
    ('s1', 'assistant', 400, 'failed_turn', {'error': '429'}),
    ('s1', 'assistant', 500, 'failed_turn', {'error': 'credit'}),
    ('s1', 'user', 600, 'failed_turn', {'error': 'not a turn'}),
    ('s1', 'assistant', 700, 'failed_turn', {'interrupted': True}),
    ('s2', 'assistant', 2000, 'failed_turn', {'error': 'future'}),
)), now=1500)
out['stopped'] = outcomes.read(store(lambda conn: rows(conn, ('s1', 'assistant', 400, 'failed_turn', {'interrupted': True}))), now=1500)
out['none'] = outcomes.read(store(lambda conn: rows(conn)), now=1500)
out['fallback'] = outcomes.read(store(lambda conn: rows(conn, ('s2', 'assistant', None, 'failed_turn', '{"error": "x"}'))), now=1500)
def bare(conn):
    conn.execute("DROP TABLE messages")
out['bare'] = outcomes.read(store(bare), now=1500)
def text_meta(conn):
    rows(conn, ('s1', 'assistant', 400, 'failed_turn', 'not-json'))
out['textMeta'] = outcomes.read(store(text_meta), now=1500)
print(json.dumps(out))
`;
 const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 const out=JSON.parse(ran.stdout);
 assert.deepEqual(out.latest,{lastFailedAt:500},'the latest error boundary at or before now; a stop, non-assistant and future row are not');
 assert.deepEqual(out.stopped,{lastFailedAt:null},'a turn its person stopped is not a failed run');
 assert.deepEqual(out.none,{lastFailedAt:null},'no failed turn is null');
 assert.deepEqual(out.fallback,{lastFailedAt:900},'a missing message timestamp reads the session\'s start');
 assert.deepEqual(out.bare,{lastFailedAt:null},'an older store with no messages columns reads null, never fails');
 assert.deepEqual(out.textMeta,{lastFailedAt:400},'malformed metadata is not a stop mark');
});

// The sessions Usage counts by are the Engine's own list, asked once: the ones started in the period with the columns Usage
// reads, and `whole` false once the profile holds more than one answer does, so a part of them is never taken for all.
test('the plugin gives the period\'s sessions from the Engine\'s own list, and says when they are not all of them',()=>{
 const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
 const script=String.raw`
import importlib.util, json, pathlib, sys, types

asked = []
sessions_router = types.ModuleType('hermes_cli.web_routers.sessions')
sessions_router.subagent_listing_scope = lambda home, **scope: (False, ['subagent'])
for name in ('hermes_cli', 'hermes_cli.web_routers'):
    sys.modules[name] = types.ModuleType(name)
sys.modules['hermes_cli.web_routers.sessions'] = sessions_router
spec = importlib.util.spec_from_file_location('usage_outcomes', pathlib.Path(sys.argv[1]) / 'usage_outcomes.py')
outcomes = importlib.util.module_from_spec(spec)
spec.loader.exec_module(outcomes)
class Store:
    db_path = '/x/state.db'
    def __init__(self, rows):
        self.rows = rows
    def list_sessions_rich(self, **how):
        asked.append(how)
        return sorted(self.rows, key=lambda row: -(row.get('last_active' if how['order_by_last_active'] else 'started_at') or 0))[:how['limit']]
day = 86400
rows = [{'id': 'a', 'preview': 'private words', 'started_at': 100 * day, 'input_tokens': 5, 'source': 'cron'}, {'id': 'b', 'started_at': 80 * day}, {'id': 'c', 'started_at': None}]
out = {'read': outcomes.sessions(Store(rows), 7, now=101 * day)}
out['how'] = {name: asked[0][name] for name in ('include_archived', 'exclude_sources', 'include_subagents')}
outcomes.MOST_SESSIONS = 2
# A year of work before the period, one of it still talked in every day, and what the period itself holds.
year = [{'started_at': 1.0 + n, 'last_active': 101 * day} for n in range(9)]
def many(held):
    read = outcomes.sessions(Store(year + [{'started_at': 100 * day + n, 'last_active': 100 * day} for n in range(held)]), 7, now=101 * day)
    return [len(read['sessions']), read['whole']]
out['many'] = [many(2), many(3)]
print(json.dumps(out))
`;
 const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 const out=JSON.parse(ran.stdout);
 assert.equal(out.read.whole,true);
 assert.deepEqual(out.read.sessions,[{source:'cron',created_source:null,title:null,model:null,input_tokens:5,output_tokens:null,cache_read_tokens:null,cache_write_tokens:null,cost_status:null,started_at:8640000}],
  'the one started in the period, with no word of what was said in it');
 assert.deepEqual(out.how,{include_archived:true,exclude_sources:['subagent'],include_subagents:false},'archived ones counted, a sub-agent\'s left out, as the list Usage read before');
 assert.deepEqual(out.many[0],[2,true],'a year of sessions before the period takes nothing from it');
 assert.equal(out.many[1][1],false,'a period longer than one answer is not told as whole');
});
