import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createServer } from 'node:net';
import { pathToFileURL } from 'node:url';
import { mailOf, maxLanes, portOf, stackPorts } from './lane.mjs';
import { supabaseSettings } from '../lib/supabase-settings.mjs';

// The local stack's ports are written in supabase/config.toml alone (#1651): every script, library and agent doc reads
// them from there (tests/lane.mjs, `supabase status`) instead of repeating a number. Moving a port (#1645) then means
// editing the config, not each copy.

// The places a port used to be typed by hand, and every root config file beside them. supabase/config.toml is the one
// place that writes them; tests, fixtures, docs/adr and docs/engine-probes may name them (the ticket keeps those out).
const folders = ['scripts/', 'lib/', 'app/', 'worker/', 'addons/', 'docs/agents/', 'sandbox/', '.github/'];
const rootConfig = /^(?:Dockerfile|[^/]+\.(?:js|mjs|mts|ts|json|ya?ml|sh|example))$/;
const inScope = path => path !== 'package-lock.json' && (folders.some(folder => path.startsWith(folder)) || rootConfig.test(path));

// Every tracked file in scope at `root`, with its text.
function treeTexts(root = '.') {
 const texts = new Map();
 for (const path of execFileSync('git', ['ls-files', '-z'], { cwd: root, encoding: 'utf8' }).split('\0').filter(path => path && inScope(path))) {
  const file = join(root, path);
  if (!existsSync(file) || !statSync(file).isFile()) continue;
  const bytes = readFileSync(file);
  if (!bytes.subarray(0, 8000).includes(0)) texts.set(path, bytes.toString('utf8'));
 }
 return texts;
}
const texts = treeTexts();

// Every port any lane's stack binds: lane 0's as supabase/config.toml sets them, and each other lane's, moved by 100.
const ports = Object.keys(stackPorts).flatMap(role => Array.from({ length: maxLanes }, (_, lane) => portOf(role, lane)));

function offenders(files) {
 return [...files].flatMap(([path, text]) => text.split('\n').flatMap((line, index) =>
  ports.filter(port => new RegExp(`\\b${port}\\b`).test(line)).map(port => `${path}:${index + 1}: ${port}`)));
}

test('the stack\'s ports are written in supabase/config.toml alone', () => {
 assert.ok(texts.size > 50, `only ${texts.size} files scanned`);
 assert.ok(texts.has('scripts/web.sh') && texts.has('docs/agents/cloud-verify.md') && texts.has('.github/workflows/ci.yml'));
 assert.equal(inScope('scripts/web.sh'), true);
 assert.equal(inScope('sandbox/exit.py'), true);
 assert.equal(inScope('Dockerfile'), true);
 assert.equal(inScope('supabase/config.toml'), false, 'the config is the one file the guard keeps out of its way');
 assert.deepEqual(offenders(texts), []);
});

test('the guard fails on a stack port planted in a temporary copy of the tree', t => {
 const dir = mkdtempSync(join(tmpdir(), 'gtmworks-ports-'));
 t.after(() => rmSync(dir, { recursive: true, force: true }));
 mkdirSync(join(dir, 'scripts'));
 const port = portOf('db', 1);
 writeFileSync(join(dir, 'scripts/planted.sh'), `db=127.0.0.1:${port}\n`);
 execFileSync('git', ['init', '-q'], { cwd: dir });
 execFileSync('git', ['add', 'scripts/planted.sh'], { cwd: dir });
 assert.deepEqual(offenders(treeTexts(dir)), [`scripts/planted.sh:1: ${port}`]);
});

// A free loopback port, for the Add-on's stub to listen on.
const freePort = () => new Promise(resolve => {
 const server = createServer().listen(0, '127.0.0.1', () => { const { port } = server.address(); server.close(() => resolve(port)); });
});

