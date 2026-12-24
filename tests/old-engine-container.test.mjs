import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// The release before ADR 0018 ran its one Engine in the install project's `hermes` service. Since #1296 this release drops
// tables after a backup that cannot hold that Engine, so an install whose one Engine still runs there is refused before
// anything changes, and v0.3.0 is the release that moves it (#1349). What this release meets of that container is the
// stopped one an earlier release's move left behind: it goes before the first Company's Engine starts on its volume. The
// installer's own functions run here against a stand-in for Docker that keeps its containers in a file.

const install = readFileSync('scripts/install.sh', 'utf8');
const fn = name => {
  const start = install.indexOf(`\n${name}() {`);
  assert.ok(start >= 0, name);
  if (install.slice(start + 1).match(/^[a-z_]+\(\) \{ [^\n]*\}\n/)) return install.slice(start + 1, install.indexOf('\n', start + 1) + 1);
  return install.slice(start + 1, install.indexOf('\n}\n', start) + 3);
};
const helpers = 'engine_template=scripts/engine-template.yml\n' + ['engine_project', 'engine_folder', 'engine_key', 'adopt_engine_key', 'drop_install_env_key', 'package_plugin', 'plugin_release_revision', 'template_name', 'agents_folder_of', 'engine_release_lines', 'agents_release', 'work_sandbox_ref', 'engine_files_revision', 'write_engine_env',
  'previous_release_engine', 'refuse_one_engine_update', 'refuse_previous_release_engine', 'remove_old_engine', 'first_engine_up'].map(fn).join('') + ['plugin_package', 'agents_releases'].map(name => `${new RegExp(`^${name}=.*$`, 'm').exec(install)[0]}\n`).join('');

// The stand-in. Containers are lines `<id> <name> <state>` in state/containers; the old `hermes` container is the one whose
// name ends -hermes-1. Every call is logged on one line. `engine_start` is a stand-in too: it makes gtmworks-engine-first
// running.
const fakeDocker = `
docker() {
  { printf '%s' "$*" | tr '\\n' ' '; printf '\\n'; } >> "$state/log"
  case "$1" in
    ps)
      case "$*" in
        *-aq*com.docker.compose.service=hermes*status=exited*) sed -n 's/^\\([^ ]*\\) [^ ]*-hermes-1 \\(exited\\|created\\)$/\\1/p' "$state/containers";;
        *-aq*com.docker.compose.service=hermes*) sed -n 's/^\\([^ ]*\\) [^ ]*-hermes-1 .*/\\1/p' "$state/containers";;
        *com.docker.compose.service=hermes*) sed -n 's/^\\([^ ]*\\) [^ ]*-hermes-1 running$/\\1/p' "$state/containers";;
      esac;;
    rm) [ -z "\${RM_FAILS:-}" ] || return 1; shift; [ "$1" != -f ] || shift; for id in "$@"; do sed -i "/^$id /d" "$state/containers"; done;;
    *) return 0;;
  esac
}
engine_start() { printf 'engine_start %s\\n' "$1" >> "$state/log"; echo "new-1 gtmworks-engine-first running" >> "$state/containers"; }
join_engine_network() { printf 'join %s\\n' "$1" >> "$state/log"; }
`;

const key = 'a'.repeat(64);

