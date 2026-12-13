import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { engineServing } from './engine-records.mjs';
import { refreshPrompts } from '../lib/engine/plugin.mjs';

// #1923: a Company knowledge edit reaches the Conversations already open because gtmworks's plugin records the Engine's
// own profile-wide refresh epoch (hermes_state_prompt_refresh.py request_prompt_refresh) in every Agent profile. Over the
// plugin's own Python with a stand-in of the Engine's profile list and shared state.db store, whose epoch is the
// Engine's own SQL on a real SQLite file; and over the Hermes wire fake through the driver.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const hex=c=>c.repeat(32);
const script=String.raw`
import importlib.util, json, pathlib, sqlite3, sys, types

spec = importlib.util.spec_from_file_location('prompts', pathlib.Path(sys.argv[1]) / 'prompts.py')
prompts = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prompts)
root = pathlib.Path(sys.argv[2])
names = json.loads(sys.argv[3])
held = set(json.loads(sys.argv[4]))
listed = []
for name in names:
    home = root / name
    home.mkdir()
    if name in held:
        conn = sqlite3.connect(str(home / 'state.db'))
        conn.execute("CREATE TABLE state_meta (key TEXT PRIMARY KEY, value TEXT)")
        conn.commit(); conn.close()
    listed.append(types.SimpleNamespace(name=name, path=home))

PROFILE_KEY = "prompt_refresh.epoch"
SESSION_KEY_PREFIX = "prompt_refresh.epoch:"
class Store:
    """hermes_state_prompt_refresh.SessionPromptRefreshMixin.request_prompt_refresh, on the profile's state.db."""
    def __init__(self, path):
        self.path = path
    def request_prompt_refresh(self, session_id=None):
        key = PROFILE_KEY if session_id is None else SESSION_KEY_PREFIX + session_id
        conn = sqlite3.connect(str(self.path))
        try:
            row = conn.execute("SELECT MAX(CAST(value AS INTEGER)) FROM state_meta WHERE key = ? OR substr(key, 1, ?) = ?",
                               (PROFILE_KEY, len(SESSION_KEY_PREFIX), SESSION_KEY_PREFIX)).fetchone()
            epoch = int(row[0] or 0) + 1
            conn.execute("INSERT INTO state_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", (key, str(epoch)))
            conn.commit()
            return epoch
        finally:
            conn.close()
acquired = []
released = []
def acquire(path):
    acquired.append(path.parent.name)
    return Store(path)
engine = types.SimpleNamespace(profiles=lambda: listed, acquire=acquire, release=lambda db: released.append(db.path.parent.name))

out = {'first': prompts.refresh(None, engine=engine), 'second': prompts.refresh({}, engine=engine)}
for name, asked in (('session', {'session_id': 'abc'}), ('profile', {'profile': 'co-x'}), ('list', []), ('text', 'all')):
    try:
        prompts.refresh(asked, engine=engine)
        out[name] = 'accepted'
    except ValueError:
        out[name] = 'ValueError'
# A profile whose store cannot be written: the others are still refreshed, and the request fails naming it.
broken = listed[2].name
def failing(path):
    if path.parent.name == broken:
        raise OSError('database is locked')
    return acquire(path)
engine_broken = types.SimpleNamespace(profiles=engine.profiles, acquire=failing, release=engine.release)
try:
    prompts.refresh(None, engine=engine_broken)
    out['broken'] = 'accepted'
except prompts.Unrecorded as error:
    out['broken'] = error.args[0]
out['meta'] = {}
for name in held:
    conn = sqlite3.connect(str(root / name / 'state.db'))
    out['meta'][name] = conn.execute("SELECT key, value FROM state_meta ORDER BY key").fetchall()
    conn.close()
out['acquired'] = acquired
out['released'] = released
print(json.dumps(out))
`;

test('the plugin records one profile-wide epoch in each Agent profile, and refuses anything named', () => {
 const folder=mkdtempSync(join(tmpdir(),'prompt-refresh-'));
 const main=`co-${hex('1')}`, agent=`ag-${hex('a')}`, fresh=`ag-${hex('b')}`, space=`cs-${hex('1')}`;
 try {
  // `fresh` is an Agent with no state.db yet (no session to refresh); the default profile and the shared space hold
  // sessions of their own but are no Agent's.
  const ran=spawnSync('python3',['-c',script,plugin,folder,JSON.stringify(['default',main,agent,fresh,space]),JSON.stringify(['default',main,agent,space])],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  const out=JSON.parse(ran.stdout);
  assert.deepEqual(out.first,[{profile:main,epoch:1},{profile:agent,epoch:1}]);
  assert.deepEqual(out.second,[{profile:main,epoch:2},{profile:agent,epoch:2}]);
  // One profile-wide key in each Agent profile, never a session's; the others are untouched.
  // The third pass: `agent`'s store fails, `main` is still refreshed, and the request fails naming `agent`.
  assert.deepEqual(out.broken,[agent]);
  assert.deepEqual(out.meta[main],[['prompt_refresh.epoch','3']]);
  assert.deepEqual(out.meta[agent],[['prompt_refresh.epoch','2']]);
  assert.deepEqual(out.meta.default,[]);
  assert.deepEqual(out.meta[space],[]);
  assert.deepEqual([out.session,out.profile,out.list,out.text],['ValueError','ValueError','ValueError','ValueError']);
  // Each shared store borrowed is given back.
  assert.deepEqual(out.released,out.acquired);
  assert.deepEqual(out.acquired,[main,agent,main,agent,main]);
 } finally { rmSync(folder,{recursive:true,force:true}); }
});

test('the driver asks the route and reads which profiles it reached; a refusal, an absent plugin and a failure are told', async () => {
 const company='10000000-0000-0000-0000-000000001923';
 const fake=await engineServing(company);
 try {
  const main=`co-${company.replaceAll('-','')}`, agent=`ag-${hex('c')}`;
  for(const profile of [main,agent,`cs-${company.replaceAll('-','')}`]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:null,config:{},credentials:{}});
  const connection={address:fake.address,managementAddress:fake.managementAddress,profile:main,key:'test-only-key'};
  // An Engine without gtmworks's plugin first, as an install before it had one.
  fake.settings.bundledPlugin=false;
  assert.deepEqual(await refreshPrompts(connection),{state:'missing'},'an Engine whose plugin does not serve the route');
  fake.settings.bundledPlugin=true;
  const refreshed=await refreshPrompts(connection);
  assert.equal(refreshed.state,'refreshed');
  assert.deepEqual(refreshed.profiles.sort(),[agent,main].sort());
  assert.deepEqual(await refreshPrompts({...connection,key:'wrong-key'}),{state:'refused'});
  const named=await fetch(`${fake.managementAddress}/api/plugins/gtmworks/prompt-refreshes?profile=${main}`,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer test-only-key'},body:JSON.stringify({session_id:'abc'})});
  assert.equal(named.status,422);
  fake.settings.promptRefreshFail=true;
  assert.deepEqual(await refreshPrompts(connection),{state:'failed'});
  assert.equal(fake.settings.promptRefreshes.length,1);
 } finally { await fake.close(); }
});
