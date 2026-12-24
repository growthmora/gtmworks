import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

// sshd keeps a session open for as long as anything holds its output, so a script that left a server behind was waited for
// until its time ran out and told as "timed out", and each start of a command in the background took ten seconds. The
// sandbox's login shell passes a command's output on itself and lets go a moment after the command has ended
// (sandbox/work-shell). Here the reader of its pipe stands for sshd, which reads until every holder has let go.
const shell = fileURLToPath(new URL('../sandbox/work-shell', import.meta.url));
/** One command as sshd runs it, on pipes (which Node gives no child), read to the end of its output: that waits for
 * whoever holds it. @param {string} command @param {{input?:string,late?:number}} [options] */
function session(command, { input = '', late = 0 } = {}) {
  const began = Date.now();
  const ran = spawnSync('python3', ['-c', `import json, subprocess, sys, time
one = subprocess.Popen(['perl', sys.argv[1], '-c', sys.argv[2]], stdin=-1, stdout=-1, stderr=-1)
time.sleep(${late}); out, err = one.communicate(sys.stdin.buffer.read())
print(json.dumps([out.decode(), err.decode(), one.returncode]))`, shell, command], { input, encoding: 'utf8', timeout: 30_000 });
  assert.equal(ran.stderr, '');
  const [out, err, status] = JSON.parse(ran.stdout);
  return { out, err, status, took: Date.now() - began };
}
const gone = pid => spawnSync('kill', ['-0', pid]).status !== 0;

test('a command is over when it ends, whatever it left running, which goes on', async t => {
  const { out, status, took } = session("(while sleep 0.1; do echo tick; done & echo $!; ) ; echo ready; exit 3");
  const pid = /** @type {string} */ (out.split('\n')[0]); t.after(() => spawnSync('kill', [pid]));
  assert.match(out, /^\d+\n(tick\n)*ready\n/);
  assert.equal(status, 3);
  assert.ok(took < 5000, `${took} ms`);
  // It writes on, to a pipe that somebody still reads.
  await new Promise(resolve => setTimeout(resolve, 500));
  assert.ok(!gone(pid));
});

test('every byte a command wrote arrives, on each of its outputs, however late it is read', t => {
  const numbers = Array.from({ length: 9000 }, (_, at) => `${at + 1}\n`).join('');
  const { out, err, status } = session('sleep 60 & echo $! >&2; seq 1 9000; exit 5', { late: 3 });
  t.after(() => spawnSync('kill', [err.trim()]));
  assert.equal(out, numbers);
  assert.match(err, /^\d+\n$/);
  assert.equal(status, 5);
  assert.equal(session('cat; echo نعم >&2', { input: 'ما كُتب' }).out, 'ما كُتب');
});
