import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #4510: what the Engine's dashboard loads at its first reads is loaded a little after it starts. Over the plugin's own Python,
// with stand-ins for Hermes's own calls.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import contextlib, importlib.util, json, os, pathlib, sys, tempfile, types

spec = importlib.util.spec_from_file_location('warm', pathlib.Path(sys.argv[1]) / 'warm.py')
warm = importlib.util.module_from_spec(spec)
spec.loader.exec_module(warm)
out = {}

# One at a time, resting after each as long as it took; one that fails is left to the read that needs it.
clock = [0.0]; did = []
def takes(name, seconds):
    did.append(name); clock[0] += seconds
    if name == 'broken': raise RuntimeError('no such plugin')
def rest(seconds): did.append(['rest', seconds]); clock[0] += seconds
out['loaded'] = warm.loads(['a', 'broken', 'b'], lambda: takes('shared', 3), lambda name: takes(name, 1), now=lambda: clock[0], sleep=rest)
out['did'] = did

with tempfile.TemporaryDirectory() as root:
    homes = {}
    for name, at in (('old', 100), ('new', 300), ('never', None), ('mid', 200)):
        homes[name] = pathlib.Path(root) / name; homes[name].mkdir()
        if at: (homes[name] / 'state.db').write_text(''); os.utime(homes[name] / 'state.db', (at, at))
    out['order'] = warm.latest_first(homes)

    # The whole of it over Hermes's own calls: the platforms once, then each profile's plugins in that profile's own scope.
    scope = [None]; calls = []
    def module(name, **parts): sys.modules[name] = types.SimpleNamespace(**parts)
    @contextlib.contextmanager
    def scoped(name): scope[0] = name; yield; scope[0] = None
    module('hermes_cli'); module('gateway')
    module('hermes_cli.plugins', discover_plugins=lambda: calls.append(['plugins', scope[0]]))
    module('hermes_cli.web_server_profiles', _config_profile_scope=scoped)
    module('hermes_cli.profiles', get_profile_dir=lambda name: homes[name], list_profile_names=lambda: list(homes))
    module('gateway.platform_registry', platform_registry=types.SimpleNamespace(plugin_entries=lambda: calls.append(['platforms', scope[0]])))
    warm.AFTER = 0
    thread = warm.start(); thread.join(10)
    out['calls'] = calls; out['daemon'] = thread.daemon
print(json.dumps(out))
`;
const run=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});

test('what the first reads would wait for is loaded one at a time, with a rest as long after each, and a failure stops nothing',()=>{
 assert.equal(run.status,0,run.stderr);
 const out=JSON.parse(run.stdout);
 assert.deepEqual(out.did,['shared',['rest',3],'a',['rest',1],'broken',['rest',1],'b',['rest',1]]);
 assert.equal(out.loaded,2);
});

test('the profiles used last come first, each loaded in its own scope after what they all share, on a thread that never holds the Engine open',()=>{
 const out=JSON.parse(run.stdout);
 assert.deepEqual(out.order,['new','mid','old','never']);
 assert.deepEqual(out.calls,[['plugins',null],['platforms',null],['plugins','new'],['plugins','mid'],['plugins','old'],['plugins','never']]);
 assert.equal(out.daemon,true);
});

// #5652: the pinned Engine's gateway loads the dashboard's own module too (its gateway/run_api.py `ensure`), so that module
// says nothing of which process this is. The plugin's route file itself, with stand-ins for the web framework.
const mounted=String.raw`
import importlib.util, json, pathlib, sys, tempfile, threading, types

def stub(name, **members):
    module = types.ModuleType(name)
    module.__dict__.update(members)
    sys.modules[name] = module

class Router:
    def __getattr__(self, method):
        return lambda *a, **k: lambda route: route
given = lambda *a, **k: None
stub('fastapi', APIRouter=Router, HTTPException=Exception, Query=given, Request=object, WebSocket=object, WebSocketDisconnect=Exception)
stub('pydantic', BaseModel=object, Field=given)
stub('starlette')
stub('starlette.concurrency', run_in_threadpool=given)
stub('starlette.responses', StreamingResponse=object)

plugin = pathlib.Path(sys.argv[1]); sys.argv = json.loads(sys.argv[2])
with tempfile.TemporaryDirectory() as root:
    stub('hermes_constants', get_default_hermes_root=lambda: pathlib.Path(root))
    stub('hermes_cli'); stub('hermes_cli.web_server')
    open_sign_in = pathlib.Path(root) / 'mcp-tokens/shared/apart/x'; open_sign_in.mkdir(parents=True)
    spec = importlib.util.spec_from_file_location('plugin_api', plugin / 'dashboard/plugin_api.py')
    spec.loader.exec_module(importlib.util.module_from_spec(spec))
    print(json.dumps({'warms': any(one.name == 'gtmworks-warm' for one in threading.enumerate()), 'keeps': open_sign_in.exists()}))
`;
for(const [args,does] of /** @type {const} */([
 [['hermes','dashboard','--host','0.0.0.0'],{warms:true,keeps:false}],
 [['hermes','gateway','run'],{warms:false,keeps:true}],
])) test(`with the dashboard's module loaded, \`${args.join(' ')}\` ${does.warms?'warms up and removes the folders of App sign-ins left open':'does neither, so a sign-in open in the dashboard keeps its folder'} (#5652)`,()=>{
 const ran=spawnSync('python3',['-c',mounted,plugin,JSON.stringify(args)],{encoding:'utf8',timeout:60000,env:{...process.env,PYTHONDONTWRITEBYTECODE:'1'}});
 assert.equal(ran.status,0,ran.stderr);
 assert.deepEqual(JSON.parse(ran.stdout),does);
});
