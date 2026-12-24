import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Hermes follows a chat to its newest child, and passes over a sub-agent's only by a mark it writes too late for the row to
// take: a person's next message after a restart, and the word that a sub-agent had ended, went into the sub-agent's own
// session. The plugin marks the row as the sub-agent begins (gtmworks-plugin/session_reads.py mark_helper). Its own hook runs
// here, as it is registered, on a store that keeps what was written first, as Hermes's does.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, sys, tempfile, types

plugin = pathlib.Path(sys.argv[1]); homes = pathlib.Path(tempfile.mkdtemp()); me = 'ag-' + 'a' * 32
(homes / me).mkdir(); (homes / me / 'state.db').touch()
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
rows = {'chat': dict(source='tui', parent_session_id=None), 'helper': dict(source='subagent', parent_session_id='chat'),
        'branch': dict(source='tui', parent_session_id='chat'), 'other': dict(source='subagent', parent_session_id='elsewhere')}
patched, held = [], []
class Store:
    def get_session(self, name): return rows.get(name)
    def patch_session_model_config(self, name, patch): patched.append([name, patch])
stub('hermes_cli', profiles=stub('hermes_cli.profiles', profile_exists=lambda name: name == me, get_profile_dir=lambda name: homes / name))
stub('hermes_cli.config', read_user_config_raw=lambda path: {}, load_config_readonly=lambda: {})
stub('hermes_state_registry', acquire=lambda path: held.append(1) or Store(), release=lambda db: held.pop())
stub('hermes_constants', get_hermes_home=lambda: homes / me); stub('utils')
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec); sys.modules['gtmworks'] = module; spec.loader.exec_module(module)
for child in ('helper', 'branch', 'other', 'in another profile', 'gone', None):
    module._subagent_start(parent_session_id='chat', child_session_id=child, child_role='leaf', child_goal='x')
print(json.dumps([patched, held]))
`;

test('a sub-agent\'s session is marked as one as it begins, and no other session is',()=>{
  const ran=spawnSync('python3',['-B','-c',script,plugin],{encoding:'utf8'});
  assert.equal(ran.status,0,ran.stderr);
  assert.deepEqual(JSON.parse(ran.stdout),[[['helper',{_delegate_from:'chat'}]],[]]);
});
