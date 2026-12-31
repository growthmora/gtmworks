import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

// #4493, ADR 0057: whether an update needs no more than a copy of the database before it. The release's own installer
// answers, from the folder it was downloaded to, by what it would start against what runs; the update asks it again right
// before its first migration. The installer's own functions run here against a stand-in for Docker. The same is proven on
// real containers, between real releases, by the install proof's updater area.
const install = readFileSync('scripts/install.sh', 'utf8');
const fn = name => {
  const start = install.indexOf(`\n${name}() {`);
  assert.ok(start >= 0, name);
  const line = install.slice(start + 1, install.indexOf('\n', start + 1) + 1);
  return line.trimEnd().endsWith('}') ? line : install.slice(start + 1, install.indexOf('\n}\n', start) + 3);
};
const real = ['engine_project', 'engine_folder', 'sandbox_container', 'exit_container', 'screen_driver_container', 'engine_names', 'image_id_of', 'sandbox_reachable',
  'engine_line', 'engine_template_of', 'engine_template_before', 'template_name', 'agents_folder_of', 'engine_release_lines', 'set_engine_release', 'engine_files_revision', 'work_sandbox_ref',
  'template_lines', 'template_image', 'engine_unchanged', 'agents_unchanged', 'agents_can_follow', 'plugin_revision_in', 'next_release_lines', 'board_staged', 'leaves_agents', 'agents_still_left'].map(fn).join('')
  + ['agents_releases', 'engine_release_names'].map(name => `${new RegExp(`^${name}=.*$`, 'm').exec(install)[0]}\n`).join('');

// What Compose would hash is a line per service; the Engine's follows the plugin revision in the file it is given and the
// sandbox's the image the release pins, as the template's own variables do.
const stubs = `
release_image=gtmworks-next
node_image=node
compose() {
  case "$*" in
    *"to_regclass('plan_board.migrations') is null"*) echo "\${NO_BOARD-f}"; [ -z "\${BOARD_FAILS:-}" ];;
    *'from plan_board.migrations'*) cat "$INSTALL/board-applied";;
    *) cat "$INSTALL/applied"; [ -z "\${DB_FAILS:-}" ];;
  esac
}
engine() {
  file=$(engine_folder "$1")/.env
  echo "engine engine-$(sed -n 's/^ENGINE_PLUGIN_REVISION=//p; s/^ENGINE_FILES_REVISION=//p' "$file" | paste -sd '' -)"
  echo "sandbox sandbox-\${SANDBOX_IMAGE:-$(cat "$INSTALL/.install-lock/work-sandbox-image")}"
}
docker() {
  case "$*" in
    *'cd /app/install && tar -cf - scripts/engine-*') tar -cf - -C "$RELEASE" scripts; [ -z "\${IMAGE_FAILS:-}" ];;
    *'cat /app/release-source/plugin-revisions') cat "$RELEASE/plugin-revisions" 2> /dev/null;;
    *'ls /app/install/supabase/migrations') cat "$RELEASE/migrations";;
    *'cat /app/install/scripts/'*) cat "$RELEASE/mounted";;
    'run --rm --entrypoint sh board@2 '*) ( cd "$RELEASE/board" && eval "$(printf '%s' "$7" | sed 's#cd /addon/migrations && ##')" );;
    *'plugin-package-write.mjs manifest'*) cat "$RELEASE/plugin.yaml";;
    *'install-env.mjs missing') cat "$RELEASE/missing";;
    'compose --project-directory '*'config --hash *') grep -q '^NEW=' "$5" && echo 'auth auth-new-setting'; cat "$RELEASE/services";;
    'ps -a --filter label=com.docker.compose.project=gtmworks-install --format '*) cat "$INSTALL/services";;
    'image inspect'*) echo "id-of-$5";;
    'exec -u'*) :;;
    'inspect -f {{range .Config.Env}}'*) echo 'SSH_AUTHORIZED_KEY=key';;
    'inspect -f {{.Config.Image}}'*) echo image;;
    'inspect -f {{index .Config.Labels'*) name=\${4#gtmworks-}; echo "$(cat "$INSTALL/containers/$name") id-of-image running 0 healthy";;
    *) echo "not expected: $*" >&2; return 1;;
  esac
}
`;
const services = 'auth auth-1\ndb db-1\ngateway gateway-1\nrest rest-1\nstorage storage-1\n';
const running = text => text.replace(/$/gm, ' running').replace(/ running$/, '');
const yaml = revision => `description: gtmworks's plugin. Revision ${revision}. More.\n`;
const [now, next] = ['aaaaaaaaaaaa', 'bbbbbbbbbbbb'];

