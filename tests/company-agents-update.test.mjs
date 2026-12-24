import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { repository } from '../lib/repository.mjs';

// #4492: one Company's Agents updated by themselves, `sh install.sh agents <Engine>`, as the updater runs it. The whole
// installer runs here as a release install with two Companies, against a stand-in for Docker that keeps each Company's
// Engine and work sandbox, and whether an Engine is held, in files. What the pinned Engine does under the hold is measured
// in docs/engine-probes/agents-update.md, and the whole of it on real containers by the install proof's
// company-agents area.

// A container is one line: the release its definition is of, its state. The Engine's definition is its template's path with
// the revisions its file names, the work sandbox's its image, as Compose hashes them.
const docker = `#!/bin/bash
state=$STATE; all="$*"
printf '%s\\n' "\${all//$'\\n'/ }" >> "$state/log"
cut() { if [ "\${CUT:-}" = "$1" ]; then kill -9 "$(cat "$state/pid")"; exit 1; fi; }
part_of() { local name=\${1#gtmworks-}; echo "$state/containers/$name"; }
case "$all" in
  'compose --project-name '*)
    company=\${3#gtmworks-engine-}; file=$5; template=$7; shift 7
    engine="$template $(sed -n 's/^ENGINE_PLUGIN_REVISION=//p; s/^ENGINE_FILES_REVISION=//p' "$file" | paste -sd ' ' -)"
    case "$1" in
      config) printf 'engine %s\\nsandbox %s\\n' "$(cksum <<< "$engine" | cut -d' ' -f1)" "$(cksum <<< "$SANDBOX_IMAGE" | cut -d' ' -f1)";;
      up)
        cut up-begins
        if grep -q '# does not start' "$template"; then echo "$engine|unhealthy" > "$state/containers/engine-$company"; exit 1; fi
        echo "$engine|running" > "$state/containers/engine-$company"
        cut engine-started
        echo "$SANDBOX_IMAGE|running" > "$state/containers/sandbox-$company"
        cut sandbox-started;;
    esac;;
  'exec -i -u hermes '*) cat > /dev/null; company=\${5#gtmworks-engine-}; touch "$state/held/$company"; cut held
    if [ -n "\${WORKS_ONCE_NEW:-}" ] && grep -q /new/ "$state/containers/engine-$company"; then echo working; exit 0; fi
    cat "$state/answers/$company" 2> /dev/null || echo held;;
  'exec -u hermes '*) [ -z "\${SSH_FAILS:-}" ] || exit 1;;
  'stop '*) sed -i 's/|.*/|exited/' "$(part_of "$2")"; cut stopped;;
  *'gtmworks is updating this Company'*) volume=\${6%%:*}; cut letting-go; rm -f "$state/held/\${volume#gtmworks-engine-}"; cut let-go;;
  'run '*'/data/ssh/id_ed25519'*) printf 'client key\\nhost key\\n';;
  'run '*'plugin-package-write.mjs manifest'*) printf 'Revision aaaaaaaaaaaa.\\n';;
  'image inspect '*) echo "id-of-\${!#}";;
  'inspect -f '*)
    file=$(part_of "$4"); [ -f "$file" ] || exit 1
    IFS='|' read -r made status < "$file"
    case "$3" in
      '{{.State.Status}}') echo "$status";;
      '{{.State.Running}}') [ "$status" = running ] && echo true || echo false;;
      '{{.State.Health.Status}}') [ "$status" = running ] && echo healthy || echo unhealthy;;
      '{{.Config.Image}}') echo image;;
      *Config.Env*) echo SSH_AUTHORIZED_KEY=key;;
      *config-hash*) echo "$(cksum <<< "$made" | cut -d' ' -f1) id-of-image $status 0 $([ "$status" = running ] && echo healthy || echo unhealthy)";;
    esac;;
  *) :;;
esac
exit 0
`.replaceAll('cut -d', '/usr/bin/cut -d');

