import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { load } from 'js-yaml';
import { steps, treeSteps } from '../scripts/ci-fast.mjs';

// A browser spec that still asserts words the change took out of the catalogues is named before the push (#4675). Each
// case is a small repository of its own: `main` with its messages, then a change in the working tree.
const script = join(process.cwd(), 'scripts/stale-words.mjs');
const catalogue = 'lib/messages/areas/team.en.json';

function repository(t, messages, spec) {
  const dir = mkdtempSync(join(tmpdir(), 'stale-words-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const git = (...args) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
  const write = (file, text) => { mkdirSync(dirname(join(dir, file)), { recursive: true }); writeFileSync(join(dir, file), text); };
  const say = (words, file = catalogue) => write(file, JSON.stringify(words));
  const commit = message => { git('add', '-A'); git('commit', '-qm', message); return git('rev-parse', 'HEAD'); };
  for (const folder of ['app', 'components', 'device', 'lib', 'addons']) write(`${folder}/kept.ts`, 'export {};\n');
  say({}, 'lib/messages/kept.en.json');
  say({}, 'addons/plan-board/messages/kept.en.json');
  say(messages);
  write('tests/team.spec.ts', spec);
  git('init', '-q', '-b', 'main');
  const base = commit('main');
  git('update-ref', 'refs/remotes/origin/main', base);
  const check = () => { const { status, stdout, stderr } = spawnSync(process.execPath, [script], { cwd: dir, encoding: 'utf8' }); return { status, stdout, named: stderr.split('\n').filter(line => line.startsWith('tests/')).map(line => line.split(': ')[0]) }; };
  return { git, write, say, commit, check };
}

test('a spec that quotes a removed or changed message is named with its file and line, as a string, a part of one, a template or a regular expression', t => {
  const repo = repository(t, { invite: 'Add a person to the team.', gone: 'Everyone sees this list', count: '{n} people joined today', role: 'What they may do' }, [
    "await expect(page.getByText('Add a person to the team.')).toBeVisible();",
    "await expect(page.getByText('Add a person')).toBeVisible();",
    '// Everyone sees this list',
    'await expect(page.getByText(/^everyone sees\\s+this/i)).toBeVisible();',
    'await expect(list).toContainText(`${n} people joined today`);',
    "await expect(page.getByText('What they may do')).toBeVisible();",
    "await expect(page.getByText('Everyone')).toBeVisible();",
    "for (const words of ['Everyone sees this list']) await page.getByText(words).click();",
  ].join('\n'));
  assert.deepEqual(repo.check(), { status: 0, stdout: `stale words: 0 line(s) of a spec quote words this change took out of lib/messages/ or addons/plan-board/messages/\n`, named: [] });
  repo.say({ invite: 'Add someone', count: '{n} joined', role: 'What they may do' });
  // Line 3 is a comment, 6 is still a message, 7 is one word.
  const named = [1, 2, 4, 5, 8].map(line => `tests/team.spec.ts:${line}`);
  const before = repo.check();
  assert.equal(before.status, 1);
  assert.deepEqual(before.named, named);
  // Committed, it is the same change; a catalogue deleted whole takes its words with it.
  repo.commit('fewer words');
  assert.deepEqual(repo.check().named, named);
  repo.git('rm', '-q', catalogue);
  assert.deepEqual(repo.check().named, [1, 2, 4, 5, 6, 8].map(line => `tests/team.spec.ts:${line}`));
});

test("a spec that quotes a message removed from the Plan board's own catalogues is named, and green while another catalogue still says it", t => {
  const board = 'addons/plan-board/messages/lists.en.json';
  const repo = repository(t, {}, "await page.getByText('Archive this list').click();\nawait page.getByText('Copy this list').click();\n");
  repo.say({ archive: 'Archive this list', copy: 'Copy this list' }, board);
  repo.git('update-ref', 'refs/remotes/origin/main', repo.commit("the board's words"));
  repo.say({ archive: 'Put this list away' }, board);
  assert.deepEqual(repo.check().named, ['tests/team.spec.ts:1', 'tests/team.spec.ts:2']);
  // One is said by another area of the board now, the other by the app.
  repo.say({ copy: 'Copy this list' }, 'addons/plan-board/messages/menus.en.json');
  assert.deepEqual(repo.check().named, ['tests/team.spec.ts:1']);
  repo.say({ archive: 'Archive this list' });
  assert.equal(repo.check().status, 0);
});

test('words another message or a file of the app still holds are green', t => {
  const repo = repository(t, { a: 'Add a person', b: 'It’s all "here" now', c: 'Boards of the team', d: 'Runs in the Engine', e: 'Written by a migration' }, [
    "await page.getByText('Add a person').click();",
    "await page.getByText('all \"here\" now').click();",
    "await page.getByText('Boards of the team').click();",
    'await page.getByText(/^Runs in the Engine$/).click();',
    "await page.getByText('Written by a migration').click();",
  ].join('\n'));
  repo.say({});
  assert.deepEqual(repo.check().named, [1, 2, 3, 4, 5].map(line => `tests/team.spec.ts:${line}`));
  repo.say({ moved: 'Add a person to a board' }, 'lib/messages/board.en.json');
  repo.write('lib/said.mjs', "export const said = \"It's all \\\"here\\\" now\";\n");
  repo.write('addons/plan-board/messages/board.en.json', '{"boards":"Boards of the team"}');
  repo.write('addons/plan-board/migrations/1.sql', "insert into notes values ('Written by a migration');\n");
  repo.write('components/engine.tsx', "export const engine = 'Runs in the Engine';\n");
  assert.deepEqual(repo.check(), { status: 0, stdout: 'stale words: 0 line(s) of a spec quote words this change took out of lib/messages/ or addons/plan-board/messages/\n', named: [] });
});

test('a line that says the removed words are not there is green, and one that says they are is named beside it', t => {
  const gone = "page.getByText('Theme and language')";
  const absent = [`await expect(${gone}).toHaveCount(0);`, `await expect(page.getByRole('region', { name: 'Theme and language' }), role).toHaveCount(0);`, `await expect(${gone}).toBeHidden();`,
    `await expect(${gone}).not.toBeVisible();`, "await expect(panel).not.toContainText('Theme and language');", `expect(await ${gone}.count()).toBe(0);`, `await expect.poll(() => ${gone}.isVisible()).toBe(false);`];
  const present = [`await expect(${gone}).toHaveCount(1);`, `await expect(${gone}).not.toHaveCount(0);`, `await expect(${gone}).not.toBeHidden();`, `await expect(${gone}).not.toContainText('ours');`, `await ${gone}.click();`,
    `expect(await ${gone}.isDisabled()).toBe(false);`, "expect((await body.innerText()).indexOf('Theme and language')).toBe(0);", 'await page.getByText(/Theme.+language/).click();'];
  const repo = repository(t, { look: 'Theme and language' }, [...absent, ...present].join('\n'));
  repo.say({});
  assert.deepEqual(repo.check().named, present.map((_, at) => `tests/team.spec.ts:${absent.length + at + 1}`));
});

test("a branch is compared with where it left main, and a pull request's merge commit with the main it merges into", t => {
  const repo = repository(t, { a: 'Add a person' }, "await page.getByText('Add a person').click();\nawait page.getByText('Leave the team').click();\n");
  const other = 'lib/messages/leave.en.json';
  repo.say({ b: 'Leave the team' }, other);
  repo.git('update-ref', 'refs/remotes/origin/main', repo.commit('another catalogue'));
  repo.git('checkout', '-qb', 'branch');
  repo.say({ a: 'Add someone' });
  const head = repo.commit('the change');
  // Main goes on and takes the other message out with its spec's line left behind: no fault of this branch.
  repo.git('checkout', '-q', 'main');
  repo.say({ b: 'Leave it' }, other);
  const main = repo.commit('main goes on');
  repo.git('update-ref', 'refs/remotes/origin/main', main);
  repo.git('checkout', '-q', 'branch');
  assert.deepEqual(repo.check().named, ['tests/team.spec.ts:1']);
  // CI's checkout of a pull request holds this commit and its parents, and no origin/main.
  repo.git('checkout', '-q', '--detach', main);
  repo.git('merge', '-q', '--no-ff', '-m', `Merge ${head} into ${main}`, head);
  repo.git('update-ref', '-d', 'refs/remotes/origin/main');
  assert.deepEqual(repo.check().named, ['tests/team.spec.ts:1']);
});

test('where the merge base cannot be read it says so and passes', t => {
  const repo = repository(t, { a: 'Add a person' }, "await page.getByText('Add a person').click();\n");
  repo.say({});
  repo.git('update-ref', '-d', 'refs/remotes/origin/main');
  const { status, stdout, named } = repo.check();
  assert.equal(status, 0);
  assert.match(stdout, /^stale words: not checked, the merge base with origin\/main cannot be read: /);
  assert.deepEqual(named, []);
});

test("`./ci.sh tree` and the `fast` job run it, and that job's checkout holds the commit it compares with", () => {
  for (const list of [steps, treeSteps]) assert.equal(list.find(({ name }) => name === 'stale-words')?.command, 'node scripts/stale-words.mjs');
  const checkouts = load(readFileSync('.github/workflows/ci.yml', 'utf8')).jobs.fast.steps.filter(({ uses }) => String(uses).startsWith('actions/checkout@'));
  assert.equal(checkouts.length, 2);
  for (const checkout of checkouts) assert.ok(checkout.with?.['fetch-depth'] >= 2, "the merge commit's first parent is the main it is compared with");
});
