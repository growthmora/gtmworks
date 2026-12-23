import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { load } from 'js-yaml';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

// `./ci.sh install` starts a Docker machine of its own, `gtmworks-install-lane`, with a throwaway checkout of HEAD (#388).
// It is gone however the run ends (#416): after a pass, a failure, SIGTERM, Ctrl-C, a signal while the machine starts or
// the images load, and a SIGKILL of the whole run. The real lane runs here, from this repo's ci.sh and
// scripts/install-lane-machine.sh, in a throwaway clone whose install proof is a stand-in, against a stand-in `docker`
// that keeps each daemon's containers apart by DOCKER_HOST: a removal asked of the machine's own daemon removes nothing
// on this host, as with the real CLI.
const fakeDocker = String.raw`#!/usr/bin/env bash
state=$FAKE_DOCKER_STATE
host=$state/$(printf %s "${'${DOCKER_HOST:-local}'}" | tr -c 'A-Za-z0-9' _); mkdir -p "$host"
case $1 in
 run) shift; name= label=; case " $* " in *' --privileged '*) printf '%s\n' "$@" > "$state/run-args";; esac
  while (($#)); do case $1 in --name) name=$2; shift;; --label) label=$2; shift;; esac; shift; done
  for f in "$host"/*; do [ -e "$f" ] || continue; read -r n _ < "$f"; [ "$n" != "$name" ] || { echo "Conflict: $name is in use" >&2; exit 125; }; done
  if [ -n "${'${FAKE_DOCKER_RUN_WAIT:-}'}" ]; then touch "$state/starting"; sleep "$FAKE_DOCKER_RUN_WAIT"; fi
  id=$(od -An -N6 -tx1 /dev/urandom | tr -d ' \n'); echo "$name $label" > "$host/$id"; echo "$id"; touch "$state/started";;
 rm) shift; status=0
  if [ -e "$state/area-pid" ]; then ps -o stat= -p "$(cat "$state/area-pid")" 2> /dev/null | grep -q '^[^Z]' && echo running > "$state/area-at-removal"; fi
  for arg; do case $arg in -*) continue;; esac; found=
   for f in "$host"/*; do [ -e "$f" ] || continue; read -r n _ < "$f"
    if [ "$(basename "$f")" = "$arg" ] || [ "$n" = "$arg" ]; then rm -f "$f"; found=1; fi; done
   [ -n "$found" ] || { echo "No such container: $arg" >&2; status=1; }; done; exit $status;;
 ps) [ ! -e "$state/refused" ] || { echo 'Cannot connect to the Docker daemon' >&2; exit 1; }
  label=; while (($#)); do [ "$1" != --filter ] || label=${'${2#label=}'}; shift; done
  for f in "$host"/*; do [ -e "$f" ] || continue; read -r _ l < "$f"; [ -z "$label" ] || [ "$l" = "$label" ] && basename "$f"; done;;
 info) [ -z "${'${FAKE_DOCKER_ROOT:-}'}" ] || echo "$FAKE_DOCKER_ROOT";;
 load) cat > /dev/null; if [ -n "${'${FAKE_DOCKER_LOAD_WAIT:-}'}" ]; then touch "$state/loading"; sleep "$FAKE_DOCKER_LOAD_WAIT"; fi;;
 builder) echo "$*" >> "$state/prunes"; [ ! -e "$state/free-after-prune" ] || cp "$state/free-after-prune" "$state/free";;
 image) [ "$2" != ls ] || [ ! -e "$state/images" ] || grep "^${'${@: -1}'}:" "$state/images";;
 rmi) shift; printf '%s\n' "$@" >> "$state/removed-images";;
esac
exit 0
`;

// The proof the lane runs, standing in for scripts/ci-install-check.sh: it says which Docker it was given, then passes,
// fails, or waits to be stopped in an area of its own subshell, as the real proof runs its areas; the area ignores
// SIGTERM, as a command can. The area becomes one long sleep (exec keeps SIGTERM ignored): a loop of short sleeps could
// take a Ctrl-C that lands as it forks the next sleep for one its child handled, and run on, holding the run open (#1760).
// The area writes its markers with the shell's own redirections, never a command of its own such as `touch`: a Ctrl-C
// the test sends once it sees the marker could land after that command has exited and before the area has reaped it,
// which bash also reads as a Ctrl-C its child handled, so the area went on to its sleep and held the run open (#1768).
// The area's subshell execs a shell of its own first, which writes the markers: a `( … )` subshell catches SIGINT with
// bash's own handler, so a Ctrl-C the test sent once it saw the marker, landing before the subshell's `exec sleep`, was
// taken by that handler and lost at the exec, and the sleep held the run open (#3795). A new shell leaves SIGINT at its
// default, as `sleep` does, so a Ctrl-C ends it wherever it lands; SIGTERM stays ignored through both execs.
const proof = `#!/usr/bin/env bash
printf %s "\${DOCKER_HOST:-}" > "$FAKE_DOCKER_STATE/proof-docker-host"; echo $$ > "$FAKE_DOCKER_STATE/proof-pid"
case $LANE_PROOF in pass) exit 0;; fail) exit 1;; wait) (trap '' TERM; exec bash -c 'echo $$ > "$FAKE_DOCKER_STATE/area-pid"; : > "$FAKE_DOCKER_STATE/proving"; exec sleep 100000');; esac
`;

