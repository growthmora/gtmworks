import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, mkdirSync, readFileSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { request } from 'node:http';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  allowProblems, allowedBy, askedFor, builtPathOf, judge, landmarks, outputPaths, parseArgs, referenceProblems, resolveStaticPath,
  sameValue, screens, screensFor, sizes, startStaticServer, summary, verdict,
} from '../scripts/design-compare-lib.mjs';

// #3792: "matches the design" is measured, not ticked. The screens of spec #3698 against `design-reference-layout/`, at
// 1440 × 900 and 390 × 844: each landmark's place and size and each named element's colours and type, judged within a
// tolerance, with an allow file for what differs on purpose (a decision) or until its ticket (a fix).

test('the map holds every screen of spec #3698, each with its prototype address and built page, at both sizes', () => {
  assert.deepEqual(Object.keys(screens), ['chats', 'inbox', 'agents', 'plan', 'kanban', 'card', 'dock', 'settings']);
  for (const [key, screen] of Object.entries(screens)) {
    assert.match(screen.reference, /^#\/[a-z]/, `${key}: a prototype address`);
    assert.match(builtPathOf(screen, null), /^\/c\/rs-learning/, `${key}: a built page on the seed`);
    assert.ok(screen.paths.length, `${key}: the files that draw it`);
  }
  assert.deepEqual(sizes, { desktop: { width: 1440, height: 900 }, phone: { width: 390, height: 844 } });
  assert.deepEqual(landmarks.desktop.map(mark => mark.name), ['rail', 'top bar', 'context panel', 'page head', 'page', 'Agent strip']);
  assert.deepEqual(landmarks.phone.map(mark => mark.name), ['top bar', 'page', 'tab bar']);
  // The Plan, card and dock screens open the compare's own board when the run made it.
  assert.equal(builtPathOf(screens.plan, { board: 'b1', card: 'c1' }), '/c/rs-learning/plan/b/b1');
  assert.equal(builtPathOf(screens.card, { board: 'b1', card: 'c1' }), '/c/rs-learning/plan/c/c1');
  const asked = askedFor('dock', 'desktop', 'built');
  assert.ok(asked.landmarks.some(mark => mark.name === 'Lead’s dock' && mark.selector === 'aside.lead-dock'), 'a screen adds its own landmarks');
});

test('a change runs the screens whose files it touches; the shell, its tokens and the compare itself run every screen', () => {
  assert.deepEqual(screensFor(['app/settings-voice.tsx']), ['settings']);
  assert.deepEqual(screensFor(['app/lead-dock.tsx', 'app/c/[slug]/agents/[[...rest]]/page.tsx']), ['agents', 'dock']);
  assert.deepEqual(screensFor(['addons/plan-board/public/app.js']), ['plan', 'card']);
  for (const file of ['app/frame.tsx', 'app/shell-rail.tsx', 'app/tokens.css', 'app/shell/frame.css', 'scripts/design-compare-lib.mjs', 'design/compare-allow.json']) {
    assert.deepEqual(screensFor([file]), Object.keys(screens), file);
  }
  assert.deepEqual(screensFor(['lib/engine/apps.mjs', 'docs/testing.md', 'tests/x.spec.ts']), []);
  const plan = spawnSync(process.execPath, ['scripts/design-compare.mjs', 'plan'], { input: 'docs/a.md\0app/inbox.tsx\0', encoding: 'utf8' });
  assert.equal(plan.stdout.trim(), 'design-compare-run=true\ndesign-screens=inbox');
  const none = spawnSync(process.execPath, ['scripts/design-compare.mjs', 'plan'], { input: 'docs/a.md\n', encoding: 'utf8' });
  assert.equal(none.stdout.trim(), 'design-compare-run=false\ndesign-screens=');
});

const box = (x, y, width, height, covered = false) => ({ x, y, width, height, covered });

test('a landmark matches at its place and size within 4 px, not covered; one missing, extra, moved or covered differs', () => {
  const reference = { landmarks: { rail: box(0, 0, 64, 900), panel: box(64, 40, 248, 860), strip: box(1392, 40, 48, 860), dock: null }, styles: {} };
  const built = { landmarks: { rail: box(0, 0, 64, 896), panel: box(64, 40, 252, 860, true), strip: null, dock: box(1080, 40, 360, 860) }, styles: {} };
  const lines = Object.fromEntries(judge(reference, built).map(line => [line.measure, line]));
  assert.equal(lines['rail: place and size'].ok, true, 'within 4 px');
  assert.equal(lines['panel: place and size'].ok, false, 'covered by something else');
  assert.equal(lines['panel: place and size'].built, '64,40 252×860, covered');
  assert.equal(lines['strip: place and size'].ok, false);
  assert.equal(lines['strip: place and size'].built, 'not drawn');
  assert.equal(lines['dock: place and size'].ok, false, 'drawn where the prototype draws none');
  assert.equal(judge(reference, { ...built, landmarks: { ...built.landmarks, rail: box(0, 0, 64, 895) } }).find(line => line.measure === 'rail: place and size').ok, false, '5 px off');
});

test('colours are compared as drawn, type by size, weight and first family; a failed step to open the state differs', () => {
  assert.equal(sameValue('color', 'rgba(245, 245, 245, 1)', 'rgba(247, 243, 245, 1)'), true);
  assert.equal(sameValue('color', 'rgba(245, 245, 245, 1)', 'rgba(250, 250, 250, 1)'), false);
  assert.equal(sameValue('background-color', 'rgba(18, 18, 18, 1)', 'rgba(18, 18, 18, 0.9)'), false);
  assert.equal(sameValue('font-size', '13px', '13.4px'), true);
  assert.equal(sameValue('font-size', '13px', '14px'), false);
  assert.equal(sameValue('font-family', 'intervariable', 'ibm plex sans'), false);
  const lines = judge({ landmarks: {}, styles: { title: { 'font-size': '13px', color: 'rgba(1, 1, 1, 1)' }, gone: null } }, { landmarks: {}, styles: { title: { 'font-size': '14px' } }, stepError: 'not opened: timeout' });
  assert.deepEqual(lines.map(line => [line.measure, line.built, line.ok]), [
    ['the screen\'s state opened', 'not opened: timeout', false],
    ['title: font-size', '14px', false],
    ['title: color', 'not drawn', false],
  ]);
});

test('the allow file names a decision or a ticket and why; a ticket\'s line that matches nothing fails, so it leaves with the fix', () => {
  assert.deepEqual(allowProblems([{ screen: 'settings', decision: '0206', why: 'Removed on purpose by decision 0206.' }, { screen: 'chats', size: 'desktop', measure: 'Agent strip', ticket: 3800, why: 'The shell has no Agent strip yet.' }]), []);
  assert.deepEqual(allowProblems([{ screen: 'nowhere', why: 'x' }, { screen: 'chats', decision: '0201', ticket: 1, why: 'both named here' }, { screen: 'chats', size: 'tablet', ticket: 2, why: 'a size that is not one', extra: 1 }]), [
    'entry 1: unknown screen "nowhere"', 'entry 1: names exactly one of a decision ("0201") or a ticket (a number)', 'entry 1: says why',
    'entry 2: names exactly one of a decision ("0201") or a ticket (a number)',
    'entry 3: unknown size "tablet"', 'entry 3: unknown key "extra"',
  ]);
  assert.deepEqual(allowProblems({}), ['the allow file is not a list']);
  const allow = [
    { screen: 'chats', measure: 'Agent strip', ticket: 3800, why: 'The shell has no Agent strip yet.' },
    { screen: 'inbox', size: 'phone', ticket: 3801, why: 'The Inbox head is not built yet.' },
    { screen: 'agents', decision: '0201', why: 'Removed on purpose, decision 0201.' },
  ];
  assert.equal(allowedBy(allow, 'chats', 'phone', 'Agent strip: place and size'), allow[0], 'a measure\'s start');
  assert.equal(allowedBy(allow, 'chats', 'desktop', 'Agent stripe: x'), null);
  assert.equal(allowedBy(allow, 'inbox', 'desktop', 'rail: background-color'), null, 'another size');
  const differs = (measure) => ({ measure, reference: 'a', built: 'b', ok: false });
  const results = [
    { screen: 'chats', size: 'desktop', lines: [differs('Agent strip: place and size'), differs('rail: background-color')] },
    { screen: 'inbox', size: 'desktop', lines: [] },
    { screen: 'inbox', size: 'phone', lines: [] },
  ];
  const judged = verdict(results, allow);
  assert.deepEqual(judged.failing.map(line => `${line.screen} ${line.measure}`), ['chats rail: background-color']);
  assert.deepEqual(judged.allowed.map(line => line.by.ticket), [3800]);
  assert.deepEqual(judged.fixed, [allow[1]], 'the Inbox phone matches now: its line goes');
  assert.equal(judged.passes, false);
  assert.equal(verdict([{ screen: 'chats', size: 'desktop', lines: [differs('Agent strip: x')] }], allow.slice(0, 1)).passes, true);
  const text = summary(results, judged, 'the artifact');
  assert.match(text, /\*\*1 measure differ/);
  assert.match(text, /The allow file's line for inbox \(phone\) \(#3801\) now matches nothing/);
  assert.match(text, /\| Agent strip: place and size \| a \| b \| allowed: #3800 \|/);
  assert.match(text, /\| rail: background-color \| a \| b \| \*\*differs\*\* \|/);
  assert.match(text, /Image: `chats-desktop\.png`/);
});

test('the repo\'s allow file is valid and names the screens it allows by their tickets or decisions', () => {
  const allow = JSON.parse(readFileSync('design/compare-allow.json', 'utf8'));
  assert.deepEqual(allowProblems(allow), []);
});

test('arguments: every screen at both sizes by default; a screen list, one size, the board fixture; unknown names refused', () => {
  const options = parseArgs([]);
  assert.deepEqual([options.screens, options.sizes, options.builtUrl, options.signIn, options.out, options.fixture], [Object.keys(screens), ['desktop', 'phone'], 'http://127.0.0.1:3000', 'omar@example.com', 'test-results/design-compare', false]);
  const custom = parseArgs(['--screen', 'chats,inbox', '--size', 'phone', '--fixture', '--built-url', 'http://localhost:4000/', '--out', 'x', '--reference-only']);
  assert.deepEqual([custom.screens, custom.sizes, custom.fixture, custom.builtUrl, custom.out, custom.referenceOnly], [['chats', 'inbox'], ['phone'], true, 'http://localhost:4000', 'x', true]);
  const rejects = (argv, pattern) => assert.throws(() => parseArgs(argv), error => error.exitCode === 2 && pattern.test(error.message));
  rejects(['--screen', 'home'], /Unknown screen "home"\. Valid screens: chats/);
  rejects(['--size', 'tablet'], /Unknown size "tablet"/);
  rejects(['--width', '1440'], /Unknown option --width/);
  rejects(['--screen'], /--screen needs a value/);
  assert.deepEqual(outputPaths('out', 'chats', 'phone'), { sideBySide: 'out/chats-phone.png', reference: 'out/chats-phone-reference.png', built: 'out/chats-phone-built.png' });
});

test('static paths never leave the reference folder', () => {
  assert.equal(resolveStaticPath('/srv/ref', '/app.js'), '/srv/ref/app.js');
  assert.equal(resolveStaticPath('/srv/ref', '/'), '/srv/ref/index.html');
  assert.equal(resolveStaticPath('/srv/ref', '/app/index.html#/chats'), '/srv/ref/app/index.html');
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
    const index = await get(port, '/');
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
    mkdirSync(join(root, 'app'));
    writeFileSync(join(root, 'app', 'index.html'), '<p>reference</p>');
    writeFileSync(join(root, 'NOTES.md'), 'notes');
    writeFileSync(join(root, 'SHA256SUMS'), `${sum('<p>reference</p>')}  ./app/index.html\n${sum('notes')} *NOTES.md\n`);
    assert.deepEqual(referenceProblems(root), []);
    writeFileSync(join(root, 'app', 'index.html'), '<p>edited</p>');
    writeFileSync(join(root, 'extra.js'), 'x');
    rmSync(join(root, 'NOTES.md'));
    writeFileSync(join(root, 'SHA256SUMS'), `${readFileSync(join(root, 'SHA256SUMS'), 'utf8')}not a line\n`);
    assert.deepEqual(referenceProblems(root).sort(), [
      'SHA256SUMS line is not "<sha256>  <path>": not a line', 'changed: app/index.html', 'listed file is missing: NOTES.md', 'not in SHA256SUMS: extra.js',
    ].sort());
    rmSync(join(root, 'SHA256SUMS'));
    assert.deepEqual(referenceProblems(root), [`${join(root, 'SHA256SUMS')} is missing`]);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('the tool stops before it captures when the reference is not its SHA256SUMS, and writes no image', () => {
  const root = mkdtempSync(join(tmpdir(), 'design-reference-'));
  const out = join(root, 'out');
  try {
    mkdirSync(join(root, 'app'));
    writeFileSync(join(root, 'app', 'index.html'), '<p>edited</p>');
    writeFileSync(join(root, 'SHA256SUMS'), `${createHash('sha256').update('<p>reference</p>').digest('hex')}  ./app/index.html\n`);
    const run = spawnSync(process.execPath, ['scripts/design-compare.mjs', '--screen', 'chats', '--reference-only', '--out', out], {
      encoding: 'utf8', env: { ...process.env, GTMWORKS_DESIGN_REFERENCE: root },
    });
    assert.equal(run.status, 1, run.stderr);
    assert.match(run.stderr, /design-reference-layout\/ is not the approved copy[\s\S]*changed: app\/index\.html/);
    assert.equal(existsSync(out), false, 'no capture was written');
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
