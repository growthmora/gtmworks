import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, copyFileSync, rmSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { repository } from '../lib/repository.mjs';

// #554: an update copies the target release's files, its Engine files (scripts/engine-*) among them, before it applies
// its migrations. One that fails before its Engines start leaves the previous release serving, and its own Engine files
// back on disk: that release's `company add` and restore, and the next update's keep_previous_engine, read them. The
// whole installer runs here, as a source update and as a release update, against a stand-in for Docker.

const previous = { 'engine-template.yml': 'services: {} # previous\n', 'engine-managed.yml': 'previous managed\n' };
// The release the update brings: its template changed, one file the previous release had is gone, one is new.
const next = { 'engine-template.yml': 'services: {} # next\n', 'engine-listener-address.sh': 'next listener\n' };

const engineFiles = directory => Object.fromEntries(readdirSync(join(directory, 'scripts'), { withFileTypes: true }).filter(entry => entry.name.startsWith('engine-'))
  .map(entry => [entry.name, entry.isDirectory() ? 'a folder' : readFileSync(join(directory, 'scripts', entry.name), 'utf8')]));

// Each failure is one stand-in step that exits non-zero; every other Docker call answers as a healthy install does.
const docker = `#!/bin/sh
printf '%s\\n' "$*" >> "$COMMANDS"
case "$*" in
 # The worker's first pass without an error, which the install waits for (#3079).
 *' ps -q --status running worker') echo worker-id;;
 *'logs --since'*) echo 'worker: first pass finished (Plan board mentions)';;
  *'.State.Health.Status'*) echo healthy;;
  *'/data/ssh/id_ed25519'*) printf 'client ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIclient\\nhost ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIhost\\n';;
  *'cp -R /app/install/.'*) sh "$BRING_NEXT";;
  *alpine:3.21*'Extracting update source'*) sh "$BRING_NEXT"; exit "\${EXTRACTION_EXIT:-0}";;
  *alpine:3.21*) exit 0;;
  # A machine that holds no image pulls each the release pins (#3195).
  'image inspect --format {{.Os}}/{{.Architecture}} '*) exit 1;;
  *'pull '*sandbox*) exit "\${SANDBOX_PULL_EXIT:-0}";;
  *'build --tag gtmworks-work-sandbox:local sandbox'*) exit "\${SANDBOX_BUILD_EXIT:-0}";;
  *'nginx -t'*) exit "\${GATEWAY_CONFIG_EXIT:-0}";;
  *'count(*) from public.companies'*) echo 1;;
  *'agents shape'*) echo new;; *'new profile agents'*) echo 0;;
 *'moved main agents'*) echo "\${MOVED_MAIN:-0}";; *'moved main companies'*) echo "\${MOVED_COMPANIES:-}";;
  *'exec -T db psql'*) cat > /dev/null; exit "\${MIGRATION_EXIT:-0}";;
  *'label=com.docker.compose.service=hermes'*) echo "\${OLD_HERMES:-}";;
  # The release's Engine that does not start restarts on its own, and Docker makes a bind source that is gone a folder.
  *'engine-first'*' up '*) if [ -n "\${RESTARTS:-}" ] && [ ! -e scripts/engine-listener-address.sh ]; then mkdir scripts/engine-listener-address.sh; fi
    # The release whose Engine does not start: the previous release's template starts its Engine again.
    if grep -q '# next' scripts/engine-*.yml 2> /dev/null; then exit "\${ENGINE_EXIT:-0}"; fi;;
esac
`;