function ask(t, change = () => {}, { env = {}, run = 'leaves_agents "$INSTALL"', operation = 'leaves-agents' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'gtmworks-leaves-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const write = (path, text) => { mkdirSync(join(root, path, '..'), { recursive: true }); writeFileSync(join(root, path), text); };
  for (const [path, text] of Object.entries({
    'release/scripts/engine-template.yml': 'services:\n  engine: {}\n', 'release/migrations': '001.sql\n002_cutover.sql\n003.sql\n', 'release/plugin.yaml': yaml(now), 'release/missing': '', 'release/mounted': 'listen 8080;\n', 'install/scripts/nginx.conf': 'listen 8080;\n',
    'release/docker-compose.install.yml': 'services:\n  db:\n    volumes:\n      - database:/data\n      - ./supabase/migrations:/migrations:ro\n  gateway:\n    volumes:\n      - ./scripts/nginx.conf:/etc/nginx/default.conf:ro\n',
    'release/services': `${services}web web-2\nworker worker-2\nplan-board board-2\n`,
    'install/.env.install': 'SECRET=1', 'install/scripts/engine-template.yml': '# as it runs\nservices:\n  engine: {}\n', 'install/applied': '001.sql\n002_cutover.sql\n',
    'install/.install-lock/previous-engine/engine-template.yml': 'services:\n  engine: {}\n', 'install/.install-lock/work-sandbox-image': 'sandbox-1\n',
    'install/services': `${running(services)}web web-1 running\nworker worker-1 running\nplan-board board-1 exited\n`,
    'install/containers/engine-first': `engine-${now}`, 'install/containers/sandbox-first': 'sandbox-sandbox-1',
    'install/containers/engine-second': `engine-${now}`, 'install/containers/sandbox-second': 'sandbox-sandbox-1',
    'install/.engines/first/.env': `ENGINE_KEY=1\nENGINE_PLUGIN_REVISION=${now}\n`, 'install/.engines/second/.env': `ENGINE_KEY=2\nENGINE_PLUGIN_REVISION=${now}\n`,
  })) write(path, text);
  change({ write, remove: path => rmSync(join(root, path), { recursive: true }) });
  const install = join(root, 'install');
  const before = readdirSync(install, { recursive: true }).sort();
  const result = spawnSync('sh', ['-c', `set -eu\numask 077\noperation=${operation}\nsandbox_image=\${PIN-sandbox-1}\nengine_template=scripts/engine-template.yml\n${real}${stubs}
status=0; ( ${run} ) || status=$?; exit "$status"`], { cwd: join(root, operation === 'update' ? 'install' : 'release'), encoding: 'utf8', env: { ...process.env, INSTALL: install, RELEASE: join(root, 'release'), ...env } });
  if (operation !== 'update') assert.deepEqual(readdirSync(install, { recursive: true }).sort(), before, 'asking writes nothing in the install');
  return { status: result.status, said: result.stdout.trim(), stderr: result.stderr };
}

test('a release that changes only the pages and a staged migration leaves the Agents as they are', t => {
  const run = ask(t);
  assert.deepEqual([run.status, run.said, run.stderr], [0, '', '']);
});

const again = name => `it starts the Engine or the work sandbox of gtmworks-engine-${name} again, or what runs there could not be read.`;
// Which of them it is, for the updates screen (#4495): scripts/get.sh pages_code reads the same numbers.
const codeOf = said => said.startsWith('it applies a cutover') || said.startsWith('it changes the Plan board') ? 81 : said.startsWith('it pins another Engine') ? 82 : /^it changes a (service|file a service)/.test(said) ? 83 : said.startsWith('its pages are not proven') ? 84 : 1;
const unread = 'what the release changes could not be read.', around = 'it changes a service around the app, or one does not run as it was made.';
const full = {
  'another plugin': [({ write }) => write('release/plugin.yaml', yaml(next)), again('first')],
  'another work sandbox image': [undefined, again('first'), { PIN: 'sandbox-2' }],
  'another Engine template': [({ write }) => write('release/scripts/engine-template.yml', 'services:\n  engine: {image: another}\n'), again('first')],
  'one Company\'s Engine that runs as another release made it': [({ write }) => write('install/containers/engine-second', 'engine-older'), again('second')],
  'a cutover the database has not applied': [({ write }) => write('install/applied', '001.sql\n'), 'it applies a cutover (002_cutover.sql).'],
  'another database': [({ write }) => write('release/services', services.replace('db-1', 'db-2')), around],
  'a service around the app that is new': [({ write }) => write('release/services', `${services}search search-1\n`), around],
  'a service around the app that goes': [({ write }) => write('release/services', services.replace('storage storage-1\n', '')), around],
  'a setting a service around the app would get': [({ write }) => write('release/missing', 'NEW=1\n'), around],
  'a service around the app that is stopped': [({ write }) => write('install/services', running(services).replace('rest-1 running', 'rest-1 exited')), around],
  'another configuration of the gateway': [({ write }) => write('release/mounted', 'listen 9090;\n'), 'it changes a file a service around the app reads (scripts/nginx.conf).'],
  'an image that cannot be read': [undefined, unread, { IMAGE_FAILS: '1' }],
  'a plugin that states no revision': [({ write }) => write('release/plugin.yaml', 'description: none\n'), 'the release\'s plugin could not be read.'],
  'a database that does not answer': [undefined, 'the migrations this install applied could not be read.', { DB_FAILS: '1' }],
  'an install with no Engine': [({ remove }) => remove('install/.engines'), 'this install has no Engine of its own yet.'],
};
for (const [why, [change, said, env]] of Object.entries(full)) test(`an update takes the full backup for ${why}`, t => {
  const run = ask(t, change, { env });
  assert.equal(run.status, codeOf(said));
  assert.equal(run.said, said);
});

// #4499: a managed setting or a start hook the Engines mount is in no definition Compose hashes, so its revision is asked too.
const mounting = 'services:\n  engine:\n    volumes:\n      - ./engine-managed.yml:/etc/hermes/config.yaml:ro\n';
test('an update takes the full backup for a changed setting the Engines mount', t => {
  const named = text => {
    const dir = mkdtempSync(join(tmpdir(), 'gtmworks-files-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    mkdirSync(join(dir, 'scripts'));
    writeFileSync(join(dir, 'scripts/engine-template.yml'), mounting); writeFileSync(join(dir, 'scripts/engine-managed.yml'), text);
    return spawnSync('sh', ['-c', `engine_template=scripts/engine-template.yml\n${fn('engine_files_revision')}engine_files_revision`], { cwd: dir, encoding: 'utf8' }).stdout.trim();
  };
  const files = named('one: 1\n');
  const runs = ({ write }) => {
    for (const at of ['release/scripts', 'install/scripts']) { write(`${at}/engine-template.yml`, mounting); write(`${at}/engine-managed.yml`, 'one: 1\n'); }
    for (const company of ['first', 'second']) { write(`install/.engines/${company}/.env`, `ENGINE_PLUGIN_REVISION=${now}\nENGINE_FILES_REVISION=${files}\n`); write(`install/containers/engine-${company}`, `engine-${now}${files}`); }
  };
  assert.deepEqual([ask(t, runs).status, ask(t, runs).said], [0, '']);
  const changed = ask(t, at => { runs(at); at.write('release/scripts/engine-managed.yml', 'one: 2\n'); });
  assert.deepEqual([changed.status, changed.said], [1, again('first')]);
});

// #4492: whether every Company's Agents can go on as they run while the pages move, and take the release later.
const own = (company, { image = 'hermes:1', revision = now } = {}) => ({ write }) => {
  const folder = `.engines/.releases/${revision}-${company}/scripts`;
  write(`install/${folder}/engine-template-1.yml`, `services:\n  engine:\n    image: ${image}\n  sandbox:\n    image: sandbox\n`);
  write(`install/.engines/${company}/.env`, `ENGINE_KEY=1\nENGINE_PLUGIN_REVISION=${revision}\nENGINE_TEMPLATE=${folder}/engine-template-1.yml\n`);
};
const follow = { run: 'leaves_agents "$INSTALL"', operation: 'agents-follow' };
const later = at => {
  for (const company of ['first', 'second']) own(company)(at);
  // Another plugin, another work sandbox and another setting of the template: each Company takes them by itself.
  at.write('release/plugin.yaml', yaml(next)); at.write('release/plugin-revisions', `${next}\n${now}\n`);
  at.write('release/scripts/engine-template.yml', 'services:\n  engine:\n    image: hermes:1\n    init: true\n  sandbox:\n    image: sandbox\n');
};
test('the pages can go first when only the Agents change and the release names the plugin each Engine loaded', t => {
  const run = ask(t, later, { ...follow, env: { PIN: 'sandbox-2' } });
  assert.deepEqual([run.status, run.said, run.stderr], [0, '', '']);
});
// #4544: an update that lasted longer than the time to the next main build skipped it, and its plugin with it.
test('the pages can go first over a skipped build only when the release names the plugin of two builds ago', t => {
  const skipped = named => at => { for (const company of ['first', 'second']) own(company, { revision: 'cccccccccccc' })(at); at.write('release/plugin.yaml', yaml(next)); at.write('release/plugin-revisions', named.map(one => `${one}\n`).join('')); };
  const asked = named => { const run = ask(t, at => { later(at); skipped(named)(at); }, { ...follow, env: { PIN: 'sandbox-2' } }); return [run.status, run.said]; };
  assert.deepEqual(asked([next, now, 'cccccccccccc']), [0, '']);
  assert.deepEqual(asked([next, now]), [84, 'its pages are not proven with the version gtmworks-engine-first runs.']);
});
// A release built with no list (a plain build of the image) is still proven with the plugin it ships itself.
test('the pages can go first when every Engine loaded the plugin the release ships, whatever the release names', t => {
  const same = at => { later(at); at.write('release/plugin.yaml', yaml(now)); at.remove('release/plugin-revisions'); };
  const run = ask(t, same, { ...follow, env: { PIN: 'sandbox-2' } });
  assert.deepEqual([run.status, run.said, run.stderr], [0, '', '']);
  const placed = at => { same(at); at.write('install/scripts/engine-template.yml', 'services:\n  engine:\n    image: hermes:1\n'); };
  const still = ask(t, placed, { run: 'agents_still_left', operation: 'update', env: { GTMWORKS_DATABASE_COPY: '/backups/database.dump', GTMWORKS_AGENTS_FOLLOW: 'yes' } });
  assert.deepEqual([still.status, still.said], [0, '']);
});
for (const [why, change, said] of [
  ['pins another Engine', ({ write }) => write('release/scripts/engine-template.yml', 'services:\n  engine:\n    image: hermes:2\n'), 'it pins another Engine than gtmworks-engine-first runs.'],
  ['does not name the plugin one Engine loaded', own('second', { revision: 'cccccccccccc' }), 'its pages are not proven with the version gtmworks-engine-second runs.'],
  ['names no plugin it is proven with', ({ remove }) => remove('release/plugin-revisions'), 'its pages are not proven with the version gtmworks-engine-first runs.'],
  ['meets an Engine that has no files of its own yet', ({ write }) => write('install/.engines/second/.env', `ENGINE_PLUGIN_REVISION=${now}\n`), 'gtmworks-engine-second does not run from its own files yet.'],
  ['applies a cutover', ({ write }) => write('install/applied', '001.sql\n'), 'it applies a cutover (002_cutover.sql).'],
  ['changes a service around the app', ({ write }) => write('release/services', services.replace('db-1', 'db-2')), around],
  ['meets an install with no Engine', ({ remove }) => remove('install/.engines'), 'this install has no Engine of its own yet.'],
]) test(`the pages wait for the Agents when a release ${why}`, t => {
  const run = ask(t, at => { later(at); change(at); }, follow);
  assert.deepEqual([run.status, run.said], [codeOf(said), said]);
});
// #4495: the pages that move while the version before serves beside them run the Plan board's migrations while its own still serves.
test('a Plan board migration the version before is not said to run on holds the pages that move while people work, and only those', t => {
  const board = (extra = {}) => at => {
    later(at); at.write('release/docker-compose.install.yml', 'services:\n  gateway:\n    volumes:\n      - ./scripts/nginx.conf:/etc/nginx/default.conf:ro\n  plan-board:\n    image: board@2\n  end:\n');
    at.write('install/board-applied', '0001_boards.sql\n'); at.write('release/board/0001_boards.sql', 'create table a();\n');
    for (const [name, text] of Object.entries(extra)) at.write(`release/board/${name}`, text);
  };
  const asked = (change, env = {}) => { const run = ask(t, change, { ...follow, env: { PIN: 'sandbox-2', GTMWORKS_PAGES_SWITCH: 'yes', ...env } }); return [run.status, run.said]; };
  const drops = { '0002_gone.sql': 'alter table a drop column b;\n' }, adds = { '0002_more.sql': '-- #1: more.\n-- staged\ncreate table c();\n' };
  assert.deepEqual(asked(board()), [0, ''], 'one applied already is not asked about');
  assert.deepEqual(asked(board(adds)), [0, '']);
  assert.deepEqual(asked(board({ ...adds, ...drops })), [81, "it changes the Plan board's tables without saying that the version before runs on them (0002_gone.sql)."]);
  assert.deepEqual(asked(board(drops), { GTMWORKS_PAGES_SWITCH: '' }), [0, ''], 'an update that replaces the Plan board needs no word');
  assert.deepEqual(asked(board(drops), { NO_BOARD: 't' }), [0, ''], 'an install without the Plan board');
  for (const env of [{ BOARD_FAILS: '1' }, { NO_BOARD: '' }]) assert.deepEqual(asked(board(adds), env), [1, "what the release changes in the Plan board's tables could not be read."]);
});
test('the pages\' own update asks once more before its first migration, and waits when the Agents cannot follow any more', t => {
  const asked = { run: 'agents_still_left', operation: 'update', env: { GTMWORKS_DATABASE_COPY: '/backups/database.dump', GTMWORKS_AGENTS_FOLLOW: 'yes', GTMWORKS_AUTOMATIC_UPDATE: '1' } };
  const placed = at => { later(at); at.write('install/scripts/engine-template.yml', 'services:\n  engine:\n    image: hermes:1\n'); };
  assert.deepEqual([ask(t, placed, asked).status, ask(t, placed, asked).said], [0, '']);
  const run = ask(t, at => { placed(at); own('second', { revision: 'cccccccccccc' })(at); }, asked);
  assert.equal(run.status, 76);
  assert.match(run.said, /^The automatic update waits: only the database was copied, and its pages are not proven with the version gtmworks-engine-second runs\. Nothing was migrated/);
});

// The update's own asking, right before its first migration: a wait (76), so the next try takes the full backup.
const late = { run: 'agents_still_left', operation: 'update', env: { GTMWORKS_DATABASE_COPY: '/backups/database.dump', GTMWORKS_AUTOMATIC_UPDATE: '1' } };
test('an update with only the database copied stops before it migrates when it would start an Agent\'s Engine again', t => {
  const still = ask(t, undefined, late);
  assert.deepEqual([still.status, still.said], [0, '']);
  const run = ask(t, ({ write }) => write('install/containers/engine-second', 'engine-older'), late);
  assert.equal(run.status, 76);
  assert.equal(run.said, `The automatic update waits: only the database was copied, and ${again('second')} Nothing was migrated: the next try takes the full backup.`);
  // A person's update makes the next try itself (#5774).
  assert.equal(ask(t, ({ write }) => write('install/containers/engine-second', 'engine-older'), { ...late, env: { ...late.env, GTMWORKS_AUTOMATIC_UPDATE: '' } }).said,
    `The update starts again with the full backup: only the database was copied, and ${again('second')} Nothing was migrated.`);
  // Any other update took its full backup and is not asked.
  assert.equal(ask(t, ({ write }) => write('release/plugin.yaml', yaml(next)), { ...late, env: { GTMWORKS_DATABASE_COPY: '' } }).status, 0);
  const at = text => { const index = install.indexOf(text); assert.ok(index > 0, text); return index; };
  assert.ok(at('\nagents_still_left || exit $?\n') < at('\nbackup_before_drop || exit 1\napply_migrations\n'));
});