// The two helpers of scripts/ci-install-lib.sh the lane runs on this host (#3640), standing in as the proof does: the
// clone holds none of the fixed release commits, so building one records the area and the Docker it was built by.
const lib = `area_release_commit() { case $1 in update | previous-archive) printf a1;; sandbox-update | staged-update) printf b2;; esac; }
keep_release_image() { printf '%s %s\\n' "$1" "\${DOCKER_HOST:-this host}" >> "$FAKE_DOCKER_STATE/release-images"; }
`;

let root, repo, bin;
before(() => {
  // The folder's name holds characters a pattern reads as its own, as a repo path can (#416).
  root = mkdtempSync(join(tmpdir(), 'install-lane-c++-'));
  repo = join(root, 'repo');
  bin = join(root, 'bin');
  // Every command here is timed out too, as every wait in this file is (#1647): one that hangs fails the file, not the
  // whole node step.
  const git = (...args) => execFileSync('git', ['-C', repo, ...args], { stdio: 'pipe', timeout: 60000 });
  execFileSync('git', ['clone', '-q', '--shared', resolve('.'), repo], { timeout: 120000 });
  // The lane runs this checkout's ci.sh, its machine scripts and the image list (#608), committed in the clone as the
  // lane runs HEAD.
  const files = ['ci.sh', 'scripts/install-lane-machine.sh', 'scripts/ci-install-machine.sh'];
  for (const file of files) copyFileSync(resolve(file), join(repo, file));
  writeFileSync(join(repo, 'scripts/ci-install-check.sh'), proof);
  writeFileSync(join(repo, 'scripts/ci-install-lib.sh'), lib);
  git('add', ...files, 'scripts/ci-install-lib.sh');
  git('-c', 'user.name=lane', '-c', 'user.email=lane@example.invalid', 'commit', '-q', '-am', 'lane test');
  // The lane fetches HEAD from origin first; here origin is the clone itself.
  git('remote', 'set-url', 'origin', repo);
  mkdirSync(join(repo, 'node_modules'));
  mkdirSync(bin);
  writeFileSync(join(bin, 'docker'), fakeDocker);
  chmodSync(join(bin, 'docker'), 0o755);
});
after(() => rmSync(root, { recursive: true, force: true }));

const machines = state => {
  const host = join(state, 'local');
  return existsSync(host) ? readdirSync(host).map(id => readFileSync(join(host, id), 'utf8').trim()) : [];
};
const worktrees = () => execFileSync('git', ['-C', repo, 'worktree', 'list', '--porcelain'], { encoding: 'utf8', timeout: 30000 }).match(/^worktree /gm).length;
const workFolders = () => readdirSync(join(repo, '.git')).filter(name => name.startsWith('install-lane.'));

// Every wait in this file is bounded, so a stuck one fails its own test red, naming the wait, in seconds, instead of
// holding the whole node step to its limit: a rare hang here ran the file for 19 minutes on CI (#1647). A bound is
// generous beside a green run, where the slowest test takes about 11 s (#1760).
const waitError = (ms, what, detail) => new Error(`the lane did not ${what} within ${ms / 1000} s${detail ? `: ${detail()}` : ''}`);
// The bound's timer keeps the event loop while the wait is pending, as a test awaiting it expects; it is cleared once
// the wait settles, so a losing bound never holds the file open.
const within = (promise, ms, what, detail) => {
  let timer;
  const bound = new Promise((resolve, reject) => { timer = setTimeout(() => reject(waitError(ms, what, detail)), ms); });
  return Promise.race([promise, bound]).finally(() => clearTimeout(timer));
};
// Polls `ok` until it holds, against the same bound, and names what did not come: a check that throws (a git or ps
// timeout) has not held yet, so the deadline still names the wait, unless its error is marked `final`: what it waits
// for can no longer come, and the wait fails at once with that error.
const until = async (ok, ms, what, detail, step = 50) => {
  const deadline = Date.now() + ms;
  for (;;) {
    try { if (ok()) return; } catch (error) { if (error.final) throw error; }
    if (Date.now() >= deadline) throw waitError(ms, what, detail);
    await sleep(step);
  }
};

// The processes still in a process group, each with its parent, state and command; a `ps` that fails or times out says
// so, never hiding the wait it describes (#1647).
const nothingLeft = "nothing is left in the run's process group";
const groupLeft = pgid => {
  try {
    const rows = execFileSync('ps', ['-e', '-o', 'pid=,ppid=,pgid=,stat=,args='], { encoding: 'utf8', timeout: 10000 })
      .split('\n').filter(row => row.trim().split(/\s+/)[2] === String(pgid));
    return rows.length ? `still in the run's process group (pid ppid pgid stat args):\n${rows.join('\n')}` : nothingLeft;
  } catch (error) { return `the run's process group could not be listed: ${error.message}`; }
};

