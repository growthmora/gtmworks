import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { engineServing } from './engine-records.mjs';
import { isEngineReadBatch } from './fake-hermes.mjs';
import { inReadScope, companyEngine } from '../lib/engine/handle.mjs';
import { landedFor, readStats } from '../lib/engine/read-scope.mjs';
import { prefetchReads, deadline } from '../lib/engine/read-batch.mjs';
import { manage } from '../lib/engine/wire.mjs';
import { servedEnvs } from '../lib/served-models.mjs';
import { readPath } from '../lib/engine/read-paths.mjs';

// #2478: one call to gtmworks's plugin answers many of the Engine's own read routes, so a Settings part reads every
// Agent's profile at once. Over the plugin's own Python (the module that decides which paths it answers and how they are
// asked, with a stand-in for the dashboard's application); and over the Hermes wire fake through the driver.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const hex=c=>c.repeat(32);
const script=String.raw`
import asyncio, importlib.util, json, pathlib, sys

spec = importlib.util.spec_from_file_location('profile_reads', pathlib.Path(sys.argv[1]) / 'profile_reads.py')
reads = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reads)
profile = 'ag-' + 'a' * 32
out = {}
good = [
    '/api/profiles', '/api/config/defaults', '/api/providers/oauth', '/api/credentials/pool', '/api/credentials/pool?profile=default',
    '/api/plugins/gtmworks/subscription-accounts?profile=default', f'/api/plugins/gtmworks/account-states?profile={profile}', f'/api/plugins/gtmworks/side-job-refusals?profile={profile}',
    f'/api/config?profile={profile}', f'/api/config?profile={profile}&include_defaults=false', f'/api/config/schema?profile={profile}',
    f'/api/env?profile={profile}', f'/api/model/options?profile={profile}', f'/api/model/moa?profile={profile}', f'/api/tools/toolsets/image_gen/config?profile={profile}',
    f'/api/providers/oauth?profile={profile}',
    f'/api/skills?profile={profile}', f'/api/skills/content?profile={profile}&name=social-post-copy', f'/api/learning/graph?profile={profile}', f'/api/cron/jobs?profile={profile}',
    f'/api/analytics/usage?profile={profile}&days=30', f'/api/plugins/gtmworks/usage-sessions?profile={profile}&days=7', f'/api/plugins/gtmworks/usage-outcomes?profile={profile}', f'/api/plugins/gtmworks/routine-week?profile={profile}&since=1766448000',
] + [f'/api/env/reveal?profile={profile}&key={name}' for name in reads.REVEALED]
out['good'] = reads.check(good) == good
out['revealed'] = list(reads.REVEALED)
bad = [
    '/api/env?profile=x;rm', '/api/env?profile=', '/api/env?profile=A', '/api/plugins/gtmworks/owner-sessions', '/api/env/reveal?profile=x',
    '/api/plugins/gtmworks/subscription-accounts', '/api/plugins/gtmworks/subscription-accounts?profile=', '/api/plugins/gtmworks/subscription-accounts?x=1',
    '/api/plugins/gtmworks/account-states', '/api/plugins/gtmworks/account-states?profile=x&x=1',
    '/api/config/defaults?profile=x', '/api/profiles?x=1', '//api/env', 'api/env', '/api/env?profile=x&include_defaults=false',
    '/api/env/reveal?profile=x&key=API_SERVER_KEY', '/api/env/reveal?profile=x&key=OPENROUTER_API_KEY', '/api/env/reveal?profile=x&key=',
    '/api/env/reveal?key=OPENCODE_GO_API_KEY', '/api/env/reveal?profile=x&key=OPENCODE_GO_API_KEY&x=1', '/api/env/reveal?profile=x&key=OPENCODE_GO_API_KEY_2',
    '/api/env/reveal?profile=x&key=OPENCODE_GO_API_KEY;rm', '/api/env/reveal', '/api/env/reveal?profile=x', '/api/env/reveal?profile=x&key=OPENCODE_GO_API_KEY\n',
    '/api/mcp/servers?profile=x', '/api/mcp/catalog?profile=x', '/api/skills/content?profile=x', '/api/skills/content?profile=x&name=../etc', '/api/skills/content?profile=x&name=a&x=1', '/api/model/options?profile=' + 'a' * 65, '/api/env?profile=x#y', '/api/analytics/usage?profile=x', '/api/plugins/gtmworks/routine-week?profile=x', '/api/plugins/gtmworks/routine-week?profile=x&since=a', '/api/analytics/usage?profile=x&days=365', '/api/plugins/gtmworks/usage-sessions?profile=x', 7, None,
]
out['bad'] = []
for path in bad:
    try:
        reads.check([path])
        out['bad'].append(['accepted', str(path)])
    except ValueError:
        pass
for shape in ([], 'x', [good[0]] * 0, ['/api/profiles'] * (reads.MAX + 1)):
    try:
        reads.check(shape)
        out['bad'].append(['accepted', 'shape'])
    except ValueError:
        pass
out['seconds'] = reads.SECONDS
out['dedupe'] = reads.check(['/api/profiles', '/api/config/defaults', '/api/profiles'])

open_now = {'n': 0, 'most': 0}
async def call(path):
    open_now['n'] += 1
    open_now['most'] = max(open_now['most'], open_now['n'])
    await asyncio.sleep(0.01)
    open_now['n'] -= 1
    if 'fails' in path:
        raise RuntimeError('boom')
    if 'slow' in path:
        await asyncio.sleep(5)
    return (404, {'detail': 'x'}) if 'missing' in path else (200, {'path': path})

paths = [f'/api/env?profile=ag-{i:032x}' for i in range(30)]
answers = asyncio.run(reads.read(paths, call))
out['order'] = [one['path'] for one in answers] == paths
out['limit'] = open_now['most']
out['limit_allowed'] = reads.LIMIT
open_now['most'] = 0
async def together():
    return await asyncio.gather(reads.read(paths[:15], call), reads.read(paths[15:], call))
asyncio.run(together())
out['shared'] = open_now['most']
# #3266: batches asked together take turns, one route of each in rotation, so a part of one profile asked behind a part of
# every profile is answered at once, not after the whole of the larger one (keys waited 22 s behind the apps and the models).
finished = []
async def timed(path):
    await asyncio.sleep(0.01)
    finished.append(path)
    return (200, {})
big = [f'/api/env?profile=ag-{i:032x}' for i in range(40)]
small = ['/api/config?profile=small-one', '/api/config?profile=small-two']
async def behind():
    first = asyncio.ensure_future(reads.read(big, timed))
    await asyncio.sleep(0.005)
    await reads.read(small, timed)
    out['small_after'] = len([path for path in finished if path in big])
    await first
asyncio.run(behind())
out['all_answered'] = len(finished) == len(big) + len(small)
# #4443: a toolset picker's read starts only while no batch waits for another route, whichever was asked first.
finished.clear()
pickers = [f'/api/tools/toolsets/image_gen/config?profile=ag-{i:032x}' for i in range(6)]
async def pickers_last():
    first = asyncio.ensure_future(reads.read(pickers, timed))
    await asyncio.sleep(0.005)
    await reads.read(big[:10] + small, timed)
    out['pickers_before'] = len([path for path in finished if path in pickers])
    await first
    out['pickers_all'] = len([path for path in finished if path in pickers])
asyncio.run(pickers_last())
mixed = ['/api/env?profile=fails', '/api/env?profile=slow', '/api/env?profile=missing', '/api/env?profile=fine']
answers = asyncio.run(reads.read(mixed, call, seconds=0.2))
out['mixed'] = [(one['status'], one['body']) for one in answers]

# A route that waits gives its place back, so what is asked beside it is answered: eleven model lists whose provider does not
# answer, asked first, and the env tables after them. Nothing here is timed: the lists are let go by hand.
async def beside():
    let_go = asyncio.Event()
    started = []
    async def waiting(path):
        started.append(path)
        if path.startswith('/api/model/options'):
            await let_go.wait()
        return (200, {})
    lists = [f'/api/model/options?profile=ag-{i:032x}' for i in range(11)]
    landed = []
    async def collect(asked, **limits):
        async for one in reads.stream(asked, waiting, **limits):
            landed.append((one['path'], one['status']))
    stuck = asyncio.ensure_future(collect(lists, seconds=60, patience=0.01))
    await asyncio.sleep(0)
    await collect(paths[:20], seconds=60, patience=0.01)
    out['beside'] = [len(landed), all(path in paths and status == 200 for path, status in landed)]
    out['lists_begun'] = len([path for path in started if path in lists])
    let_go.set()
    await stuck
    out['lists_after'] = len(landed)
asyncio.run(beside())

# A route past its time is a 504 then, though its thread cannot be stopped and runs on; its path is not asked again while it
# does, and is once it has ended.
async def thread_runs_on():
    ended = asyncio.Event()
    asked = []
    async def unstoppable(path):
        asked.append(path)
        while not ended.is_set():
            try:
                await ended.wait()
            except asyncio.CancelledError:
                pass  # as a call on Starlette's thread pool: cancelled, it still ends only with its thread
        return (200, {})
    one = ['/api/model/options?profile=stuck']
    first = await reads.read(one, unstoppable, seconds=0.05, patience=0.01)
    again = await reads.read(one, unstoppable, seconds=0.05, patience=0.01)
    out['left'] = [first[0]['status'], again[0]['status'], len(asked)]
    ended.set()
    await asyncio.sleep(0.01)
    after = await reads.read(one, unstoppable, seconds=0.05, patience=0.01)
    out['after_left'] = [after[0]['status'], len(asked)]
asyncio.run(thread_runs_on())

# A usage answer is counted once while the profile's store is not written, for MINUTES at most; any other route is always asked.
async def same():
    marks = {'a': 1, 'b': 1}
    clock = {'at': 0.0}
    counted = []
    async def count(path):
        counted.append(path)
        return (200 if 'b&' not in path else 500, len(counted))
    memo = reads.Unchanged(reads.Unchanged.USAGE, lambda name, _: marks.get(name), lambda: clock['at'])
    a, b = '/api/analytics/usage?profile=a&days=7', '/api/analytics/usage?profile=b&days=7'
    seen = [await memo.answer(a, count), await memo.answer(a, count)]
    marks['a'] = 2
    seen.append(await memo.answer(a, count))
    clock['at'] = memo.MINUTES * 60.0
    seen.append(await memo.answer(a, count))
    out['same'] = [value for _, value in seen]
    out['same_failed'] = [(await memo.answer(b, count))[1] != (await memo.answer(b, count))[1], (await memo.answer('/api/env?profile=a', count))[1] != (await memo.answer('/api/env?profile=a', count))[1]]
    gone = '/api/analytics/usage?profile=gone&days=7'
    out['same_gone'] = (await memo.answer(gone, count))[1] != (await memo.answer(gone, count))[1]
asyncio.run(same())

# #4510: a profile's settings, variables and tools are worked out once while its files are not written: over real files, marked by
# settings_files.py. A held answer is given with no place taken; a model list and a sign-in, which change with no file, are never held.
def settled():
    import os, tempfile
    spec = importlib.util.spec_from_file_location('settings_files', pathlib.Path(sys.argv[1]) / 'settings_files.py')
    files = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(files)
    root = pathlib.Path(tempfile.mkdtemp())
    homes = {name: root / name for name in ('a', 'b', 'root', 'managed')}
    written = [0]
    def write(home, name, text='x'):
        # As the Engine writes one, in another file put in its place; each a minute after the last, and none of them new.
        homes[home].mkdir(exist_ok=True)
        part = homes[home] / (name + '.part')
        part.write_text(text)
        written[0] += 60
        os.utime(part, (1_000_000 + written[0],) * 2)
        os.replace(part, homes[home] / name)
    for home in homes:
        write(home, 'config.yaml')
    stamp = lambda profile, route: files.mark(files.files(route, homes[profile], homes['root'], homes['managed']))
    memo = reads.Unchanged(reads.Unchanged.SETTINGS, stamp, lambda: 0.0)
    asked = []
    async def engine(path):
        asked.append(path)
        return (200, len(asked))
    kinds = ['config', 'config&include_defaults=false', 'env', 'model/moa', 'tools/toolsets/image_gen/config', 'model/options', 'providers/oauth', 'credentials/pool']
    paths = [f"/api/{kind.split('&')[0]}?profile={name}{'&' + kind.split('&')[1] if '&' in kind else ''}" for name in ('a', 'b') for kind in kinds]
    def again():
        asked.clear()
        asyncio.run(reads.read(paths, lambda path: memo.answer(path, engine), ready=memo.ready))
        return sorted(path.replace('/api/', '').replace('?profile=', ' ').replace('tools/toolsets/', '') for path in asked)
    always = sorted(f'{kind} {name}' for name in ('a', 'b') for kind in ('model/options', 'providers/oauth', 'credentials/pool'))
    seen = {'first': len(again()) == len(paths), 'unwritten': again() == always}
    changed = lambda: [path for path in again() if path not in always]
    write('a', 'config.yaml'); seen['settings'] = changed()
    write('b', '.env', 'KEY=1'); seen['variables'] = changed()
    # The same size a moment later, as a key replaced by another.
    write('b', '.env', 'KEY=2'); seen['same size'] = changed() == seen['variables']
    write('a', 'auth.json'); seen['accounts'] = changed()
    write('root', 'auth.json'); seen['root accounts'] = changed()
    write('managed', 'config.yaml'); seen['managed'] = len(changed())
    os.utime(homes['a'] / 'config.yaml'); seen['just written'] = [len(changed()), len(changed())]
    # A held answer waits for no place: both are taken by a list that does not answer.
    async def beside():
        never = asyncio.Event()
        async def stuck(path):
            await never.wait()
        lists = [asyncio.ensure_future(reads.read([f'/api/model/options?profile=s{i}'], stuck, patience=30)) for i in range(2)]
        await asyncio.sleep(0.01)
        given = await asyncio.wait_for(reads.read(['/api/env?profile=b'], stuck, ready=memo.ready), 1)
        never.set()
        for one in lists:
            one.cancel()
        return given[0]['status']
    seen['no place'] = asyncio.run(beside())
    return seen
out['settled'] = settled()

# #4510: a profile's week of Routines. A history is read only for one that can have run since, down to the runs of the week and
# the first before it; one that cannot be read is its own; and an answer with a run going is not held.
def week():
    spec = importlib.util.spec_from_file_location('routine_week', pathlib.Path(sys.argv[1]) / 'routine_week.py')
    of = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(of)
    since = 1_000_000
    stamp = lambda at: __import__('datetime').datetime.fromtimestamp(at, __import__('datetime').timezone.utc).isoformat()
    row = lambda at, **more: {'id': f's{at}', 'started_at': at, 'is_active': False, 'scheduler_owned': False, 'title': 'The words of a run', 'preview': 'words', 'ended_as': 'completed', **more}
    jobs = [{'id': 'never', 'last_run_at': None}, {'id': 'before', 'last_run_at': stamp(since - 5)}, {'id': 'ran', 'last_run_at': stamp(since + 50)},
            {'id': 'going', 'last_run_at': stamp(since - 5)}, {'id': 'broken', 'last_run_at': 'soon'}]
    rows = {'ran': [row(since + 45, title='FAILED · Fire claim was not acquired', ended_as=None), row(since + 40), row(since + 30, title='FAILED · words', ended_as=None), row(since - 1, title='MISSED · words', ended_as=None), row(since - 10), row(since - 20)],
            'going': [row(since + 9, scheduler_owned=True, ended_as='running')]}
    asked = []
    def history(job):
        asked.append(job['id'])
        return rows[job['id']]
    said = of.read(jobs, [{'job_id': 'going', 'claimed_at': stamp(since + 9)}, {'job_id': 'before', 'claimed_at': stamp(since - 9)}], history, since)
    told = said['histories']
    full = [{'job_id': 'going', 'claimed_at': stamp(since + 9)}] * of.LEDGER
    return {'asked': asked, 'jobs': said['jobs'] == jobs, 'none': [told['never'], told['before']], 'broken': told['broken'],
            'ran': [told['ran']['listed'], [[run['started_at'] - since, run['title']] for run in told['ran']['runs']]], 'words': 'words' in json.dumps(told),
            'going': [of.going(said), of.going(json.dumps(said)), of.going({'histories': {'ran': told['ran'], 'broken': None}})],
            'part': len(of.ran_since(jobs, full, since))}
out['week'] = week()
marked = reads.Unchanged(reads.Unchanged.USAGE, lambda name, route: 1, lambda: 0.0, stands=lambda path, body: body != 'going')
async def held():
    async def going(path): return (200, 'going')
    async def done(path): return (200, 'done')
    path = '/api/plugins/gtmworks/routine-week?profile=a&since=0'
    return [(await marked.answer(path, call))[1] for call in (going, done, going)]
out['week_held'] = asyncio.run(held())

# The answers come as they land, a JSON line each, the Engine's own JSON text passed on as it is.
async def landing():
    first = asyncio.Event()
    async def by_hand(path):
        if 'later' in path:
            await first.wait()
        return (200, '{"a": "é\\n"}')
    order = []
    async for one in reads.stream(['/api/env?profile=later', '/api/env?profile=sooner'], by_hand):
        order.append(one['path'])
        first.set()
    out['landing'] = order
asyncio.run(landing())
out['lines'] = [reads.line({'path': '/api/env', 'status': 200, 'body': body}) for body in ('{"a": 1}', None, {'a': 'x\ny'}, '{\n"a": 1}')]

# A reveal is answered from the profile's .env as the Engine's own load_env reads it, never through the reveal route's
# five per 30 seconds (#2478): every one of a Company's profiles is answered, a variable the profile lacks is the route's 404.
envs = {f'ag-{i:032x}': {'OPENCODE_GO_API_KEY': f'sk-go-{i}', 'API_SERVER_KEY': 'never'} for i in range(19)}
read_envs = []
async def env_of(name):
    read_envs.append(name)
    return envs[name]
async def reveal_call(path):
    return await reads.reveal(path, env_of)
revealing = [f'/api/env/reveal?profile={name}&key={key}' for name in envs for key in reads.REVEALED]
answered = asyncio.run(reads.read(revealing, reveal_call))
out['revealed_all'] = [(one['status'], one['body']) for one in answered] == [
    (200, {'key': key, 'value': envs[name][key]}) if key in envs[name] else (404, {'detail': f'{key} not found in .env'})
    for name in envs for key in reads.REVEALED]
out['revealed_reads'] = len(read_envs)
try:
    asyncio.run(reads.reveal(f'/api/env/reveal?profile={profile}&key=API_SERVER_KEY', env_of))
    out['reveal_other'] = 'revealed'
except ValueError:
    out['reveal_other'] = 'refused'
print(json.dumps(out))
`;

