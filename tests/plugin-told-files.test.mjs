import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Hermes tells an Agent to run a Skill's script, or to read the rest of a long answer, at a path on the Engine's own disk,
// which the work sandbox its tools run in does not hold: no Skill with a script could be used. The plugin copies the one
// a tool call names into the sandbox before the call runs (gtmworks-plugin/told_files.py). Its Python runs here on a real
// profile home, with `sh -c` and a home of its own standing in for the sandbox.
const plugin=join(dirname(fileURLToPath(import.meta.url)),'..','lib/engine/gtmworks-plugin');
const script=String.raw`
import importlib.util, json, os, pathlib, stat, sys, types

plugin, engine, sandbox = (pathlib.Path(one) for one in sys.argv[1:4])
sandbox.mkdir()
profile, other, space = 'ag-' + 'a' * 32, 'ag-' + 'b' * 32, 'cs-' + 'c' * 32
home = engine / 'profiles' / profile

def write(path, text, mode=0o644):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding='utf-8')
    path.chmod(mode)
    return path

skill = home / 'skills' / 'data' / 'sheet-cleaner'
write(skill / 'SKILL.md', 'Run scripts/clean.py')
run = write(skill / 'scripts' / 'clean.py', '#!/usr/bin/env python3\nprint("cleaned")\n', 0o755)
write(skill / 'assets' / 'Łódź report form.txt', 'template')
write(skill / 'scripts' / '__pycache__' / 'clean.pyc', 'x')
shared = engine / 'profiles' / space / 'skills'
write(shared / 'brand' / 'SKILL.md', 'x'); write(shared / 'brand' / 'logo.svg', '<svg/>')
write(engine / 'profiles' / other / 'skills' / 'theirs' / 'SKILL.md', 'x')
memory = write(home / 'memories' / 'MEMORY.md', 'private'); write(home / '.env', 'KEY=1'); write(home / 'config.yaml', 'x')
(skill / 'link').symlink_to(home / 'memories'); (skill / 'key').symlink_to(home / '.env')
(home / 'cache' / 'web').mkdir(parents=True); (home / 'cache' / 'web' / 'linked.md').symlink_to(memory)
page = write(home / 'cache' / 'web' / 'example.com-12ab.md', 'the whole page')
log = write(home / 'cache' / 'terminal-output' / 'out-1-2-3.log', '1\n2\n')
screen = write(home / 'cache' / 'computer_use' / 'elements_0f1e.json', '{"total_elements": 126}')

report = write(home / 'cron' / 'output' / '886246c3f0f9' / '2026-12-30_19-20-08.md', 'the whole report')
theirs = write(engine / 'profiles' / other / 'cron' / 'output' / '886246c3f0f9' / '2026-12-30_19-20-08.md', 'theirs')
write(home / 'cron' / 'jobs.json', '{}')

def stub(name, **values):
    module = types.ModuleType(name)
    for key, value in values.items():
        setattr(module, key, value)
    sys.modules[name] = module
    return module

stub('hermes_cli', profiles=stub('hermes_cli.profiles'))
stub('hermes_cli.config', read_user_config_raw=lambda path: {}, load_config_readonly=lambda: {})
stub('hermes_constants', get_hermes_home=lambda: home)
stub('utils')
stub('agent'); stub('agent.skill_utils', get_external_skills_dirs=lambda: [shared])
spec = importlib.util.spec_from_file_location('gtmworks', plugin / '__init__.py', submodule_search_locations=[str(plugin)])
module = importlib.util.module_from_spec(spec)
sys.modules['gtmworks'] = module
spec.loader.exec_module(module)
sent = []
async def dial(target, timeout=None):
    sent.append(target)
    return ['env', 'HOME=' + str(sandbox), 'sh', '-c']
module.library._dial = dial
real = module.library._run
async def ran(command, script, chunks=None, **options):
    if chunks is not None:
        sent.append('tar')
    return await real(command, script, chunks, **options)
module.library._run = ran

def call(tool, args):
    sent.clear()
    answer = module._pre_tool_call(tool_name=tool, args=args, session_id='s')
    return {'answer': answer, 'sent': list(sent)}

def there():
    return sorted(str(path.relative_to(sandbox / '.hermes')) for path in sandbox.rglob('*') if path.is_file() and '.copied' not in path.parts)

said = {}
said['ordinary'] = call('terminal', {'command': 'ls -la'})
said['forbidden'] = [call('terminal', {'command': f'cat {one}'})['sent'] for one in (
    memory, home / '.env', home / 'config.yaml', home / 'skills', home / 'skills' / 'data' / '..' / '..' / '.env', home / 'cache' / 'web' / 'linked.md',
    engine / 'profiles' / other / 'skills' / 'theirs' / 'SKILL.md', theirs, home / 'cron' / 'jobs.json')]
said['nothing'] = there()
said['script'] = call('terminal', {'command': f'cd /work && python3 "{run}" in.csv > out.csv'})
said['skill'] = there()
copy = sandbox / '.hermes' / 'profiles' / run.relative_to(home.parent)
said['runs'] = bool(copy.stat().st_mode & stat.S_IXUSR) and copy.read_text() == run.read_text()
said['again'] = call('execute_code', {'code': f'import subprocess\nsubprocess.run([{str(run)!r}])'})
(copy.parent.parent / 'made by the agent.xlsx').write_text('work')
write(run, 'changed', 0o755); (skill / 'assets' / 'Łódź report form.txt').unlink()
said['changed'] = call('terminal', {'command': str(run)})
said['now'] = [copy.read_text(), there()]
said['shared'] = [call('some_app_tool', {'files': [{'path': f'{shared}/brand/logo.svg'}]})['sent'], (sandbox / '.hermes/profiles' / space / 'skills/brand/logo.svg').exists()]
brought = home / 'plugins' / 'probe-pack'
write(brought / 'plugin.json', '{}'); write(brought / 'server.py', 'x')
write(brought / 'skills' / 'how' / 'SKILL.md', 'x'); write(brought / 'skills' / 'how' / 'scripts' / 'stamp.py', 'x')
said['plugin'] = [call('terminal', {'command': f'cat {brought}/plugin.json {brought}/server.py'})['sent'], call('terminal', {'command': f'python3 {brought}/skills/how/scripts/stamp.py'})['sent'], [one for one in there() if 'probe-pack' in one]]
alone = home / 'plugins' / 'probe-alone'
write(alone / 'SKILL.md', 'x'); write(alone / 'scripts' / 'run.py', 'x'); write(alone / 'settings.yaml', 'key: 1'); write(alone / '__init__.py', 'x'); write(alone / 'lib' / 'code.py', 'x')
said['alone'] = [call('terminal', {'command': f'python3 {alone}/scripts/run.py; cat {alone}/settings.yaml'})['sent'], [one for one in there() if 'probe-alone' in one]]
shutil_ = __import__('shutil'); shutil_.rmtree(alone); shutil_.rmtree(brought / 'skills' / 'how')
said['plugin gone'] = [call('terminal', {'command': f'python3 {alone}/scripts/run.py; python3 {brought}/skills/how/scripts/stamp.py'})['sent'], [one for one in there() if '/plugins/' in one], call('terminal', {'command': f'cat {brought}/plugin.json'})['sent']]
said['page'] = [call('read_file', {'path': '~/.hermes/cache/web/example.com-12ab.md'})['sent'], (sandbox / '.hermes/cache/web/example.com-12ab.md').read_text()]
said['log'] = [call('search_files', {'pattern': '2', 'path': str(log)})['sent'], (sandbox / '.hermes/profiles' / profile / 'cache/terminal-output/out-1-2-3.log').read_text()]
said['screen'] = [call('read_file', {'path': str(screen)})['sent'], (sandbox / '.hermes/profiles' / profile / 'cache/computer_use/elements_0f1e.json').read_text()]
live = write(home / 'cache' / 'delegation' / 'live' / 'deleg_12ab' / 'task-0.log', 'as it works')
said['live'] = [call('terminal', {'command': f'tail -f {live}'})['sent'], (sandbox / '.hermes/profiles' / profile / 'cache/delegation/live/deleg_12ab/task-0.log').read_text()]
said['report'] = [call('read_file', {'path': str(report)})['sent'], (sandbox / '.hermes/profiles' / profile / 'cron/output/886246c3f0f9' / report.name).read_text()]
os.utime(sandbox / '.hermes/.copied/cache/web/example.com-12ab.md', (0, 0))
os.utime(sandbox / '.hermes/.copied/profiles' / profile / 'cron/output/886246c3f0f9' / report.name, (0, 0))
write(log, '1\n2\n3\n')
call('read_file', {'path': str(log)})
said['a week later'] = [one for one in there() if 'cache/' in one or 'cron/' in one]
(copy.parent / '__pycache__').mkdir(); (copy.parent / '__pycache__' / 'clean.pyc').write_text('x')
import shutil; shutil.copytree(skill, engine.parent / 'kept'); shutil.rmtree(skill)
said['climbs'] = call('terminal', {'command': f'ls {home}/skills/data/../gone'})['sent']
said['gone'] = [call('terminal', {'command': f'python3 {run}'})['sent'], [one for one in there() if 'sheet-cleaner' in one], (copy.parent).exists()]
shutil.copytree(engine.parent / 'kept', skill, symlinks=True)
call('terminal', {'command': str(run)})
async def down(target, timeout=None):
    raise module.library.Unavailable('the sandbox is stopped')
module.library._dial = down
write(run, 'later', 0o755)
said['down'] = call('terminal', {'command': str(run)})
print(json.dumps(said, ensure_ascii=False))
`;