// Runs `./ci.sh install` in its own process group, as a terminal or an agent's tool would, and resolves with how it ended.
function lane(t, { proof: mode = 'pass', env = {}, leftover = false, setup = () => {}, area = null } = {}) {
  const state = mkdtempSync(join(root, 'state-'));
  setup(state);
  if (leftover) { mkdirSync(join(state, 'local')); writeFileSync(join(state, 'local', 'f00d'), 'gtmworks-install-lane gtmworks.install-lane=/an/earlier/run\n'); }
  const { DOCKER_HOST, ...inherited } = process.env;
  const child = spawn('bash', ['ci.sh', 'install', ...(area ? [area] : [])], {
    cwd: repo, detached: true, stdio: ['ignore', 'ignore', 'pipe'],
    env: { ...inherited, PATH: `${bin}:${process.env.PATH}`, FAKE_DOCKER_STATE: state, LANE_PROOF: mode, ...env },
  });
  let stderr = '';
  child.stderr.on('data', chunk => { stderr += chunk; });
  // `ended` is the lane's own end, which a test times. A process the lane left behind may still hold its stderr open
  // then, so what the lane wrote is read whole from `written`, once every pipe has closed (#1662). Each is bounded, as
  // every wait here is: a run that does not end fails its own test with what it wrote (#1760, #1647).
  // A bound that expires names, beside what the lane wrote, every process still in the run's group and what each is
  // doing, so a hang names where it is held (#3795), not only that the lane did not end.
  const held = () => `${stderr}\n${groupLeft(child.pid)}`;
  const ended = within(new Promise(done => child.on('exit', (code, signal) => done({ code, signal }))), 120000, 'end', held);
  const written = within(new Promise(done => child.on('close', () => done(stderr))), 120000, 'close its output', held);
  // A process the lane started in a session of its own is not in the group the kill reaches, and could keep the lane's
  // stderr open after the group is gone: dropping the pipe and the handle lets the file end once its tests have,
  // whatever the lane left (#1647).
  t.after(() => {
    try { process.kill(-child.pid, 'SIGKILL'); } catch {}
    child.stderr.destroy();
    child.unref();
  });
  // A marker that is not there once the lane has ended and nothing is left in its group to write it never comes: the
  // wait fails at once, naming how the lane ended and what it wrote, not at its bound (#3795). A command the lane left
  // running, as a `docker run` still starting the machine, can still write one after the lane's end.
  const reached = marker => until(() => {
    if (existsSync(join(state, marker))) return true;
    if (child.exitCode === null && child.signalCode === null) return false;
    if (groupLeft(child.pid) !== nothingLeft || existsSync(join(state, marker))) return false;
    throw Object.assign(new Error(`the lane ended (${child.signalCode ?? `exit ${child.exitCode}`}) before it reached ${marker}: ${stderr}`), { final: true });
  }, 10000, `reach ${marker}`, () => stderr);
  return { child, state, ended, written, reached };
}

const cleanedUp = state => {
  assert.deepEqual(machines(state), [], 'no machine is left on this host');
  assert.equal(worktrees(), 1, 'the throwaway checkout is removed');
  assert.deepEqual(workFolders(), [], 'the work folder is removed');
};

test('a wait that never settles fails within its bound, naming the wait, so a stuck lane cannot hold the node step (#1647)', async () => {
  const started = Date.now();
  const end = await within(new Promise(() => {}), 100, 'end').catch(error => error);
  assert.match(end.message, /^the lane did not end within 0\.1 s$/);
  const marker = await until(() => false, 100, 'reach proving').catch(error => error);
  assert.match(marker.message, /^the lane did not reach proving within 0\.1 s$/);
  assert.ok(Date.now() - started < 5000, 'both fail in seconds, not at the step\'s limit');
});

test('a bound that expires names what is still running in the run\'s process group, and that nothing is once it is gone (#3795)', async () => {
  const held = spawn('bash', ['-c', 'sleep 1000 & wait'], { detached: true, stdio: 'ignore' });
  try {
    // Its own row, the child `sleep` under the stand-in's shell, never the shell's command line, which names it too.
    await until(() => new RegExp(`^\\s*\\d+\\s+${held.pid}\\s+${held.pid}\\s+\\S+\\s+sleep 1000$`, 'm').test(groupLeft(held.pid)), 10000, 'start its stand-in');
    assert.match(groupLeft(held.pid), new RegExp(`^still in the run's process group \\(pid ppid pgid stat args\\):\\n.*\\b${held.pid}\\b.*bash -c sleep 1000 & wait\\n.*sleep 1000`, 's'));
  } finally { process.kill(-held.pid, 'SIGKILL'); }
  await until(() => groupLeft(held.pid) === nothingLeft, 10000, 'leave its group empty');
});

test('after a pass the machine, the checkout and the work folder are gone, and only the proof talks to the machine', async t => {
  const run = lane(t);
  const [{ code }, stderr] = await Promise.all([run.ended, run.written]);
  assert.equal(code, 0, stderr);
  cleanedUp(run.state);
  assert.equal(readFileSync(join(run.state, 'proof-docker-host'), 'utf8'), 'tcp://127.0.0.1:2375', 'the proof runs on the machine');
  // One area of each fixed release commit, built by this host's Docker before the machine is asked for anything (#3640).
  assert.equal(readFileSync(join(run.state, 'release-images'), 'utf8'), 'update this host\nsandbox-update this host\n');
});