test('the plugin answers only the Engine\'s read routes it lists, each once and in order, a few at a time, and one that fails fails alone',()=>{
 const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 const out=JSON.parse(ran.stdout);
 assert.equal(out.good,true,'every read route of the list is accepted');
 assert.deepEqual(out.revealed,servedEnvs(),'a batch reveals the key and the address of each provider that lists its own models, and nothing else (#2499)');
 assert.deepEqual(out.bad,[],'anything else is refused: another query, another route, a route that writes, a variable that is no provider\'s key or address, a path of the plugin\'s own');
 assert.ok(out.seconds*1000<=deadline/2,`a route may take ${out.seconds} s of the call's ${deadline/1000} s: at most half, so a stalled route is a 504 beside the healthy answers (#2521)`);
 assert.deepEqual(out.dedupe,['/api/profiles','/api/config/defaults'],'a path named twice is asked once');
 assert.equal(out.order,true,'the answers are in the order asked');
 assert.ok(out.limit>1&&out.limit<=out.limit_allowed,`at most ${out.limit_allowed} at once (${out.limit})`);
 assert.ok(out.shared>1&&out.shared<=out.limit_allowed,`two batches asked together share the limit of ${out.limit_allowed} (${out.shared} at once)`);
 assert.ok(out.small_after<=6,`a batch of two asked behind one of forty is answered after ${out.small_after} of the forty, not after all of them (#3266)`);
 assert.equal(out.all_answered,true,'every route of both is answered');
 // The two that held the places as the others were asked, and no more.
 assert.deepEqual([out.pickers_before,out.pickers_all],[2,6],'the toolset pickers\' reads come after every other route, and all come (#4443)');
 assert.deepEqual(out.mixed,[[502,null],[504,null],[404,{detail:'x'}],[200,{path:'/api/env?profile=fine'}]],'a route that raises is a 502, one that runs out of time a 504, a refusal its own status, and the others are answered');
 assert.deepEqual(out.beside,[20,true],'twenty env tables asked behind eleven model lists that do not answer are all answered while the lists wait');
 assert.equal(out.lists_begun,2,'and no third list is begun while one of them is late');
 assert.equal(out.lists_after,31,'the lists are answered once their provider is');
 assert.deepEqual(out.left,[504,504,1],'a route past its time is a 504 then, and its path is not asked again while it still runs');
 assert.deepEqual(out.after_left,[200,2],'once it has ended it is');
 assert.deepEqual(out.landing,['/api/env?profile=sooner','/api/env?profile=later'],'each answer is given as it lands');
 assert.deepEqual(out.lines,['{"path":"/api/env","status":200,"body":{"a": 1}}\n','{"path":"/api/env","status":200,"body":null}\n',
  '{"path":"/api/env","status":200,"body":{"a": "x\\ny"}}\n','{"path":"/api/env","status":200,"body":{"a": 1}}\n'],'one line each, whatever the body holds');
 assert.deepEqual(out.same,[1,1,2,3],'a period is counted once while the store is not written, again after a write and after ten minutes');
 assert.deepEqual([...out.same_failed,out.same_gone],[true,true,true],'a failed count, another route and a profile with no store are asked every time');
 const ofA=['config a','config a&include_defaults=false','env a','image_gen/config a','model/moa a'];
 assert.deepEqual(out.settled,{first:true,unwritten:true,settings:ofA,variables:ofA.map(route=>route.replace(' a',' b')),'same size':true,
  accounts:['image_gen/config a'],'root accounts':['image_gen/config a','image_gen/config b'],managed:10,'just written':[5,5],'no place':200},
  'what a profile\'s settings files say is worked out again once one of them is written, for that profile alone, and never while one was only just written (#4510)');
 assert.deepEqual(out.week,{asked:['ran','going','broken'],jobs:true,none:[{listed:0,runs:[]},{listed:0,runs:[]}],broken:null,
  ran:[6,[[40,null],[30,'FAILED ·'],[-1,'MISSED ·'],[-10,null]]],words:false,going:[true,true,false],part:5},'a week asks only the Routines that can have run, and says only what it is worked out from (#4510)');
 assert.deepEqual(out.week_held,['going','done','done'],'a week with a run going is asked again, one with none is held');
 assert.equal(out.revealed_all,true,'every key and address of 19 profiles is answered, the value or the route\'s own 404, none refused as too many (#2478)');
 assert.equal(out.revealed_reads,38,'each from the profile\'s own .env');
 assert.equal(out.reveal_other,'refused','a variable that is no provider\'s key or address is never revealed');
});

