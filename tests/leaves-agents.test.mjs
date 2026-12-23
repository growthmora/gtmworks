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
  'template_lines', 'engine_unchanged', 'agents_unchanged', 'plugin_revision_in', 'leaves_agents', 'agents_still_left'].map(fn).join('');

// What Compose would hash is a line per service; the Engine's follows the plugin revision in the file it is given and the
// sandbox's the image the release pins, as the template's own variables do.
const stubs = `
release_image=gtmworks-next
node_image=node
compose() { cat "$INSTALL/applied"; [ -z "\${DB_FAILS:-}" ]; }
engine() {
  file=$(engine_folder "$1")/.env
  echo "engine engine-$(sed -n 's/^ENGINE_PLUGIN_REVISION=//p' "$file")"
  echo "sandbox sandbox-\${SANDBOX_IMAGE:-$(cat "$INSTALL/.install-lock/work-sandbox-image")}"
}
docker() {
  case "$*" in
    *'cat /app/install/scripts/engine-template.yml') cat "$RELEASE/template"; [ -z "\${IMAGE_FAILS:-}" ];;
    *'ls /app/install/supabase/migrations') cat "$RELEASE/migrations";;
    *'cat /app/install/scripts/'*) cat "$RELEASE/mounted";;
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
    'release/template': 'services:\n  engine: {}\n', 'release/migrations': '001.sql\n002_cutover.sql\n003.sql\n', 'release/plugin.yaml': yaml(now), 'release/missing': '', 'release/mounted': 'listen 8080;\n', 'install/scripts/nginx.conf': 'listen 8080;\n',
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
const unread = 'what the release changes could not be read.', around = 'it changes a service around the app, or one does not run as it was made.';
const full = {
  'another plugin': [({ write }) => write('release/plugin.yaml', yaml(next)), again('first')],
  'another work sandbox image': [undefined, again('first'), { PIN: 'sandbox-2' }],
  'another Engine template': [({ write }) => write('release/template', 'services:\n  engine: {image: another}\n'), again('first')],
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
  assert.equal(run.status, 1);
  assert.equal(run.said, said);
});

// The update's own asking, right before its first migration: a wait (76), so the next try takes the full backup.
const late = { run: 'agents_still_left', operation: 'update', env: { GTMWORKS_DATABASE_COPY: '/backups/database.dump' } };
test('an update with only the database copied stops before it migrates when it would start an Agent\'s Engine again', t => {
  const still = ask(t, undefined, late);
  assert.deepEqual([still.status, still.said], [0, '']);
  const run = ask(t, ({ write }) => write('install/containers/engine-second', 'engine-older'), late);
  assert.equal(run.status, 76);
  assert.equal(run.said, `The automatic update waits: only the database was copied, and ${again('second')} Nothing was migrated: the next try takes the full backup.`);
  // Any other update took its full backup and is not asked.
  assert.equal(ask(t, ({ write }) => write('release/plugin.yaml', yaml(next)), { ...late, env: { GTMWORKS_DATABASE_COPY: '' } }).status, 0);
  const at = text => { const index = install.indexOf(text); assert.ok(index > 0, text); return index; };
  assert.ok(at('\nagents_still_left || exit $?\n') < at('\nbackup_before_drop || exit 1\napply_migrations\n'));
});