const image = `ghcr.io/${repository}:main@sha256:${'a'.repeat(64)}`;
const sandboxImage = tag => `ghcr.io/${repository}-sandbox:main@sha256:${tag.repeat(64)}`;
const body = 'services:\n  engine:\n    image: hermes\n  sandbox:\n    mem_limit: ${SANDBOX_MEMORY:-2g}\n';
const folderOf = release => `.engines/.releases/${release}`;
const linesOf = (release, sandbox) => `ENGINE_PLUGIN_REVISION=${release}\nENGINE_FILES_REVISION=1\nENGINE_TEMPLATE=${folderOf(release)}/scripts/engine-template-1.yml\nENGINE_SANDBOX_IMAGE=${sandboxImage(sandbox)}\n`;
const [before, after] = [linesOf('old', 'b'), linesOf('new', 'c')];

/** An install whose pages run the new release and whose two Companies' Agents still run the one before. */
function twoCompanies(t, { template = body } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gtmworks-company-agents-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (path, text) => { mkdirSync(join(dir, path, '..'), { recursive: true }); writeFileSync(join(dir, path), text); };
  const read = path => readFileSync(join(dir, path), 'utf8');
  write('install.sh', readFileSync('scripts/install.sh', 'utf8').replace('release_image=\n', `release_image=${image}\n`).replace('sandbox_image=\n', `sandbox_image=${sandboxImage('c')}\n`));
  write('docker-compose.install.yml', `services:\n  web:\n    image: ${image}\n`);
  write('.install-release', `${image}\n`);
  write('.work-sandbox-image', `${sandboxImage('c')}\n`);
  write('scripts/engine-template.yml', template);
  write(`${folderOf('old')}/scripts/engine-template-1.yml`, body);
  write(`${folderOf('new')}/scripts/engine-template-1.yml`, template);
  write('.engines/.release', after);
  write('state/log', '');
  for (const folder of ['held', 'answers']) mkdirSync(join(dir, 'state', folder));
  for (const company of ['busy', 'idle']) {
    write(`.engines/${company}/.env`, `ENGINE_NAME=gtmworks-engine-${company}\nENGINE_KEY=${company}\nENGINE_VOLUME=gtmworks-engine-${company}\nSANDBOX_CPUS=1.5\n${before}`);
    write(`state/containers/engine-${company}`, `${folderOf('old')}/scripts/engine-template-1.yml old 1|running\n`);
    write(`state/containers/sandbox-${company}`, `${sandboxImage('b')}|running\n`);
  }
  write('bin/docker', docker);
  // The tries to reach a sandbox wait between them; nothing here needs the time.
  write('bin/sleep', '#!/bin/sh\n');
  for (const name of ['docker', 'sleep']) chmodSync(join(dir, 'bin', name), 0o755);
  const run = (words, env = {}) => {
    writeFileSync(join(dir, 'state/log'), '');
    const result = spawnSync('sh', ['-c', `echo $$ > state/pid; exec sh install.sh ${words}`], { cwd: dir, encoding: 'utf8',
      env: { ...process.env, PATH: `${dir}/bin:${process.env.PATH}`, STATE: join(dir, 'state'), GTMWORKS_ENGINE_WAIT: '1', ...env } });
    return { status: result.status, signal: result.signal, said: result.stdout, stderr: result.stderr, log: read('state/log').split('\n').filter(Boolean) };
  };
  // What each part of a Company runs, `old` or `new`, and whether it is held.
  const runs = company => {
    const [engine, sandbox] = ['engine', 'sandbox'].map(part => read(`state/containers/${part}-${company}`).trim().split('|'));
    const release = { engine: engine[0].includes('/new/') ? 'new' : 'old', sandbox: sandbox[0] === sandboxImage('c') ? 'new' : 'old' };
    assert.deepEqual([engine[1], sandbox[1]], ['running', 'running'], `${company} runs`);
    assert.equal(existsSync(join(dir, `.engines/${company}/.env.before`)), false, `nothing of ${company}'s update is left half done`);
    return { ...release, file: read(`.engines/${company}/.env`).endsWith(after) ? 'new' : 'old', held: existsSync(join(dir, 'state/held', company)) };
  };
  return { dir, write, read, run, runs };
}
const old = { engine: 'old', sandbox: 'old', file: 'old', held: false }, updated = { engine: 'new', sandbox: 'new', file: 'new', held: false };
const touched = log => log.filter(line => /^(stop |compose --project-name \S+ .* up )/.test(line));

