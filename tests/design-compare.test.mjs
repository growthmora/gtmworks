import test from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, symlinkSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { parseArgs, screens, outputPaths, resolveStaticPath, startStaticServer, fixture, pressUntilShown, referenceProblems } from '../scripts/design-compare-lib.mjs';
import { createHash } from 'node:crypto';

const valid = ['--screen', 'chats', '--width', '1440'];

test('a full set of arguments gives the options with per-screen defaults', () => {
  const options = parseArgs(valid);
  assert.equal(options.screen, 'chats');
  assert.equal(options.width, 1440);
  assert.equal('lang' in options || 'theme' in options, false, 'English and dark only (ADR 0070): no language or theme to pick');
  assert.equal(options.builtUrl, 'http://127.0.0.1:3000');
  assert.equal(options.builtPath, screens.chats.builtPath);
  assert.equal(options.referenceOnly, false);
  const custom = parseArgs([...valid, '--built-path', '/c/x/home', '--built-url', 'http://localhost:4000/', '--sign-in', 'a@b.c', '--out', 'x.png', '--reference-only']);
  assert.deepEqual([custom.builtPath, custom.builtUrl, custom.signIn, custom.out, custom.referenceOnly], ['/c/x/home', 'http://localhost:4000', 'a@b.c', 'x.png', true]);
});

test('the comparison accepts every named layout screen against the seeded Company', () => {
  const board = 'plan/b/61000000-0000-0000-0000-000000000011';
  const routes = {
    chats: ['chats', 'chat'], inbox: ['inbox', 'approvals'], plan: ['plan', board],
    'boards-home': ['home', 'plan'], card: ['card', 'plan/c/61000000-0000-0000-0000-000000000013'],
    kanban: ['kanban', 'work/kanban'], dock: ['dock', board], search: ['search', board],
    phone: ['phone', 'chat'], agents: ['agents', 'agents'], agent: ['agents/lead', 'agents'], settings: ['settings', 'settings?section=company'],
  };
  for (const [name, [hash, path]] of Object.entries(routes)) {
    const options = parseArgs(['--screen', name, '--width', '390']);
    assert.equal(options.builtPath, '/c/rs-learning/' + path);
    assert.equal(screens[name].hash, '#/' + hash);
  }
  const paths = outputPaths({ screen: 'chats', width: 390, out: 'shots/chats' });
  assert.notEqual(paths.report, paths.sideBySide);
});

test('the optional compare fixture holds the reference agent grid and Lead as the main Agent, and no chat', () => {
  const sql = readFileSync(fixture.file, 'utf8');
  // It refuses any database but the seeded local one before it writes anything, and the tool never applies it.
  const guard = sql.indexOf("raise exception 'design-compare fixture: only for the seeded local database");
  assert.ok(guard > 0, 'the fixture has its guard');
  assert.ok(guard < sql.indexOf('insert into'), 'the guard runs before the first insert');
  assert.ok(sql.trimStart().startsWith('--') && sql.includes('begin;') && sql.trimEnd().endsWith('commit;'), 'one transaction');
  assert.doesNotMatch(readFileSync('scripts/design-compare.mjs', 'utf8'), /design-compare-fixture|supabase|execFile/, 'the compare tool never writes to a database');
  // Only an explicit manual run of the comparison workflow loads it, into that run's own fresh database.
  const workflow = readFileSync('.github/workflows/design-compare.yml', 'utf8');
  assert.match(workflow, /workflow_dispatch:/);
  assert.doesNotMatch(workflow, /pull_request:|push:/);
  assert.equal(fixture.file, 'scripts/design-compare-fixture.sql');
  for (const name of ['Lead', 'Ads', 'SEO & Content', 'Analyst', 'Critic']) assert.ok(sql.includes(`'${name}'`), name);
  assert.ok(sql.includes("x.n=1 and not exists(select 1 from public.hermes_agents where company_id='10000000-0000-0000-0000-000000000001' and is_default)"), 'Lead is the main Agent');
  assert.equal(fixture.mainAgent, '61000000-0000-0000-0000-000000000001');
  assert.equal(fixture.agent, '61000000-0000-0000-0000-000000000002');
  assert.doesNotMatch(sql, /\b(delete|update|truncate|drop)\b/i, 'the fixture only adds');
});