const company='10000000-0000-0000-0000-000000002478';
const main=`co-${company.replaceAll('-','')}`, agent=`ag-${hex('c')}`, other=`ag-${hex('d')}`;
const seed=fake=>{ for(const profile of [main,agent,other]) fake.settings.profiles.set(profile,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{agent:{reasoning_effort:'high'}},credentials:{}}); };
const connectionOf=(fake,profile='default')=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:'test-only-key'});
const configOf=profile=>`/api/config?profile=${profile}`;

test('the driver keeps the answers for the read it is in, and a read after a write, or outside a read, is the Engine\'s own',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const connection=connectionOf(fake);
  const paths=[configOf(main),configOf(agent),`${configOf(agent)}&include_defaults=false`,'/api/profiles'];
  assert.equal(await prefetchReads(connection,paths),false,'outside a read, nothing is asked or kept');
  assert.deepEqual(fake.settings.batches,[]);
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,paths),true);
   assert.equal(fake.settings.batches.length,1,'one call for every path');
   const calls=fake.settings.managed.length;
   const asked=await manage(connectionOf(fake,agent),configOf(agent));
   assert.equal(asked.response.ok,true);
   assert.equal(asked.result.agent.reasoning_effort,'high','the profile\'s own settings');
   asked.result.agent.reasoning_effort='low';
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).result.agent.reasoning_effort,'high','each read gets its own copy');
   assert.equal(fake.settings.managed.length,calls,'answered from the one call, none made');
   assert.equal(await prefetchReads(connection,paths),true);
   assert.equal(fake.settings.batches.length,1,'what is kept is not asked again');
   // A write drops what was kept: the read after it reaches the Engine, which has the change.
   await manage(connectionOf(fake,agent),configOf(agent),{method:'PUT',body:{config:{agent:{reasoning_effort:'low'}}}});
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).result.agent.reasoning_effort,'low','a read after a write is a fresh one');
  });
  // A scope is one read's: the next one starts with nothing kept.
  const calls=fake.settings.managed.length;
  assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).response.ok,true);
  assert.equal(fake.settings.managed.length,calls+1);
 } finally { await fake.close(); }
});