function installFolder(t, mode, { before = 'engines', previousFiles = previous } = {}) {
  const directory = mkdtempSync(join(tmpdir(), `gtmworks-engine-files-${mode}-`));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  for (const folder of ['scripts', 'bin', 'lib', 'supabase/migrations', '.engines/first']) mkdirSync(join(directory, folder), { recursive: true });
  for (const file of ['install-nginx.conf', 'install-gateway-real-ip.sh']) copyFileSync(join('scripts', file), join(directory, 'scripts', file));
  for (const name of ['install-env.mjs', 'setup-code.mjs', 'setup-link.mjs', 'settings.mjs', 'supabase-settings.mjs']) copyFileSync(join('lib', name), join(directory, 'lib', name));
  // An install this release's shape already made: its first Company's Engine runs from its own folder.
  if (before === 'hermes') {
    // An install the release before one Engine per Company made: its key in .env.install, its one `hermes` Engine, and
    // no Engine files or Engine folder.
    writeFileSync(join(directory, '.env.install'), `existing secrets\nHERMES_API_KEY=${'k'.repeat(64)}\n`);
    rmSync(join(directory, '.engines'), { recursive: true });
  } else {
    writeFileSync(join(directory, '.env.install'), 'existing secrets\n');
    writeFileSync(join(directory, '.engines/first/.env'), `ENGINE_KEY=${'k'.repeat(64)}\nENGINE_VOLUME=gtmworks-install_hermes\n`);
    writeFileSync(join(directory, '.work-sandbox-image'), 'gtmworks-work-sandbox:local\n');
  }
  const kept = before === 'hermes' ? {} : previousFiles;
  writeFileSync(join(directory, 'supabase/migrations/001_first.sql'), 'select 1;');
  writeFileSync(join(directory, 'bin/docker'), docker, { mode: 0o755 });
  // What the update copies in: the target release's Engine files over the previous release's.
  const bring = join(directory, 'bring-next.sh');
  writeFileSync(bring, Object.entries(next).map(([name, text]) => `printf '%s' '${text}' > scripts/${name}\n`).join(''));
  // A folder Docker made at a bind source this release's Engine mounts: a stand-in for the restart the update cannot see.
  writeFileSync(bring, readFileSync(bring, 'utf8') + 'if [ -n "${BRING_FOLDER:-}" ]; then mkdir -p scripts/engine-codex-accounts.sh; fi\n');
  const installer = readFileSync('scripts/install.sh', 'utf8');
  let command;
  if (mode === 'release') {
    const image = `ghcr.io/${repository}:1.2.3@sha256:${'a'.repeat(64)}`;
    const sandboxImage = `ghcr.io/${repository}-sandbox:1.2.3@sha256:${'b'.repeat(64)}`;
    writeFileSync(join(directory, 'install.sh'), installer.replace('release_image=', 'release_image=' + image).replace('sandbox_image=', 'sandbox_image=' + sandboxImage));
    writeFileSync(join(directory, 'docker-compose.install.yml'), `name: gtmworks-install\nservices:\n  db:\n    image: ${image}\n`);
    command = ['install.sh', 'update'];
  } else {
    writeFileSync(join(directory, 'scripts/install.sh'), installer);
    // A source checkout names its owner in lib/repository.json (#1217), which the installer reads for a source update.
    mkdirSync(join(directory, 'lib'), { recursive: true });
    writeFileSync(join(directory, 'lib/repository.json'), readFileSync('lib/repository.json', 'utf8'));
    command = ['scripts/install.sh', 'update', 'main'];
  }
  const commands = join(directory, 'commands');
  const env = { ...process.env, PATH: `${directory}/bin:${process.env.PATH}`, COMMANDS: commands, BRING_NEXT: bring, GH_TOKEN: '' };
  const run = (extra = {}) => {
    writeFileSync(commands, '');
    for (const name of Object.keys(engineFiles(directory))) rmSync(join(directory, 'scripts', name), { recursive: true });
    for (const [name, text] of Object.entries(kept)) writeFileSync(join(directory, 'scripts', name), text);
    const result = spawnSync('sh', command, { cwd: directory, env: { ...env, ...extra }, encoding: 'utf8' });
    return { ...result, commands: readFileSync(commands, 'utf8').split('\n'), files: engineFiles(directory) };
  };
  return { directory, run };
}

const failures = {
  source: [['its migration', { MIGRATION_EXIT: '3' }, 3], ['its gateway check', { GATEWAY_CONFIG_EXIT: '5' }, 5],
    ['its sandbox image build', { SANDBOX_BUILD_EXIT: '6' }, 1], ['its unpacking', { EXTRACTION_EXIT: '9' }, 9]],
  release: [['its migration', { MIGRATION_EXIT: '3' }, 3], ['its gateway check', { GATEWAY_CONFIG_EXIT: '5' }, 5],
    ['its sandbox image pull', { SANDBOX_PULL_EXIT: '6' }, 1]],
};

