import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Hermes says that write_file refuses, the file untouched, when the chat has not seen the file as it is now. It looks on its
// own machine, where a file of the work sandbox never is, so in an install one chat's report took the place of another's.
// The plugin keeps the same rule for the file where it lies (gtmworks-plugin/file_versions.py). Its hooks run here round
// stand-ins for Hermes's file tools, on real files; scripts/check-engine-commands.py asks the pinned Engine's own.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, pathlib, subprocess, sys, types

plugin, work = pathlib.Path(sys.argv[1]), pathlib.Path(sys.argv[2])
def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

class Terminal:
    down = False
    def execute(self, command, timeout=None):
        if self.down:
            return {'output': 'ssh: connect to host sandbox port 2222: Connection refused', 'returncode': 255}
        ran = subprocess.run(['bash', '-c', command], capture_output=True, text=True)
        return {'output': ran.stdout, 'returncode': ran.returncode}
terminal = Terminal()
profile = 'ag-' + 'a' * 32
stub('hermes_cli', profiles=stub('hermes_cli.profiles')); stub('hermes_cli.config', read_user_config_raw=lambda path: {}, load_config_readonly=lambda: {})
stub('hermes_constants', get_hermes_home=lambda: work / profile); stub('utils')
stub('terminal_backends', workspace_paths=stub('terminal_backends.workspace_paths', _resolve_path_for_task=lambda path, chat: work / path),
     lifecycle=stub('terminal_backends.lifecycle', ensure_task_env=lambda chat: terminal))
stub('tools', builtin=stub('tools.builtin', files=stub('tools.builtin.files', guards=stub('tools.builtin.files.guards',
     _stale_write_refusal=lambda path, why, at: {'error': f'Refusing to overwrite {path}: {why}'}))))
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec); sys.modules['gtmworks'] = module; spec.loader.exec_module(module)

def call(chat, tool, path, words=None, offset=1, limit=2000):
    """One tool call as Hermes makes it: the hook before it, the tool, the hook after it."""
    args = {'path': path, 'content': words} if tool == 'write_file' else {'path': path, 'offset': offset, 'limit': limit}
    if tool == 'patch':
        args = {'path': path, 'old_string': words[0], 'new_string': words[1]}
    stopped = module._pre_tool_call(tool_name=tool, args=args, session_id='s', task_id=chat)
    if stopped:
        assert stopped['action'] == 'block'
        return stopped['message']
    at = work / path
    if tool == 'read_file':
        lines = at.read_text().split('\n')
        shown = lines[offset - 1:offset - 1 + limit]
        result = {'content': '\n'.join(f'{number}|{line}' for number, line in enumerate(shown, offset)).replace('sk-key', '«redacted:sk-…»'),
                  'total_lines': len(lines), 'truncated': offset - 1 + limit < len(lines)}
    else:
        at.write_text(words if tool == 'write_file' else at.read_text().replace(*words))
        result = {'files_modified': [str(at)]}
    module._post_tool_call(tool_name=tool, args=args, result=json.dumps(result), session_id='s', task_id=chat)
    return 'done'

said = {name: eval(code) for name, code in json.load(sys.stdin)}
print(json.dumps(said, ensure_ascii=False))
`;
/** @param {import('node:test').TestContext} t @param {[string,string][]} steps */
function walked(t,steps) {
 const work=mkdtempSync(join(tmpdir(),'file-versions-')); t.after(()=>rmSync(work,{recursive:true,force:true})); mkdirSync(join(work,'résumés'));
 const ran=spawnSync('python3',['-c',script,plugin,work],{encoding:'utf8',input:JSON.stringify(steps)});
 assert.equal(ran.status,0,ran.stderr);
 return JSON.parse(ran.stdout);
}
const unseen='exists and this chat has not seen its full current content'; const changed='was modified since you last read it';

test('one chat never takes the place of what another wrote, and goes on once it has read it', t => {
 const said=walked(t,[
  ['first',`[call('one', 'write_file', 'résumés/report.md', 'by one'), call('one', 'write_file', 'résumés/report.md', 'by one, again'), call('one', 'patch', 'résumés/report.md', ['again', 'better']), call('one', 'write_file', 'résumés/report.md', 'by one, whole')]`],
  ['second',`call('two', 'write_file', 'résumés/report.md', 'by two')`],
  ['kept',`(work / 'résumés/report.md').read_text()`],
  ['read',`[call('two', 'read_file', 'résumés/report.md'), call('two', 'write_file', 'résumés/report.md', 'both')]`],
  ['back',`call('one', 'write_file', 'résumés/report.md', 'by one, a last time')`],
  ['person',`[(work / 'sheet.csv').write_text('a,b'), call('one', 'read_file', 'sheet.csv'), (work / 'sheet.csv').write_text('a,c'), call('one', 'write_file', 'sheet.csv', 'x')][-1]`],
  ['patched',`[call('one', 'read_file', 'sheet.csv'), (work / 'sheet.csv').write_text('a,d'), call('one', 'patch', 'sheet.csv', ['d', 'e']), call('one', 'write_file', 'sheet.csv', 'x')][-2:]`]]);
 assert.deepEqual(said.first,['done','done','done','done'],'a chat goes on writing its own file');
 assert.ok(said.second.includes(unseen),said.second); assert.equal(said.kept,'by one, whole');
 assert.deepEqual(said.read,['done','done']);
 assert.ok(said.back.includes(changed),said.back); assert.ok(said.person.includes(changed),'a person\'s change counts as any other');
 assert.equal(said.patched[0],'done'); assert.ok(said.patched[1].includes(unseen),'a patch of a file changed meanwhile does not show the whole of it');
});

test('a file is seen once every line of it was read, and a hidden key is not seen', t => {
 const said=walked(t,[
  ['made',`[(work / 'long.txt').write_text('\\n'.join(map(str, range(1, 6)))), (work / 'keys').write_text('k=sk-key'), (work / 'empty').write_text('')]`],
  ['part',`[call('one', 'read_file', 'long.txt', limit=2), call('one', 'write_file', 'long.txt', 'x')][-1]`],
  ['gap',`[call('one', 'read_file', 'long.txt', offset=5), call('one', 'write_file', 'long.txt', 'x')][-1]`],
  ['whole',`[call('one', 'read_file', 'long.txt', offset=3, limit=2), call('one', 'read_file', 'long.txt', offset=5), call('one', 'read_file', 'long.txt', limit=1), call('one', 'write_file', 'long.txt', 'x')][-1]`],
  ['hidden',`[call('one', 'read_file', 'keys'), call('one', 'write_file', 'keys', 'k=«redacted:sk-…»')][-1]`],
  ['others',`[call('one', 'write_file', 'empty', 'x'), call('one', 'write_file', 'new.txt', 'x'), module._pre_tool_call(tool_name='terminal', args={'command': 'ls'}, task_id='one')]`],
  ['down',`[(work / 'far.txt').write_text('x'), setattr(terminal, 'down', True), call('one', 'write_file', 'far.txt', 'y')][-1]`]]);
 assert.ok(said.part.includes(unseen)); assert.ok(said.gap.includes(unseen),'the last lines alone are not the whole');
 assert.equal(said.whole,'done','page after page, and a line read again takes nothing away');
 assert.ok(said.hidden.includes(unseen),'writing it back would lose the key');
 assert.deepEqual(said.others,['done','done',null]);
 assert.equal(said.down,'done','a sandbox that does not answer is the tool\'s to tell of');
});