test('a key revealed in the call is kept for the read, a variable the profile lacks is the Engine\'s own 404, and an Engine that fails one reveal leaves it to the read',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  Object.assign(fake.settings.profiles.get(agent).env??={},{OPENCODE_GO_API_KEY:'sk-go-test-0123456789'});
  const connection=connectionOf(fake);
  const [key,base]=servedEnvs();
  const paths=[readPath.reveal(agent,key),readPath.reveal(agent,base),readPath.reveal(other,key)];
  const reveal=(profile,name)=>manage(connectionOf(fake,profile),'/api/env/reveal',{method:'POST',body:{key:name,profile}});
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,paths),true);
   assert.equal(fake.settings.batches.length,1,'the keys and addresses of every profile in one call');
   const calls=fake.settings.managed.length;
   const held=await reveal(agent,key);
   assert.deepEqual([held.response.status,held.result],[200,{key,value:'sk-go-test-0123456789'}],'the Engine\'s own answer');
   assert.deepEqual([(await reveal(agent,base)).response.status,(await reveal(other,key)).response.status],[404,404],'a variable the profile does not hold is a 404, as asked alone');
   assert.equal(fake.settings.managed.length,calls,'answered from the one call, none made');
   assert.equal((await reveal(agent,'ANTHROPIC_API_KEY')).response.status,404);
   assert.equal(fake.settings.managed.length,calls+1,'a variable the call did not carry is asked of the Engine');
  });
  const calls=fake.settings.managed.length;
  assert.equal((await reveal(agent,key)).response.status,200);
  assert.equal(fake.settings.managed.length,calls+1,'outside a read it is the Engine\'s own call');
  // A reveal the Engine fails is no answer to keep: the read asks it as an ordinary call.
  fake.settings.revealFail.add(key);
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,paths),true);
   const before=fake.settings.managed.length;
   assert.equal((await reveal(agent,key)).response.status,500);
   assert.equal(fake.settings.managed.length,before+1,'asked again, alone');
  });
 } finally { await fake.close(); }
});

