import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { planBoardTools } from '../lib/engine/plan-board-tools.mjs';

// #3539: the Plan board tools every Agent's profile is offered are named once, in the plugin's manifest (plugin.yaml),
// and the install checks read them from lib/engine/plan-board-tools.mjs. The plugin's own Python runs here with a ctx
// that records what plan.py and board.py register: a tool either module registers that the manifest leaves out would be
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
print(json.dumps(ctx.tools))
`;
const registered=()=>{
 const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',timeout:60000});
 assert.equal(ran.status,0,ran.stderr);
 return JSON.parse(ran.stdout);
};

test('the Plan board tools plan.py and board.py register are the ones the plugin manifest names, each in its toolset (#3539)',()=>{
 const tools=registered();
 assert.ok(tools.length>0,'plan.py and board.py register their tools');
 assert.deepEqual(tools.filter(([,toolset])=>toolset!=='gtmworks'),[],'every Plan board tool is in the plugin\'s toolset');
 assert.deepEqual(tools.map(([name])=>name).sort(),[...planBoardTools].sort());
});
