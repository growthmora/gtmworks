import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, existsSync, statSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// #479: an update whose work sandboxes do not all start goes back to the previous release (ADR 0023), and removes what it
// made for the sandboxes: each volume and network the install did not have when the update began, and the sandbox key in
// the Engine's volume of a Company whose work folder it made. What the install had before stays. The installer's own
// functions run here against a stand-in for Docker that keeps its volumes and networks in two files.

const install = readFileSync('scripts/install.sh', 'utf8');
const fn = name => {
  const start = install.indexOf(`\n${name}() {`);
  assert.ok(start >= 0, name);
  if (install.slice(start + 1).match(/^[a-z_]+\(\) \{ [^\n]*\}\n/)) return install.slice(start + 1, install.indexOf('\n', start + 1) + 1);
  return install.slice(start + 1, install.indexOf('\n}\n', start) + 3);
};
// The plugin's package folder (#3206), as the installer names it once for every function.
const pluginPackage = `${/^plugin_package=.*$/m.exec(install)[0]}\n`;
const helpers = `engine_template=scripts/engine-template.yml\n${pluginPackage}` + ['engine_folder', 'sandbox_container', 'exit_container', 'screen_driver_container', 'exit_network', 'work_volume', 'old_work_volume', 'work_network', 'host_key_volume',
  'engine_names', 'work_sandbox_ref', 'plugin_release_revision', 'engine_plugin_revision', 'engine_named_files_revision', 'set_engine_line', 'engine_line', 'engine_template_of', 'previous_engine_kept', 'refuse_plugin_not_one_release', 'clear_lock_folder',
  'keep_previous_engine', 'keep_previous_release', 'keep_sandbox_parts', 'previous_engine_files_back', 'previous_engine_files_kept_back', 'new_engine_files_removed', 'remove_new_sandbox_parts'].map(fn).join('');

// The stand-in: `volume ls`, `network ls`, `inspect`, `rm` over two files, every call written to a log on one line, and a failing
// listing when LIST_FAILS is set, a refused removal when RM_FAILS is. `run` is only the key removal, logged with its volume.
const fakeDocker = `
docker() {
  { printf '%s' "$*" | tr '\\n' ' '; printf '\\n'; } >> "$state/log"
  case "$1 $2" in 'volume rm'|'network rm') [ -z "\${RM_FAILS:-}" ] || return 1;; esac
  case "$1 $2" in
    'volume ls') [ -z "\${LIST_FAILS:-}" ] || return 1; cat "$state/volumes";;
    'network ls') cat "$state/networks";;
    'volume inspect') grep -qxF "$3" "$state/volumes";;
    'network inspect') grep -qxF "$3" "$state/networks";;
    'volume rm') shift 2; for gone in "$@"; do grep -vxF "$gone" "$state/volumes" > "$state/next" || true; mv "$state/next" "$state/volumes"; done;;
    'network rm') grep -vxF "$3" "$state/networks" > "$state/next" || true; mv "$state/next" "$state/networks";;
    *) return 0;;
  esac
}
`;