test('a machine an earlier run left behind is removed before this run starts its own', async t => {
  const run = lane(t, { leftover: true });
  assert.equal((await run.ended).code, 0);
  cleanedUp(run.state);
});

test('what an earlier run left after its guard gave up, a work folder and its labelled machine, goes when the next run starts', async t => {
  const earlier = mkdtempSync(join(repo, '.git', 'install-lane.'));
  const run = lane(t, { setup: state => {
    mkdirSync(join(state, 'local'), { recursive: true });
    writeFileSync(join(state, 'local', 'beef'), `gtmworks-install-lane-old gtmworks.install-lane=${earlier}\n`);
  } });
  assert.equal((await run.ended).code, 0);
  assert.equal(existsSync(earlier), false, "the earlier run's work folder is removed");
  cleanedUp(run.state);
});

test('without pgrep, which the cleanup needs, the lane starts no machine and says so in one line', async t => {
  // A PATH of this machine's system tools with pgrep left out (a folder of wrappers that run the next tool of their name
  // on PATH, as a sandbox can put first, is left out too: moved, a wrapper finds no next tool).
  const tools = join(root, 'no-pgrep');
  if (!existsSync(tools)) {
    mkdirSync(tools);
    // The first of each name on PATH, as a shell finds it; a name is counted once it is linked, broken links included.
    const linked = new Set(['pgrep']);
    for (const dir of process.env.PATH.split(':')) {
      if (!existsSync(dir) || !/^\/(usr\/)?(local\/)?s?bin$/.test(dir)) continue;
      for (const name of readdirSync(dir)) if (!linked.has(name)) { linked.add(name); symlinkSync(join(dir, name), join(tools, name)); }
    }
  }
  const run = lane(t, { env: { PATH: `${bin}:${tools}` } });
  const [{ code }, stderr] = await Promise.all([run.ended, run.written]);
  assert.equal(code, 1);
  assert.match(stderr, /the install lane needs pgrep \(procps\) to remove its Docker machine/);
  cleanedUp(run.state);
});

test('after a failed proof the run fails and everything is gone', async t => {
  const run = lane(t, { proof: 'fail' });
  assert.equal((await run.ended).code, 1);
  cleanedUp(run.state);
});

// A process that has ended but is not yet reaped (a zombie, until its new parent waits for it) is not running. A `ps`
// that timed out knows nothing, so it is not read as "not running" (#1647).
const alive = pid => {
  try { return /^[^Z]/.test(execFileSync('ps', ['-o', 'stat=', '-p', String(pid)], { encoding: 'utf8', timeout: 10000 }).trim()); }
  catch (error) { if (error.code === 'ETIMEDOUT') throw error; return false; }
};

test('SIGTERM to the lane alone while the proof runs stops the proof and its area, and removes everything as it ends', async t => {
  const run = lane(t, { proof: 'wait' });
  await run.reached('proving');
  assert.equal(machines(run.state).length, 1, 'the machine is running');
  process.kill(run.child.pid, 'SIGTERM');
  assert.equal((await run.ended).signal, 'SIGTERM');
  cleanedUp(run.state);
  for (const file of ['proof-pid', 'area-pid']) {
    const pid = Number(readFileSync(join(run.state, file), 'utf8'));
    await until(() => !alive(pid), 1000, `stop the proof (${file} ${pid})`);
  }
  assert.equal(existsSync(join(run.state, 'area-at-removal')), false, 'the area had ended before the machine was removed');
});

// The last observation is kept while polling, so the timeout names what was left without running git again: a command
// timing out in the diagnostic would hide the named wait (#1647).
const settled = state => {
  let left = '';
  return until(
    () => {
      const [machinesLeft, foldersLeft, extra] = [machines(state).length, workFolders().length, worktrees() - 1];
      left = `${machinesLeft} machines, ${foldersLeft} work folders, ${extra} extra worktrees left`;
      return !machinesLeft && !foldersLeft && !extra;
    },
    30000,
    'settle its cleanup',
    () => left,
    100,
  );
};

test('a host Docker that refuses its listing as the run ends keeps the work folder, and the guard removes everything once Docker answers', async t => {
  const run = lane(t, { proof: 'wait' });
  await run.reached('proving');
  writeFileSync(join(run.state, 'refused'), '');
  process.kill(run.child.pid, 'SIGTERM');
  const stderr = await run.written;
  assert.match(stderr, /not removed yet: a guard goes on removing it/);
  assert.equal(machines(run.state).length, 1, 'Docker refused, so the machine is still there');
  assert.equal(workFolders().length, 1, 'the work folder stays while the machine may be there');
  rmSync(join(run.state, 'refused'));
  await settled(run.state);
  cleanedUp(run.state);
});

test('a machine that starts after the trap has stopped waiting for it is removed by the guard, with no other run', async t => {
  const run = lane(t, { env: { FAKE_DOCKER_RUN_WAIT: '5', INSTALL_LANE_START_WAIT: '1' } });
  await run.reached('starting');
  process.kill(run.child.pid, 'SIGTERM');
  assert.equal((await run.ended).signal, 'SIGTERM');
  await run.reached('started');
  await settled(run.state);
  cleanedUp(run.state);
});