for (const mode of ['source', 'release']) {
  for (const [step, failure, status] of failures[mode]) {
    test(`a ${mode} update that fails at ${step} leaves the previous release's own Engine files on disk`, t => {
      const install = installFolder(t, mode);
      const failed = install.run(failure);
      assert.equal(failed.status, status, failed.stderr);
      assert.deepEqual(failed.files, previous, 'each kept file is back and no file the update brought stays');
      assert.match(failed.stderr, /This update stopped before its Engines started: the previous release's own Engine files are back\./);
      assert.ok(!failed.commands.some(line => / up /.test(line) && /engine-first/.test(line)), 'no Engine was started');
      assert.equal(existsSync(join(install.directory, '.install-lock')), false);
      assert.equal(readFileSync(join(install.directory, '.work-sandbox-image'), 'utf8'), 'gtmworks-work-sandbox:local\n');
      const tagBack = failed.commands.filter(line => line === 'tag gtmworks-work-sandbox:local-previous gtmworks-work-sandbox:local');
      // Before the build a -previous image is an earlier run's, older than the one serving: its tag stays where it is.
      if (mode === 'release' || failure.GATEWAY_CONFIG_EXIT || failure.EXTRACTION_EXIT) assert.deepEqual(tagBack, [], failed.commands.join('\n'));
      if (mode === 'source' && failure.MIGRATION_EXIT) {
        // The source build rebuilt the sandbox tag before the migrations; the image the previous release's sandboxes run gets it back.
        const build = failed.commands.indexOf('build --tag gtmworks-work-sandbox:local sandbox');
        const back = failed.commands.lastIndexOf('tag gtmworks-work-sandbox:local-previous gtmworks-work-sandbox:local');
        assert.ok(build >= 0 && back > build, failed.commands.join('\n'));
      }
    });
  }

  test(`a ${mode} update whose Engines started keeps this release's Engine files`, t => {
    const install = installFolder(t, mode);
    const updated = install.run();
    assert.equal(updated.status, 0, updated.stderr);
    assert.deepEqual(updated.files, { ...previous, ...next }, 'the update brought its own files over the previous ones');
    assert.doesNotMatch(updated.stderr, /Engine files are back/);
  });

  test(`a ${mode} update whose Engine does not start puts the previous release's own Engine files back`, t => {
    const install = installFolder(t, mode);
    const failed = install.run({ ENGINE_EXIT: '1', GTMWORKS_ENGINE_WAIT: '1' });
    assert.notEqual(failed.status, 0);
    assert.deepEqual(failed.files, previous);
    // The rollback put them back before it started the Engines from them, so the exit handler has nothing to do.
    assert.doesNotMatch(failed.stderr, /stopped before its Engines started/);
  });

  test(`a ${mode} rollback keeps this release's Engine files until every Engine runs from the previous ones`, t => {
    // The Engine this release's template made restarts while the rollback runs (CI's staged-update area): a file it
    // mounts taken away before the previous template replaced it comes back as a folder Docker made.
    const install = installFolder(t, mode);
    const failed = install.run({ ENGINE_EXIT: '1', GTMWORKS_ENGINE_WAIT: '1', RESTARTS: '1' });
    assert.notEqual(failed.status, 0);
    assert.deepEqual(failed.files, previous);
  });

  test(`a ${mode} rollback removes a folder Docker made where a file this release brought was`, t => {
    const install = installFolder(t, mode);
    // Docker made it before the rollback ran, from a restart of an Engine of this release.
    const failed = install.run({ ENGINE_EXIT: '1', GTMWORKS_ENGINE_WAIT: '1', BRING_FOLDER: '1' });
    assert.notEqual(failed.status, 0);
    assert.deepEqual(failed.files, previous);
  });

  // #1296: the release before one Engine per Company is refused before its update pulls or replaces anything, since this
  // release drops tables that install's backup cannot hold: its Engine is never stopped or started again, and no Engine
  // file of this release reaches its disk.
  test(`a ${mode} update of the release before one Engine per Company is refused before it changes anything`, t => {
    const install = installFolder(t, mode, { before: 'hermes' });
    const failed = install.run({ ENGINE_EXIT: '1', GTMWORKS_ENGINE_WAIT: '1', OLD_HERMES: 'old-hermes-1' });
    assert.notEqual(failed.status, 0);
    assert.match(failed.stderr, /This install still runs its one Engine in its old container[^\n]*update to v0\.3\.0 first/);
    assert.doesNotMatch(failed.stderr, /with its own Engines again/);
    assert.equal(failed.commands.some(command => /^(pull|stop|start) /.test(command)), false, failed.commands.join('\n'));
    assert.deepEqual(failed.files, {});
    assert.match(readFileSync(join(install.directory, '.env.install'), 'utf8'), /^HERMES_API_KEY=k{64}$/m);
  });
}

// #583: a release update removes the record of the release the install runs while the files on disk are its own. A
// rollback of its Engines records the previous release again, so that release's own installer backs up and restores
// without the update that just failed; a run that failed before its Engines started records none.
test('a release update of this release whose Engine does not start records the previous release again', t => {
  const install = installFolder(t, 'release', { before: 'engines' });
  const serving = `ghcr.io/${repository}:1.2.2@sha256:${'d'.repeat(64)}\n`;
  writeFileSync(join(install.directory, '.install-release'), serving);
  const failed = install.run({ ENGINE_EXIT: '1', GTMWORKS_ENGINE_WAIT: '1', OLD_HERMES: '' });
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /the previous release keeps serving, with its own Engines again/);
  assert.equal(readFileSync(join(install.directory, '.install-release'), 'utf8'), serving);
});

