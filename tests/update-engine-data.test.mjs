import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// #4864: an update to another Hermes keeps each Engine's data as it was before the new one starts on it, and an update
// that goes back puts it back, as the release before cannot read what a newer Hermes made of it. The installer's own
// functions run against a stand-in for Docker whose volumes are folders and whose helper container runs its own script on
// them, so what is copied, emptied and put back is real.

const install = readFileSync('scripts/install.sh', 'utf8');
const fn = name => {
  const start = install.indexOf(`\n${name}() {`);
  assert.ok(start >= 0, name);
  if (install.slice(start + 1).match(/^[a-z_]+\(\) \{ [^\n]*\}\n/)) return install.slice(start + 1, install.indexOf('\n', start + 1) + 1);
  return install.slice(start + 1, install.indexOf('\n}\n', start) + 3);
};
const helpers = ['template_image', 'engine_template_before', 'engine_folder', 'engine_line', 'engine_names', 'engine_project', 'engine_template_of', 'note_stopped', 'engine_data_before', 'keep_engine_data',
  'stopped_for_data', 'engine_data_back', 'drop_engine_data_before', 'engine_start', 'restore_previous_engine'].map(fn).join('');

const docker = `
docker() {
  printf '%s\\n' "$1 $2" >> "$state/log"
  case "$1" in
    ps) dk_name=\${5#name=^}; dk_name=\${dk_name%?}; [ ! -f "$state/containers/$dk_name" ] || echo "id-$dk_name";;
    inspect)
      [ -f "$state/containers/$4" ] || return 1
      case "$3" in *Config.Image*) cat "$state/containers/$4";; *State.Running*) cat "$state/containers/$4.running";; *) echo "id-$4";; esac;;
    stop) [ -n "\${STOP_FAILS:-}" ] || echo false > "$state/containers/$2.running";;
    volume)
      case "$2" in
        inspect) [ -d "$state/volumes/$3" ];;
        rm) rm -rf "$state/volumes/$4";;
      esac;;
    run)
      dr_data= dr_before= dr_script=
      while [ $# -gt 0 ]; do
        case "$1" in
          -v) case "$2" in *:/data|*:/data:ro) dr_data="$state/volumes/\${2%%:*}";; *) dr_before="$state/volumes/\${2%%:*}";; esac; shift;;
          -ec) dr_script=$2; shift;;
        esac
        shift
      done
      mkdir -p "$dr_before"
      [ -z "\${COPY_FAILS:-}" ] || return 1
      sh -ec "$(printf '%s' "$dr_script" | sed -e "s#/data#$dr_data#g" -e "s#/before#$dr_before#g")";;
  esac
}
`;
// What the start needs around the data, reduced to an answer. An Engine that starts is made from its template's image, and
// writes its data the way its release does; the release named in BROKEN changes it and does not come up.
const around = `
sandbox_keys() { :; }; stash_old_profile_plugin() { :; }; raise_sandbox_memory() { :; }; engine_unchanged() { return 1; }
healthy_within() { :; }; remove_new_work_disks() { :; }; restore_stashed_profile_plugins() { :; }; work_sandbox_ref() { :; }
new_engine_files_removed() { :; }; remove_new_sandbox_parts() { :; }
previous_engine_files_kept_back() { cp .install-lock/previous-engine/engine-template.yml scripts/engine-template.yml; }
engine_up_again_once() { engine "$1" up; }
engine() {
  ge_image=$(sed -n 's/^    image: //p' scripts/engine-template.yml | head -n 1)
  echo "$ge_image" > "$state/containers/$(engine_project "$1")"; echo true > "$state/containers/$(engine_project "$1").running"
  echo "$1 on $ge_image reads $(cat "$state/volumes/data-$1/state.db")" >> "$state/started"
  [ "$ge_image" = hermes:old ] || { echo "made over by $ge_image" > "$state/volumes/data-$1/state.db"; echo new > "$state/volumes/data-$1/new-file"; }
  [ "$ge_image" != "\${BROKEN:-}" ]
}
`;

