import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// An Agent's Python code (Hermes's execute_code) runs over ssh in a folder of Hermes's under /tmp, while its Agent is told
// that it runs in its own: a file it named report.xlsx was made where nobody looks, and deleted. And it ran on after Stop.
// The sandbox's login shell (work-shell) keeps where the chat works and that Hermes still asks, and agent_code.py, which
// sitecustomize imports before the code's process reads its program, acts on both. The same code through the pinned
// Engine's own kernel is asked by scripts/check-engine-commands.py, run by the install job.
const sandbox = fileURLToPath(new URL('../sandbox', import.meta.url));
const id = () => randomBytes(6).toString('hex');
/** Hermes's folder for one chat's code, as it makes it, gone when the test ends. @param {import('node:test').TestContext} t */
function codeFolder(t) {
  const folder = `/tmp/hermes_rkernel_${id()}`;
  mkdirSync(join(folder, 'cells'), { recursive: true, mode: 0o700 });
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}
/** A command of a chat's terminal, as the Engine's ssh gives it to the login shell. */
const command = text => {
  const ran = spawnSync('perl', [join(sandbox, 'work-shell'), '-c', text], { encoding: 'utf8', input: '' });
  assert.equal(ran.stderr, '');
  return ran;
};
/** Hermes's own start of the code's process: by its name, in its folder. */
const start = folder => spawn('python3', ['kernel_runner.py'], { cwd: folder, env: { ...process.env, PYTHONPATH: sandbox, HERMES_KERNEL_DIR: folder }, detached: true, stdio: ['ignore', 'pipe', 'inherit'] });

test('the code starts in the folder its chat works in, and leaves the program that runs it where Hermes put it', async t => {
  const folder = codeFolder(t);
  const own = realpathSync(mkdtempSync(join(tmpdir(), 'تقارير المبيعات-'))); t.after(() => rmSync(own, { recursive: true, force: true }));
  writeFileSync(join(folder, 'folder'), own);
  writeFileSync(join(folder, 'kernel_runner.py'), 'import os\nopen("report.xlsx", "w").write("whole")\nprint(os.getcwd(), os.environ["HERMES_KERNEL_DIR"], flush=True)\n');
  const child = start(folder); let said = '';
  child.stdout.on('data', chunk => { said += chunk; });
  assert.equal(await new Promise(resolve => child.on('exit', resolve)), 0);
  assert.equal(said, `${own} ${folder}\n`);
  assert.equal(readFileSync(join(own, 'report.xlsx'), 'utf8'), 'whole');
  // Hermes reads the last answer from its folder after the code has ended.
  assert.ok(existsSync(folder));
});

test('code nobody waits for any more ends with what it started, and code that is waited for does not', async t => {
  const ends = async waited => {
    const folder = codeFolder(t);
    writeFileSync(join(folder, 'kernel_runner.py'), 'import subprocess\nsubprocess.run(["sleep", "300"])\n');
    writeFileSync(join(folder, 'waited'), '');
    if (!waited) utimesSync(join(folder, 'waited'), new Date(0), new Date(0));
    const child = start(folder);
    t.after(() => { try { process.kill(-(/** @type {number} */ (child.pid)), 'SIGKILL'); } catch { /* It has ended. */ } });
    // One look every five seconds.
    const signal = await Promise.race([new Promise(resolve => child.on('exit', (code, sign) => resolve(sign ?? code))), new Promise(resolve => { setTimeout(resolve, 9000, 'runs'); })]);
    return [signal, spawnSync('pgrep', ['-r', 'S,R,D', '-g', String(child.pid), '-x', 'sleep']).status === 0];
  };
  assert.deepEqual(await Promise.all([ends(false), ends(true)]), [['SIGTERM', false], ['runs', true]]);
});

