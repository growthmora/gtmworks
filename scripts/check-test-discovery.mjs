import { globSync, readFileSync, readdirSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { join, normalize, resolve } from 'node:path';

// Helpers and the data files a test reads need no list that every pull request edits: a file under a test folder is one
// when a test, another helper, a runner's config or a script names it by its path (`./sign-in`, `../tests/fake-hermes.mjs`,
// `tests/offline-teardown.ts`, #2864). One that nothing names is an orphan like a test no runner picks up.
const generated = new Set(['.git', 'node_modules', '.next', 'test-results', 'playwright-report', '.temp']);
function files(directory = '.') {
 return readdirSync(directory, { withFileTypes: true }).flatMap(entry => {
  if (generated.has(entry.name)) return [];
  const path = directory === '.' ? entry.name : `${directory}/${entry.name}`;
  return entry.isDirectory() ? files(path) : [path];
 });
}

const { scripts } = JSON.parse(readFileSync('package.json', 'utf8'));
// Read the actual npm command so reverting to a named list cannot fool the guard.
const unit = scripts.test.match(/^node --import \.\/tests\/offline\.mjs --test (['"])([^'"]+)\1$/);
if (!unit || scripts['test:e2e'] !== 'playwright test' || scripts['test:e2e:proxy'] !== 'playwright test -c playwright.proxy.config.ts' || scripts['test:db'] !== 'bash tests/db.sh' || scripts['test:components'] !== 'vitest run') {
 throw new Error('Test runner commands changed; update the discovery check with them.');
}
const database = readFileSync('tests/db.sh', 'utf8');
const covered = new Set([
 ...globSync(unit[2]),
 // vitest.config.mts includes these; the component tests (#81).
 ...globSync('tests/components/**/*.test.tsx'),
 ...globSync('supabase/migrations/*.verify.sql'),
 'tests/db.sh',
 // tests/db.sh writes each migration replay (`replay tests/<file>.mjs`) and runs them in one pgTAP session (#259).
 ...(/^npx --no-install supabase test db "\$replays" /m.test(database)
  ? [...database.matchAll(/^replay (tests\/[^\s]+\.mjs)$/gm)].map(match => match[1]) : []),
]);
if (/^npx supabase test db$/m.test(database)) {
 // Supabase's pg_prove invocation searches recursively for both extensions.
 for (const path of [...globSync('supabase/tests/**/*.sql'), ...globSync('supabase/tests/**/*.pg')]) covered.add(path);
}

// Playwright collects files with its real config, including testIgnore and testDir. The production-shaped suite has its own config.
for (const config of readdirSync('.').filter(name => /^playwright(\.[a-z]+)?\.config\.[cm]?[jt]s$/.test(name)).sort()) {
 const browser = JSON.parse(execFileSync(process.execPath, [
  'node_modules/@playwright/test/cli.js', 'test', '-c', config, '--list', '--reporter=json', '--pass-with-no-tests',
 ], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }));
 function browserFiles(suites) {
  for (const suite of suites) {
   if (suite.file) covered.add(resolve(browser.config.rootDir, suite.file));
   browserFiles(suite.suites ?? []);
  }
 }
 browserFiles(browser.suites);
}

// Playwright's approved images (`<spec>-snapshots/`), the failed job logs `ci-classify.test.mjs` reads (`tests/ci-logs/`)
// each test file's row (`tests/rows/`, #229) and the files a test reads as its input (`tests/fixtures/`, #1398) are data
// for a test, not tests.
const specData = path => /(^|\/)[^/]+-snapshots\//.test(path) || /^tests\/(rows|fixtures)\//.test(path) || (/^tests\/ci-logs\//.test(path) && !/\.(test|spec)\.[^/]+$/.test(path));
const everything = files();
const testName = path => /\.(test|spec)\.[^/]+$/.test(path) || path.endsWith('.verify.sql');
const candidates = everything.filter(path =>
 !specData(path) && (/(^|\/)(tests?|__tests__)\//.test(path) || testName(path)) && !covered.has(path) && !covered.has(resolve(path))
);
// A helper is named from code that already counts: a covered test, a file outside the test folders (a config, a script,
// package.json), or another helper. A comment or a document does not name it, and a file named as a test is never a helper.
const codeFile = /\.(?:[cm]?[jt]sx?|json|sh|sql)$/;
const extensions = ['', '.ts', '.tsx', '.mjs', '.js'];
const orphanTests = candidates.filter(testName);
const unnamedHelpers = new Set(candidates.filter(path => !testName(path)));
function pathsNamedIn(from) {
 if (!codeFile.test(from)) return [];
 // A path stands after a quote, a space, `=` or `(`, as in an import, a config entry or a command (`--import ./tests/offline.mjs`).
 const text = readFileSync(from, 'utf8')
  .replace(from.endsWith('.sh') ? /(^|\s)#.*$/gm : /(^|\s)\/\*[\s\S]*?\*\/|(^|\s)\/\/.*$/gm, '$1');
 const paths = [...text.matchAll(/(?:^|[\s'"`=(])((?:\.\.?\/)[^\s'"`;),$]*|tests\/[^\s'"`;),$<>\]}]*)/gm)].map(match => match[1]);
 const directory = from.includes('/') ? from.slice(0, from.lastIndexOf('/')) : '.';
 return paths.flatMap(path => /^\.\.?\//.test(path) ? [join(directory, path), normalize(path)] : [normalize(path)])
  .flatMap(path => extensions.map(extension => path + extension));
}
const unproven = new Set(candidates);
let reached = everything.filter(path => !unproven.has(path));
while (reached.length) {
 const next = [];
 for (const path of reached.flatMap(pathsNamedIn)) if (unnamedHelpers.delete(path)) next.push(path);
 reached = next;
}
const orphans = [...unnamedHelpers, ...orphanTests].sort();
for (const path of orphans) console.error(`No runner discovers: ${path}`);
console.log(`Test discovery: ${orphans.length} orphan(s)`);
process.exitCode = orphans.length ? 1 : 0;