function machine(t, slugs = ['first', 'acme']) {
  const dir = mkdtempSync(join(tmpdir(), 'gtmworks-engine-data-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  for (const folder of ['scripts', '.install-lock/previous-engine', 'state/containers', 'state/volumes']) mkdirSync(join(dir, folder), { recursive: true });
  const template = image => `services:\n  engine:\n    image: ${image}\n  sandbox:\n    image: sandbox\n`;
  writeFileSync(join(dir, '.install-lock/previous-engine/engine-template.yml'), template('hermes:old'));
  for (const slug of slugs) {
    mkdirSync(join(dir, '.engines', slug), { recursive: true });
    writeFileSync(join(dir, '.engines', slug, '.env'), `ENGINE_VOLUME=data-${slug}\n`);
    mkdirSync(join(dir, 'state/volumes', `data-${slug}`));
    writeFileSync(join(dir, 'state/volumes', `data-${slug}`, 'state.db'), `${slug} Conversations\n`);
    writeFileSync(join(dir, 'state/volumes', `data-${slug}`, '.hidden'), 'kept too\n');
    writeFileSync(join(dir, 'state/containers', `gtmworks-engine-${slug}`), 'hermes:old\n');
    writeFileSync(join(dir, 'state/containers', `gtmworks-engine-${slug}.running`), 'true\n');
  }
  const run = (body, { image = 'hermes:new', operation = 'update', ...env } = {}) => {
    writeFileSync(join(dir, 'scripts/engine-template.yml'), template(image));
    return spawnSync('sh', ['-c', `state="$PWD/state"\nnode_image=node:test\nengine_template=scripts/engine-template.yml\noperation=${operation}\n${docker}${helpers}${around}${body}`],
      { cwd: dir, encoding: 'utf8', env: { ...process.env, GTMWORKS_STOP_WAIT: '0', ...env } });
  };
  const at = path => join(dir, path);
  const text = path => existsSync(at(path)) ? readFileSync(at(path), 'utf8') : null;
  return { run, at, text, data: slug => text(`state/volumes/data-${slug}/state.db`), started: () => (text('state/started') ?? '').split('\n').filter(Boolean) };
}

test('an update whose new Engine changes the data and does not come up ends with every Engine on its data from before', t => {
  const m = machine(t);
  // The first Company's Engine starts on the new release and the second's does not: both go back.
  const ran = m.run('engine_start first || exit 9; BROKEN=hermes:new; engine_start acme && exit 8; restore_previous_engine');
  assert.equal(ran.status, 0, ran.stderr);
  for (const slug of ['first', 'acme']) {
    assert.equal(m.data(slug), `${slug} Conversations\n`);
    assert.equal(m.text(`state/volumes/data-${slug}/.hidden`), 'kept too\n');
    assert.equal(m.text(`state/volumes/data-${slug}/new-file`), null, 'nothing the new release wrote stays');
    assert.equal(m.text(`state/containers/gtmworks-engine-${slug}`), 'hermes:old\n');
    assert.equal(existsSync(m.at(`state/volumes/data-${slug}_before`)), false, 'the copy goes once its Engine runs again');
    assert.equal(existsSync(m.at(`.engines/${slug}/.data_before`)), false);
  }
  assert.deepEqual(m.started().slice(-2).sort(), ['acme on hermes:old reads acme Conversations', 'first on hermes:old reads first Conversations']);
});

test('data that cannot be kept stops the update before the new Engine touches it', t => {
  for (const env of [{ COPY_FAILS: '1' }, { STOP_FAILS: '1' }]) {
    const m = machine(t, ['first']);
    const ran = m.run('engine_start first', env);
    assert.notEqual(ran.status, 0);
    assert.match(ran.stderr, /could not be kept, so its new Engine was not started|did not stop, so its data was left as it is/);
    assert.deepEqual(m.started(), []);
    assert.equal(m.data('first'), 'first Conversations\n');
    assert.equal(existsSync(m.at('.engines/first/.data-before')), false, 'a copy cut off is no copy');
    assert.equal(m.text('.install-stopped'), 'id-gtmworks-engine-first\n', 'the exit starts the Engine again as it was');
  }
});

test('an update that keeps the Engine release copies nothing, and neither does an install', t => {
  const same = machine(t, ['first']);
  assert.equal(same.run('engine_start first', { image: 'hermes:old' }).status, 0);
  const installed = machine(t, ['first']);
  assert.equal(installed.run('engine_start first', { operation: 'install' }).status, 0);
  for (const m of [same, installed]) {
    assert.doesNotMatch(m.text('state/log') ?? '', /^(run|stop)/m);
    assert.equal(existsSync(m.at('.engines/first/.data-before')), false);
  }
});

test('a copy a killed update left never goes back over what its Engine wrote since', t => {
  const m = machine(t, ['first']);
  assert.equal(m.run('engine_start first').status, 0);
  // The Company went on with the Engine of that update; the next one goes back to it, on what it holds by then.
  writeFileSync(m.at('state/volumes/data-first/state.db'), 'written on hermes:new\n');
  writeFileSync(m.at('.install-lock/previous-engine/engine-template.yml'), 'services:\n  engine:\n    image: hermes:new\n');
  const next = m.run('BROKEN=hermes:newer; engine_start first && exit 8; BROKEN=; restore_previous_engine', { image: 'hermes:newer' });
  assert.equal(next.status, 0, next.stderr);
  assert.equal(m.started().at(-1), 'first on hermes:new reads written on hermes:new');
});

test('an update started again on the release it left keeps the Engine\'s data, and drops the copy', t => {
  const m = machine(t, ['first']);
  assert.equal(m.run('engine_start first').status, 0);
  const again = m.run('engine_start first && drop_engine_data_before first');
  assert.equal(again.status, 0, again.stderr);
  assert.equal(m.started().at(-1), 'first on hermes:new reads made over by hermes:new');
  assert.equal(existsSync(m.at('state/volumes/data-first_before')), false);
});

test('an Engine whose container someone took down has its data kept too', t => {
  const m = machine(t, ['first']);
  for (const file of ['gtmworks-engine-first', 'gtmworks-engine-first.running']) rmSync(m.at(`state/containers/${file}`));
  const ran = m.run('BROKEN=hermes:new; engine_start first && exit 8; restore_previous_engine');
  assert.equal(ran.status, 0, ran.stderr);
  assert.equal(m.data('first'), 'first Conversations\n');
});

test('a copy whose Engine never left its release is taken again, never put back over newer data', t => {
  const m = machine(t, ['first']);
  assert.equal(m.run('keep_engine_data first').status, 0);
  // The Engine went on with its own release after the run was killed.
  writeFileSync(m.at('state/volumes/data-first/state.db'), 'newer Conversations\n');
  const ran = m.run('engine_data_back first && BROKEN=hermes:new; engine_start first && exit 8; restore_previous_engine');
  assert.equal(ran.status, 0, ran.stderr);
  assert.equal(m.data('first'), 'newer Conversations\n');
});

test('data half put back starts no release until all of it is back', t => {
  const m = machine(t, ['first']);
  assert.equal(m.run('engine_start first').status, 0);
  const cut = m.run('restore_previous_engine', { COPY_FAILS: '1' });
  assert.notEqual(cut.status, 0);
  assert.match(cut.stderr, /could not be put back: it is whole in the volume data-first_before/);
  assert.equal(m.started().length, 1, 'the release before does not start on the other one\'s data');
  // The next run, whichever release it starts, puts it back first.
  const next = m.run('engine_start first', { image: 'hermes:newer' });
  assert.equal(next.status, 0, next.stderr);
  assert.equal(m.started().at(-1), 'first on hermes:newer reads first Conversations');
  // And the install command with the release before does the same for data a killed update left newer than it.
  const killed = machine(t, ['first']);
  assert.equal(killed.run('engine_start first').status, 0);
  assert.equal(killed.run('engine_start first', { image: 'hermes:old', operation: 'install' }).status, 0);
  assert.equal(killed.started().at(-1), 'first on hermes:old reads first Conversations');
});

test('the copies go once every Engine runs the new release', () => {
  const up = install.indexOf('\nif ! engines_up; then');
  const drop = install.indexOf('for name in $(engine_names); do drop_engine_data_before "$name" || true; done', up);
  assert.ok(up > 0 && drop > up && drop < install.indexOf('compose up -d --wait --wait-timeout 300', drop));
});