test('Ctrl-C (SIGINT to the whole run) while the proof runs removes everything as it ends', async t => {
  const run = lane(t, { proof: 'wait' });
  await run.reached('proving');
  process.kill(-run.child.pid, 'SIGINT');
  assert.equal((await run.ended).signal, 'SIGINT');
  cleanedUp(run.state);
});

test('SIGTERM while the images load into the machine removes everything', async t => {
  const run = lane(t, { env: { FAKE_DOCKER_LOAD_WAIT: '30' } });
  await run.reached('loading');
  process.kill(run.child.pid, 'SIGTERM');
  assert.equal((await run.ended).signal, 'SIGTERM');
  cleanedUp(run.state);
});

test('SIGTERM while the machine is still starting waits for it, then removes it', async t => {
  // Only the lane is signalled, so `docker run` goes on and makes the machine after the lane has begun to end.
  const run = lane(t, { env: { FAKE_DOCKER_RUN_WAIT: '1' } });
  await run.reached('starting');
  process.kill(run.child.pid, 'SIGTERM');
  assert.equal((await run.ended).signal, 'SIGTERM');
  await run.reached('started');
  cleanedUp(run.state);
});

test('SIGKILL of the lane alone, which runs no trap, stops its proof and area before the guard removes everything', async t => {
  const run = lane(t, { proof: 'wait' });
  await run.reached('proving');
  process.kill(run.child.pid, 'SIGKILL');
  assert.equal((await run.ended).signal, 'SIGKILL');
  await settled(run.state);
  cleanedUp(run.state);
  const area = Number(readFileSync(join(run.state, 'area-pid'), 'utf8'));
  assert.equal(alive(area), false, 'the area is not left running against a machine that is gone');
  assert.equal(existsSync(join(run.state, 'area-at-removal')), false, 'the area had ended before the machine was removed');
});

test('SIGKILL of the whole run, which runs no trap, still removes everything within seconds', async t => {
  const run = lane(t, { proof: 'wait' });
  await run.reached('proving');
  process.kill(-run.child.pid, 'SIGKILL');
  assert.equal((await run.ended).signal, 'SIGKILL');
  await settled(run.state);
  cleanedUp(run.state);
});

// The machine takes a copy of every image the proof runs (#3624): on a host whose Docker is short of room the run died
// half-way, after the machine had started. The lane reads the free space where the host's Docker keeps its data, through
// a stand-in `df` here, and stops before any machine starts when it is under the floor, naming the free space, the floor
// and the command that frees some.
// A whole run needs its own floor, more than one area's (#3681): the areas give back none of the room they take.
const machineScript = readFileSync('scripts/install-lane-machine.sh', 'utf8');
const floor = Number(machineScript.match(/^whole_floor_gb=(\d+)$/m)[1]);
const areaFloor = Number(machineScript.match(/^floor_gb=(\d+)$/m)[1]);
function withFree(gb) {
  const dir = mkdtempSync(join(root, 'df-'));
  writeFileSync(join(dir, 'df'), `#!/bin/sh
[ "$*" = "-Pk /var/lib/docker" ] || exec /bin/df "$@"
echo 'Filesystem 1024-blocks Used Available Capacity Mounted on'
echo "/dev/vda 264000000 1000 ${gb * 1024 * 1024} 1% /var/lib/docker"
`);
  chmodSync(join(dir, 'df'), 0o755);
  return { PATH: `${bin}:${dir}:${process.env.PATH}`, FAKE_DOCKER_ROOT: '/var/lib/docker' };
}

test('a host Docker with less free space than the floor, even after the lane frees its own, stops the lane before its machine starts', async t => {
  const run = lane(t, { env: withFree(3) });
  const [{ code }, stderr] = await Promise.all([run.ended, run.written]);
  assert.equal(code, 1);
  assert.equal(existsSync(join(run.state, 'started')), false, 'no machine was started');
  assert.match(stderr, new RegExp(`^the install lane needs ${floor} GB free where this host's Docker keeps its data \\(/var/lib/docker\\), which has 3 GB after it freed 0\\.0 GB of its own build cache and leftover images: free more, then run it again$`, 'm'));
  cleanedUp(run.state);
});

test('a wait for a marker the lane can no longer write fails at once, naming how the lane ended and what it wrote (#3795)', async t => {
  const run = lane(t, { env: withFree(3) });
  const error = await run.reached('proving').catch(error => error);
  // The wait's own bound fails with another message, which names no end of the lane: however long a busy machine took over
  // the lane, this one says the wait ended with it.
  assert.match(error.message, new RegExp(`^the lane ended \\(exit 1\\) before it reached proving: .*needs ${floor} GB free`, 's'));
  cleanedUp(run.state);
});

test('a host Docker with room above the floor runs the lane', async t => {
  const run = lane(t, { env: withFree(floor + 1) });
  const [{ code }, stderr] = await Promise.all([run.ended, run.written]);
  assert.equal(code, 0, stderr);
  assert.doesNotMatch(stderr, /GB free/);
  cleanedUp(run.state);
});

