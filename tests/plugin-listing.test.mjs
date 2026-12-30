import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// read_file says it lists a folder, and Hermes does so only on the Engine's own disk: over ssh an Agent was told "not a
// regular file". The plugin lists the folder in the sandbox (gtmworks-plugin/listing.py). Its Python runs here with
// `sh -c` standing in for the sandbox, so the command it sends is the one that runs.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import json, os, pathlib, subprocess, sys, types

plugin, folder = sys.argv[1], pathlib.Path(sys.argv[2])
sys.path.insert(0, plugin)
import listing

(folder / 'sub').mkdir(); (folder / 'b.txt').write_text('abc'); (folder / '.hidden').write_text('')
(folder / 'a name\nwith a break').write_text(''); (folder / 'ln').symlink_to('b.txt'); (folder / 'to-sub').symlink_to('sub')
(folder / 'gone').symlink_to('nowhere')

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module

ran, cell, budget = [], [False], [10000]
class Env:
    def execute(self, command, timeout=None):
        ran.append(command)
        done = subprocess.run(['sh', '-c', command], capture_output=True, text=True)
        return {'output': done.stdout, 'returncode': done.returncode}
for name in ('terminal_backends', 'tools', 'tools.builtin', 'tools.builtin.files'):
    stub(name)
stub('terminal_backends.workspace_paths', _resolve_path_for_task=lambda path, task: folder / path)
stub('terminal_backends.lifecycle', get_active_env=lambda task: Env())
stub('tools.builtin.files.models', DIR_LISTING_MAX_ENTRIES=500, _dir_row=lambda item: f"{item['size']} {item['name']!r}")
stub('tools.builtin.files.tool', _get_max_read_chars=lambda: budget[0])
stub('tools.builtin.files.tracking', is_programmatic_read=lambda: cell[0])

refused = json.dumps({'error': "Cannot read 'x': not a regular file (directory, dangling symlink, FIFO, socket, or device)."})
def read(path, result=refused):
    said = listing.listed({'path': path}, result, 't')
    return said and json.loads(said)

said = {'dir': read('.'), 'link': read('to-sub'), 'dangling': read('gone'), 'file': read('b.txt')}
before = len(ran)
said['other'] = [read('.', json.dumps({'content': '1|a'})), read('.', json.dumps({'error': 'Access denied: a sign-in'})), len(ran) - before]
budget[0] = 150
said['short'] = read('.')
cell[0] = True
said['cell'] = read('.')
print(json.dumps(said))
`;

test('a folder read_file was refused is listed as the Agent\'s own ls would, and no other answer is touched', t => {
 const folder=mkdtempSync(join(tmpdir(),'listing-')); t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const ran=spawnSync('python3',['-c',script,plugin,folder],{encoding:'utf8'});
 assert.equal(ran.status,0,ran.stderr);
 const said=JSON.parse(ran.stdout);
 assert.equal(said.dir.is_directory,true);
 assert.equal(said.dir.total_entries,7);
 assert.match(said.dir.content,/: 7 entries \(1 dirs, 6 other\)\. size  mtime  name\n4096 'sub'\n0 '\.hidden'\n0 'a name\\nwith a break'\n3 'b\.txt'\n/,'folders first, then by name, hidden ones too');
 assert.equal(said.link.total_entries,0,'a link to a folder lists the folder');
 assert.deepEqual([said.dangling,said.file],[null,null],'what is no folder stays as Hermes answered it');
 assert.deepEqual(said.other,[null,null,0],'a read that worked, and a protected path Hermes refused, run nothing');
 assert.ok(said.short.truncated && said.short.content.length<=150 && !said.short.entries,'the read budget cuts the table in whole rows');
 assert.equal(said.cell.entries.length,7,'a cell of execute_code gets every entry');
 assert.deepEqual(said.cell.entries.find(one=>one.name==='ln').target,'b.txt');
});