test('the comparison fixture writes no row of the old Conversation record', () => {
  const sql = readFileSync(fixture.file, 'utf8');
  for (const table of ['conversations', 'conversation_messages', 'conversation_run_ends', 'conversation_attachments']) {
    assert.doesNotMatch(sql, new RegExp(`\\b(?:public\\.)?${table}\\b`, 'i'), `the fixture writes no ${table} row`);
  }
  assert.equal(existsSync('scripts/design-compare-chat-loading.sql'), false, 'the chat loading screen and its setup are gone');
});

// Runs the workflow's own fixture step under bash -e (as Actions does) with fake docker and npx on PATH.
function runFixtureStep(dockerExit) {
  const workflow = readFileSync('.github/workflows/design-compare.yml', 'utf8');
  const step = workflow.match(/- name: load the comparison fixture\n\s+run: ([^\n]+)\n/)[1];
  const bin = mkdtempSync(join(tmpdir(), 'design-compare-step-'));
  // The pinned CLI sends the whole file as one prepared statement, which Postgres refuses for several commands.
  writeFileSync(join(bin, 'npx'), "#!/bin/sh\necho 'ERROR: cannot insert multiple commands into a prepared statement (SQLSTATE 42601)' >&2\nexit 1\n", { mode: 0o755 });
  writeFileSync(join(bin, 'docker'), `#!/bin/sh\nprintf '%s\\n' "$@" > "${bin}/args"\ncat > "${bin}/stdin"\nexit ${dockerExit}\n`, { mode: 0o755 });
  const result = spawnSync('bash', ['-e', '-c', step], { encoding: 'utf8', env: { ...process.env, PATH: `${bin}:${process.env.PATH}` } });
  const read = name => { try { return readFileSync(join(bin, name), 'utf8'); } catch { return null; } };
  const out = { status: result.status, stderr: result.stderr, args: read('args')?.trimEnd().split('\n'), stdin: read('stdin') };
  rmSync(bin, { recursive: true, force: true });
  return out;
}