// The floor is measured (#3681, scripts/install-lane-room.mjs): one GB under it stops the lane, and exactly it runs.
test('a host Docker one GB under the floor stops the lane, and one with exactly the floor runs it', async t => {
  const under = lane(t, { env: withFree(floor - 1) });
  const [{ code: stopped }, refused] = await Promise.all([under.ended, under.written]);
  assert.equal(stopped, 1);
  assert.match(refused, new RegExp(`needs ${floor} GB free .* which has ${floor - 1} GB`));
  assert.equal(existsSync(join(under.state, 'started')), false, 'no machine was started');
  cleanedUp(under.state);
  const at = lane(t, { env: withFree(floor) });
  const [{ code }, stderr] = await Promise.all([at.ended, at.written]);
  assert.equal(code, 0, stderr);
  assert.doesNotMatch(stderr, /GB free/);
  cleanedUp(at.state);
});

// #3681: one area alone needs only its own floor; the same room under the whole run's floor stops a whole run.
test('one area runs with its own floor, under the whole run\'s, and stops one GB under it; a whole run with that room stops', async t => {
  assert.ok(areaFloor < floor, `one area's floor (${areaFloor}) is under a whole run's (${floor})`);
  const under = lane(t, { area: 'proxy', env: withFree(areaFloor - 1) });
  const [{ code: stopped }, refused] = await Promise.all([under.ended, under.written]);
  assert.equal(stopped, 1);
  assert.match(refused, new RegExp(`needs ${areaFloor} GB free .* which has ${areaFloor - 1} GB`));
  cleanedUp(under.state);
  const at = lane(t, { area: 'proxy', env: withFree(areaFloor) });
  const [{ code }, stderr] = await Promise.all([at.ended, at.written]);
  assert.equal(code, 0, stderr);
  assert.doesNotMatch(stderr, /GB free/);
  cleanedUp(at.state);
  const whole = lane(t, { env: withFree(areaFloor) });
  const [{ code: wholeStopped }, wholeRefused] = await Promise.all([whole.ended, whole.written]);
  assert.equal(wholeStopped, 1);
  assert.match(wholeRefused, new RegExp(`needs ${floor} GB free .* which has ${areaFloor} GB`));
  assert.equal(existsSync(join(whole.state, 'started')), false, 'no machine was started');
  cleanedUp(whole.state);
});

// #3681: a run sampled for the floor writes what ran, each fixed release it built, the room check's reading, the
// machine's store, the free space while it runs and, only when the proof passed, its end; its sampler goes with it.
test('a sampled run writes what ran, its releases, the room reading, the machine\'s store, its readings and its end; a failed one no end', async t => {
  for (const mode of ['pass', 'fail']) {
    const samples = join(mkdtempSync(join(root, 'samples-')), 'room.samples');
    const run = lane(t, { proof: mode, env: { ...withFree(floor + 1), INSTALL_ROOM_SAMPLES: samples } });
    const [{ code }, stderr] = await Promise.all([run.ended, run.written]);
    assert.equal(code, mode === 'pass' ? 0 : 1, stderr);
    const kinds = readFileSync(samples, 'utf8').trim().split('\n').map(line => line.split(' ').slice(1).join(' '));
    const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
    assert.deepEqual(kinds.slice(0, 4), [`run ${head} all`, 'release update a1', 'release sandbox-update b2', `room ${(floor + 1) * 1024 * 1024}`]);
    assert.ok(kinds.includes('store /var/lib/docker'), kinds.join('\n'));
    assert.ok(kinds.includes(`free ${(floor + 1) * 1024 * 1024}`), kinds.join('\n'));
    assert.equal(kinds.at(-1) === 'end', mode === 'pass', kinds.join('\n'));
    assert.equal(execFileSync('bash', ['-c', `pgrep -f -- ${JSON.stringify(`sample ${samples}`)} || true`], { encoding: 'utf8' }), '', 'no sampler is left running');
    cleanedUp(run.state);
  }
});

// #3724: under the floor, the lane first frees what it can free by itself, the BuildKit cache and its own leftover images
// (the pair candidates and fixed releases an earlier run built, never this run's), reads the free space again, and
// refuses only when that second reading is still under the floor, naming what it freed. Here the stand-in `df` reads the
// free space, in GB, from the state's `free`, which the stand-in `docker builder prune` sets to `free-after-prune`.
function freeing(gb, afterPrune) {
  const dir = mkdtempSync(join(root, 'df-freeing-'));
  writeFileSync(join(dir, 'df'), `#!/bin/sh
[ "$*" = "-Pk /var/lib/docker" ] || exec /bin/df "$@"
echo read >> "$FAKE_DOCKER_STATE/df-reads"
echo 'Filesystem 1024-blocks Used Available Capacity Mounted on'
echo "/dev/vda 264000000 1000 $(( $(cat "$FAKE_DOCKER_STATE/free") * 1024 * 1024 )) 1% /var/lib/docker"
`);
  chmodSync(join(dir, 'df'), 0o755);
  return {
    env: { PATH: `${bin}:${dir}:${process.env.PATH}`, FAKE_DOCKER_ROOT: '/var/lib/docker' },
    setup: state => {
      writeFileSync(join(state, 'free'), `${gb}\n`);
      writeFileSync(join(state, 'free-after-prune'), `${afterPrune}\n`);
      writeFileSync(join(state, 'images'), ['gtmworks-release:a1', 'gtmworks-release:b2', 'gtmworks-release:0ld', 'gtmworks-release:<none>',
        'gtmworks-pair-candidate:b', 'gtmworks-pair-candidate:repeat', 'gtmworks:ci'].join('\n') + '\n');
    },
  };
}
const lines = file => existsSync(file) ? readFileSync(file, 'utf8').trim().split('\n') : [];