// #1296: the release before one Engine per Company is refused before the record is touched, so it keeps the release it runs.
test('a release update of the release before one Engine per Company keeps the release it records', t => {
  const install = installFolder(t, 'release', { before: 'hermes' });
  const serving = `ghcr.io/${repository}:1.2.2@sha256:${'d'.repeat(64)}\n`;
  writeFileSync(join(install.directory, '.install-release'), serving);
  const failed = install.run({ OLD_HERMES: 'old-hermes-1' });
  assert.notEqual(failed.status, 0);
  assert.match(failed.stderr, /update to v0\.3\.0 first/);
  assert.equal(readFileSync(join(install.directory, '.install-release'), 'utf8'), serving);
});

test('a release update that fails before its Engines start records no release', t => {
  const install = installFolder(t, 'release');
  writeFileSync(join(install.directory, '.install-release'), `ghcr.io/${repository}:1.2.2@sha256:${'d'.repeat(64)}\n`);
  const failed = install.run({ MIGRATION_EXIT: '3' });
  assert.equal(failed.status, 3, failed.stderr);
  assert.equal(existsSync(join(install.directory, '.install-release')), false);
});

// #4499: Compose does not see that a mounted file's content changed, so each Engine's own file names a digest of the
// files its template mounts, which the template puts in the Engine's environment, and Compose makes the Engine again.
const mounting = 'services:\n  engine:\n    volumes:\n      - ./engine-managed.yml:/etc/hermes/config.yaml:ro\n';
const settings = { 'engine-template.yml': mounting, 'engine-managed.yml': 'one: 1\n' };
const filesRevision = (install, name) => /^ENGINE_FILES_REVISION=(.*)$/m.exec(readFileSync(join(install.directory, `.engines/${name}/.env`), 'utf8'))?.[1];
const settingsInstall = (t, mode) => {
  const install = installFolder(t, mode, { previousFiles: settings });
  mkdirSync(join(install.directory, '.engines/second'));
  writeFileSync(join(install.directory, '.engines/second/.env'), `ENGINE_KEY=${'s'.repeat(64)}\nENGINE_VOLUME=gtmworks-engine-second\n`);
  return install;
};

for (const mode of ['source', 'release']) {
  test(`a ${mode} update that changes only a mounted Engine file names another revision in every Engine's file, and a rollback the previous one`, t => {
    const install = settingsInstall(t, mode);
    // The release that runs, installed over itself: its Engines' files name its own files' revision.
    writeFileSync(join(install.directory, 'bring-next.sh'), '');
    const same = install.run();
    assert.equal(same.status, 0, same.stderr);
    const before = filesRevision(install, 'first');
    assert.match(before, /^[0-9]+-[0-9]+$/);
    assert.equal(filesRevision(install, 'second'), before);

    writeFileSync(join(install.directory, 'bring-next.sh'), "printf 'one: 2 # next\\n' > scripts/engine-managed.yml\n");
    const failed = install.run({ ENGINE_EXIT: '1', GTMWORKS_ENGINE_WAIT: '1' });
    assert.notEqual(failed.status, 0);
    assert.deepEqual(failed.files, settings);
    for (const name of ['first', 'second']) assert.equal(filesRevision(install, name), before, `${name}'s file names the previous files again`);

    const updated = install.run();
    assert.equal(updated.status, 0, updated.stderr);
    const after = filesRevision(install, 'first');
    assert.match(after, /^[0-9]+-[0-9]+$/);
    assert.notEqual(after, before, 'the same template and another setting is another revision');
    assert.equal(filesRevision(install, 'second'), after);
  });
}