// #2478, the production reading: the Engine's reveal route admits five reveals per 30 seconds for the whole process, so a
// batch that asked it for every profile's key and address had 33 of 38 refused, and every Settings part that reads a
// served list read it as unread and was asked again after 3, 10 and 30 seconds. The plugin reads them from each profile's
// .env, so a Company's every key is answered in the one call, with the route still refusing a sixth reveal on its own.
test('every profile\'s key and address is revealed in the one call on an Engine whose reveal route admits five per 30 seconds',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake); fake.settings.revealLimit=true;
  const profiles=Array.from({length:19},(_,at)=>`ag-${String(at).padStart(32,'e')}`);
  for(const [at,name] of profiles.entries()) fake.settings.profiles.set(name,{soul:'',provider:'anthropic',model:'claude-opus-4-6',key:fake.settings.key,config:{},credentials:{},env:{OPENCODE_GO_API_KEY:`sk-go-test-${at}-0123456789`}});
  const [key,base]=servedEnvs();
  const reveal=(profile,name)=>manage(connectionOf(fake,profile),'/api/env/reveal',{method:'POST',body:{key:name,profile}});
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connectionOf(fake),profiles.flatMap(name=>[readPath.reveal(name,key),readPath.reveal(name,base)])),true);
   const calls=fake.settings.managed.length;
   for(const [at,name] of profiles.entries()) {
    assert.deepEqual((await reveal(name,key)).result,{key,value:`sk-go-test-${at}-0123456789`},`${name}'s key`);
    assert.equal((await reveal(name,base)).response.status,404,`${name} names no address of its own`);
   }
   assert.equal(fake.settings.managed.length,calls,'answered from the one call, none made');
  });
  const statuses=[];
  for(const name of profiles.slice(0,6)) statuses.push((await reveal(name,key)).response.status);
  assert.deepEqual(statuses,[200,200,200,200,200,429],'asked of the route itself, the sixth within 30 seconds is refused, as the Engine refuses it');
 } finally { await fake.close(); }
});

