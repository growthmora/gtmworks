import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { everyAgentTools, mainAgentTools, planBoardTools } from '../lib/engine/plan-board-tools.mjs';

// #3539: the Plan board tools every Agent's profile is offered are named once, in the plugin's manifest (plugin.yaml),
// and the install checks read them from lib/engine/plan-board-tools.mjs. The plugin's own Python runs here with a ctx
// that records what plan.py, board.py and board_manage.py register: a tool either module registers that the manifest leaves out would be
// refused by every install check as a tool of the main Agent's own, so it fails here first.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib, json, pathlib, sys, tempfile, types
plugin = pathlib.Path(sys.argv[1])
base = pathlib.Path(tempfile.mkdtemp())
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
stub('plugins')
stub('plugins.plugin_storage', plugin_db=lambda name: None)
stub('hermes_constants', get_hermes_home=lambda: base / 'profiles' / 'ag-x')
# The plugin's package, its two modules read without its __init__ (which loads every other part of the plugin).
package = types.ModuleType('gp')
package.__path__ = [str(plugin)]
sys.modules['gp'] = package
class Ctx:
    def __init__(self):
        self.tools = []
    def register_tool(self, name, toolset, schema, handler, description):
        self.tools.append([name, toolset])
ctx = Ctx()
importlib.import_module('gp.plan').register(ctx)
importlib.import_module('gp.board').register(ctx)
importlib.import_module('gp.board_manage').register(ctx)
print(json.dumps(ctx.tools))
`;
const registered=()=>{
 const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',timeout:60000});
 assert.equal(ran.status,0,ran.stderr);
 return JSON.parse(ran.stdout);
};

test('the Plan board tools plan.py, board.py and board_manage.py register are the ones the plugin manifest names, each in its toolset (#3539)',()=>{
 const tools=registered();
 assert.ok(tools.length>0,'plan.py, board.py and board_manage.py register their tools');
 assert.deepEqual(tools.filter(([,toolset])=>toolset!=='gtmworks'),[],'every Plan board tool is in the plugin\'s toolset');
 assert.deepEqual(tools.map(([name])=>name).sort(),[...planBoardTools].sort());
});

// #4728: a tool the plugin offers every Agent that the install checks' list left out was refused, after the merge, as a tool
// of the main Agent's own. The whole plugin registers here as the Engine loads it, once per kind of profile, so the list
// and what is really offered are held together before the merge.
const wholePlugin=String.raw`
import importlib.util, json, pathlib, sys, tempfile, types
plugin = pathlib.Path(sys.argv[1])
home = pathlib.Path(tempfile.mkdtemp()) / sys.argv[2]
home.mkdir()
constants = types.ModuleType('hermes_constants')
constants.get_hermes_home = lambda: home
constants.get_default_hermes_root = lambda: home.parent
sys.modules['hermes_constants'] = constants
# What the saved sign-ins (vault.py) ask of Hermes as they register: its own tool's handler, and its list of tools. And what a
# video's reference audio (reference_audio.py) asks: the video tool's own check of it, and the reader it uses.
for name, values in {'tools': {}, 'tools.browser_vault_tool': {'_handle_vault': lambda *a, **k: ''}, 'tools.registry': {'registry': types.SimpleNamespace(get_entry=lambda name: None)},
                     'tools.video_generation_tool': {'_confine_reference_media': lambda *a: None}, 'tools.context': {'run_async': lambda *a: None},
                     'tools.image_source': {'ImageResolutionError': Exception, '_is_local_terminal_backend': lambda: True, 'resolve_local_source_to_data_url': lambda *a, **k: None},
                     'agent': {}, 'agent.browser_page_backend': {'BrowserPageBackend': types.SimpleNamespace}}.items():
    sys.modules[name] = types.ModuleType(name)
    vars(sys.modules[name]).update(values)
sys.modules['tools'].browser_vault_tool = sys.modules['tools.browser_vault_tool']
sys.modules['tools'].video_generation_tool = sys.modules['tools.video_generation_tool']
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
tools = []
class Context:
    def register_system_prompt_section(self, *a, **k): pass
    def register_hook(self, *a, **k): pass
    def register_middleware(self, *a, **k): pass
    def register_platform_handler(self, *a, **k): pass
    def register_browser_page_backend(self, *a, **k): pass
    def register_tool(self, name, toolset, **k): tools.append([name, toolset])
module.register(Context())
print(json.dumps(tools))
`;
const offeredTo=profile=>{
 const ran=spawnSync('python3',['-c',wholePlugin,plugin,profile],{encoding:'utf8',timeout:60000});
 assert.equal(ran.status,0,ran.stderr);
 // The plugin logs a part that cannot register and goes on, so its tools would be missing here unseen (#5402). These need
 // Hermes itself and register no tool; any other is a fault of this test's stand-ins.
 assert.deepEqual(ran.stderr.split('\n').filter(line=>line.startsWith('gtmworks: ')),['gtmworks: the tools of full webhooks were not refreshed','gtmworks: one Agent\'s Tasks cannot be held where they wait','gtmworks: the plugins on trial were not read','gtmworks: a command in the sandbox may outlive its Engine process'],ran.stderr);
 const tools=JSON.parse(ran.stdout);
 assert.deepEqual(tools.filter(([,toolset])=>toolset!=='gtmworks'),[],'every tool is in the plugin\'s toolset');
 return tools.map(([name])=>name).sort();
};

test('every tool the plugin offers an Agent is one the install checks know every Agent is offered, and the main Agent\'s own are its alone (#4728)',()=>{
 assert.deepEqual(offeredTo(`ag-${'a'.repeat(32)}`),[...everyAgentTools].sort(),'another Agent');
 assert.deepEqual(offeredTo(`co-${'c'.repeat(32)}`),[...everyAgentTools,...mainAgentTools].sort(),'the main Agent');
});