// #4492: an automatic update that moves the pages alone puts the release in place under Engines that go on running: each
// Company's Agents keep the files they run from, and take the release by themselves later (company-agents-update.test.mjs).
test('a release update of the pages alone starts no Engine and leaves each one its own files, with the release ready beside them', t => {
  const install = settingsInstall(t, 'release');
  const read = path => readFileSync(join(install.directory, path), 'utf8');
  writeFileSync(join(install.directory, 'bring-next.sh'), '');
  const same = install.run();
  assert.equal(same.status, 0, same.stderr);
  const [first, release] = [read('.engines/first/.env'), read('.engines/.release')];
  const template = /^ENGINE_TEMPLATE=(.*)$/m.exec(first)[1];
  assert.ok(release.trim().split('\n').every(line => first.split('\n').includes(line)), 'every Engine is of the release the install runs whole');

  writeFileSync(join(install.directory, 'bring-next.sh'), "printf 'one: 2 # next\\n' > scripts/engine-managed.yml\n");
  // One that fails says nothing of a release it did not become.
  const failed = install.run({ GTMWORKS_AGENTS_FOLLOW: 'yes', MIGRATION_EXIT: '3' });
  assert.equal(failed.status, 3, failed.stderr);
  assert.equal(read('.engines/.release'), release);

  const updated = install.run({ GTMWORKS_AGENTS_FOLLOW: 'yes' });
  assert.equal(updated.status, 0, updated.stderr);
  assert.deepEqual(updated.commands.filter(line => /--project-name gtmworks-engine-\S+ .* up /.test(line) || /^(stop|start|restart|rm) /.test(line) || / stop worker/.test(line)), []);
  assert.equal(read('.engines/first/.env'), first);
  assert.equal(read(join(template, '../engine-managed.yml')), 'one: 1\n', 'what a restart of the Engine by itself would read is what it runs');
  const waiting = /^ENGINE_TEMPLATE=(.*)$/m.exec(read('.engines/.release'))[1];
  assert.notEqual(waiting, template);
  assert.equal(read(join(waiting, '../engine-managed.yml')), 'one: 2 # next\n');
  assert.equal(read('scripts/engine-managed.yml'), 'one: 2 # next\n');

  // Any other update brings them all together, and the files nobody runs from go.
  const together = install.run();
  assert.equal(together.status, 0, together.stderr);
  for (const company of ['first', 'second']) assert.ok(read('.engines/.release').trim().split('\n').every(line => read(`.engines/${company}/.env`).includes(line)));
  assert.equal(existsSync(join(install.directory, template)), false);
});

test('every file the Engine template mounts from scripts/ is in the revision, which the Engine\'s environment holds', t => {
  const directory = mkdtempSync(join(tmpdir(), 'gtmworks-engine-revision-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  mkdirSync(join(directory, 'scripts'));
  const names = readdirSync('scripts').filter(name => name.startsWith('engine-') && name !== 'engine-template.yml');
  for (const name of [...names, 'engine-template.yml']) copyFileSync(join('scripts', name), join(directory, 'scripts', name));
  const installer = readFileSync('scripts/install.sh', 'utf8');
  const start = installer.indexOf('\nengine_files_revision() {');
  const body = installer.slice(start, installer.indexOf('\n}\n', start) + 3);
  const revision = () => {
    const ran = spawnSync('sh', ['-c', `engine_template=scripts/engine-template.yml\n${body}engine_files_revision`], { cwd: directory, encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    return ran.stdout.trim();
  };
  const seen = new Set([revision()]);
  for (const name of names) {
    writeFileSync(join(directory, 'scripts', name), `${readFileSync(join('scripts', name), 'utf8')}# another release\n`);
    seen.add(revision());
  }
  assert.equal(seen.size, names.length + 1, `each of ${names.join(', ')} changes it`);
  assert.match(readFileSync('scripts/engine-template.yml', 'utf8'), /^ {6}GTMWORKS_FILES_REVISION: \$\{ENGINE_FILES_REVISION:-none\}$/m);
});