test('the login shell tells the code where its chat works, and marks that Hermes waits only while it does', t => {
  const folder = codeFolder(t); const terminal = id();
  const kept = [`/tmp/hermes-snap-${terminal}.sh`, `/tmp/hermes-folder-${terminal}`]; t.after(() => kept.forEach(file => rmSync(file, { force: true })));
  const from = `source ${kept[0]} >/dev/null 2>&1 || true\n`;
  // A command of the Agent's, which begins in its folder, then Hermes's own first look for a Python, from the root.
  command(`${from}builtin cd -- /work/ag-none/sub 2> /dev/null || true\nexit 0`);
  assert.equal(readFileSync(kept[1], 'utf8'), '/work/ag-none/sub');
  // Where that command ended, as Hermes keeps the terminal's environment, is where the chat works now.
  writeFileSync(kept[0], 'declare -x LANG="C.UTF-8"\ndeclare -x PWD="/work/ag-none/مشروع جديد"\n');
  command(`${from}builtin cd -- / || exit 126\nmkdir -p ${folder}/cells`);
  assert.equal(readFileSync(join(folder, 'folder'), 'utf8'), '/work/ag-none/مشروع جديد');
  assert.ok(!existsSync(join(folder, 'waited')));
  const ask = `${from}builtin cd -- / || exit 126\neval 'cat ${folder}/cells/cell_res_000001.json 2>/dev/null'\nexit 7`;
  assert.equal(command(ask).status, 7);
  utimesSync(join(folder, 'waited'), new Date(0), new Date(0));
  command(ask);
  assert.ok(Date.now() - statSync(join(folder, 'waited')).mtimeMs < 60000, 'each ask is a new one');
  command(`${from}builtin cd -- / || exit 126\neval 'rm -f ${folder}/cells/cell_res_000001.json'`);
  assert.ok(!existsSync(join(folder, 'waited')), 'the answer is there: nobody waits, and nothing runs');
  // Hermes takes what a command says of its folder as it ends for where the chat works. Its own, from the root, say so too;
  // an Agent's own command says where it is.
  const ends = `printf '__HERMES_CWD_${terminal}__%s__HERMES_CWD_${terminal}__' "$(pwd -P)"`;
  const said = text => command(`${from}builtin cd -- / || exit 126\neval '${text}'\n${ends}`).stdout.split('__').at(2 - 5);
  assert.equal(said(`rm -f ${folder}/cells/cell_res_000002.json`), '/work/ag-none/مشروع جديد');
  assert.equal(said('command -v python3 >/dev/null 2>&1 && echo OK'), '/work/ag-none/مشروع جديد');
  assert.equal(said('cd /usr; true'), '/usr');
});

// Hermes's first command of a terminal writes the environment it keeps, and only then goes to the chat's folder. Code that
// ran before any other command, the first thing a chat, a Routine or a Task did, started in the sandbox user's home.
test('code that runs before any command of the Agent\'s starts where the terminal\'s first command goes', t => {
  const folder = codeFolder(t); const terminal = id();
  const kept = [`/tmp/hermes-snap-${terminal}.sh`, `/tmp/hermes-folder-${terminal}`]; t.after(() => kept.forEach(file => rmSync(file, { force: true })));
  const own = realpathSync(mkdtempSync(join(tmpdir(), 'ag-'))); t.after(() => rmSync(own, { recursive: true, force: true }));
  command(`export -p > ${kept[0]}\nbuiltin cd -- ${own} 2>/dev/null || true`);
  command(`source ${kept[0]} >/dev/null 2>&1 || true\nbuiltin cd -- / || exit 126\nmkdir -p ${folder}/cells`);
  assert.equal(readFileSync(join(folder, 'folder'), 'utf8'), own);
});

test('a sub-agent\'s code starts where its own terminal is, and leaves its parent\'s alone', t => {
  const terminal = id(); const child = `${terminal}-${id()}`;
  const kept = [terminal, child].flatMap(shell => [`/tmp/hermes-snap-${shell}.sh`, `/tmp/hermes-folder-${shell}`]); t.after(() => kept.forEach(file => rmSync(file, { force: true })));
  const [parentKept, parentPlace, childKept] = kept;
  // As environment_session_env.py _wrap_command_script reads them for a sub-agent: its own, else its parent's.
  const childs = `for __hermes_s in ${childKept} ${parentKept}; do if [ -f "$__hermes_s" ]; then source "$__hermes_s" >/dev/null 2>&1 || true; break; fi; done\n`;
  const starts = from => { const folder = codeFolder(t); command(`${from}builtin cd -- / || exit 126\nmkdir -p ${folder}/cells`); return readFileSync(join(folder, 'folder'), 'utf8'); };
  const parents = `source ${parentKept} >/dev/null 2>&1 || true\n`;
  command(`${parents}builtin cd -- /work/ag-none 2> /dev/null || true\nexit 0`);
  // The parent's last command was one of Hermes's own, from the root.
  writeFileSync(parentKept, 'declare -x PWD="/"\n');
  assert.equal(starts(childs), '/work/ag-none');
  writeFileSync(childKept, 'declare -x PWD="/work/ag-none/child"\n');
  assert.equal(starts(childs), '/work/ag-none/child');
  assert.equal(starts(parents), '/work/ag-none');
  assert.equal(readFileSync(parentPlace, 'utf8'), '/work/ag-none');
});