test('an idle Company takes the release, Engine and work sandbox together, and the other Company is left untouched', t => {
  const install = twoCompanies(t);
  const run = install.run('agents idle');
  assert.equal(run.status, 0, run.stderr);
  assert.match(run.said, /^The Agents of gtmworks-engine-idle run the new version\.$/m);
  assert.deepEqual(install.runs('idle'), updated);
  assert.deepEqual(install.runs('busy'), old);
  assert.ok(run.log.every(line => !line.includes('engine-busy')), 'the other Company\'s Engine is not even asked');
  // Its own key, limits and volume stay; only the release's lines change.
  assert.equal(install.read('.engines/idle/.env'), `ENGINE_NAME=gtmworks-engine-idle\nENGINE_KEY=idle\nENGINE_VOLUME=gtmworks-engine-idle\nSANDBOX_CPUS=1.5\n${after}`);
  // The release the other one still runs from stays on the disk, and goes with the last Company that ran it.
  assert.deepEqual(readdirSync(join(install.dir, '.engines/.releases')).sort(), ['new', 'old']);
  assert.equal(install.run('agents busy').status, 0);
  assert.deepEqual(install.runs('busy'), updated);
  assert.deepEqual(readdirSync(join(install.dir, '.engines/.releases')), ['new']);
});

test('the last asking lets nothing new begin, and the stop follows it with nothing slow between them', t => {
  const { log } = twoCompanies(t).run('agents idle');
  const held = log.findIndex(line => line.startsWith('exec -i -u hermes gtmworks-engine-idle'));
  assert.ok(held > log.findIndex(line => line.includes('/data/ssh/id_ed25519')), 'the keys are made ready before it');
  assert.equal(log[held + 1], 'stop gtmworks-engine-idle');
  // Let go again only once its Engine reaches its sandbox.
  assert.ok(log.findIndex(line => line.includes("gtmworks is updating this Company's Agents") && line.startsWith('run ')) > log.findLastIndex(line => line.includes(' ssh ')));
});

for (const [answer, why, status] of [['working', 'an Agent is working', 76], ['unread', 'whether one works could not be read', 77], ['', 'whether one works could not be read', 77]])
  test(`a Company whose Engine answers "${answer}" is left as it runs, for the next time`, t => {
    const install = twoCompanies(t);
    install.write('state/answers/busy', `${answer}\n`);
    const run = install.run('agents busy 5');
    assert.equal(run.status, status, run.stderr);
    assert.equal(run.said.trim(), `The Agents of gtmworks-engine-busy wait: ${why}.`);
    assert.deepEqual(touched(run.log), [], 'nothing is stopped or started');
    assert.deepEqual(install.runs('busy'), old);
  });

test('an Engine that does not start on the new version is put back on the one before, and the other Company is not affected', t => {
  const install = twoCompanies(t, { template: `${body}# does not start\n` });
  const run = install.run('agents idle');
  assert.equal(run.status, 1);
  assert.match(run.stderr, /^The Agents of gtmworks-engine-idle did not start on the new version: they run the version before again\.$/m);
  assert.deepEqual(install.runs('idle'), old);
  assert.deepEqual(install.runs('busy'), old);
  assert.ok(touched(run.log).every(line => !line.includes('busy')));
});