test('a profile whose route fails has its own status, and an Engine without the route, a wrong key or a failure leaves the read as it was',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  // An Engine without gtmworks's plugin first, as an install before it had one.
  fake.settings.bundledPlugin=false;
  const connection=connectionOf(fake);
  const paths=[configOf(main),configOf(agent)];
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,paths),false,'an Engine whose plugin does not serve the route');
   const calls=fake.settings.managed.length;
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).response.ok,true,'the read goes on, call by call');
   assert.equal(fake.settings.managed.length,calls+1);
  });
  fake.settings.bundledPlugin=true;
  await inReadScope(async()=>{
   assert.equal(await prefetchReads({...connection,key:'wrong-key'},paths),false,'a refused key');
   assert.equal(await prefetchReads({...connection,managementAddress:undefined,address:'http://127.0.0.1:9'},paths),false,'an Engine nothing answers for');
  });
  fake.settings.managedFail=(method,path)=>path.includes(`profile=${agent}`)?500:null;
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,paths),true);
   assert.equal((await manage(connectionOf(fake,main),configOf(main))).response.ok,true);
   const failed=await manage(connectionOf(fake,agent),configOf(agent));
   assert.deepEqual([failed.response.ok,failed.response.status],[false,500],'the profile that failed says so, the others are answered');
  });
  fake.settings.managedFail=null;
  const target=await companyEngine(company);
  assert.equal(typeof target.prefetch,'function','the Company\'s Engine offers it');
  const refused=await fetch(`${fake.managementAddress}/api/plugins/gtmworks/reads?profile=default`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer test-only-key'},body:JSON.stringify({paths:['/api/plugins/gtmworks/owner-sessions']})});
  assert.equal(refused.status,422,'a path the route does not answer');
 } finally { await fake.close(); }
});

test('an answer asked before a write is not used by a read after it, in this read or another, and showing a key or asking a board\'s ticket is no write',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const connection=connectionOf(fake);
  const write=()=>manage(connectionOf(fake,agent),'/api/gateway/restart',{method:'POST'});
  // Another request's write, after this read kept its answers: the next read of a kept route is the Engine's own.
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,[configOf(agent)]),true);
   await inReadScope(write);
   const calls=fake.settings.managed.length;
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).response.ok,true);
   assert.equal(fake.settings.managed.length,calls+1,'asked again after another request\'s write');
  });
  // Showing a key's value is a POST that changes nothing: what was kept stays.
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,[configOf(agent)]),true);
   await manage(connectionOf(fake,agent),'/api/env/reveal',{method:'POST',body:{key:'ANTHROPIC_API_KEY',profile:agent}});
   const calls=fake.settings.managed.length;
   await manage(connectionOf(fake,agent),configOf(agent));
   assert.equal(fake.settings.managed.length,calls,'still answered from what was kept');
  });
  // Nor is a board's socket ticket, asked in another read while this one holds its answers (#3216); a ticket is never kept.
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,[configOf(agent)]),true);
   const tickets=fake.settings.managed.length;
   await inReadScope(()=>manage(connection,'/api/auth/ws-ticket',{method:'POST'}));
   await inReadScope(()=>manage(connection,'/api/auth/ws-ticket',{method:'POST'}));
   assert.equal(fake.settings.managed.length,tickets+2,'each ticket asked of the Engine');
   const calls=fake.settings.managed.length;
   await manage(connectionOf(fake,agent),configOf(agent));
   assert.equal(fake.settings.managed.length,calls,'still answered from what was kept');
  });
  // Nor is an app's connection test (#3266): it probes a server and changes nothing a read is answered from. A test that
  // starts and ends while a part's batch is in flight, in another request, leaves the batch's answers kept and the
  // landed ones for the rest of the page; it dropped them all, so every part read route by route behind the tests.
  {
   let let_go=()=>{}; const holding=new Promise(resolve=>{ let_go=resolve; });
   fake.settings.managedDelay=(method,path)=>isEngineReadBatch({method,path})?holding:null;
   // The page is drawn before its first part asks the Engine.
   const drawn=Date.now();
   await inReadScope(async()=>{
    const asking=prefetchReads(connection,[configOf(agent)]);
    await new Promise(resolve=>setTimeout(resolve,50));
    await inReadScope(()=>manage(connectionOf(fake,main),`/api/mcp/servers/notion/test?profile=${main}`,{method:'POST'}));
    let_go();
    assert.equal(await asking,true,'the batch a test overlapped is kept');
    fake.settings.managedDelay=null;
    const calls=fake.settings.managed.length;
    await manage(connectionOf(fake,agent),configOf(agent));
    assert.equal(fake.settings.managed.length,calls,'still answered from what was kept');
   });
   await inReadScope(async()=>{
    const calls=fake.settings.managed.length;
    assert.equal(await prefetchReads(connection,[configOf(agent)]),true);
    assert.equal(fake.settings.managed.length,calls,'another part of the page takes the answer that landed before the test');
   },{since:drawn});
  }
  // A write that overlaps the call itself: its answers may be from before the write, so none is kept, and the routes are
  // asked again together, never one by one.
  let release=()=>{}; const held=new Promise(resolve=>{ release=resolve; }); let asks=0;
  fake.settings.managedDelay=(method,path)=>isEngineReadBatch({method,path})&&asks++===0?held:null;
  fake.settings.batches.length=0;
  await inReadScope(async()=>{
   const asking=prefetchReads(connection,[configOf(agent),configOf(other)]);
   await new Promise(resolve=>setTimeout(resolve,50));
   await inReadScope(write);
   // What the write changed: the answer kept is the one from after it.
   fake.settings.profiles.get(agent).config.agent.reasoning_effort='low';
   release();
   assert.equal(await asking,true,'asked again after the write');
   assert.equal(fake.settings.batches.length,2,'in one more call');
   assert.equal(readStats()?.dropped,1,'the overtaken call is counted');
   fake.settings.managedDelay=null;
   const calls=fake.settings.managed.length;
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).result.agent.reasoning_effort,'low','read after the write');
   assert.equal(fake.settings.managed.length,calls,'from what the second call kept');
  });
 } finally { await fake.close(); }
});