test('a Skill\'s folder and the rest of a long answer are where Hermes said when the Agent opens them, and nothing else of the Engine is', t => {
 const folder=mkdtempSync(join(tmpdir(),'told-files-')); t.after(()=>rmSync(folder,{recursive:true,force:true}));
 const ran=spawnSync('python3',['-c',script,plugin,join(folder,'engine'),join(folder,'sandbox')],{encoding:'utf8',maxBuffer:1e7});
 assert.equal(ran.status,0,ran.stderr);
 const said=JSON.parse(ran.stdout); const a=`ag-${'a'.repeat(32)}`; const own=`profiles/${a}/skills/data/sheet-cleaner`;
 assert.deepEqual(said.ordinary,{answer:null,sent:[]},'a call that names none of it costs nothing');
 assert.deepEqual(said.forbidden,Array(9).fill([]),'no memory, sign-in, setting, link, Routine list or other Agent\'s Skill or run is ever sent');
 assert.deepEqual(said.nothing,[]);
 assert.deepEqual(said.script,{answer:null,sent:[a,'tar']});
 assert.deepEqual(said.skill,[`${own}/SKILL.md`,`${own}/assets/Łódź report form.txt`,`${own}/scripts/clean.py`],'the whole Skill, without its links and leftovers');
 assert.ok(said.runs,'the script is the Skill\'s own and can be run');
 assert.deepEqual(said.again,{answer:null,sent:[a]},'the same Skill is not sent twice');
 assert.deepEqual(said.changed.sent,[a,'tar']);
 assert.deepEqual(said.now,['changed',[`${own}/SKILL.md`,`${own}/made by the agent.xlsx`,`${own}/scripts/clean.py`]],'a Skill changed on the Engine takes the place of the last copy, and of nothing the Agent made beside it');
 assert.deepEqual(said.shared,[[a,'tar'],true],'the Company\'s shared Skills too, whichever tool names them');
 assert.deepEqual(said.plugin,[[],[a,'tar'],[`profiles/${a}/plugins/probe-pack/skills/how/SKILL.md`,`profiles/${a}/plugins/probe-pack/skills/how/scripts/stamp.py`]],'a Skill a plugin brought, and nothing else of the plugin');
 assert.deepEqual(said.alone,[[a,'tar'],[`profiles/${a}/plugins/probe-alone/SKILL.md`,`profiles/${a}/plugins/probe-alone/scripts/run.py`]],'of a plugin that is itself a Skill, only what a Skill holds');
 assert.deepEqual(said['plugin gone'],[[a],[],[]],'a plugin\'s Skill that is gone takes its copy with it, and a plugin\'s other file is no Skill that is gone');
 assert.deepEqual(said.page,[[a,'tar'],'the whole page']);
 assert.deepEqual(said.log,[[a,'tar'],'1\n2\n']);
 assert.deepEqual(said.screen,[[a,'tar'],'{"total_elements": 126}'],'and the whole list of what is on the Screen');
 assert.deepEqual(said.live,[[a,'tar'],'as it works'],'and what a sub-agent is doing, while it does it');
 assert.deepEqual(said.report,[[a,'tar'],'the whole report'],'and the whole output of a Routine the Agent ran by hand');
 assert.deepEqual(said['a week later'],[`profiles/${a}/cache/computer_use/elements_0f1e.json`,`profiles/${a}/cache/delegation/live/deleg_12ab/task-0.log`,`profiles/${a}/cache/terminal-output/out-1-2-3.log`],'a saved answer nobody asked for in a week makes room');
 assert.deepEqual(said.climbs,[]);
 assert.deepEqual(said.gone,[[a],[`${own}/made by the agent.xlsx`],false],'a deleted Skill\'s copy goes when a call names it, and what the Agent made beside it stays');
 assert.equal(said.down.answer,null,'a sandbox that does not answer leaves the call to say so itself');
});