function installFolder(t, { volumes, networks, engines }) {
  const dir = mkdtempSync(join(tmpdir(), 'gtmworks-rollback-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, 'state'));
  mkdirSync(join(dir, '.install-lock'));
  mkdirSync(join(dir, 'scripts'));
  writeFileSync(join(dir, 'scripts/engine-template.yml'), 'services: {}\n');
  writeFileSync(join(dir, 'state/volumes'), volumes.map(line => `${line}\n`).join(''));
  writeFileSync(join(dir, 'state/networks'), networks.map(line => `${line}\n`).join(''));
  writeFileSync(join(dir, 'state/log'), '');
  for (const [slug, volume] of Object.entries(engines)) {
    mkdirSync(join(dir, '.engines', slug), { recursive: true });
    writeFileSync(join(dir, '.engines', slug, '.env'), `ENGINE_VOLUME=${volume}\n`);
  }
  const run = (body, env = {}) => spawnSync('sh', ['-c', `state="$PWD/state"\nnode_image=node:test\n${fakeDocker}${helpers}${body}`],
    { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
  const read = file => readFileSync(join(dir, 'state', file), 'utf8').split('\n').filter(Boolean);
  const make = (volumesMade, networksMade) => {
    writeFileSync(join(dir, 'state/volumes'), [...read('volumes'), ...volumesMade].map(line => `${line}\n`).join(''));
    writeFileSync(join(dir, 'state/networks'), [...read('networks'), ...networksMade].map(line => `${line}\n`).join(''));
  };
  // sandbox_keys names each Engine whose key this run made.
  const keysMade = slugs => writeFileSync(join(dir, '.install-lock/sandbox-keys-made'), slugs.map(slug => `${slug}\n`).join(''));
  return { dir, run, read, make, keysMade };
}

const madeFor = slug => [[`gtmworks-work-${slug}`, `gtmworks-sandbox-hostkey-${slug}`], [`gtmworks-work-${slug}`, `gtmworks-exit-${slug}`]];

// The release the files on disk are: the plugin package whose plugin.yaml states its revision (#3206) and the revision
// each Engine's own file names (#1056). An update killed hard leaves the two of another release's.
const pluginYaml = revision => `name: gtmworks\ndescription: "gtmworks: its tools. Revision ${revision}."\n`;
const packageOnDisk = install => join(install.dir, '.engines/.gtmworks-plugin');
const releaseOnDisk = (install, { plugin, engines }) => {
  mkdirSync(packageOnDisk(install), { recursive: true });
  writeFileSync(join(packageOnDisk(install), 'plugin.yaml'), pluginYaml(plugin));
  for (const [name, revision] of Object.entries(engines)) writeFileSync(join(install.dir, `.engines/${name}/.env`), `ENGINE_PLUGIN_REVISION=${revision}\n`);
};
// The snapshot an update keeps under .install-lock/previous-engine before anything replaces its files (#554, #1056,
// #3206): the Engine files, the plugin its template mounts, the package it mounts and each Engine's revision.
const keptSnapshot = (install, { plugin, engines }) => {
  const kept = join(install.dir, '.install-lock/previous-engine');
  for (const folder of ['gtmworks-plugin', 'gtmworks-plugin-package']) {
    mkdirSync(join(kept, folder), { recursive: true });
    writeFileSync(join(kept, `${folder}/plugin.yaml`), pluginYaml(plugin));
  }
  writeFileSync(join(kept, 'engine-template.yml'), 'services: {}\n');
  writeFileSync(join(kept, 'plugin-kept'), '');
  writeFileSync(join(kept, 'plugin-revisions'), Object.entries(engines).map(([name, revision]) => `${name}=${revision}\n`).join(''));
};

test('an update from a release before the work sandbox removes every sandbox volume, network and key it made', t => {
  const install = installFolder(t, {
    volumes: ['gtmworks-install_hermes', 'gtmworks-engine-acme'],
    networks: ['gtmworks-engine-first', 'gtmworks-engine-acme', 'gtmworks-install_default'],
    engines: { first: 'gtmworks-install_hermes', acme: 'gtmworks-engine-acme' },
  });
  const kept = install.run('keep_previous_engine');
  assert.equal(kept.status, 0, kept.stderr);
  // The update made the first Company's sandbox whole and began the second's before its sandbox did not start.
  install.make([...madeFor('first')[0], ...madeFor('acme')[0]], [...madeFor('first')[1], ...madeFor('acme')[1]]);
  install.keysMade(['first', 'acme']);
  const removed = install.run('remove_new_sandbox_parts');
  assert.equal(removed.status, 0, removed.stderr);
  assert.equal(removed.stderr, '');
  assert.deepEqual(install.read('volumes'), ['gtmworks-install_hermes', 'gtmworks-engine-acme']);
  assert.deepEqual(install.read('networks'), ['gtmworks-engine-first', 'gtmworks-engine-acme', 'gtmworks-install_default']);
  const log = install.read('log');
  // Each Company's sandbox and exit go, and the key each Engine's volume got is taken out of it.
  assert.ok(log.includes('rm -f gtmworks-sandbox-first gtmworks-exit-first gtmworks-screen-driver-first'), log.join('\n'));
  assert.ok(log.includes('rm -f gtmworks-sandbox-acme gtmworks-exit-acme gtmworks-screen-driver-acme'), log.join('\n'));
  for (const volume of ['gtmworks-install_hermes', 'gtmworks-engine-acme']) {
    const wipe = log.find(line => line.startsWith('run ') && line.includes(`-v ${volume}:/data `));
    assert.ok(wipe, `the key in ${volume}`);
    assert.match(wipe, /rm -rf \/data\/ssh/);
    assert.match(wipe, /\[sandbox\\\]:2222/);
  }
});

test('what the install had before the update stays, and a key this update made goes even beside an old work folder', t => {
  // An earlier failed update left the first Company's work folder and networks; this update made the second's, and a key
  // in each Engine's volume.
  const install = installFolder(t, {
    volumes: ['gtmworks-install_hermes', 'gtmworks-engine-acme', ...madeFor('first')[0]],
    networks: ['gtmworks-engine-first', 'gtmworks-engine-acme', ...madeFor('first')[1]],
    engines: { first: 'gtmworks-install_hermes', acme: 'gtmworks-engine-acme' },
  });
  assert.equal(install.run('keep_previous_engine').status, 0);
  install.make(madeFor('acme')[0], madeFor('acme')[1]);
  install.keysMade(['first', 'acme']);
  const removed = install.run('remove_new_sandbox_parts');
  assert.equal(removed.status, 0, removed.stderr);
  assert.deepEqual(install.read('volumes'), ['gtmworks-install_hermes', 'gtmworks-engine-acme', ...madeFor('first')[0]]);
  assert.deepEqual(install.read('networks'), ['gtmworks-engine-first', 'gtmworks-engine-acme', ...madeFor('first')[1]]);
  const log = install.read('log');
  for (const volume of ['gtmworks-install_hermes', 'gtmworks-engine-acme']) {
    assert.ok(log.some(line => line.startsWith('run ') && line.includes(`-v ${volume}:/data node:test `)), `the key this update made in ${volume} goes, with the node image`);
  }
});

test('a key the Engine had before the update stays', t => {
  const install = installFolder(t, { volumes: ['gtmworks-install_hermes'], networks: [], engines: { first: 'gtmworks-install_hermes' } });
  assert.equal(install.run('keep_previous_engine').status, 0);
  install.make(madeFor('first')[0], madeFor('first')[1]);
  install.keysMade([]);
  assert.equal(install.run('remove_new_sandbox_parts').status, 0);
  assert.deepEqual(install.read('volumes'), ['gtmworks-install_hermes']);
  assert.ok(!install.read('log').some(line => line.startsWith('run ')), 'no key is taken out');
});

test('a previous release that runs sandboxes keeps every part it has just started its own from', t => {
  const install = installFolder(t, { volumes: ['gtmworks-install_hermes'], networks: [], engines: { first: 'gtmworks-install_hermes' } });
  writeFileSync(join(install.dir, '.work-sandbox-image'), 'gtmworks-work-sandbox:local\n');
  assert.equal(install.run('keep_previous_engine').status, 0);
  install.make(madeFor('first')[0], madeFor('first')[1]);
  install.keysMade(['first']);
  assert.equal(install.run('remove_new_sandbox_parts').status, 0);
  assert.deepEqual(install.read('volumes'), ['gtmworks-install_hermes', ...madeFor('first')[0]]);
  assert.deepEqual(install.read('networks'), madeFor('first')[1]);
  assert.ok(!install.read('log').some(line => /^(rm|run|volume rm|network rm) /.test(line)), install.read('log').join('\n'));
});

test('what Docker will not remove is named, with how to remove it', t => {
  const install = installFolder(t, { volumes: ['gtmworks-install_hermes'], networks: [], engines: { first: 'gtmworks-install_hermes' } });
  assert.equal(install.run('keep_previous_engine').status, 0);
  install.make(madeFor('first')[0], madeFor('first')[1]);
  const removed = install.run('remove_new_sandbox_parts', { RM_FAILS: '1' });
  assert.equal(removed.status, 0);
  assert.match(removed.stderr, /could not all be removed, and an update run again keeps it as it is: remove the volume gtmworks-work-first \(docker volume rm gtmworks-work-first\),/);
  assert.match(removed.stderr, /the network gtmworks-exit-first \(docker network rm gtmworks-exit-first\); then run the update again\./);
});

test('a work folder and its work network share a name, and each is told apart', t => {
  // The install had the work network of a Company but not its work folder.
  const install = installFolder(t, {
    volumes: ['gtmworks-install_hermes'],
    networks: ['gtmworks-work-first'],
    engines: { first: 'gtmworks-install_hermes' },
  });
  assert.equal(install.run('keep_previous_engine').status, 0);
  install.make(['gtmworks-work-first'], []);
  assert.equal(install.run('remove_new_sandbox_parts').status, 0);
  assert.deepEqual(install.read('volumes'), ['gtmworks-install_hermes']);
  assert.deepEqual(install.read('networks'), ['gtmworks-work-first']);
});

test('nothing is removed without a list, and a list Docker cannot give stops the update', t => {
  const install = installFolder(t, { volumes: [...madeFor('first')[0]], networks: [...madeFor('first')[1]], engines: { first: 'gtmworks-install_hermes' } });
  const unlisted = install.run('remove_new_sandbox_parts');
  assert.equal(unlisted.status, 0, unlisted.stderr);
  assert.deepEqual(install.read('volumes'), madeFor('first')[0]);
  assert.deepEqual(install.read('networks'), madeFor('first')[1]);
  const failed = install.run('keep_previous_engine', { LIST_FAILS: '1' });
  assert.notEqual(failed.status, 0, 'an update whose sandbox parts cannot be listed does not begin');
});

test('the rollback removes the new sandbox parts after the previous Engines start again', () => {
  const restore = fn('restore_previous_engine');
  const start = restore.indexOf('engine "$name" up -d --remove-orphans');
  const cleanup = restore.indexOf('remove_new_sandbox_parts');
  assert.ok(start >= 0 && cleanup >= 0, 'the rollback starts the Engines and removes the new parts');
  assert.ok(start < cleanup);
});

// #3358: an update killed hard after its files are on disk but before its Engines start must not make the update run
// after it keep those files as "the previous release": a rollback would start the Engines with plugin files that are not
// the ones their own files name. The snapshot the killed update took stays while it is the release those Engines run.
test('a retried update keeps the release its Engines run, and a rollback brings back the plugin its files name', t => {
  const install = installFolder(t, { volumes: [], networks: [], engines: { first: 'gtmworks-engine-first', acme: 'gtmworks-engine-acme' } });
  releaseOnDisk(install, { plugin: 'aaaaaaaaaaaa', engines: { first: 'aaaaaaaaaaaa', acme: 'aaaaaaaaaaaa' } });
  const kept = install.run('keep_previous_engine');
  assert.equal(kept.status, 0, kept.stderr);
  // The update that was killed had its own plugin and Engine files on disk, and its revision in no Engine's file yet.
  releaseOnDisk(install, { plugin: 'bbbbbbbbbbbb', engines: {} });
  writeFileSync(join(install.dir, 'scripts/engine-template.yml'), 'services: { this-release: {} }\n');
  const retried = install.run('keep_previous_engine');
  assert.equal(retried.status, 0, retried.stderr);
  assert.deepEqual(readFileSync(join(install.dir, '.install-lock/previous-engine/plugin-revisions'), 'utf8').split('\n').filter(Boolean).sort(),
    ['acme=aaaaaaaaaaaa', 'first=aaaaaaaaaaaa'], 'the snapshot stays the release those Engines run');
  assert.equal(readFileSync(join(install.dir, '.install-lock/previous-engine/gtmworks-plugin-package/plugin.yaml'), 'utf8'), pluginYaml('aaaaaaaaaaaa'), 'with the package they loaded');
  const back = install.run('previous_engine_files_back');
  assert.equal(back.status, 0, back.stderr);
  assert.equal(readFileSync(join(packageOnDisk(install), 'plugin.yaml'), 'utf8'), pluginYaml('aaaaaaaaaaaa'), "the rollback brings back the package the Engines' files name");
  for (const name of ['first', 'acme']) assert.match(readFileSync(join(install.dir, `.engines/${name}/.env`), 'utf8'), /^ENGINE_PLUGIN_REVISION=aaaaaaaaaaaa$/m);
  assert.equal(readFileSync(join(install.dir, 'scripts/engine-template.yml'), 'utf8'), 'services: {}\n', 'and the Engine files it kept');
});

// #4499: the mounted files' revision says it as the plugin's does. An update that changed only a managed setting and got as
// far as every Engine's file is the release on disk, so the next update keeps that one, not the one before it.
test('a snapshot whose mounted files are not the ones the Engines\' files name is taken again, plugin the same or not', t => {
  const install = installFolder(t, { volumes: [], networks: [], engines: { first: 'gtmworks-engine-first' } });
  releaseOnDisk(install, { plugin: 'aaaaaaaaaaaa', engines: { first: 'aaaaaaaaaaaa' } });
  const settings = (text, revision) => {
    writeFileSync(join(install.dir, 'scripts/engine-managed.yml'), text);
    writeFileSync(join(install.dir, '.engines/first/.env'), `ENGINE_PLUGIN_REVISION=aaaaaaaaaaaa\nENGINE_FILES_REVISION=${revision}\n`);
  };
  const kept = () => readFileSync(join(install.dir, '.install-lock/previous-engine/engine-managed.yml'), 'utf8');
  settings('one\n', '1-1');
  assert.equal(install.run('keep_previous_engine').status, 0);
  // Its files on disk and no Engine's file written yet: the snapshot is still what the Engines run.
  settings('two\n', '1-1');
  assert.equal(install.run('keep_previous_engine').status, 0);
  assert.equal(kept(), 'one\n');
  settings('two\n', '2-2');
  assert.equal(install.run('keep_previous_engine').status, 0);
  assert.equal(kept(), 'two\n');
  // A snapshot an installer from before #4499 left holds no revision of these files, and stays by the plugin's alone.
  rmSync(join(install.dir, '.install-lock/previous-engine/files-revisions'));
  settings('three\n', '3-3');
  assert.equal(install.run('keep_previous_engine').status, 0);
  assert.equal(kept(), 'two\n');
});

test('an update killed while it wrote the Engines\' revisions stops the retry before it changes anything', t => {
  const install = installFolder(t, { volumes: [], networks: [], engines: { first: 'gtmworks-engine-first', acme: 'gtmworks-engine-acme' } });
  releaseOnDisk(install, { plugin: 'aaaaaaaaaaaa', engines: { first: 'aaaaaaaaaaaa', acme: 'aaaaaaaaaaaa' } });
  assert.equal(install.run('keep_previous_engine').status, 0);
  const kept = readFileSync(join(install.dir, '.install-lock/previous-engine/plugin-revisions'), 'utf8');
  // The update that was killed copied its plugin and wrote the first Engine's file, and stopped before the second's.
  releaseOnDisk(install, { plugin: 'bbbbbbbbbbbb', engines: { first: 'bbbbbbbbbbbb' } });
  const retried = install.run('release_image=; keep_previous_engine');
  assert.notEqual(retried.status, 0, 'two releases on disk are never kept as one');
  assert.match(retried.stderr, /The files on disk are not one release: \.engines\/(acme|first)\/\.env names the plugin revision aaaaaaaaaaaa, and the plugin package on disk states bbbbbbbbbbbb\. Nothing was changed\./);
  assert.match(retried.stderr, /Run the install command \(sh scripts\/install\.sh\) to finish the files on disk, or restore a backup \(sh scripts\/install\.sh restore <archive>\), then run the update again\./);
  assert.equal(readFileSync(join(install.dir, '.install-lock/previous-engine/plugin-revisions'), 'utf8'), kept, 'the snapshot is left as it was');
  assert.equal(readFileSync(join(install.dir, '.install-lock/previous-engine/gtmworks-plugin-package/plugin.yaml'), 'utf8'), pluginYaml('aaaaaaaaaaaa'));
  // The same for the mounted files' revision (#4499), the plugin of both releases one.
  releaseOnDisk(install, { plugin: 'aaaaaaaaaaaa', engines: {} });
  for (const [name, revision] of [['first', '2-2'], ['acme', '1-1']]) writeFileSync(join(install.dir, `.engines/${name}/.env`), `ENGINE_PLUGIN_REVISION=aaaaaaaaaaaa\nENGINE_FILES_REVISION=${revision}\n`);
  const settings = install.run('release_image=; keep_previous_engine');
  assert.notEqual(settings.status, 0);
  assert.match(settings.stderr, /The files on disk are not one release: the Engines' files in \.engines name different revisions of the settings the Engines mount\. Nothing was changed\./);
  assert.equal(readFileSync(join(install.dir, '.install-lock/previous-engine/plugin-revisions'), 'utf8'), kept, 'the snapshot is left as it was');
  releaseOnDisk(install, { plugin: 'bbbbbbbbbbbb', engines: { first: 'bbbbbbbbbbbb', acme: 'aaaaaaaaaaaa' } });
  // A release install holds its own install.sh where it stands: the sentence names that one, not a checkout's (#3358).
  const release = install.run('release_image=gtmworks:latest@sha256:0123456789abcdef; keep_previous_engine');
  assert.notEqual(release.status, 0);
  assert.match(release.stderr, /Run the install command \(sh install\.sh\) to finish the files on disk, or restore a backup \(sh install\.sh restore <archive>\)/);
});

// A retried update only ever meets that snapshot if it outlives the run that took it: startup and cleanup both clear
// .install-lock, and a hard kill runs no cleanup at all. The installer's own entrypoint runs here, as the updater's
// minute tick does, so the folder is read after a real startup and a real exit.
test('a run of the installer keeps the release a killed update left for its retry, and the retry keeps it', t => {
  const install = installFolder(t, { volumes: [], networks: [], engines: { first: 'gtmworks-engine-first' } });
  copyFileSync('scripts/install.sh', join(install.dir, 'scripts/install.sh'));
  releaseOnDisk(install, { plugin: 'aaaaaaaaaaaa', engines: { first: 'aaaaaaaaaaaa' } });
  keptSnapshot(install, { plugin: 'aaaaaaaaaaaa', engines: { first: 'aaaaaaaaaaaa' } });
  writeFileSync(join(install.dir, '.install-lock/sandbox-keys-made'), 'first\n');
  const tick = () => spawnSync('sh', ['scripts/install.sh', 'disks'], { cwd: install.dir, encoding: 'utf8' });
  for (const attempt of [1, 2]) {
    const ran = tick();
    assert.equal(ran.status, 0, ran.stderr);
    assert.equal(readFileSync(join(install.dir, '.install-lock/previous-engine/plugin-revisions'), 'utf8'), 'first=aaaaaaaaaaaa\n', `run ${attempt} keeps the release the retry goes back to`);
    assert.equal(readFileSync(join(install.dir, '.install-lock/previous-engine/gtmworks-plugin-package/plugin.yaml'), 'utf8'), pluginYaml('aaaaaaaaaaaa'), `run ${attempt} keeps its package`);
    assert.equal(existsSync(join(install.dir, '.install-lock/sandbox-keys-made')), false, `run ${attempt} takes the rest of the scratch folder`);
  }
  // The update killed hard had its own package and Engine files on disk: the retry keeps the release those Engines run.
  releaseOnDisk(install, { plugin: 'bbbbbbbbbbbb', engines: {} });
  const retried = install.run('keep_previous_engine');
  assert.equal(retried.status, 0, retried.stderr);
  assert.equal(readFileSync(join(install.dir, '.install-lock/previous-engine/plugin-revisions'), 'utf8'), 'first=aaaaaaaaaaaa\n', 'the snapshot is not taken again from the files that update left');
  assert.equal(readFileSync(join(install.dir, '.install-lock/previous-engine/gtmworks-plugin-package/plugin.yaml'), 'utf8'), pluginYaml('aaaaaaaaaaaa'));
  assert.equal(readFileSync(join(packageOnDisk(install), 'plugin.yaml'), 'utf8'), pluginYaml('bbbbbbbbbbbb'), 'the files on disk are left as that update wrote them');
});

test('a run that is not an update or an install leaves the snapshot a killed update kept, and one either of them drops it', t => {
  const install = installFolder(t, { volumes: [], networks: [], engines: { first: 'gtmworks-engine-first' } });
  releaseOnDisk(install, { plugin: 'aaaaaaaaaaaa', engines: { first: 'aaaaaaaaaaaa' } });
  keptSnapshot(install, { plugin: 'aaaaaaaaaaaa', engines: { first: 'aaaaaaaaaaaa' } });
  writeFileSync(join(install.dir, '.install-lock/sandbox-keys-made'), 'first\n');
  const kept = install.run('clear_lock_folder keep');
  assert.equal(kept.status, 0, kept.stderr);
  assert.equal(existsSync(join(install.dir, '.install-lock/previous-engine/plugin-revisions')), true, 'a tick or a backup keeps the release the retry goes back to');
  assert.equal(existsSync(join(install.dir, '.install-lock/sandbox-keys-made')), false);
  // An update or an install run replaces that release, or puts it back, so nothing of its scratch folder stays.
  const replaced = install.run('clear_lock_folder');
  assert.equal(replaced.status, 0, replaced.stderr);
  assert.equal(existsSync(join(install.dir, '.install-lock')), false);
  keptSnapshot(install, { plugin: 'aaaaaaaaaaaa', engines: { first: 'aaaaaaaaaaaa' } });
  const none = install.run('clear_lock_folder');
  assert.equal(none.status, 0, none.stderr);
  assert.equal(existsSync(join(install.dir, '.install-lock')), false, 'no snapshot is kept when the folder was just made');
});

// #1056: a rollback repeated after its Engines start must not replace the plugin folder they bind-mount: a replaced
// folder leaves their mount on the old one, where the previous plugin's files are not.
test('a repeated rollback writes the previous plugin into the folder itself, not over it', t => {
  const dir = mkdtempSync(join(tmpdir(), 'gtmworks-plugin-rollback-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, '.engines/first'), { recursive: true });
  writeFileSync(join(dir, '.engines/first/.env'), 'ENGINE_PLUGIN_REVISION=newer\n');
  mkdirSync(join(dir, '.install-lock/previous-engine/gtmworks-plugin'), { recursive: true });
  writeFileSync(join(dir, '.install-lock/previous-engine/gtmworks-plugin/__init__.py'), 'previous\n');
  writeFileSync(join(dir, '.install-lock/previous-engine/plugin-kept'), '');
  writeFileSync(join(dir, '.install-lock/previous-engine/plugin-revisions'), 'first=older\n');
  mkdirSync(join(dir, 'lib/engine/gtmworks-plugin'), { recursive: true });
  writeFileSync(join(dir, 'lib/engine/gtmworks-plugin/__init__.py'), 'newer\n');
  writeFileSync(join(dir, 'lib/engine/gtmworks-plugin/new-only.py'), 'newer\n');
  const folder = join(dir, 'lib/engine/gtmworks-plugin');
  const mounted = statSync(folder).ino;
  const restore = () => spawnSync('sh', ['-c',
    `${pluginPackage}${fn('engine_folder')}${fn('engine_names')}${fn('set_engine_line')}${fn('previous_engine_files_kept_back')}previous_engine_files_kept_back`],
  { cwd: dir, encoding: 'utf8' });
  for (const attempt of [1, 2]) {
    const done = restore();
    assert.equal(done.status, 0, done.stderr);
    assert.equal(statSync(folder).ino, mounted, `run ${attempt} keeps the folder an Engine mounts`);
    assert.equal(readFileSync(join(folder, '__init__.py'), 'utf8'), 'previous\n', `run ${attempt} brings the previous plugin`);
  }
  assert.equal(existsSync(join(folder, 'new-only.py')), false, "this release's files do not stay beside the previous plugin");
  assert.equal(readFileSync(join(dir, '.engines/first/.env'), 'utf8'), 'ENGINE_PLUGIN_REVISION=older\n', 'the previous revision is back');
});

test('a key made before a later step of its preparation failed is still named, so the rollback takes it out', t => {
  const dir = mkdtempSync(join(tmpdir(), 'gtmworks-keys-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  mkdirSync(join(dir, '.install-lock'));
  mkdirSync(join(dir, '.engines/acme'), { recursive: true });
  writeFileSync(join(dir, '.engines/acme/.env'), 'ENGINE_VOLUME=gtmworks-engine-acme\n');
  writeFileSync(join(dir, '.work-sandbox-image'), 'gtmworks-work-sandbox:local\n');
  // The key is made, then the host key cannot be written: the container prints `made` and fails.
  const docker = `docker() { case "$1" in run) echo made; return 1;; *) return 0;; esac; }\n`;
  const result = spawnSync('sh', ['-c', `${docker}${fn('engine_folder')}${fn('work_volume')}${fn('host_key_volume')}${fn('work_sandbox_ref')}${fn('engine_line')}${fn('engine_sandbox_ref')}${fn('sandbox_keys')}sandbox_keys acme`], { cwd: dir, encoding: 'utf8' });
  assert.notEqual(result.status, 0, 'the preparation still fails');
  assert.equal(readFileSync(join(dir, '.install-lock/sandbox-keys-made'), 'utf8'), 'acme\n');
});

// #507: the work disks an update made (each moving its Company's previous work folder in) go when the update goes back,
// with their volumes, once that Company's Engine and sandbox of this release no longer hold them; the previous release
// runs on the work folder it had, and the next update moves it again. A disk the install had before stays.
test('a failed update removes the work disks it made, and only those, through the helper', t => {
  const install = installFolder(t, {
    volumes: ['gtmworks-folder-first', 'gtmworks-home-first', 'gtmworks-folder-acme', 'gtmworks-home-acme', 'gtmworks-folder-kept'],
    networks: [],
    engines: { first: 'gtmworks-install_hermes', acme: 'gtmworks-engine-acme', kept: 'gtmworks-engine-kept' },
  });
  writeFileSync(join(install.dir, '.work-sandbox-image'), 'gtmworks-work-sandbox:local\n');
  for (const slug of ['first', 'acme', 'kept']) mkdirSync(join(install.dir, '.work-disks', slug, 'fs'), { recursive: true });
  writeFileSync(join(install.dir, '.install-lock/work-disks-made'), 'first\nacme\nfirst\n');
  const disks = ['engine_project', 'home_volume', 'old_work_volume', 'work_disk_folder', 'work_disk', 'remove_work_disk', 'remove_new_work_disks'].map(fn).join('');
  const removed = install.run(`${disks}remove_new_work_disks`);
  assert.equal(removed.status, 0, removed.stderr);
  const log = install.read('log');
  for (const slug of ['first', 'acme']) {
    const stopped = log.indexOf(`rm -f gtmworks-engine-${slug} gtmworks-sandbox-${slug}`);
    const helper = log.findIndex(line => line.includes(`--entrypoint /usr/local/bin/work-disk -v ${install.dir}/.work-disks/${slug}:/disk gtmworks-work-sandbox:local remove ${install.dir}/.work-disks/${slug}`));
    assert.ok(stopped >= 0 && helper > stopped, log.join('\n'));
    assert.equal(log.filter(line => line.includes(`local remove ${install.dir}/.work-disks/${slug}`)).length, 1, 'each disk is removed once');
  }
  assert.deepEqual(install.read('volumes'), ['gtmworks-folder-kept']);
  assert.equal(log.some(line => line.includes('.work-disks/kept')), false, 'the disk the install had stays');
  assert.equal(spawnSync('test', ['-e', join(install.dir, '.work-disks/first')]).status, 1, 'the removed disk leaves no folder');
  assert.equal(spawnSync('test', ['-e', join(install.dir, '.install-lock/work-disks-made')]).status, 1);
});