// #3216: the parts of one Settings page are read one after another and want the same routes (the Providers screen's five
// asked 205 routes of a Company of 20 Agents, 113 of them different). A read takes the answer of a route another read asked
// of the Engine since its page was drawn, and asks only the rest; a read whose page was drawn after that answer was asked,
// a read that names no page (asked again after a failed or waiting one), or a read after a write asks the Engine itself; a
// read that took landed answers is only as new as the oldest of them.
test('a read takes the answers another read of its page asked since the page was drawn, and asks the Engine only for the rest',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const connection=connectionOf(fake);
  const drawn=Date.now();
  const first=[configOf(main),configOf(agent),'/api/profiles'];
  const second=[configOf(agent),configOf(other),'/api/profiles'];
  const asked=()=>fake.settings.batches.map(batch=>[...batch].sort());
  const stats=[];
  await inReadScope(async()=>{ assert.equal(await prefetchReads(connection,first),true); stats.push({...readStats()}); },{since:drawn});
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,second),true);
   stats.push({...readStats()});
   const calls=fake.settings.managed.length;
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).result.agent.reasoning_effort,'high','the landed answer, as the Engine gave it');
   assert.equal(fake.settings.managed.length,calls,'answered with no call');
  },{since:drawn});
  assert.deepEqual(asked(),[[...first].sort(),[configOf(other)]],'the second read asked only the route the first did not');
  assert.deepEqual(stats.map(({asked:own,landed})=>[own,landed]),[[3,0],[1,2]],'each read says what it asked and what it took as landed');
  assert.ok(stats.every(one=>one.engineMs>=0&&one.since===drawn));
  // The second read is as new as the answers it took: asked by the first, after the drawing and before the second began.
  assert.equal(stats[0].landedAt,0,'the first took nothing landed');
  assert.ok(stats[1].landedAt>=drawn&&stats[1].landedAt<=Date.now(),'the second says when the answers it took were asked');
  // A read with no page, or a page drawn after the answers were asked, asks the Engine again.
  fake.settings.batches.length=0;
  await inReadScope(()=>prefetchReads(connection,second));
  await inReadScope(()=>prefetchReads(connection,second),{since:Date.now()+1});
  assert.deepEqual(asked(),[[...second].sort(),[...second].sort()],'asked of the Engine both times');
  // A write drops every landed answer: the next read of the same page asks again, and reads the change.
  fake.settings.batches.length=0;
  await manage(connectionOf(fake,agent),configOf(agent),{method:'PUT',body:{config:{agent:{reasoning_effort:'low'}}}});
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,second),true);
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).result.agent.reasoning_effort,'low','a read after a write is a fresh one');
  },{since:drawn});
  assert.deepEqual(asked(),[[...second].sort()]);
  // An answer is held landedFor at most.
  fake.settings.batches.length=0;
  const realNow=Date.now; Date.now=()=>realNow()+landedFor;
  try { await inReadScope(()=>prefetchReads(connection,second),{since:drawn}); } finally { Date.now=realNow; }
  assert.deepEqual(asked(),[[...second].sort()],'an answer older than landedFor is asked again');
 } finally { await fake.close(); }
});

// #3216: one Engine module can have several copies in one web process (the routes and the pages are bundled apart): a
// write made through any copy drops the answers every copy holds, landed or in flight.
test('a write made through another copy of the read scope drops the answers this copy holds',async()=>{
 const here=await import('../lib/engine/read-scope.mjs');
 const there=await import('../lib/engine/read-scope.mjs?another-copy');
 assert.notEqual(here.noteWrite,there.noteWrite,'two copies of the module');
 const key=here.keptKey('http://engine.test','/api/profiles');
 const asked=Date.now();
 here.landRead(key,{status:200,body:[],writes:here.writeCount()},asked);
 assert.ok(here.landedSince(key,asked),'held by this copy');
 assert.ok(there.landedSince(key,asked),'and seen by the other');
 there.noteWrite();
 assert.equal(here.landedSince(key,asked),undefined,'dropped by a write made through the other copy');
 assert.equal(here.writeCount(),there.writeCount(),'one count of writes');
});

// The bundler runs a module more than once in one web process, so what runs now is one store for every copy: on 24 December
// the Skills page asked every Agent's Skills again, one call each, after the one call that had just answered them all.
test('a read begun through one copy of the read scope is the same read in another',async()=>{
 const here=await import('../lib/engine/read-scope.mjs');
 const there=await import('../lib/engine/read-scope.mjs?another-copy');
 await here.inReadScope(async()=>{
  assert.ok(there.readScope(),'the other copy sees the read');
  assert.equal(there.readScope(),here.readScope());
  assert.equal(there.readStats(),here.readStats());
 });
 const own=readdirSync('lib',{recursive:true}).map(each=>join('lib',String(each))).filter(each=>/\.(mjs|ts|tsx)$/.test(each))
  .filter(each=>readFileSync(each,'utf8').split('\n').some(line=>/^(export )?(const|let) \w+ ?=.*new AsyncLocalStorage\(/.test(line)&&!line.includes('Symbol.for(')));
 assert.deepEqual(own,[],'hold it on globalThis under a Symbol.for, as lib/one-request.mjs does');
});

// #3216: a revealed key is a secret, and a provider's key and its address are read in one call: no reveal lands for another
// read, so one is never taken from earlier while the other is read anew.
test('a revealed key never lands for another read of the page, which asks it of the Engine again',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  Object.assign(fake.settings.profiles.get(agent).env??={},{OPENCODE_GO_API_KEY:'sk-go-test-0123456789'});
  const connection=connectionOf(fake);
  const [key,base]=servedEnvs();
  const paths=[readPath.reveal(agent,key),readPath.reveal(agent,base),configOf(agent)];
  const drawn=Date.now();
  await inReadScope(()=>prefetchReads(connection,paths),{since:drawn});
  await inReadScope(()=>prefetchReads(connection,paths),{since:drawn});
  assert.deepEqual(fake.settings.batches.map(batch=>[...batch].sort()),[[...paths].sort(),[readPath.reveal(agent,key),readPath.reveal(agent,base)].sort()],'the config landed, the reveals were asked again');
 } finally { await fake.close(); }
});