// An install with the containers given, and the first Engine's folder when `folder` is set.
function oldEngineInstall(t, initial, { folder = false } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gtmworks-old-engine-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'state'));
  mkdirSync(join(dir, '.install-lock'));
  mkdirSync(join(dir, 'scripts'));
  writeFileSync(join(dir, 'scripts/engine-template.yml'), 'services: {}\n');
  if (folder) {
    mkdirSync(join(dir, '.engines/first'), { recursive: true });
    writeFileSync(join(dir, '.engines/first/.env'), `ENGINE_KEY=${key}\nENGINE_VOLUME=gtmworks-install_hermes\nENGINE_NETWORK=gtmworks-engine-first\n`);
    writeFileSync(join(dir, '.env.install'), 'POSTGRES_PASSWORD=p\n');
  } else {
    writeFileSync(join(dir, '.env.install'), `POSTGRES_PASSWORD=p\nHERMES_API_KEY=${key}\n`);
  }
  writeFileSync(join(dir, 'state/containers'), `${initial.join('\n')}\nweb-1 gtmworks-install-web-1 running\n`);
  writeFileSync(join(dir, 'state/log'), '');
  const run = (body, env = {}) => spawnSync('sh', ['-c',
    `set -u\nstate="$PWD/state"\nnode_image=node:test\nengine_volume=gtmworks-install_hermes\n${fakeDocker}${helpers}${body}`],
  { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
  const containers = () => readFileSync(join(dir, 'state/containers'), 'utf8').split('\n').filter(Boolean);
  const log = () => readFileSync(join(dir, 'state/log'), 'utf8').split('\n').filter(Boolean);
  return { dir, run, containers, log };
}

const refusal = 'This install still runs its one Engine in its old container, and this release drops tables only after a backup that cannot hold that Engine. Nothing was changed, and the release you run keeps serving: update to v0.3.0 first, then run this update again.\n';

test('an install whose one Engine is still the old hermes container is refused, and no other install is', t => {
  for (const [shape, containers, folder, refused] of [
    ['the one-Engine release, its Engine running', ['old-1 gtmworks-install-hermes-1 running'], false, true],
    ['the one-Engine release, its Engine stopped', ['old-1 gtmworks-install-hermes-1 exited'], false, true],
    ['a move that stopped after the Engine folder was written', ['old-1 gtmworks-install-hermes-1 running'], true, true],
    ['an install an earlier move left a stopped container beside', ['old-1 gtmworks-install-hermes-1 exited'], true, false],
    ['an install on the per-Company layout', [], true, false],
    ['a fresh install', [], false, false],
  ]) {
    const install = oldEngineInstall(t, containers, { folder });
    const run = install.run('refuse_one_engine_update');
    assert.equal(run.status, refused ? 1 : 0, shape);
    assert.equal(run.stderr, refused ? refusal : '', shape);
    // A backup or a restore refuses the same installs.
    assert.equal(install.run('refuse_previous_release_engine').status, refused ? 1 : 0, shape);
    assert.deepEqual(install.log().filter(line => !line.startsWith('ps ')), [], `${shape}: a refusal reads and changes nothing`);
  }
});

test('the stopped container an earlier move left goes before the first Company\'s Engine starts on its volume', t => {
  const install = oldEngineInstall(t, ['old-1 gtmworks-install-hermes-1 exited'], { folder: true });
  const up = install.run('first_engine_up');
  assert.equal(up.status, 0, up.stderr);
  const log = install.log();
  const remove = log.findIndex(line => line.startsWith('rm -f old-1'));
  assert.ok(remove >= 0 && log.indexOf('engine_start first') > remove, log.join('\n'));
  assert.deepEqual(install.containers(), ['web-1 gtmworks-install-web-1 running', 'new-1 gtmworks-engine-first running']);
  assert.ok(!log.some(line => /^(stop|start) /.test(line)), 'no Engine is stopped or started again');
});

test('an old container Docker will not remove fails nothing, and the next run removes it', t => {
  const install = oldEngineInstall(t, ['old-1 gtmworks-install-hermes-1 exited'], { folder: true });
  const up = install.run('first_engine_up', { RM_FAILS: '1' });
  assert.equal(up.status, 0, up.stderr);
  assert.match(up.stderr, /could not be removed; the next install run removes it/);
  assert.ok(install.containers().includes('new-1 gtmworks-engine-first running'));
  assert.equal(install.run('first_engine_up').status, 0);
  assert.ok(!install.containers().some(line => line.startsWith('old-1 ')), install.containers().join('\n'));
});

test('a running hermes container is never removed', t => {
  // Refused before any Engine starts (above); were it met here, it is not the stopped one an earlier move left.
  const install = oldEngineInstall(t, ['old-1 gtmworks-install-hermes-1 running'], { folder: true });
  assert.equal(install.run('remove_old_engine').status, 0);
  assert.ok(install.containers().includes('old-1 gtmworks-install-hermes-1 running'));
});

test('an install on the per-Company layout removes and stops nothing', t => {
  const install = oldEngineInstall(t, [], { folder: true });
  const up = install.run('first_engine_up');
  assert.equal(up.status, 0, up.stderr);
  assert.ok(!install.log().some(line => /^(stop|rm) /.test(line)), install.log().join('\n'));
});

test('this release has no code that moves the one Engine out of its old container, or puts it back', () => {
  for (const gone of ['restore_old_engine', 'stop_old_engine', '.install-lock/old-engine', 'single_engine']) {
    assert.ok(!install.includes(gone), gone);
  }
  // A failed start puts the previous release's Engine files back on an update only: no other run moved an Engine.
  const engines = install.indexOf('if ! engines_up; then');
  const failed = install.slice(engines, install.indexOf('\n  exit 1\nfi\n', engines));
  assert.match(failed, /^if ! engines_up; then\n  if \[ "\$operation" = update \]; then\n    if restore_previous_engine; then/);
});
