import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// #4490: an update that changes nothing of a Company's Agents leaves its Engine, work sandbox and helpers running, and
// stops no worker for them; one that changes something of theirs starts them as before. The installer's own functions
// run here against a stand-in for Docker that holds two Companies' containers in files. The same is proven on real
// containers, between real releases, by the install proof's engines-update area.

const install = readFileSync('scripts/install.sh', 'utf8');
const fn = name => {
  const start = install.indexOf(`\n${name}() {`);
  assert.ok(start >= 0, name);
  const line = install.slice(start + 1, install.indexOf('\n', start + 1) + 1);
  return line.trimEnd().endsWith('}') ? line : install.slice(start + 1, install.indexOf('\n}\n', start) + 3);
};
const real = ['engine_project', 'engine_folder', 'sandbox_container', 'exit_container', 'screen_driver_container', 'engine_names', 'image_id_of',
  'sandbox_reachable', 'template_lines', 'engine_line', 'engine_template_of', 'engine_template_before', 'engine_unchanged', 'no_engine_changes', 'agents_state', 'say_agents', 'engine_start', 'first_engine_up', 'note_stopped', 'engines_up'].map(fn).join('');

// What the start does besides is stubbed, each part writing its name to the log; `up` makes a container again when its
// definition or its image moved on, and starts the one-off helper again whatever changed, as Compose does.
const stubs = `
engine_template=scripts/engine-template.yml
report_stage() { :; }
adopt_engine_key() { :; }
engine_key() { echo key; }
remove_old_engine() { :; }
join_engine_network() { :; }
engine_network_of() { echo "net-$1"; }
sandbox_keys() { :; }
stash_old_profile_plugin() { :; }
raise_sandbox_memory() { :; }
engine_data_back() { :; }
keep_engine_data() { :; }
healthy_within() { :; }
sleep() { :; }
compose() { if [ "$1" = ps ]; then echo worker-id; else echo "$*" >> log; fi; }
engine() { shift; cat "$PWD/hashes"; [ -z "\${HASHES_FAIL:-}" ]; }
engine_up_again_once() {
  echo "up $1" >> log
  for part in engine sandbox exit screen-driver; do
    file=containers/gtmworks-$part-$1
    [ -f "$file" ] || continue
    . "./$file"
    [ -f "images/$ref" ] || echo pulled-id > "images/$ref"
    wanted=$(sed -n "s/^$part //p" hashes)
    if [ "$hash $image" != "$wanted $(cat "images/$ref")" ] || [ "$part" = screen-driver ]; then id=$id-again; fi
    hash=$wanted image=$(cat "images/$ref")
    printf 'id=%s hash=%s ref=%s image=%s state="%s"\\n' "$id" "$hash" "$ref" "$image" "$state" > "$file"
  done
}
docker() {
  case "$1 $2" in
    'image inspect') cat "images/$5" 2> /dev/null;;
    'exec -u') [ -z "\${SSH_FAILS:-}" ];;
    'inspect -f')
      format=$3; shift 3
      for container in "$@"; do
        [ -f "containers/$container" ] || return 1
        . "./containers/$container"
        case "$format" in
          *.Config.Env*) echo 'LANG=C.UTF-8'; echo "SSH_AUTHORIZED_KEY=\${KEY-ssh-ed25519 key}";;
          *config-hash*) echo "$hash $image $state";;
          '{{.Config.Image}}') echo "$ref";;
          '{{.Id}} {{.State.StartedAt}}') echo "$id then";;
          *) return 1;;
        esac
      done;;
    *) return 1;;
  esac
}
`;

const template = '# The template.\nservices:\n  engine: {}\n\nnetworks:\n  work:\n    internal: true\n';
const parts = ['engine', 'sandbox', 'exit', 'screen-driver'];
const companies = ['first', 'second'];