// scripts/web.sh asks `supabase status` for the stack's addresses; the Plan board gets its database's host and port from
// the database URL it reports, with its own role and password kept as they are (#1367, #1651). A port of null stands for
// a status that reports no database URL.
async function planBoardDatabase(t, lane, { port = portOf('db', lane), databaseUrl } = {}) {
 const addonPort = await freePort();
 const dir = mkdtempSync(join(tmpdir(), `gtmworks-web-${lane}-`));
 t.after(() => rmSync(dir, { recursive: true, force: true }));
 const bin = join(dir, 'bin');
 mkdirSync(bin);
 const stub = (name, body) => { writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`); chmodSync(join(bin, name), 0o755); };
 const found = join(dir, 'database');
 stub('npx', 'printf \'%s\\n\' "$GTMWORKS_TEST_STATUS"');
 // The Plan board writes the address it was given, then listens on its own, as web.sh waits for it (#2555); the worker
 // stays up; the app's server waits for the address, so the script never exits first.
 stub('node', `if [[ \${1:-} == addons/plan-board/server.mjs ]]; then printf '%s\\n' "\${PLAN_BOARD_DATABASE_URL:-}" > "$GTMWORKS_TEST_DB"
 exec "$GTMWORKS_TEST_NODE" -e 'require("net").createServer().listen(+process.env.PORT, process.env.HOST); setTimeout(() => {}, 30000)'; fi
if [[ \${1:-} == worker/index.mjs ]]; then exec sleep 30; fi
if [[ \${1:-} == scripts/web-server.mjs ]]; then for _ in $(seq 1 500); do [[ -s "$GTMWORKS_TEST_DB" ]] && break; sleep 0.01; done; fi`);
 const run = spawnSync('bash', ['scripts/web.sh'], { encoding: 'utf8', timeout: 60000, env: {
  ...process.env, LANE: String(lane), PATH: `${bin}:${process.env.PATH}`, GTMWORKS_TEST_DB: found, GTMWORKS_TEST_NODE: process.execPath, PLAN_BOARD_ADDRESS: `http://127.0.0.1:${addonPort}`,
  ...(databaseUrl === undefined ? {} : { PLAN_BOARD_DATABASE_URL: databaseUrl }),
  GTMWORKS_TEST_STATUS: [
   'API_URL="http://127.0.0.1:1"', 'ANON_KEY="anon"', 'SERVICE_ROLE_KEY="service"',
   ...(port === null ? [] : [`DB_URL="postgresql://postgres:postgres@127.0.0.1:${port}/postgres"`]),
  ].join('\n'),
 } });
 assert.equal(run.status, 0, run.stderr);
 return readFileSync(found, 'utf8').trim();
}
const planBoardUrl = port => `postgresql://plan_board:plan-board-local@127.0.0.1:${port}/postgres`;

test('the Plan board\'s database address comes from the port the stack reports', async t => {
 assert.equal(await planBoardDatabase(t, 0), planBoardUrl(portOf('db', 0)));
 assert.equal(await planBoardDatabase(t, 1), planBoardUrl(portOf('db', 1)));
 // A stack on another port is reached there: the address follows the status, not a copy of the lane formula.
 assert.equal(await planBoardDatabase(t, 0, { port: portOf('db', 1) }), planBoardUrl(portOf('db', 1)));
});

test('PLAN_BOARD_DATABASE_URL wins, even when the status reports no database URL', async t => {
 const databaseUrl = planBoardUrl(26000);
 assert.equal(await planBoardDatabase(t, 0, { port: null, databaseUrl }), databaseUrl);
});

test('cloud:up prints the local database and inbox addresses from the stack\'s ports (#1651)', () => {
 // An inherited lane is ignored: cloud:up always reports lane 0's stack.
 const [database, inbox] = execFileSync(process.execPath, ['scripts/cloud-addresses.mjs'],
  { encoding: 'utf8', env: { ...process.env, TEST_PARALLEL_INDEX: '2' } }).trimEnd().split('\n');
 assert.equal(database, `postgresql://postgres:postgres@127.0.0.1:${portOf('db', 0)}/postgres`);
 assert.equal(inbox, mailOf(0));
 // cloud-up.sh prints those two lines, and nothing of its own.
 const cloudUp = readFileSync('scripts/cloud-up.sh', 'utf8');
 assert.match(cloudUp, /mapfile -t local_addresses < <\(node scripts\/cloud-addresses\.mjs\)/);
 assert.match(cloudUp, /^  Local database:  \$\{local_addresses\[0\]\}$/m);
 assert.match(cloudUp, /^  Local inbox:     \$\{local_addresses\[1\]\} \(sign-in and invite emails land here\)$/m);
});

// lib/supabase-settings.mjs ships in a release image, which has no config and no tests/lane.mjs (lib/ may not import
// tests/): it reads the [api] port from the checkout's config when there is one, and is empty otherwise (#1651).
test('supabaseSettings reads the local URL from supabase/config.toml and holds no port of its own', t => {
 assert.equal(supabaseSettings({ NEXT_PUBLIC_SUPABASE_URL: 'https://example.supabase.co' }).url, 'https://example.supabase.co');
 assert.equal(supabaseSettings({}).url, `http://127.0.0.1:${portOf('api')}`);
 const dir = mkdtempSync(join(tmpdir(), 'gtmworks-release-'));
 t.after(() => rmSync(dir, { recursive: true, force: true }));
 const settingsUrl = pathToFileURL(resolve('lib/supabase-settings.mjs')).href;
 const run = (cwd, env) => execFileSync(process.execPath,
  ['--input-type=module', '-e', `import { supabaseSettings } from '${settingsUrl}'; process.stdout.write(supabaseSettings({}).url);`],
  { cwd, encoding: 'utf8', env: { ...process.env, ...env } });
 assert.equal(run(dir, {}), '');
 // Middleware loads this module on the Edge runtime, which throws on a Node.js API: there it reads no config (#2203).
 assert.equal(run(resolve('.'), { NEXT_RUNTIME: 'edge' }), '');
});