test('under the floor, the lane prunes its build cache and leftover images once, reads the free space again and runs when that reading reaches the floor', async t => {
  const run = lane(t, freeing(3, floor));
  const [{ code }, stderr] = await Promise.all([run.ended, run.written]);
  assert.equal(code, 0, stderr);
  assert.doesNotMatch(stderr, /GB free/);
  assert.deepEqual(lines(join(run.state, 'prunes')), ['builder prune -af'], 'one prune of the build cache');
  assert.equal(lines(join(run.state, 'df-reads')).length, 2, 'a reading before the prune and one after');
  // This whole run's fixed releases stay; an earlier run's release and pair candidates go, and nothing else.
  assert.deepEqual(lines(join(run.state, 'removed-images')).sort(), ['gtmworks-pair-candidate:b', 'gtmworks-pair-candidate:repeat', 'gtmworks-release:0ld']);
  assert.equal(existsSync(join(run.state, 'started')), true, 'the machine started');
  cleanedUp(run.state);
});

test('with room at or over the floor, the lane frees nothing', async t => {
  const run = lane(t, freeing(floor, floor + 5));
  const [{ code }, stderr] = await Promise.all([run.ended, run.written]);
  assert.equal(code, 0, stderr);
  assert.equal(existsSync(join(run.state, 'prunes')), false, 'no prune');
  assert.equal(existsSync(join(run.state, 'removed-images')), false, 'no image removed');
  assert.equal(lines(join(run.state, 'df-reads')).length, 1);
  cleanedUp(run.state);
});

test('still under the floor after its prune, the lane stops with exit 1, naming what it freed, the free space and the floor', async t => {
  const run = lane(t, freeing(3, 5));
  const [{ code }, stderr] = await Promise.all([run.ended, run.written]);
  assert.equal(code, 1);
  assert.deepEqual(lines(join(run.state, 'prunes')), ['builder prune -af']);
  assert.equal(existsSync(join(run.state, 'started')), false, 'no machine was started');
  assert.match(stderr, new RegExp(`^the install lane needs ${floor} GB free where this host's Docker keeps its data \\(/var/lib/docker\\), which has 5 GB after it freed 2\\.0 GB of its own build cache and leftover images: free more, then run it again$`, 'm'));
  cleanedUp(run.state);
});

// #3724, #3681: a sampled run measures the drop from its room reading; freeing once sampling has begun would raise the
// free space under the sampler and spoil the floor it certifies. `room` runs here alone, on a samples file as the lane
// leaves it: before sampling it frees and writes the room reading after the prune; once a reading is in, it frees nothing.
test('a sampled run frees only before its first sample: once sampling has begun, it frees nothing', () => {
  for (const begun of [false, true]) {
    const { env, setup } = freeing(3, floor);
    const state = mkdtempSync(join(root, 'state-'));
    setup(state);
    const samples = join(state, 'room.samples');
    writeFileSync(samples, `1 run abc all\n${begun ? `2 free ${3 * 1024 * 1024}\n` : ''}`);
    const { DOCKER_HOST, ...inherited } = process.env;
    const result = spawnSync('bash', [resolve('scripts/install-lane-machine.sh'), 'room', ''], {
      encoding: 'utf8', timeout: 30000, env: { ...inherited, ...env, FAKE_DOCKER_STATE: state, INSTALL_ROOM_SAMPLES: samples } });
    const last = lines(samples).at(-1).split(' ').slice(1).join(' ');
    if (begun) {
      assert.equal(result.status, 1, result.stderr);
      assert.equal(existsSync(join(state, 'prunes')), false, 'no prune once sampling has begun');
      assert.equal(existsSync(join(state, 'removed-images')), false, 'no image removed once sampling has begun');
      assert.match(result.stderr, new RegExp(`needs ${floor} GB free .* which has 3 GB after it freed 0\\.0 GB`));
      assert.equal(last, `room ${3 * 1024 * 1024}`);
    } else {
      assert.equal(result.status, 0, result.stderr);
      assert.deepEqual(lines(join(state, 'prunes')), ['builder prune -af']);
      assert.equal(last, `room ${floor * 1024 * 1024}`, 'the room reading is the one after the prune');
    }
  }
});