/** Two Companies as a finished install leaves them, then `change`, then the update's Engine step. */
function update(t, change = () => {}, { operation = 'update', env = {} } = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'gtmworks-agents-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const write = (path, text) => { mkdirSync(join(dir, path, '..'), { recursive: true }); writeFileSync(join(dir, path), text); };
  const container = (part, company, own = {}) => {
    const { id, hash, ref, image, state } = { id: `${part}-${company}`, hash: `${part}-hash`, ref: part === 'engine' ? 'hermes' : 'sandbox',
      image: part === 'engine' ? 'hermes-id' : 'sandbox-id', state: part === 'screen-driver' ? 'exited 0 none' : 'running 0 healthy', ...own };
    write(`containers/gtmworks-${part}-${company}`, `id=${id} hash=${hash} ref=${ref} image=${image} state="${state}"\n`);
  };
  write('scripts/engine-template.yml', template);
  write('.install-lock/previous-engine/engine-template.yml', template);
  write('images/hermes', 'hermes-id\n');
  write('images/sandbox', 'sandbox-id\n');
  write('hashes', parts.map(part => `${part} ${part}-hash\n`).join(''));
  write('log', '');
  for (const company of companies) {
    write(`.engines/${company}/.env`, '');
    for (const part of parts) container(part, company);
  }
  change({ write, container, remove: path => rmSync(join(dir, path)) });
  const result = spawnSync('sh', ['-c', `set -eu\noperation=${operation}\nstarted_engines=\n${real}${stubs}
agents_before=$(agents_state)
engines_up
echo "joined:$started_engines"
say_agents "$agents_before"`], { cwd: dir, encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(result.status, 0, result.stderr);
  const ids = Object.fromEntries(readdirSync(join(dir, 'containers')).map(name => [name.replace('gtmworks-', ''),
    /^id=(\S+)/.exec(readFileSync(join(dir, 'containers', name), 'utf8'))[1]]));
  return { log: readFileSync(join(dir, 'log'), 'utf8').split('\n').filter(Boolean), said: result.stdout.trimEnd().split('\n').at(-1), out: result.stdout,
    again: Object.entries(ids).filter(([was, now]) => was !== now).map(([was]) => was) };
}
const leftRunning = 'The Agents were left running: this update replaced no Engine and no work sandbox.';
const replaced = (engines, sandboxes) => `The Agents were replaced: this update started ${engines} of 2 Engines and ${sandboxes} of 2 work sandboxes again, and left the rest running.`;

test('an update that changes nothing of the Agents starts nothing of theirs, stops no worker, and says they were left running', t => {
  const run = update(t);
  assert.deepEqual(run.log, [], 'no Compose start of an Engine and no stop of the worker');
  assert.deepEqual(run.again, []);
  assert.equal(run.said, leftRunning);
  // Each Engine still counts as started: its network is joined again, and the update's progress counts it.
  assert.match(run.out, /^joined: first second$/m);
});

test('a comment changed in the Engine template changes nothing of the Agents', t => {
  assert.deepEqual(update(t, ({ write }) => write('scripts/engine-template.yml', `# Another comment.\n${template}  # And one more.\n`)).log, []);
});

test('a release with another plugin starts every Engine again, the worker stopped first, and leaves the sandboxes', t => {
  const run = update(t, ({ write }) => write('hashes', 'engine another-plugin\nsandbox sandbox-hash\nexit exit-hash\nscreen-driver screen-driver-hash\n'));
  assert.deepEqual(run.log, ['stop worker', 'up first', 'up second']);
  assert.deepEqual(run.again.sort(), ['engine-first', 'engine-second', 'screen-driver-first', 'screen-driver-second']);
  assert.equal(run.said, replaced(2, 0));
});

test('a release with another work sandbox starts every sandbox again and leaves the Engines', t => {
  const run = update(t, ({ write }) => write('hashes', 'engine engine-hash\nsandbox another\nexit another\nscreen-driver another\n'));
  assert.deepEqual(run.log, ['up first', 'up second'], 'no Engine is replaced, so the worker runs on');
  assert.deepEqual(run.again.filter(id => id.startsWith('engine')), []);
  assert.equal(run.said, replaced(0, 2));
});

test('a source install whose work sandbox was built again under the same name starts every sandbox again', t => {
  const run = update(t, ({ write }) => write('images/sandbox', 'another-id\n'));
  assert.deepEqual(run.log, ['up first', 'up second']);
  assert.equal(run.said, replaced(0, 2));
});

test('one Company whose Agents change is started alone, and the other keeps running', t => {
  const run = update(t, ({ container }) => container('engine', 'second', { hash: 'made-by-an-earlier-release' }));
  assert.deepEqual(run.log, ['stop worker', 'up second']);
  assert.deepEqual(run.again.sort(), ['engine-second', 'screen-driver-second']);
  assert.equal(run.said, replaced(1, 0));
});

// Unknown is never treated as unchanged: each of these takes the start every update took before.
const unsure = {
  'the template changed outside its services': [({ write }) => write('scripts/engine-template.yml', template.replace('internal: true', 'internal: false'))],
  'the previous release\'s template was not kept': [({ remove }) => remove('.install-lock/previous-engine/engine-template.yml')],
  'Compose does not give the hashes': [undefined, { env: { HASHES_FAIL: '1' } }],
  'Compose gives no hash': [({ write }) => write('hashes', '')],
  'the sandbox names no key': [undefined, { env: { KEY: '' } }],
  'an image is not on this server any more': [({ remove }) => remove('images/hermes')],
  'the run is not an update': [undefined, { operation: 'install' }],
};
for (const [why, [change, options]] of Object.entries(unsure)) test(`the Agents are started as before when ${why}`, t => {
  assert.deepEqual(update(t, change, options).log, ['stop worker', 'up first', 'up second']);
});

for (const [why, part, state] of [['an Engine is stopped', 'engine', 'exited 0 none'], ['an Engine is not healthy', 'engine', 'running 0 unhealthy'],
  ['a work sandbox is held still', 'sandbox', 'paused 0 healthy'], ['a sandbox\'s exit is stopped', 'exit', 'exited 1 none'],
  ['the screen\'s helper did not finish', 'screen-driver', 'exited 1 none']]) test(`that Company is started as before when ${why}`, t => {
  assert.deepEqual(update(t, ({ container }) => container(part, 'second', { state })).log, [...part === 'engine' ? ['stop worker'] : [], 'up second']);
});

test('a container that is gone is a change', t => {
  assert.deepEqual(update(t, ({ remove }) => remove('containers/gtmworks-exit-second')).log, ['up second']);
});

test('an Engine that does not reach its sandbox gets its sandbox\'s start, which makes their keys whole', t => {
  assert.deepEqual(update(t, undefined, { env: { SSH_FAILS: '1' } }).log, ['up first', 'up second']);
});

test('a service of the template this installer does not know is a change', t => {
  const run = update(t, ({ write }) => write('hashes', `${parts.map(part => `${part} ${part}-hash\n`).join('')}another hash\n`));
  assert.deepEqual(run.log, ['up first', 'up second']);
});

test('containers that cannot be read once the Engines run are never said to be left running', t => {
  const run = update(t, ({ remove }) => remove('containers/gtmworks-exit-second'));
  assert.equal(run.said, 'Whether the Agents were left running or replaced could not be read from their containers.');
});

// The words come from the containers, so they hold whatever the update meant to do; they are said once the Engines run.
test('the update reads the containers before the Engines start, and says what happened once they all run', () => {
  const at = text => { const index = install.indexOf(text); assert.ok(index > 0, text); return index; };
  const order = ['agents_before=$(agents_state)', '\nwrite_plugin_revisions || exit 1\n', '\nif ! engines_up; then\n', '\nengine_files=\nif [ "$operation" = update ]; then say_agents "$agents_before"; fi\n'].map(at);
  assert.deepEqual(order, [...order].sort((a, b) => a - b));
});
