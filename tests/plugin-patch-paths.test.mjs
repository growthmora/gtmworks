import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Hermes takes a multi-file patch's names, and a read's, from the chat's folder only on its own machine. In the work sandbox
// its write guard refused every relative name of a patch, and a file read by its name was looked for where the last `cd` of a
// sub-agent went, in the terminal it shares. The plugin's hook names them in full (gtmworks-plugin/patch_paths.py). The hook
// runs here with stand-ins for Hermes's resolver and its two header patterns; scripts/check-engine-commands.py asks the
// pinned Engine's own.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, posixpath, re, sys, types

plugin = pathlib.Path(sys.argv[1])
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module
profile = 'ag-' + 'a' * 32
stub('hermes_cli', profiles=stub('hermes_cli.profiles')); stub('hermes_cli.config', read_user_config_raw=lambda path: {}, load_config_readonly=lambda: {})
stub('hermes_constants', get_hermes_home=lambda: pathlib.Path('/nowhere') / profile)
places = {'chat': 'ssh', 'here': 'local'}
stub('tools'); stub('tools.builtin'); stub('tools.builtin.files', tool=stub('tools.builtin.files.tool',
        _V4A_SINGLE_HEADER_RE=re.compile(r'^(\*\*\*\s*(Update|Add|Delete)\s+File:\s*)(.+)$', re.MULTILINE),
        _V4A_MOVE_HEADER_RE=re.compile(r'^(\*\*\*\s*Move\s+File:\s*)(.+?)\s*->\s*(.+)$', re.MULTILINE)))
stub('terminal_backends', workspace_paths=stub('terminal_backends.workspace_paths', _terminal_env_type_for_task=places.get,
        _resolve_path_for_task=lambda path, chat: pathlib.PurePosixPath(posixpath.join('/work/agent', path))))
stub('utils'); stub('utils.path_safety', has_traversal_component=lambda path: '..' in path.split('/'))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec); sys.modules['gtmworks'] = module; spec.loader.exec_module(module)
print(json.dumps([module._pre_tool_call(tool_name=tool, args=args, session_id='s', task_id=chat) for tool, args, chat in json.load(sys.stdin)]))
`;
const asked=calls=>{
  const ran=spawnSync('python3',['-c',script,plugin],{encoding:'utf8',input:JSON.stringify(calls)});
  assert.equal(ran.status,0,ran.stderr);
  return JSON.parse(ran.stdout);
};
const patch=text=>({mode:'patch',patch:`*** Begin Patch\n${text}\n*** End Patch`});

test('every file a patch names is named where the chat works, and nothing else in the patch changes',()=>{
  const [answer]=asked([['patch',patch('*** Update File: تقارير يناير/تقرير.md\n@@\n-*** old\n+*** Update File: a line of the text\n*** Add File: new.md\n+made\n*** Delete File: /work/agent/gone.md\n*** Move File: a.md -> b/c.md'),'chat']]);
  assert.deepEqual(answer,{action:'modify',args:{patch:patch('*** Update File: /work/agent/تقارير يناير/تقرير.md\n@@\n-*** old\n+*** Update File: a line of the text\n*** Add File: /work/agent/new.md\n+made\n*** Delete File: /work/agent/gone.md\n*** Move File: /work/agent/a.md -> /work/agent/b/c.md').patch}});
});

test('a patch Hermes takes as it is goes on as it was written',()=>{
  assert.deepEqual(asked([
    ['patch',patch('*** Update File: /work/agent/a.md\n@@\n-a\n+b'),'chat'],
    ['patch',patch('*** Update File: ../other/a.md\n@@\n-a\n+b'),'chat'],
    ['patch',patch('*** Update File: a.md\n@@\n-a\n+b'),'here'],
    ['patch',{path:'a.md',old_string:'*** Add File: x',new_string:'b'},'chat'],
    ['patch',{mode:'patch'},'chat'],
  ]),[null,null,null,null,null]);
});

test('a file read by its name is named where the chat works, and a name that says where it is goes on as written',()=>{
  assert.deepEqual(asked([
    ['read_file',{path:'تقارير يناير/تقرير.md',offset:2},'chat'],
    ['read_file',{path:'/work/agent/a.md'},'chat'],
    ['read_file',{path:'~/a.md'},'chat'],
    ['read_file',{path:'a.md'},'here'],
    ['read_file',{},'chat'],
  ]),[{action:'modify',args:{path:'/work/agent/تقارير يناير/تقرير.md'}},null,null,null,null]);
});