// A machine an interrupted run left behind can be what puts the host's Docker under the floor (#3636): the lane removes
// it before it reads the free space, so that leftover no longer stops every run at the check. Here the stand-in `df`
// reports 3 GB while that machine is on this host and the floor and more once it is gone.
test('a machine an earlier run left behind is removed before the lane reads the free space, so a leftover that fills the disk does not stop it', async t => {
  const dir = mkdtempSync(join(root, 'df-leftover-'));
  writeFileSync(join(dir, 'df'), `#!/bin/sh
[ "$*" = "-Pk /var/lib/docker" ] || exec /bin/df "$@"
free=$(( ${floor + 1} * 1024 * 1024 ))
grep -qs '^gtmworks-install-lane gtmworks.install-lane=/an/earlier/run$' "$FAKE_DOCKER_STATE"/local/* && free=$(( 3 * 1024 * 1024 ))
echo 'Filesystem 1024-blocks Used Available Capacity Mounted on'
echo "/dev/vda 264000000 1000 $free 1% /var/lib/docker"
`);
  chmodSync(join(dir, 'df'), 0o755);
  const run = lane(t, { leftover: true, env: { PATH: `${bin}:${dir}:${process.env.PATH}`, FAKE_DOCKER_ROOT: '/var/lib/docker' } });
  const [{ code }, stderr] = await Promise.all([run.ended, run.written]);
  assert.equal(code, 0, stderr);
  assert.doesNotMatch(stderr, /GB free/);
  assert.equal(existsSync(join(run.state, 'started')), true, 'this run\'s machine started');
  cleanedUp(run.state);
});

// #3641: on Docker 28's classic image store the machine kept no digest for an image the lane loaded, so each pinned
// `name:tag@digest` the proof ran was pulled from Docker Hub again, the rate limit #3624 moved the pulls to the host to
// avoid. The machine runs on the containerd image store, which keeps the index digest of an image saved by its tag.
test('the lane starts its machine on the containerd image store', async t => {
  const run = lane(t, {});
  const [{ code }, stderr] = await Promise.all([run.ended, run.written]);
  assert.equal(code, 0, stderr);
  const args = readFileSync(join(run.state, 'run-args'), 'utf8').trim().split('\n');
  // The machine's own start: the flag goes to its dockerd, after the image it runs.
  assert.deepEqual(args.slice(-3), ['docker:28.5.1-dind', '--feature', 'containerd-snapshotter']);
  cleanedUp(run.state);
});

// #3710: the whole proof is spelled as no area. `all` was taken for one area: admitted on one area's floor, with no fixed
// release and no Add-on built, then failing in an update area. An area outside the usage list is refused with the usage
// line before anything is built or started.
test('an area outside the usage list, `all` included, is refused with the usage line before anything is built or started', async t => {
  // One argument holding the list's separator is no area either, though its text is part of the list.
  for (const area of ['all', 'no-such-area', 'update | sandbox-update']) {
    const run = lane(t, { area, env: withFree(floor + 1) });
    const [{ code }, stderr] = await Promise.all([run.ended, run.written]);
    assert.equal(code, 2, stderr);
    assert.match(stderr, /^usage: \.\/ci\.sh .*install \[first-install \| .* \| pair-handoff\]$/m);
    assert.equal(existsSync(join(run.state, 'started')), false, `${area}: no machine was started`);
    assert.equal(existsSync(join(run.state, 'release-images')), false, `${area}: no fixed release was built`);
    cleanedUp(run.state);
  }
});

// #3710: the manual `install-lane` job's area step refuses `all` as ./ci.sh does, before it touches the checkout; the
// whole run is its `install_room`, or no area. Its own script runs here, stopped before `sudo` by a stand-in that records it.
test('the install-lane job refuses the area `all`, and passes a named area or none through', () => {
  const ci = load(readFileSync('.github/workflows/ci.yml', 'utf8'));
  const step = ci.jobs['install-lane'].steps.find(({ name }) => name === 'the install lane');
  const dir = mkdtempSync(join(root, 'lane-step-'));
  writeFileSync(join(dir, 'sudo'), '#!/bin/sh\necho "sudo $*" >> "$STEP_LOG"\n');
  chmodSync(join(dir, 'sudo'), 0o755);
  const runStep = (area, room = 'false') => {
    const log = join(dir, `log-${area || 'none'}-${room}`);
    const result = spawnSync('bash', ['-eo', 'pipefail', '-c', step.run], { encoding: 'utf8', cwd: dir, timeout: 30000,
      env: { ...process.env, PATH: `${dir}:${process.env.PATH}`, STEP_LOG: log, INSTALL_AREA: area, INSTALL_ROOM: room, SAMPLES: join(dir, 'samples'), GH_TOKEN: '' } });
    return { ...result, ran: existsSync(log) ? readFileSync(log, 'utf8') : '' };
  };
  const all = runStep('all');
  assert.equal(all.status, 2, all.stderr);
  assert.match(all.stderr, /all/);
  assert.equal(all.ran, '', 'nothing ran as root');
  const one = runStep('pair-handoff');
  assert.equal(one.status, 0, one.stderr);
  assert.match(one.ran, /\.\/ci\.sh install pair-handoff$/m);
  // The room wins over a named area: the whole proof runs, `all` included.
  const room = runStep('all', 'true');
  assert.equal(room.status, 0, room.stderr);
  assert.match(room.ran, /\.\/ci\.sh install$/m);
});