test('an Engine that does not reach its work sandbox is no whole start: both go back, and stay marked until they are', t => {
  const install = twoCompanies(t);
  const run = install.run('agents idle', { SSH_FAILS: '1' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /are not back on the version before yet: the next run tries again/);
  assert.equal(existsSync(join(install.dir, '.engines/idle/.env.before')), true);
  assert.equal(install.run('disks').status, 0);
  assert.deepEqual(install.runs('idle'), old);
});

// The server restarts, or the run is killed, at any step: the next run of the installer, the updater's own minute tick
// included, finishes it or undoes it, and the Engine and its work sandbox are never of two releases, nor held for good.
for (const cut of ['held', 'stopped', 'up-begins', 'engine-started', 'sandbox-started', 'letting-go', 'let-go'])
  test(`a run cut off at "${cut}" is finished or undone by the next one`, t => {
    const install = twoCompanies(t);
    const run = install.run('agents idle', { CUT: cut });
    assert.equal(run.signal, 'SIGKILL');
    const next = install.run('disks');
    assert.equal(next.status, 0, next.stderr);
    const now = install.runs('idle');
    assert.deepEqual(now, ['engine-started', 'sandbox-started', 'letting-go', 'let-go'].includes(cut) ? updated : old);
    // An Agent may work again after that: the run after it touches nothing.
    assert.deepEqual(touched(install.run('disks').log), []);
    assert.equal(install.run('agents idle').status, 0);
    assert.deepEqual(install.runs('idle'), updated);
  });

test('an undo that is cut off itself is done again', t => {
  const install = twoCompanies(t);
  install.run('agents idle', { CUT: 'stopped' });
  assert.equal(install.run('disks', { CUT: 'engine-started' }).signal, 'SIGKILL');
  assert.equal(install.run('disks').status, 0);
  assert.deepEqual(install.runs('idle'), old);
});

// A new Engine holds only its emergency stop, so a person may write to it before its Company's update is whole.
test('an Agent that began working on a new Engine is not cut when its update goes back: that waits for it', t => {
  const install = twoCompanies(t);
  const run = install.run('agents idle', { SSH_FAILS: '1', WORKS_ONCE_NEW: '1' });
  assert.equal(run.status, 1);
  assert.match(run.stderr, /are not back on the version before yet/);
  const stops = log => log.filter(line => line.startsWith('stop ')).length;
  assert.equal(stops(run.log), 1, 'the one stop of the old Engine, asked first');
  const still = install.run('disks', { SSH_FAILS: '1', WORKS_ONCE_NEW: '1' });
  assert.equal(stops(still.log), 0);
  // It has finished, and its sandbox still cannot be reached: now it goes back.
  install.run('disks', { SSH_FAILS: '1' });
  install.run('disks');
  assert.deepEqual(install.runs('idle'), old);
});

test('only an install that runs its release whole updates one Company alone', t => {
  const install = twoCompanies(t);
  writeFileSync(join(install.dir, '.install-release'), 'another\n');
  const run = install.run('agents idle');
  assert.equal(run.status, 1);
  assert.match(run.stderr, /This install does not run this release whole/);
  assert.deepEqual(touched(run.log), []);
  assert.equal(install.run('agents nobody').status, 1);
});

test('letting go takes gtmworks\'s own marks out of the Engine\'s volume, never an emergency stop a person pressed', t => {
  const installer = readFileSync('scripts/install.sh', 'utf8');
  const start = installer.indexOf('\nagents_let_go() {'), from = installer.indexOf("-ec '\n", start) + 5;
  const script = installer.slice(from, installer.indexOf("\n  ' sh", from));
  const mark = /^agents_hold_mark="(.*)"$/m.exec(installer)[1];
  const volume = mkdtempSync(join(tmpdir(), 'gtmworks-hold-'));
  t.after(() => rmSync(volume, { recursive: true, force: true }));
  const letGo = () => { const ran = spawnSync('sh', ['-ec', script.replaceAll('/data/', `${volume}/`), 'sh', mark], { encoding: 'utf8' }); assert.equal(ran.status, 0, ran.stderr); return readdirSync(volume).sort(); };
  assert.deepEqual(letGo(), []);
  writeFileSync(join(volume, 'ESTOP'), JSON.stringify({ reason: mark }));
  writeFileSync(join(volume, '.drain_request.json'), '{"principal": "gtmworks"}');
  assert.deepEqual(letGo(), []);
  writeFileSync(join(volume, 'ESTOP'), JSON.stringify({ reason: 'a person stopped everything' }));
  writeFileSync(join(volume, '.drain_request.json'), '{"principal": "dashboard"}');
  assert.deepEqual(letGo(), ['.drain_request.json', 'ESTOP']);
});