test('the fixture step streams the file unchanged to psql in the local database container, which runs several commands', () => {
  const { status, stderr, args, stdin } = runFixtureStep(0);
  assert.equal(status, 0, stderr);
  const project = readFileSync('supabase/config.toml', 'utf8').match(/^project_id = "(.*)"/m)[1];
  assert.deepEqual(args, ['exec', '-i', `supabase_db_${project}`, 'psql', '-X', '-h', '/var/run/postgresql', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1']);
  // The file's own begin/commit is the transaction, so psql gets no --single-transaction on top of it.
  assert.equal(stdin, readFileSync(fixture.file, 'utf8'));
});

test('a refused or failed fixture fails the step, so no capture runs on a half-loaded database', () => {
  const { status, stdin } = runFixtureStep(3);
  assert.notEqual(status, 0);
  assert.equal(stdin, readFileSync(fixture.file, 'utf8'));
});

test('bad arguments are rejected with a message naming the problem', () => {
  const rejects = (argv, pattern) => assert.throws(() => parseArgs(argv), error => error.exitCode === 2 && pattern.test(error.message));
  rejects(valid.map(v => (v === '1440' ? 'wide' : v)), /--width must be a whole number of pixels/);
  rejects(valid.map(v => (v === '1440' ? '0' : v)), /--width must be a whole number of pixels/);
  rejects([...valid, '--lang', 'ar'], /Unknown option --lang/);
  rejects([...valid, '--theme', 'light'], /Unknown option --theme/);
  rejects(valid.map(v => (v === 'chats' ? 'nowhere' : v)), /Unknown screen "nowhere"\. Valid screens: chats/);
  rejects(['--width', '1440'], /--screen is required/);
  rejects([...valid, '--colour', 'red'], /Unknown option --colour/);
  rejects(['--screen'], /--screen needs a value/);
});

// A page whose button does nothing for its first `asleep` presses, as before the page has come alive (#5601). `toggles`
// is Lead's button: it carries aria-pressed, a press on the open dock closes it, and the dock shows two waits after the press.
function sleepyPage({ asleep, toggles }) {
  const late = () => Object.assign(new Error('Timeout'), { name: 'TimeoutError' });
  let presses = 0, open = false, waits = 0;
  return {
    presses: () => presses,
    button: {
      getAttribute: async () => (toggles ? String(open) : null),
      click: async () => { if (++presses > asleep) { open = toggles ? !open : true; waits = toggles ? 2 : 0; } },
    },
    panel: {
      isVisible: async () => open && waits === 0,
      waitFor: async () => { if (!open || waits-- > 0) throw late(); },
    },
  };
}

test('a press the page was not ready for is made again until the panel shows, and never on an open dock', async () => {
  const dock = sleepyPage({ asleep: 2, toggles: true });
  await pressUntilShown(dock.button, dock.panel);
  assert.equal(dock.presses(), 3, 'the dock was slow to show after the third press and was not pressed closed');
  const search = sleepyPage({ asleep: 1, toggles: false });
  await pressUntilShown(search.button, search.panel);
  assert.equal(search.presses(), 2);
});

test('a panel that never shows fails at the time limit, and any other fault fails at once', async () => {
  const dead = sleepyPage({ asleep: Infinity, toggles: true });
  await assert.rejects(pressUntilShown(dead.button, dead.panel, 20), /did not show within 0\.02 s: Timeout/);
  const closed = { getAttribute: async () => { throw new Error('page closed'); } };
  await assert.rejects(pressUntilShown(closed, dead.panel), /page closed/);
});

test('the output name is deterministic and the single images sit next to it', () => {
  const options = parseArgs(valid);
  assert.deepEqual(outputPaths(options), {
    sideBySide: 'test-results/design-compare/chats-1440.png', report: 'test-results/design-compare/chats-1440.json',
    reference: 'test-results/design-compare/chats-1440-reference.png',
    built: 'test-results/design-compare/chats-1440-built.png',
  });
  assert.deepEqual(outputPaths(parseArgs([...valid, '--out', 'shots/a.png'])), {
    sideBySide: 'shots/a.png', report: 'shots/a.json', reference: 'shots/a-reference.png', built: 'shots/a-built.png',
  });
});

test('static paths never leave the reference folder', () => {
  assert.equal(resolveStaticPath('/srv/ref', '/app.js'), '/srv/ref/app.js');
  assert.equal(resolveStaticPath('/srv/ref', '/'), '/srv/ref/index.html');
  assert.equal(resolveStaticPath('/srv/ref', '/index.html?lang=ar'), '/srv/ref/index.html');
  assert.equal(resolveStaticPath('/srv/ref', '/../secret'), null);
  assert.equal(resolveStaticPath('/srv/ref', '/%2e%2e/secret'), null);
  assert.equal(resolveStaticPath('/srv/ref', '/a/%2e%2e/%2e%2e/secret'), null);
  assert.equal(resolveStaticPath('/srv/ref', '/..%2fsecret'), null);
  assert.equal(resolveStaticPath('/srv/ref-other/x', '/x'), '/srv/ref-other/x/x');
  assert.equal(resolveStaticPath('/srv/ref', '/%E0%A4%A'), null);
});

function get(port, path) {
  return new Promise((resolve, reject) => {
    // node:http sends the path as written, so `..` reaches the server unnormalised.
    request({ host: '127.0.0.1', port, path }, response => {
      let body = '';
      response.on('data', chunk => { body += chunk; });
      response.on('end', () => resolve({ status: response.statusCode, type: response.headers['content-type'], body }));
    }).on('error', reject).end();
  });
}

test('the static server serves the reference and answers 404 for traversal', async () => {
  const parent = mkdtempSync(join(tmpdir(), 'design-compare-'));
  const root = join(parent, 'ref');
  mkdirSync(root);
  writeFileSync(join(root, 'index.html'), '<p>reference</p>');
  writeFileSync(join(root, 'app.js'), 'x');
  writeFileSync(join(parent, 'secret.txt'), 'secret');
  const server = await startStaticServer(root);
  try {
    const { port } = server.address();
    const index = await get(port, '/?lang=ar');
    assert.equal(index.status, 200);
    assert.equal(index.body, '<p>reference</p>');
    assert.match(index.type, /text\/html/);
    assert.match((await get(port, '/app.js')).type, /javascript/);
    for (const path of ['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/missing.js']) {
      const response = await get(port, path);
      assert.equal(response.status, 404, path);
      assert.doesNotMatch(response.body, /secret/, path);
    }
  } finally {
    await new Promise(resolve => server.close(resolve));
    rmSync(parent, { recursive: true, force: true });
  }
});

// The tool checks the reference it draws from against its SHA256SUMS before it captures (#285, #271), on a copy made
// here: no CI test reads the frozen reference itself.
test('the tool accepts a reference that is its SHA256SUMS, file for file, and names every difference otherwise', () => {
  const root = mkdtempSync(join(tmpdir(), 'design-reference-'));
  const sum = text => createHash('sha256').update(text).digest('hex');
  try {
    mkdirSync(join(root, '.assets'));
    mkdirSync(join(root, 'app'), { recursive: true });
    writeFileSync(join(root, 'app/index.html'), '<p>reference</p>');
    writeFileSync(join(root, '.assets', 'face.svg'), '<svg/>');
    writeFileSync(join(root, 'SHA256SUMS'), `${sum('<p>reference</p>')}  ./app/index.html\n${sum('<svg/>')} *.assets/face.svg\n`);
    assert.deepEqual(referenceProblems(root), []);
    mkdirSync(join(root, 'app'), { recursive: true });
    writeFileSync(join(root, 'app/index.html'), '<p>edited</p>');
    writeFileSync(join(root, 'extra.js'), 'x');
    rmSync(join(root, '.assets', 'face.svg'));
    writeFileSync(join(root, 'SHA256SUMS'), `${readFileSync(join(root, 'SHA256SUMS'), 'utf8')}not a line\n`);
    assert.deepEqual(referenceProblems(root).sort(), [
      'SHA256SUMS line is not "<sha256>  <path>": not a line', 'changed: app/index.html', 'listed file is missing: .assets/face.svg', 'not in SHA256SUMS: extra.js',
    ].sort());
    rmSync(join(root, 'SHA256SUMS'));
    assert.deepEqual(referenceProblems(root), [`${join(root, 'SHA256SUMS')} is missing`]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the tool stops before it captures when the reference is not its SHA256SUMS, and writes no image', () => {
  const checkout = mkdtempSync(join(tmpdir(), 'compare-checkout-'));
  const root = join(checkout, 'design-reference-layout');
  const out = join(root, 'out', 'home.png');
  try {
    mkdirSync(join(root, 'app'), { recursive: true });
    writeFileSync(join(root, 'app/index.html'), '<p>edited</p>');
    writeFileSync(join(root, 'SHA256SUMS'), `${createHash('sha256').update('<p>reference</p>').digest('hex')}  ./app/index.html\n`);
    mkdirSync(join(checkout, 'scripts'));
    for (const name of ['design-compare.mjs', 'design-compare-lib.mjs', 'design-landmarks.mjs']) cpSync('scripts/' + name, join(checkout, 'scripts', name));
    symlinkSync(join(process.cwd(), 'node_modules'), join(checkout, 'node_modules'));
    const run = spawnSync(process.execPath, ['scripts/design-compare.mjs', '--screen', 'chats', '--width', '1440', '--reference-only', '--out', out], {
      encoding: 'utf8', cwd: checkout,
    });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /design-reference-layout\/ is not the approved copy[\s\S]*changed: app\/index\.html/);
    assert.equal(existsSync(join(root, 'out')), false, 'no capture was written');
  } finally {
    rmSync(checkout, { recursive: true, force: true });
  }
});
