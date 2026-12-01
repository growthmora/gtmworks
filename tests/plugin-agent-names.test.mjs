import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

// #1134 (spec #1124): the settings tool finds an Agent by the name people call it, and that name is not unique in the
// Engine. Two Agents called Writer must be refused with a reason the main Agent can say, not silently change the first;
// and a mark whose Provider list could not be read must say so, not claim the model is unoffered. The plugin's Python is
// imported with a stand-in hermes_cli.profiles, so no Engine is needed for the name and refusal rules.
const root=join(dirname(fileURLToPath(import.meta.url)),'..');
const plugin=join(root,'lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys, types

plugin = pathlib.Path(sys.argv[1])

class Profile:
    def __init__(self, name, display):
        self.name = name
        self.display_name = display

def profiles(*rows):
    module = types.ModuleType('hermes_cli.profiles')
    module.list_profiles = lambda: list(rows)
    package = types.ModuleType('hermes_cli')
    package.profiles = module
    sys.modules['hermes_cli'] = package
    sys.modules['hermes_cli.profiles'] = module

spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)

profiles(Profile('ag-' + 'a' * 32, 'Writer'), Profile('ag-' + 'b' * 32, 'Writer'))
module.marks.read = lambda session: {'person': '20000000-0000-0000-0000-000000000001', 'until': 9e9, 'access': [], 'unread': False}
duplicate = json.loads(module.change_agent_setting({'agent': 'Writer', 'setting': 'model', 'value': 'anthropic/claude'}, session_id='s'))

profiles(Profile('ag-' + 'a' * 32, 'Writer'))
module.marks.read = lambda session: {'person': '20000000-0000-0000-0000-000000000001', 'until': 9e9, 'access': [], 'unread': True}
unread = json.loads(module.change_agent_setting({'agent': 'Writer', 'setting': 'model', 'value': 'anthropic/claude'}, session_id='s'))
print(json.dumps({'duplicate': duplicate, 'unread': unread}))
`;

test('the settings tool refuses two Agents of one name, and says when the Provider list was not read', () => {
 const run=spawnSync('python3',['-c',script,plugin],{encoding:'utf8'});
 assert.equal(run.status,0,run.stderr||run.stdout);
 const {duplicate,unread}=JSON.parse(run.stdout);
 assert.equal(duplicate.success,false);
 assert.match(duplicate.error,/Several Agents are called Writer/);
 assert.equal(unread.success,false);
 assert.match(unread.error,/Providers could not be read just now/);
});
