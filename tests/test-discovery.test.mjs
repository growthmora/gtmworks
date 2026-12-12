import { test } from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';

function sandbox(t) {
 const output = resolve('test-results');
 mkdirSync(output, { recursive: true });
 const dir = mkdtempSync(join(output, 'discovery-'));
 t.after(() => rmSync(dir, { recursive: true, force: true }));
 copyFileSync('package.json', join(dir, 'package.json'));
 // `npm test` loads the offline guard first (#266).
 mkdirSync(join(dir, 'tests'));
 copyFileSync('tests/offline.mjs', join(dir, 'tests/offline.mjs'));
 return dir;
}

function ciSandbox(t) {
 const dir = sandbox(t);
 mkdirSync(join(dir, 'scripts'));
 for (const path of ['ci.sh', 'tests/db.sh', 'scripts/check-test-discovery.mjs', 'scripts/ci-fast.mjs', 'scripts/ci-classify.mjs']) copyFileSync(path, join(dir, path));
 symlinkSync(resolve('node_modules'), join(dir, 'node_modules'), 'dir');
 writeFileSync(join(dir, 'playwright.config.mjs'), "export default { testDir: './tests', testMatch: '*.spec.ts', testIgnore: '**/ignored.spec.ts' };\n");
 return dir;
}

const command = (dir, executable, args) => spawnSync(executable, args, {
 cwd: dir, encoding: 'utf8', timeout: 30000,
 // Nested node --test needs its own runner context, including on Node 22. The nested run must not write the outer
 // job's outputs (the fast job's step list, #258).
 env: { ...process.env, CI: '', NODE_TEST_CONTEXT: undefined, GITHUB_OUTPUT: undefined },
});

test('npm test discovers a new nested unit file and reports its failing assertion', t => {
 const dir = sandbox(t);
 mkdirSync(join(dir, 'tests/nested'), { recursive: true });
 writeFileSync(join(dir, 'tests/nested/new.test.mjs'), `import { test } from 'node:test';
import assert from 'node:assert/strict';
test('new unit discovery probe', () => assert.fail('discovered failing assertion'));
`);
 const result = command(dir, 'npm', ['test']);
 assert.notEqual(result.status, 0);
 assert.match(result.stdout + result.stderr, /discovered failing assertion/);
 writeFileSync(join(dir, 'tests/nested/new.test.mjs'), "import { test } from 'node:test'; test('passing discovered unit', () => {});\n");
 const passing = command(dir, 'npm', ['test']);
 assert.equal(passing.status, 0, passing.stdout + passing.stderr);
 assert.match(passing.stdout, /passing discovered unit/);
});

test('ci.sh check rejects an orphan test by name before starting other checks', t => {
 const dir = ciSandbox(t);
 writeFileSync(join(dir, 'tests/orphan.spec.mjs'), 'throw new Error("must never execute the orphan");\n');
 writeFileSync(join(dir, 'tests/ignored.spec.ts'), 'throw new Error("must never execute the orphan");\n');
 mkdirSync(join(dir, 'lib'));
 writeFileSync(join(dir, 'lib/forgotten.test.mjs'), 'throw new Error("must never execute the orphan");\n');
 const result = command(dir, 'bash', ['ci.sh', 'check']);
 assert.equal(result.status, 1, result.stderr);
 assert.match(result.stdout + result.stderr, /No runner discovers: tests\/orphan\.spec\.mjs/);
 assert.match(result.stdout + result.stderr, /No runner discovers: tests\/ignored\.spec\.ts/);
 assert.match(result.stdout + result.stderr, /No runner discovers: lib\/forgotten\.test\.mjs/);
 assert.doesNotMatch(result.stdout + result.stderr, /must never execute the orphan/);
});

test('discovery accepts unit, browser, recursive database tests and the existing database scripts and helpers', t => {
 const dir = ciSandbox(t);
 mkdirSync(join(dir, 'supabase/tests/nested'), { recursive: true });
 mkdirSync(join(dir, 'tests/new.spec.ts-snapshots'));
 mkdirSync(join(dir, 'tests/fixtures/new'), { recursive: true });
 for (const path of ['tests/new.spec.ts-snapshots/home-visual-linux.png', 'tests/fixtures/new/input.json', 'supabase/tests/nested/new.sql', 'supabase/tests/nested/new.pg', 'tests/new.test.mjs',
  'tests/function-grants-migration.mjs', 'tests/bootstrap-db.mjs']) writeFileSync(join(dir, path), '');
 writeFileSync(join(dir, 'tests/new.spec.ts'), "import { test } from '@playwright/test'; import './sign-in'; import './navigation-measure'; test('collected browser test', () => {});\n");
 for (const path of ['tests/sign-in.ts', 'tests/navigation-measure.ts']) writeFileSync(join(dir, path), '');
 const result = command(dir, 'node', ['scripts/check-test-discovery.mjs']);
 assert.equal(result.status, 0, result.stdout + result.stderr);
 assert.match(result.stdout, /Test discovery: 0 orphan\(s\)/);
});

