import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// sshd keeps a session open for as long as anything holds its output, so a script that left a server behind was waited for
// until its time ran out and told as "timed out", and each start of a command in the background took ten seconds. The
// sandbox's login shell passes a command's output on itself and lets go a moment after the command has ended
// (sandbox/work-shell). Here the reader of its pipe stands for sshd, which reads until every holder has let go.
const shell = fileURLToPath(new URL('../sandbox/work-shell', import.meta.url));
/** One command as sshd runs it, on pipes (which Node gives no child), read to the end of its output: that waits for
 * whoever holds it. @param {string} command @param {{input?:string,late?:number,perl?:string[]}} [options] */
function session(command, { input = '', late = 0, perl = [] } = {}) {
  const began = Date.now();
  const ran = spawnSync('python3', ['-c', `import json, subprocess, sys, time
one = subprocess.Popen(['perl', *sys.argv[3:], sys.argv[1], '-c', sys.argv[2]], stdin=-1, stdout=-1, stderr=-1)
time.sleep(${late}); out, err = one.communicate(sys.stdin.buffer.read())
print(json.dumps([out.decode(), err.decode(), one.returncode]))`, shell, command, ...perl], { input, encoding: 'utf8', timeout: 30_000 });
  assert.equal(ran.error, undefined, 'the session never ended');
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

// SIGCHLD comes for a command that stops itself too, and what it left in the shell's own pipe was never read: the shell
// asked again without a pause, a whole CPU of the sandbox's, until the command went on (#5045).
test('a command that stops itself costs its shell no CPU, and goes on to its own end', () => {
  const ran = spawnSync('python3', ['-c', `import json, os, signal, subprocess, sys, time
one = subprocess.Popen(['perl', sys.argv[1], '-c', 'echo $$; kill -STOP $$; echo on; echo told >&2; exit 4'], stdin=-1, stdout=-1, stderr=-1)
command = int(one.stdout.readline())
time.sleep(2)
stat = lambda pid: open(f'/proc/{pid}/stat').read().rsplit(')', 1)[1].split()
state, spent = stat(command)[0], sum(map(int, stat(one.pid)[11:13])) / os.sysconf('SC_CLK_TCK')
os.kill(command, signal.SIGCONT)
out, err = one.communicate()
print(json.dumps([state, spent, out.decode(), err.decode(), one.returncode]))`, shell], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(ran.stderr, '');
  const [state, spent, out, err, status] = JSON.parse(ran.stdout);
  assert.equal(state, 'T');
  assert.ok(spent < 0.2, `${spent} s of CPU in 2 s`);
  assert.deepEqual([out, err, status], ['on\n', 'told\n', 4]);
});

// A stopped process does not act on TERM until it goes on: its own ending never ran, and KILL ended it five seconds later
// (#5056).
test('a stopped command whose session closes still gets to end by itself', t => {
  const folder = mkdtempSync(join(tmpdir(), 'stopped-')); t.after(() => rmSync(folder, { recursive: true, force: true }));
  const file = join(folder, 'ended');
  const ran = spawnSync('python3', ['-c', `import json, subprocess, sys, time
one = subprocess.Popen(['perl', sys.argv[1], '-c', sys.argv[2]], stdin=-1, stdout=-1, stderr=-1)
command = int(one.stdout.readline())
while open(f'/proc/{command}/stat').read().rsplit(')', 1)[1].split()[0] != 'T': time.sleep(0.05)
began = time.time()
one.stdout.close(); one.stderr.close()
status = one.wait()
print(json.dumps([status, time.time() - began]))`, shell, `trap 'echo ended > ${file}; exit' TERM; echo $$; kill -STOP $$; sleep 20`], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(ran.stderr, '');
  const [status, took] = JSON.parse(ran.stdout);
  assert.ok(existsSync(file), `its own ending never ran, and it was ended after ${took} s`);
  assert.equal(readFileSync(file, 'utf8'), 'ended\n');
  assert.equal(status, 143);
  assert.ok(took < 3, `${took} s`);
});

test('every byte a command wrote arrives, on each of its outputs, however late it is read', t => {
  const numbers = Array.from({ length: 9000 }, (_, at) => `${at + 1}\n`).join('');
  const { out, err, status } = session('sleep 60 & echo $! >&2; seq 1 9000; exit 5', { late: 3 });
  t.after(() => spawnSync('kill', [err.trim()]));
  assert.equal(out, numbers);
  assert.match(err, /^\d+\n$/);
  assert.equal(status, 5);
  assert.equal(session('cat; echo już >&2', { input: 'już było' }).out, 'już było');
});

// Perl runs a signal's handler between two of its steps. A command that ended just before the shell began to wait was never
// noticed, and its session stayed open for as long as somebody waited for it (#5037). That moment is about a microsecond
// long, so each wait here is made with the signal held back, which is what the shell sees of one that came in it.
test('a command that ends just as the shell begins to wait for it is over too', () => {
  const missed = `BEGIN { require POSIX; my $end = POSIX::SigSet->new(POSIX::SIGCHLD());
    *CORE::GLOBAL::select = sub {
      return CORE::select($_[0], $_[1], $_[2], $_[3]) if !defined $_[0];
      POSIX::sigprocmask(POSIX::SIG_BLOCK(), $end);
      my $said = CORE::select($_[0], $_[1], $_[2], $_[3]);
      POSIX::sigprocmask(POSIX::SIG_UNBLOCK(), $end);
      return $said;
    } } do shift @ARGV; die $@ if $@;`;
  const { out, status, took } = session('echo ready; exec >&- 2>&-; sleep 0.3; exit 3', { perl: ['-e', missed] });
  assert.equal(out, 'ready\n');
  assert.equal(status, 3);
  assert.ok(took < 5000, `${took} ms`);
});

// tmux starts a pane's program through the login shell, on a terminal. In a process group of its own the program was not
// in the terminal's foreground, so it was stopped or refused at its first read, and its session ended with it.
test('a program started on a terminal reads what is typed into it', () => {
  const ran = spawnSync('python3', ['-c', `import os, pty, select, sys, time
pid, terminal = pty.fork()
if not pid: os.execvp('perl', ['perl', sys.argv[1], '-c', 'read word; echo heard:$word'])
os.write(terminal, b'yes\\n')
shown, until = b'', time.time() + 10
while b'heard:yes' not in shown and time.time() < until:
    if not select.select([terminal], [], [], 0.2)[0]: continue
    try: shown += os.read(terminal, 1024)
    except OSError: break
if b'heard:yes' not in shown: os.kill(pid, 9)
os.waitpid(pid, 0)
print(shown.decode())`, shell], { encoding: 'utf8', timeout: 30_000 });
  assert.equal(ran.stderr, '');
  assert.match(ran.stdout, /heard:yes/);
});
