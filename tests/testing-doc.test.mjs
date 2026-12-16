import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { DOC, caseDecisions, caseRow, parseRows, problems, readRows, renderTables, rowLines, rowProblems, rowPath, testFiles } from '../scripts/testing-doc.mjs';

// Every file under tests/ has one row, and the row lives with the file it names, in tests/rows/ (#69, #229): two pull
// requests that add different tests never edit one shared table, so `docs/testing.md` keeps no table of its own and
// points at `node scripts/testing-doc.mjs --print`, which prints the rows as a table, sorted by path. This file fails
// when a file has no row, a row names no file, a row file keeps two rows for its own file, or the doc carries a table.
const row = path => ({ path, file: rowPath(path), row: `| \`${path}\` | promise | — | — | keep |`, cases: [], other: [] });

test('a file with no row and a row with no file are both named, and each file keeps exactly one row', () => {
  assert.deepEqual(rowProblems(['a.test.mjs', 'b.test.mjs'], [row('a.test.mjs')]), [
    'tests/b.test.mjs: no row (write tests/rows/b.test.mjs.md)',
  ]);
  assert.deepEqual(rowProblems(['a.test.mjs'], [row('a.test.mjs'), row('gone.test.mjs')]), [
    'tests/rows/gone.test.mjs.md: names no file (tests/gone.test.mjs does not exist)',
  ]);
  assert.deepEqual(rowProblems(['a.test.mjs'], [row('a.test.mjs'), row('a.test.mjs')]), [
    'tests/a.test.mjs: more than one row (tests/rows/a.test.mjs.md and tests/rows/a.test.mjs.md)',
  ]);
});