// #2864: a new helper is known by a test, another helper, a config or a script naming it, with no list to edit.
test('discovery accepts a helper a spec, a helper, a config or a script names, and still names an orphan nothing names', t => {
 const dir = ciSandbox(t);
 mkdirSync(join(dir, 'tests/helpers'));
 writeFileSync(join(dir, 'tests/new.spec.ts'), "import { test } from '@playwright/test'; import { brandNew } from './brand-new'; test('uses a new helper', () => brandNew());\n");
 writeFileSync(join(dir, 'tests/brand-new.ts'), "import { deeper } from './helpers/deeper.mjs'; export const brandNew = deeper;\n");
 writeFileSync(join(dir, 'tests/helpers/deeper.mjs'), "export const deeper = () => '../read.json';\n");
 writeFileSync(join(dir, 'tests/read.json'), '{}');
 writeFileSync(join(dir, 'scripts/reads-a-list.mjs'), "readFileSync('tests/script-list.json');\n");
 writeFileSync(join(dir, 'tests/script-list.json'), '[]');
 // A `//` inside a string is no comment.
 writeFileSync(join(dir, 'scripts/slashes.mjs'), "const text = 'see // example'; readFileSync('tests/after-slashes.json');\n");
 writeFileSync(join(dir, 'tests/after-slashes.json'), '{}');
 const accepted = command(dir, 'node', ['scripts/check-test-discovery.mjs']);
 assert.equal(accepted.status, 0, accepted.stdout + accepted.stderr);
 assert.match(accepted.stdout, /Test discovery: 0 orphan\(s\)/);
 writeFileSync(join(dir, 'tests/orphan-helper.ts'), 'export const unused = 1;\n');
 writeFileSync(join(dir, 'tests/orphan-helper.mjs'), 'export const unused = 1;\n');
 // Only an orphan names this one, and a comment or a document naming a file does not make it a helper.
 writeFileSync(join(dir, 'tests/orphan-chain.mjs'), "import './orphan-helper.mjs';\n");
 writeFileSync(join(dir, 'tests/commented.mjs'), '');
 writeFileSync(join(dir, 'tests/glued-comment.mjs'), '');
 writeFileSync(join(dir, 'tests/sql-comment.mjs'), '');
 writeFileSync(join(dir, 'scripts/glued.mjs'), "export {};// tests/glued-comment.mjs\n");
 writeFileSync(join(dir, 'scripts/noted.sql'), "select 1; -- tests/sql-comment.mjs\n");
 // A test imports from its own folder: `./tests/shared.mjs` in tests/nested is tests/nested/tests/shared.mjs only.
 mkdirSync(join(dir, 'tests/nested/tests'), { recursive: true });
 writeFileSync(join(dir, 'tests/nested/a.test.mjs'), "import './tests/shared.mjs';\n");
 writeFileSync(join(dir, 'tests/nested/tests/shared.mjs'), '');
 writeFileSync(join(dir, 'tests/shared.mjs'), '');
 writeFileSync(join(dir, 'tests/other.spec.ts'), "import { test } from '@playwright/test'; // tests/commented.mjs\ntest('other', () => {});\n");
 writeFileSync(join(dir, 'README.md'), '`tests/commented.mjs`\n');
 // A file named as a test that a runner skips stays an orphan when a test names it by its path, and so does what only it imports.
 writeFileSync(join(dir, 'tests/ignored.spec.ts'), "import './only-ignored.mjs';\n");
 writeFileSync(join(dir, 'tests/only-ignored.mjs'), '');
 writeFileSync(join(dir, 'tests/reads-ignored.test.mjs'), "readFileSync('tests/ignored.spec.ts');\n");
 const orphan = command(dir, 'node', ['scripts/check-test-discovery.mjs']);
 assert.equal(orphan.status, 1, orphan.stdout + orphan.stderr);
 for (const path of ['tests/orphan-helper.ts', 'tests/orphan-helper.mjs', 'tests/orphan-chain.mjs', 'tests/commented.mjs', 'tests/ignored.spec.ts', 'tests/only-ignored.mjs', 'tests/glued-comment.mjs', 'tests/sql-comment.mjs', 'tests/shared.mjs']) {
  assert.match(orphan.stderr, new RegExp(`No runner discovers: ${path.replaceAll('.', '\\.')}\n`));
 }
 assert.match(orphan.stdout, /Test discovery: 9 orphan\(s\)/);
});

test('the discovery check keeps no hand-kept list of helpers', () => {
 const script = readFileSync('scripts/check-test-discovery.mjs', 'utf8');
 assert.doesNotMatch(script.replace(/^\s*\/\/.*$/gm, ''), /(['"`])tests\/[\w/.-]+\.(?:tsx?|mjs|json|sql)\1/, 'a helper path is listed in the script again');
});