// #3266: a Settings part's read says which of its own Engine calls it waited on longest, by its route alone, and how many
// batches a write in another request dropped (its routes then read one by one), so its settings_part_read line names
// the call that took its time.
test('a read counts its own Engine calls, names the slowest by its route alone, and counts a batch a write dropped',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const connection=connectionOf(fake);
  fake.settings.managedDelay=(method,path)=>method==='GET'&&path.startsWith('/api/model/options')?120:null;
  const stats=await inReadScope(async()=>{
   await manage(connectionOf(fake,agent),configOf(agent));
   await manage(connectionOf(fake,agent),`/api/model/options?profile=${agent}`);
   return {...readStats()};
  });
  assert.equal(stats.calls,2,'each call it made');
  assert.equal(stats.slowest,'/api/model/options','the slowest by its route, without the profile or the query');
  assert.ok(stats.slowestMs>=100,`with its time (${stats.slowestMs} ms)`);
  assert.equal(stats.dropped,0);
  let release=()=>{}; const held=new Promise(resolve=>{ release=resolve; });
  fake.settings.managedDelay=(method,path)=>isEngineReadBatch({method,path})?held:null;
  const dropped=await inReadScope(async()=>{
   const asking=prefetchReads(connection,[configOf(other)]);
   await new Promise(resolve=>setTimeout(resolve,50));
   await inReadScope(()=>manage(connectionOf(fake,agent),'/api/gateway/restart',{method:'POST'}));
   release();
   await asking;
   return {...readStats()};
  });
  assert.equal(dropped.dropped,1,'the batch a write overlapped is counted');
  assert.equal(dropped.slowest,'/api/plugins/gtmworks/reads');
  assert.equal(await inReadScope(async()=>readStats()?.slowest),'','a read that made no call names none');
  // A call that ended before it was sent (its time ran out queued for a turn, or its caller stopped it) is counted with its wait.
  const unsent=await inReadScope(async()=>{ await manage(connectionOf(fake,agent),configOf(agent),{signal:AbortSignal.abort()}).catch(()=>null); return {...readStats()}; });
  assert.equal(unsent.calls,1,'a call never sent is counted');
  assert.equal(unsent.slowest,'/api/config');
  // A route that names a profile, an app or a session in its path is written with each name put as `:name`.
  fake.settings.managedDelay=null;
  const named=async path=>inReadScope(async()=>{ await manage(connectionOf(fake,agent),path).catch(()=>null); return readStats()?.slowest; });
  assert.equal(await named(`/api/profiles/${agent}/soul`),'/api/profiles/:name/soul');
  assert.equal(await named('/api/profiles/marketing/soul'),'/api/profiles/:name/soul','a profile named with plain words too');
  assert.equal(await named(`/api/mcp/servers/notion/test?profile=${agent}`),'/api/mcp/servers/:name/test');
  assert.equal(await named(`/api/x/${main}`),'/api/x/:name','a Company profile anywhere');
 } finally { fake.settings.managedDelay=null; await fake.close(); }
});

// A read waited for the whole of another read's call when it had joined one route of it: the sign-ins of the Models screen took
// 912 ms beside its other parts and 146 ms alone, and one stalled route held every part of the page for 22 s (the pinned image,
// 11 profiles). Each route's answer is given to every read that waits for it as it lands. The stalled route is held by hand.
test('a route that stalls holds only the reads that need it: the others get theirs as they land, joined or their own',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  const connection=connectionOf(fake); const list=`/api/model/options?profile=${agent}`;
  fake.settings.batchedStall=path=>path===list;
  let modelsDone=false;
  const models=inReadScope(()=>prefetchReads(connection,[configOf(main),list]).then(()=>{ modelsDone=true; return {...readStats()}; }));
  await new Promise(resolve=>setImmediate(resolve));
  const keys=await inReadScope(async()=>{
   assert.equal(await prefetchReads(connection,[configOf(main),configOf(other)]),true);
   return {...readStats()};
  });
  assert.equal(modelsDone,false,'the read that asked the stalled route still waits for it');
  assert.deepEqual([keys.asked,keys.joined,keys.lost],[1,1,0],'the other joined one route of it and asked its own');
  assert.equal(keys.last,'/api/config','and says which route it waited for longest');
  assert.equal(fake.settings.batches.length,2);
  // The stalled one runs out of the plugin's time: no answer for that read, which does not ask it again.
  const calls=fake.settings.managed.length;
  const stats=await models;
  assert.equal(stats.lost,1,'counted as lost');
  assert.equal(stats.last,'/api/model/options');
  assert.equal(fake.settings.managed.length,calls);
 } finally { fake.settings.batchedStall=null; await fake.close(); }
});

test('an Engine whose plugin answers a batch whole, as the release before the lines does, is read the same',async()=>{
 const fake=await engineServing(company);
 try {
  seed(fake);
  fake.settings.batchedLines=false;
  await inReadScope(async()=>{
   assert.equal(await prefetchReads(connectionOf(fake),[configOf(main),configOf(agent)]),true);
   const calls=fake.settings.managed.length;
   assert.equal((await manage(connectionOf(fake,agent),configOf(agent))).response.ok,true);
   assert.equal(fake.settings.managed.length,calls,'answered from what was kept');
  });
 } finally { await fake.close(); }
});