test('a row file that keeps two rows for its own file is a problem, and one row stays valid', () => {
  mkdirSync('test-results', { recursive: true });
  const dir = mkdtempSync(join('test-results', 'rows-two-'));
  try {
    const file = join(dir, 'tests/rows/a.test.mjs.md');
    const line = 'file: `a.test.mjs`\npromise: promise\nruntime: —\nalso guarded by: —\ndecision: keep';
    mkdirSync(join(dir, 'tests/rows'), { recursive: true });
    writeFileSync(file, `${line}\n`);
    assert.deepEqual(rowProblems(['a.test.mjs'], readRows(dir)), []);
    writeFileSync(file, `${line}\n${line}\n`);
    assert.deepEqual(rowProblems(['a.test.mjs'], readRows(dir)), ['tests/rows/a.test.mjs.md: has 2 rows for tests/a.test.mjs']);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('every file under tests/ has exactly one row in tests/rows/, and docs/testing.md carries no table of its own', () => {
  assert.deepEqual(problems(), []);
  const rows = readRows();
  const files = testFiles();
  assert.deepEqual(rows.filter(entry => entry.row).map(entry => entry.path).sort(), files.sort());
  assert.equal(new Set(rows.map(entry => entry.path)).size, rows.length);
  // A spec whose last case moved or was removed is gone, and only its case rows are kept.
  for (const entry of rows.filter(entry => !entry.row)) {
    assert.ok(entry.path.endsWith('.spec.ts') && !files.includes(entry.path), `${entry.file} keeps only the cases of a spec no longer in the tree`);
    assert.ok(entry.cases.every(line => / \| (moved|removed) \|/.test(line)), `${entry.file} keeps no case that stays`);
  }
  assert.ok(rows.filter(entry => entry.cases.length > 0).length > 20, 'the browser specs keep their case rows');
  const doc = readFileSync(DOC, 'utf8');
  assert.match(doc, /node scripts\/testing-doc\.mjs --print/, 'docs/testing.md points at the command that prints the rows');
  assert.doesNotMatch(doc, /^\| File \| Promise \| Runtime \| Also guarded by \| Decision \|$/m, 'docs/testing.md carries no generated file table');
  assert.doesNotMatch(doc, /^\| Case \| Decision \| Why, and what guards it now \|$/m, 'docs/testing.md carries no generated case table');
});

// #229: the row travels with the test, so two branches that add different tests do not conflict in one table. Their new
// files sort next to each other at the top here, with no existing row between them, so a generated table would see two
// insertions at one place and conflict: the rows keep the merge clean, and the printed table still holds both.
test('two branches that each add an adjacent test with its row merge without a conflict, and the printed table holds both', t => {
  mkdirSync('test-results', { recursive: true });
  const dir = mkdtempSync(join('test-results', 'rows-merge-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  execFileSync('git', ['clone', '--quiet', '--shared', resolve('.'), dir], { encoding: 'utf8' });
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8' });
  git('config', 'user.email', 'tests@example.test');
  git('config', 'user.name', 'testing doc');
  // The commit itself, not the branch name: on a detached checkout `--abbrev-ref HEAD` reads back as "HEAD".
  const base = git('rev-parse', 'HEAD').trim();
  const files = ['aa-merge-a.test.mjs', 'aa-merge-b.test.mjs'];
  const add = (branch, file) => {
    git('checkout', '--quiet', '-b', branch);
    writeFileSync(join(dir, 'tests', file), `import { test } from 'node:test';\ntest('added on ${branch}', () => {});\n`);
    const rowFile = join(dir, 'tests/rows', `${file}.md`);
    mkdirSync(join(dir, 'tests/rows'), { recursive: true });
    writeFileSync(rowFile, `file: \`${file}\`\npromise: a test added on ${branch}, with its row\nruntime: —\nalso guarded by: —\ndecision: keep\n`);
    git('add', '--all');
    git('commit', '--quiet', '-m', `test: add ${file}`);
  };
  add('first', files[0]);
  git('checkout', '--quiet', base);
  add('second', files[1]);
  git('checkout', '--quiet', 'first');
  const merge = spawnSync('git', ['merge', '--no-edit', 'second'], { cwd: dir, encoding: 'utf8' });
  assert.equal(merge.status, 0, `the branches conflicted:\n${merge.stdout}${merge.stderr}`);
  assert.equal(git('rev-list', '--parents', '-1', 'HEAD').trim().split(' ').length, 3, 'the merge has two parents, so it did not fast-forward');
  assert.equal(git('status', '--porcelain').trim(), '', 'the merge left no conflict behind');
  for (const file of files) {
    assert.match(readFileSync(join(dir, 'tests/rows', `${file}.md`), 'utf8'), new RegExp(`^file: \`${file}\`$`, 'm'), `the merge keeps ${file}'s row`);
  }
  // The printed table outgrew execFileSync's 1 MiB default as rows were added (#1398): read it whole.
  const printed = execFileSync(process.execPath, ['scripts/testing-doc.mjs', '--print'], { cwd: dir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  assert.doesNotMatch(printed, /^(<{7}|={7}|>{7})/m, 'the printed table has conflict markers');
  const fileRows = printed.split('\n').filter(line => /^\| `[^`]+` \|/.test(line));
  assert.deepEqual(fileRows.slice(0, 2).map(line => /^\| `([^`]+)` \|/.exec(line)[1]), files, 'both added rows lead the table, sorted by path');
  const check = spawnSync(process.execPath, ['scripts/testing-doc.mjs'], { cwd: dir, encoding: 'utf8' });
  assert.equal(check.status, 0, `the merged rows are not valid:\n${check.stdout}${check.stderr}`);
});


// #2522: a row is written a line to each thing it says, so two tickets that extend one test add two lines and git merges
// them; `--print` joins the lines back into the one table row it always printed.
const long = '| `a.test.mjs` | First thing (#1). Second thing, with a list (#2, #3); more (#4), and one more (#5): last. | 1.2 s | b.spec.ts (the page); c.test.mjs (the calls, all of them) | new (#1), extended (#2, #3); helper |';
const lines = [
  'file: `a.test.mjs`',
  'promise: First thing (#1).',
  'promise: Second thing, with a list (#2, #3)',
  'promise; more (#4)',
  'promise, and one more (#5): last.',
  'runtime: 1.2 s',
  'also guarded by: b.spec.ts (the page)',
  'also guarded by; c.test.mjs (the calls, all of them)',
  'decision: new (#1)',
  'decision, extended (#2, #3)',
  'decision; helper',
];

test('a row is written a line to each sentence, clause and entry, and the lines read back as the row to the byte', () => {
  assert.deepEqual(rowLines(long), lines);
  const parsed = parseRows(lines, 'a.test.mjs');
  assert.deepEqual(parsed, { rows: [long], stray: [], misplaced: [], legacy: 0 });
  // The shapes the real rows have: a row with fewer cells, an empty cell, a row with an escaped pipe.
  for (const row of ['| `a.test.mjs` | Only a promise. |', '| `a.test.mjs` | A promise. | — |  | keep |', '| `a.test.mjs` | A \\| in the promise. | 1 s | — | new |']) {
    assert.deepEqual(parseRows(rowLines(row), 'a.test.mjs').rows, [row]);
  }
  // A row that would not come back as it was is refused rather than written.
  assert.throws(() => rowLines('| `a.test.mjs` | no space after this|1 s | — | new |'), /single spaces/);
  assert.throws(() => rowLines('| a | b | c | d | e | f |'), /at most 5 cells/);
});

test('a row written as one table line, a line out of its place and text that is no row line are each named', () => {
  const read = text => {
    mkdirSync('test-results', { recursive: true });
    const dir = mkdtempSync(join('test-results', 'rows-lines-'));
    try {
      mkdirSync(join(dir, 'tests/rows'), { recursive: true });
      writeFileSync(join(dir, 'tests/rows/a.test.mjs.md'), text);
      return rowProblems(['a.test.mjs'], readRows(dir));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  assert.deepEqual(read(`${lines.join('\n')}\n`), []);
  assert.deepEqual(read(`${long}\n`), ['tests/rows/a.test.mjs.md: the row is one table line; write a line to each thing it says (node scripts/testing-rows-lines.mjs does it)']);
  const out = read(['file: `a.test.mjs`', 'decision: keep', 'promise: said after the decision', 'runtime, begins a cell with a comma', 'a line of nothing in particular'].join('\n'));
  assert.equal(out.length, 3);
  assert.match(out[0], /a line out of its place .*promise: said after the decision/);
  assert.match(out[1], /a line out of its place .*runtime, begins a cell with a comma/);
  assert.match(out[2], /text that is neither the file's row nor a case row: a line of nothing in particular/);
});

// The acceptance of #2522: two branches that each add one promise to the same row file merge with no conflict, where the
// same two edits to a row kept as one table line conflict. `git merge-tree` does the merge without a working tree.
test('two branches that each add a promise to one row file merge without a conflict, and the one-line row would conflict', t => {
  mkdirSync('test-results', { recursive: true });
  const dir = mkdtempSync(join('test-results', 'rows-promise-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => spawnSync('git', ['-c', 'user.email=tests@example.test', '-c', 'user.name=testing doc', ...args], { cwd: dir, encoding: 'utf8' });
  const must = (...args) => {
    const run = git(...args);
    assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stdout}${run.stderr}`);
    return run.stdout.trim();
  };
  must('init', '--quiet', '-b', 'main');
  const rowFile = join(dir, 'a.test.mjs.md');
  const promises = ['First thing (#1).', 'Second thing (#2).', 'Third thing (#3).'];
  const written = list => ['file: `a.test.mjs`', ...list.map(text => `promise: ${text}`), 'runtime: 1 s', 'also guarded by: —', 'decision: new (#1)', ''].join('\n');
  writeFileSync(rowFile, written(promises));
  must('add', '--all');
  must('commit', '--quiet', '-m', 'base');
  const branch = (name, list) => {
    must('checkout', '--quiet', '-b', name, 'main');
    writeFileSync(rowFile, written(list));
    must('commit', '--quiet', '--all', '-m', name);
  };
  // Each ticket adds its line next to the one it extends: ticket 4 after the first, ticket 5 after the second.
  branch('four', [promises[0], 'Ticket four added this (#4).', promises[1], promises[2]]);
  branch('five', [promises[0], promises[1], 'Ticket five added this (#5).', promises[2]]);
  const merge = git('merge-tree', '--write-tree', 'four', 'five');
  assert.equal(merge.status, 0, `the branches conflicted:\n${merge.stdout}${merge.stderr}`);
  const merged = must('show', `${merge.stdout.split('\n')[0]}:a.test.mjs.md`);
  const [row] = parseRows(merged.split('\n'), 'a.test.mjs').rows;
  assert.match(row, /First thing \(#1\)\. Ticket four added this \(#4\)\. Second thing \(#2\)\. Ticket five added this \(#5\)\. Third thing/, 'the row holds both promises, in the order of the lines');
  // The row kept as one table line: the same two edits are one line changed twice.
  const oneLine = list => `| \`a.test.mjs\` | ${list.join(' ')} | 1 s | — | new (#1) |\n`;
  must('checkout', '--quiet', 'main');
  writeFileSync(rowFile, oneLine(promises));
  must('commit', '--quiet', '--all', '-m', 'one line');
  const side = (name, list) => {
    must('checkout', '--quiet', '-b', name, 'main');
    writeFileSync(rowFile, oneLine(list));
    must('commit', '--quiet', '--all', '-m', name);
  };
  side('four-line', [promises[0], 'Ticket four added this (#4).', promises[1], promises[2]]);
  side('five-line', [promises[0], promises[1], 'Ticket five added this (#5).', promises[2]]);
  assert.equal(git('merge-tree', '--write-tree', 'four-line', 'five-line').status, 1, 'a row of one line conflicts');
});

// The conversion that wrote every row file in lines changes no byte of what `--print` prints, and writes nothing when a row
// cannot come back as it was.
test('scripts/testing-rows-lines.mjs converts the one-line rows, prints the same tables, and leaves a file it cannot convert', t => {
  mkdirSync('test-results', { recursive: true });
  const dir = mkdtempSync(join('test-results', 'rows-convert-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const rows = join(dir, 'tests/rows');
  mkdirSync(join(rows, 'fixtures'), { recursive: true });
  const cases = '\n## Cases\n| `b.spec.ts` "a case" | stays | why |\n';
  writeFileSync(join(rows, 'a.test.mjs.md'), `${long}\n`);
  writeFileSync(join(rows, 'b.spec.ts.md'), `| \`b.spec.ts\` | One. Two. | — | — | keep |\n${cases}`);
  writeFileSync(join(rows, 'fixtures/index.md'), '| `fixtures/` | Data for tests. | — | — | keep |\n');
  const run = () => spawnSync(process.execPath, [resolve('scripts/testing-rows-lines.mjs')], { cwd: dir, encoding: 'utf8' });
  const print = () => spawnSync(process.execPath, [resolve('scripts/testing-doc.mjs'), '--print'], { cwd: dir, encoding: 'utf8' }).stdout;
  const before = print();
  assert.match(before, /^\| `a\.test\.mjs` \|/m);
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout, /^3 row files written a line to each thing they say/);
  assert.equal(print(), before, 'the printed tables did not change by a byte');
  assert.equal(readFileSync(join(rows, 'a.test.mjs.md'), 'utf8'), `${lines.join('\n')}\n`);
  assert.equal(readFileSync(join(rows, 'b.spec.ts.md'), 'utf8'), `file: \`b.spec.ts\`\npromise: One.\npromise: Two.\nruntime: —\nalso guarded by: —\ndecision: keep\n${cases}`);
  assert.equal(readFileSync(join(rows, 'fixtures/index.md'), 'utf8'), 'file: `fixtures/`\npromise: Data for tests.\nruntime: —\nalso guarded by: —\ndecision: keep\n');
  assert.match(run().stdout, /^0 row files written/, 'a second run changes nothing');
  const bad = '| `c.test.mjs` | no space after this|1 s | — | new |\n';
  writeFileSync(join(rows, 'c.test.mjs.md'), bad);
  writeFileSync(join(rows, 'a.test.mjs.md'), `${long}\n`);
  const refused = run();
  assert.notEqual(refused.status, 0);
  assert.match(refused.stderr, /single spaces/);
  assert.equal(readFileSync(join(rows, 'a.test.mjs.md'), 'utf8'), `${long}\n`, 'no file was written when one row could not be converted');
  assert.equal(renderTables(readRows(dir)).includes('no space after this'), true);
});

// #218: every case of the `functional` project has its decision in its spec's row file, under `## Cases`. The cases come
// from Playwright itself (`--list` loads the config and the spec files, and starts no browser or server), so a case
// written in any form, double quotes, test.fixme or a title on its next line, is listed the way the runner sees it.
// A case that stays has one "stays" row: a row whose title holds `${...}` stands for every case its template makes, any
// other row for exactly one case, so two cases with the same title need two rows. A case that moved or was removed is
// gone from its file, and a spec with no case left is deleted.
// Playwright refuses some files outright (two cases with the same title in one file, a syntax error): it lists nothing
// then, and its own error is the problem to report.
function listCases(config, project) {
  // The default 1 MiB stops the child once the repository holds enough cases (#2140); Playwright's JSON is about that.
  const run = spawnSync(process.execPath, ['node_modules/@playwright/test/cli.js', 'test', '-c', config, '--list', '--reporter=json', ...[project].flat().map(name => `--project=${name}`)], { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 });
  const list = JSON.parse(run.stdout);
  const cases = [], errors = (list.errors ?? []).map(error => error.message);
  if (run.status !== 0 && errors.length === 0) errors.push(`playwright --list exited ${run.status}: ${run.stderr}`);
  const walk = (suites, outer) => {
    for (const suite of suites) {
      const path = suite.file && suite.title === suite.file ? outer : [...outer, suite.title];
      for (const spec of suite.specs ?? []) cases.push({ file: spec.file, title: [...path, spec.title].join(' › ') });
      walk(suite.suites ?? [], path);
    }
  };
  walk(list.suites, []);
  return { cases, errors };
}
const titlePattern = title => new RegExp(`^${title.split(/\$\{[^}]*\}/).map(part => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('.+?')}$`);
function decisionProblems(rows, { cases, errors = [] }) {
  const problems = [...errors];
  if (rows.length === 0) problems.push('the case-by-case table has no rows');
  for (const file of [...new Set([...cases.map(item => item.file), ...rows.map(row => row.file)])].sort()) {
    const listed = cases.filter(item => item.file === file).map(item => item.title);
    const decided = rows.filter(row => row.file === file);
    const titles = decided.map(row => row.title);
    for (const title of new Set(titles.filter((title, index) => titles.indexOf(title) !== index))) problems.push(`${file}: "${title}" has more than one row`);
    const matches = row => listed.filter(title => (row.title.includes('${') ? titlePattern(row.title).test(title) : title === row.title));
    for (const title of listed) {
      const stays = decided.filter(row => row.decision === 'stays' && matches(row).includes(title));
      if (stays.length === 0) problems.push(`${file}: no "stays" row for the case "${title}"`);
    }
    for (const row of decided) {
      const found = matches(row).length;
      if (row.decision !== 'stays' && found > 0) problems.push(`${file}: "${row.title}" is ${row.decision} but still in the file`);
      if (row.decision === 'stays' && found === 0) problems.push(`${file}: "${row.title}" stays but is not in the file`);
      if (row.decision === 'stays' && !row.title.includes('${') && found > 1) problems.push(`${file}: "${row.title}" is ${found} cases with one row`);
    }
  }
  return problems;
}

test('cases in any form are listed by Playwright and each needs its own row', () => {
  mkdirSync('test-results', { recursive: true });
  const dir = mkdtempSync('test-results/testing-doc-');
  try {
    writeFileSync(`${dir}/playwright.config.mjs`, "export default { testDir: '.', projects: [{ name: 'functional' }] };\n");
    writeFileSync(`${dir}/forms.spec.ts`, [
      "import { test } from '@playwright/test';",
      'test("double quoted", async () => {});',
      "test.fixme('marked fixme', async () => {});",
      'test(',
      "  'title on its next line',",
      '  async () => {},',
      ');',
      "test('one title', async () => {});",
      'test("says \\"hi\\" | twice", async () => {});',
      "for (const width of [390, 1440]) test(`at ${width}px`, async () => {});",
      "// test('commented out', async () => {});",
      "const pattern = /x/; pattern.test('not a case');",
      '',
    ].join('\n'));
    const cases = listCases(`${dir}/playwright.config.mjs`, 'functional');
    const row = (title, decision = 'stays') => `| \`forms.spec.ts\` "${title}" | ${decision} | why |`;
    const rows = lines => lines.map(line => caseRow(line)).filter(Boolean);
    const all = ['double quoted', 'marked fixme', 'title on its next line', 'one title', 'says "hi" \\| twice', 'at ${width}px'];
    const kept = all.map(title => row(title));
    // Every form listed, each with its correct row: nothing to report.
    assert.deepEqual(decisionProblems(rows(kept), cases), []);
    // No rows at all: every case is named.
    assert.deepEqual(decisionProblems(rows([row('placeholder', 'removed')]), cases), [
      'forms.spec.ts: no "stays" row for the case "double quoted"',
      'forms.spec.ts: no "stays" row for the case "marked fixme"',
      'forms.spec.ts: no "stays" row for the case "title on its next line"',
      'forms.spec.ts: no "stays" row for the case "one title"',
      'forms.spec.ts: no "stays" row for the case "says "hi" | twice"',
      'forms.spec.ts: no "stays" row for the case "at 390px"',
      'forms.spec.ts: no "stays" row for the case "at 1440px"',
    ]);
    // A case marked moved that is still in its file, in any form; and one row written twice.
    assert.deepEqual(decisionProblems(rows([...kept.filter(line => !line.includes('marked fixme')), row('marked fixme', 'moved')]), cases),
      ['forms.spec.ts: no "stays" row for the case "marked fixme"', 'forms.spec.ts: "marked fixme" is moved but still in the file']);
    assert.deepEqual(decisionProblems(rows([...kept, row('one title')]), cases), ['forms.spec.ts: "one title" has more than one row']);
    // Two cases with the same title in one file: Playwright refuses the file, and its error is the problem reported.
    writeFileSync(`${dir}/forms.spec.ts`, "import { test } from '@playwright/test';\ntest('the same title', async () => {});\ntest('the same title', async () => {});\n");
    const refused = decisionProblems(rows([row('the same title')]), listCases(`${dir}/playwright.config.mjs`, 'functional'));
    assert.match(refused[0], /duplicate test title "the same title"/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

// The chat's open time runs in a project of its own, `alone` (#346); its case keeps its row like a functional one.
test('every case of the functional project has its decision, and only kept cases are still in their file', () => {
  const listed = listCases('playwright.config.ts', ['functional', 'alone']);
  assert.ok(new Set(listed.cases.map(item => item.file)).size > 30, 'Playwright lists the functional project\'s spec files');
  for (const file of ['first-run.spec.ts', 'navigation.spec.ts', 'proxy/production-shape.spec.ts']) assert.ok(!listed.cases.some(item => item.file === file), `${file} is not in the functional project`);
  assert.deepEqual(decisionProblems(caseDecisions(readRows()), listed), []);
});

// #336: the doc says how to set a flaky test aside and when it must come back.
test('docs/testing.md says how to set a test aside and when it must come back', () => {
  const doc = readFileSync('docs/testing.md', 'utf8');
  const start = doc.indexOf('\n## Setting a test aside');
  assert.ok(start >= 0, 'docs/testing.md has a "Setting a test aside" section');
  const section = doc.slice(start, doc.indexOf('\n## ', start + 1));
  for (const words of ['test.fixme', 'tests/set-aside.json', 'issue', 'must come back within 7 days', 'never set aside']) assert.ok(section.includes(words), `the section names ${words}`);
});

// #3278: two tickets that extend one test each add their own decision, promise and case at the same place, the end of
// a cell and of the cases, and git conflicts there even with a line each. A ticket's lines go in a file of its own beside
// the row, `tests/rows/<test>.extensions/<n>.md`, so the two branches add two different files and merge in either order;
// `--print` reads the row with every extension's lines after their cell's own, by ticket number.
const extensionRow = [
  'file: `a.spec.ts`',
  'promise: The page draws (#1).',
  'runtime: 1 s',
  'also guarded by: —',
  'decision: new (#1)',
  '',
  '## Cases',
  '',
  '| `a.spec.ts` "the page draws" | stays | New (#1): the page. |',
  '',
].join('\n');
const extensionOf = n => [
  `promise: Since #${n} it says ${n}.`,
  `decision, extended (#${n})`,
  `| \`a.spec.ts\` "it says ${n}" | stays | New (#${n}): the words. |`,
  '',
].join('\n');

test('two branches that each extend one row merge in both orders, where the same lines in the row file conflict', t => {
  mkdirSync('test-results', { recursive: true });
  const dir = mkdtempSync(join('test-results', 'rows-extend-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => spawnSync('git', ['-c', 'user.email=tests@example.test', '-c', 'user.name=testing doc', ...args], { cwd: dir, encoding: 'utf8' });
  const must = (...args) => {
    const run = git(...args);
    assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stdout}${run.stderr}`);
    return run.stdout.trim();
  };
  const rows = join(dir, 'tests/rows');
  mkdirSync(rows, { recursive: true });
  writeFileSync(join(dir, 'tests/a.spec.ts'), '// a spec\n');
  writeFileSync(join(rows, 'a.spec.ts.md'), extensionRow);
  must('init', '--quiet', '-b', 'main');
  must('add', '--all');
  must('commit', '--quiet', '-m', 'base');
  const print = () => {
    const run = spawnSync(process.execPath, [resolve('scripts/testing-doc.mjs'), '--print'], { cwd: dir, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    return run.stdout;
  };
  const check = () => spawnSync(process.execPath, [resolve('scripts/testing-doc.mjs')], { cwd: dir, encoding: 'utf8' });
  // Before: each ticket writes its lines into the row file, at the end of the promise, the decision and the cases.
  const inline = n => extensionRow
    .replace('runtime:', `promise: Since #${n} it says ${n}.\nruntime:`)
    .replace('decision: new (#1)', `decision: new (#1)\ndecision, extended (#${n})`)
    .replace(/\n$/, `\n| \`a.spec.ts\` "it says ${n}" | stays | New (#${n}): the words. |\n`);
  const branch = (name, write) => {
    must('checkout', '--quiet', '-b', name, 'main');
    write();
    must('add', '--all');
    must('commit', '--quiet', '-m', name);
  };
  branch('inline-4', () => writeFileSync(join(rows, 'a.spec.ts.md'), inline(4)));
  branch('inline-5', () => writeFileSync(join(rows, 'a.spec.ts.md'), inline(5)));
  assert.equal(git('merge-tree', '--write-tree', 'inline-4', 'inline-5').status, 1, 'the same insertion point in the row file conflicts');
  // After: each ticket's lines in a file of its own.
  const extend = n => () => {
    mkdirSync(join(rows, 'a.spec.ts.extensions'), { recursive: true });
    writeFileSync(join(rows, 'a.spec.ts.extensions', `${n}.md`), extensionOf(n));
  };
  branch('extend-4', extend(4));
  branch('extend-5', extend(5));
  const outputs = [];
  for (const [ours, theirs] of [['extend-4', 'extend-5'], ['extend-5', 'extend-4']]) {
    must('checkout', '--quiet', ours);
    must('checkout', '--quiet', '-B', `merged-${ours}`);
    const merge = git('merge', '--no-edit', theirs);
    assert.equal(merge.status, 0, `the branches conflicted:\n${merge.stdout}${merge.stderr}`);
    assert.equal(must('status', '--porcelain'), '', 'the merge left nothing behind');
    assert.equal(check().status, 0, check().stderr);
    outputs.push(print());
  }
  assert.equal(outputs[0], outputs[1], 'both merge orders print the same tables');
  assert.equal(outputs[0], [
    '| File | Promise | Runtime | Also guarded by | Decision |',
    '|---|---|---|---|---|',
    '| `a.spec.ts` | The page draws (#1). Since #4 it says 4. Since #5 it says 5. | 1 s | — | new (#1), extended (#4), extended (#5) |',
    '',
    '| Case | Decision | Why, and what guards it now |',
    '|---|---|---|',
    '| `a.spec.ts` "the page draws" | stays | New (#1): the page. |',
    '| `a.spec.ts` "it says 4" | stays | New (#4): the words. |',
    '| `a.spec.ts` "it says 5" | stays | New (#5): the words. |',
    '',
  ].join('\n'));
  // The row file itself was never touched, and prints as it did with no extension.
  assert.equal(readFileSync(join(rows, 'a.spec.ts.md'), 'utf8'), extensionRow);
});

// #3278: an extension is read only as its ticket's own new evidence; anything else is named, never silently chosen.
test('an extension that is orphaned, malformed, repeated or clashing is named, and one that adds to a case reads into it', t => {
  mkdirSync('test-results', { recursive: true });
  const dir = mkdtempSync(join('test-results', 'rows-guard-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const rows = join(dir, 'tests/rows');
  const ext = join(rows, 'a.spec.ts.extensions');
  mkdirSync(ext, { recursive: true });
  writeFileSync(join(rows, 'a.spec.ts.md'), extensionRow);
  const read = files => {
    rmSync(ext, { recursive: true, force: true });
    rmSync(join(rows, 'gone.spec.ts.extensions'), { recursive: true, force: true });
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(join(rows, name, '..'), { recursive: true });
      writeFileSync(join(rows, name), text);
    }
    const entries = readRows(dir);
    return { problems: rowProblems(['a.spec.ts'], entries), entry: entries.find(entry => entry.path === 'a.spec.ts') };
  };
  // Two tickets that add to one case's reason both read into it, in ticket order, whichever file git wrote first.
  const both = read({
    'a.spec.ts.extensions/7.md': 'case "the page draws": Changed (#7): seven.\n',
    'a.spec.ts.extensions/12.md': 'case "the page draws": Changed (#12): twelve.\n',
  });
  assert.deepEqual(both.problems, []);
  assert.deepEqual(both.entry.cases, ['| `a.spec.ts` "the page draws" | stays | New (#1): the page. Changed (#7): seven. Changed (#12): twelve. |']);
  assert.equal(both.entry.row, '| `a.spec.ts` | The page draws (#1). | 1 s | — | new (#1) |');
  const named = files => read(files).problems;
  assert.deepEqual(named({ 'gone.spec.ts.extensions/4.md': extensionOf(4) }), [
    'tests/rows/gone.spec.ts.extensions/4.md: extends tests/rows/gone.spec.ts.md, which does not exist',
  ]);
  assert.deepEqual(named({ 'a.spec.ts.extensions/four.md': extensionOf(4) }), [
    'tests/rows/a.spec.ts.extensions/four.md: an extension is named after its ticket, tests/rows/<test>.extensions/<n>.md',
  ]);
  assert.deepEqual(named({ 'a.spec.ts.extensions/4.md': extensionOf(5) }), ['tests/rows/a.spec.ts.extensions/4.md: names no #4, the ticket it is named after']);
  assert.deepEqual(named({ 'a.spec.ts.extensions/4.md': '\n' }), ['tests/rows/a.spec.ts.extensions/4.md: an extension with no line']);
  assert.deepEqual(named({ 'a.spec.ts.extensions/4.md': 'decision, extended (#4)\nruntime: 2 s\nsomething (#4)\n' }), [
    'tests/rows/a.spec.ts.extensions/4.md: an extension adds to the promise, the other guards and the decision; the runtime stays in the row: runtime: 2 s',
    'tests/rows/a.spec.ts.extensions/4.md: text that is neither a row line, a case row nor a case\'s added reason: something (#4)',
  ]);
  // Evidence written twice, in the row and an extension or in two extensions, and one case written by two entries.
  assert.deepEqual(named({ 'a.spec.ts.extensions/4.md': 'decision: new (#1)\ndecision, extended (#4)\n' }), [
    'tests/rows/a.spec.ts.extensions/4.md: evidence already written in the row or another extension: decision: new (#1)',
  ]);
  assert.deepEqual(named({ 'a.spec.ts.extensions/4.md': 'promise: Shared (#4, #5).\n', 'a.spec.ts.extensions/5.md': 'promise: Shared (#4, #5).\n' }), [
    'tests/rows/a.spec.ts.extensions/5.md: evidence already written in the row or another extension: promise: Shared (#4, #5).',
  ]);
  assert.deepEqual(named({ 'a.spec.ts.extensions/4.md': '| `a.spec.ts` "the page draws" | removed | Gone (#4). |\n' }), [
    'tests/rows/a.spec.ts.extensions/4.md: a case another entry already has; add to its reason with case "the page draws": <text>',
  ]);
  assert.deepEqual(named({ 'a.spec.ts.extensions/4.md': 'case "no such case": Changed (#4).\n' }), [
    'tests/rows/a.spec.ts.extensions/4.md: adds to a case a.spec.ts has no row for: case "no such case": Changed (#4).',
  ]);
  assert.deepEqual(named({ 'a.spec.ts.extensions/4.md': 'case "the page draws": New (#1): the page.\ndecision, extended (#4)\n' }), [
    'tests/rows/a.spec.ts.extensions/4.md: evidence already written in the case\'s reason: case "the page draws": New (#1): the page.',
  ]);
  // The same evidence under another mark or with trailing spaces in the row is still evidence written twice.
  assert.deepEqual(named({ 'a.spec.ts.extensions/4.md': 'promise, The page draws (#1).\ndecision, extended (#4)\n' }), [
    'tests/rows/a.spec.ts.extensions/4.md: evidence already written in the row or another extension: promise, The page draws (#1).',
  ]);
  // Text the case's title holds is still new to its reason.
  assert.deepEqual(named({ 'a.spec.ts.extensions/4.md': 'case "the page draws": the page draws (#4).\n' }), []);
  // A guard the row has as — is replaced in the row file, never continued; a cell the row lacks begins with a colon.
  assert.deepEqual(named({ 'a.spec.ts.extensions/4.md': 'also guarded by: b.test.mjs (#4)\n' }), [
    'tests/rows/a.spec.ts.extensions/4.md: the row\'s also guarded by is —; write it in the row file in its place: also guarded by: b.test.mjs (#4)',
  ]);
  // A case title holding `": ` and a line with trailing spaces are read whole.
  writeFileSync(join(rows, 'a.spec.ts.md'), extensionRow.replace('"the page draws"', '"the page says ": hi"'));
  const odd = read({ 'a.spec.ts.extensions/4.md': 'case "the page says ": hi": Changed (#4): odd.   \n' });
  assert.deepEqual(odd.problems, []);
  assert.deepEqual(odd.entry.cases, ['| `a.spec.ts` "the page says ": hi" | stays | New (#1): the page. Changed (#4): odd. |']);
  // A line two case titles fit is refused, never read into the longer one's reason.
  writeFileSync(join(rows, 'a.spec.ts.md'), extensionRow.replace('"the page draws"', '"the page says ": hi"').replace(/\n$/, '\n| `a.spec.ts` "the page says ": hi": x" | stays | New (#1): longer. |\n'));
  assert.deepEqual(named({ 'a.spec.ts.extensions/4.md': 'case "the page says ": hi": x": Changed (#4).\n' }).map(line => line.replace(/: case .*/, '')), [
    'tests/rows/a.spec.ts.extensions/4.md: adds to one of 2 cases whose titles it fits; write that case\'s reason in the row file',
  ]);
  // A row file with only case rows, or a row still one table line, takes no cell line; the conversion then reads it in.
  writeFileSync(join(rows, 'a.spec.ts.md'), '| `a.spec.ts` "the page draws" | moved | Moved (#1). |\n');
  assert.ok(named({ 'a.spec.ts.extensions/4.md': 'decision, extended (#4)\n' })
    .includes('tests/rows/a.spec.ts.extensions/4.md: extends a row that a.spec.ts does not have: decision, extended (#4)'));
  writeFileSync(join(rows, 'a.spec.ts.md'), '| `a.spec.ts` | The page draws (#1). | 1 s | — | new (#1) |\n');
  assert.match(named({ 'a.spec.ts.extensions/4.md': 'decision, extended (#4)\n' }).join('\n'), /extends a row written as one table line .*: decision, extended \(#4\)/);
  const convert = spawnSync(process.execPath, [resolve('scripts/testing-rows-lines.mjs')], { cwd: dir, encoding: 'utf8' });
  assert.equal(convert.status, 0, convert.stderr);
  const converted = read({ 'a.spec.ts.extensions/4.md': 'decision, extended (#4)\n' });
  assert.deepEqual(converted.problems, []);
  assert.equal(converted.entry.row, '| `a.spec.ts` | The page draws (#1). | 1 s | — | new (#1), extended (#4) |');
  // The CLI fails on an extension it cannot read, and names it.
  read({ 'gone.spec.ts.extensions/4.md': extensionOf(4) });
  const cli = spawnSync(process.execPath, [resolve('scripts/testing-doc.mjs')], { cwd: dir, encoding: 'utf8' });
  assert.equal(cli.status, 1);
  assert.match(cli.stderr, /gone\.spec\.ts\.extensions\/4\.md: extends tests\/rows\/gone\.spec\.ts\.md, which does not exist/);
});
