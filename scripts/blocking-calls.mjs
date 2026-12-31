// A browser spec never blocks the process the fake Engine answers from (#2659). The fake Engine (`laneHermes`) runs in
// the Playwright worker's own process, so a synchronous child process — `execFileSync`, `execSync` or `spawnSync`, 3 to
// 6 s a call on a loaded runner — leaves it silent for the call's length: an app test the server had sent meets a silent
// Engine past its 10 s bound, and the server then holds the Engine's queue of tests for 40 s (#1229, #1404, #1907,
// #2467, #2484). A spec reads and writes the lane's database with `laneRowsAsync` and `laneRunAsync`
// (tests/fresh-seed.ts), which do not block.
//
// The guard reads every browser spec and every file its imports reach, `.mjs` helpers under scripts/ included, and
// `tests/blocking-calls.json` lists the files that still hold one today. The list can only shrink: a use in a file the
// list does not name fails, a line whose use is gone fails, an entry the base did not have fails, and a pull request
// that changes a spec still on the list fails until that spec's calls are gone and its line is removed. The seed's
// restore before a file's first test (tests/seed-restore.ts) is the one named exception.
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, relative, resolve } from 'node:path';
import ts from 'typescript';
import { browserTestFiles } from './fixed-waits.mjs';

export const BLOCKING_BASELINE = 'tests/blocking-calls.json';
/** The one synchronous database call a spec's tree may hold: the seed's restore, before a file's first test. */
export const SEED_RESTORE = 'tests/seed-restore.ts';
const blocking = new Set(['execFileSync', 'execSync', 'spawnSync']);
const extensions = ['', '.ts', '.tsx', '.mjs', '.js', '/index.ts', '/index.tsx', '/index.mjs', '/index.js'];

/**
 * The synchronous child processes one file's text calls, each with its name and line: a call to one of the three by its
 * own name, by an alias its `node:child_process` import gives it, or as a property (`child_process.execFileSync`). Read
 * with TypeScript's parser, so a comment or a string never counts. `execFile` and `spawn` are not calls this refuses.
 * @param {string} text @param {string} [file] @returns {{ name: string, line: number, text: string }[]}
 */
export function blockingCalls(text, file = 'test.ts') {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  /** @type {Map<string, string>} */
  const aliases = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier) || !statement.moduleSpecifier.text.endsWith('child_process')) continue;
    const named = statement.importClause?.namedBindings;
    if (!named) continue;
    if (ts.isNamedImports(named)) for (const element of named.elements) {
      const original = (element.propertyName ?? element.name).text;
      if (blocking.has(original)) aliases.set(element.name.text, original);
    }
  }
  /** @type {{ name: string, line: number, text: string }[]} */
  const found = [];
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const called = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) ? callee.name.text : '';
      const name = blocking.has(called) ? called : aliases.get(called);
      if (name) found.push({ name, line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, text: node.getText(source) });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * Every file the browser specs and their helpers import, transitively, by its path in the checkout: a `.ts` helper in
 * tests/, and the `.mjs` or `.js` modules a spec or helper imports from tests/, scripts/, lib/ or anywhere else. A
 * package import is not followed, and the seed's restore is the one exception. `read` and `exists` take the file's path,
 * so a stand-in tree proves the walk.
 * @param {string[]} [entries] @param {(file: string) => string} [read] @param {(file: string) => boolean} [exists]
 * @returns {string[]}
 */
export function reachableFiles(entries = browserTestFiles(), read = file => readFileSync(file, 'utf8'), exists = existsSync) {
  /** @type {Set<string>} */
  const seen = new Set();
  const queue = [...entries];
  while (queue.length) {
    const file = queue.pop();
    if (file === undefined || seen.has(file) || !/\.(ts|tsx|mjs|js)$/.test(file)) continue;
    seen.add(file);
    if (file === SEED_RESTORE) continue;
    let text;
    try { text = read(file); } catch { continue; }
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    for (const statement of source.statements) {
      if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
      const specifier = statement.moduleSpecifier.text;
      if (!specifier.startsWith('.')) continue;
      const from = resolve(dirname(file), specifier);
      const found = extensions.map(extension => from + extension).find(candidate => exists(relative('.', candidate)));
      if (found) queue.push(relative('.', found));
    }
  }
  return [...seen].filter(file => file !== SEED_RESTORE);
}

/** Every reachable spec or helper with a synchronous child process, but the seed's restore, with its calls. */
export function treeBlocking(files = reachableFiles(), read = file => readFileSync(file, 'utf8')) {
  /** @type {Map<string, { name: string, line: number, text: string }[]>} */
  const calls = new Map();
  for (const file of files) {
    if (file === SEED_RESTORE) continue;
    let text;
    try { text = read(file); } catch { continue; }
    const found = blockingCalls(text, file);
    if (found.length) calls.set(file, found);
  }
  return calls;
}

/** The files tests/blocking-calls.json lists, as written. */
export function blockingBaseline() {
  return JSON.parse(readFileSync(BLOCKING_BASELINE, 'utf8'));
}

/**
 * What a pull request changes from the base it names: its changed spec files and the baseline the base held, or the
 * reason the comparison could not be made. CI's `fast` job sets `GTMWORKS_BASE_SHA`: a pull request's base, or empty on a
 * push or a queue group, which checks the tree alone. A run that leaves it unset (a local run, or the nightly time-zones
 * run on main, whose merge base is HEAD) is compared with its merge base with `origin/main`, uncommitted edits
 * included, so a local run fails as its pull request would (#3537); only a checkout without `origin/main` checks the
 * tree alone. `baseline` is another guard's list, held to its base the same way (scripts/server-drawn.mjs).
 * @param {string | null | undefined} [base] @param {(args: string[]) => string} [run] @param {string} [baseline]
 * @returns {{ changed: string[], wasListed: any, error?: string }}
 */
export function pullState(base = process.env.GTMWORKS_BASE_SHA, run = args => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }), baseline = BLOCKING_BASELINE) {
  if (base === undefined) return localState(run, baseline);
  if (!/^[a-f0-9]{40}$/.test(base ?? '')) return { changed: [], wasListed: null };
  try {
    // The checkout is the pull request's merge commit, "Merge <head> into <base>": its first parent is the base it
    // merged into when the merge ref is newer than the event.
    const merged = /^Merge [0-9a-f]{40} into [0-9a-f]{40}$/.test(String(run(['log', '-1', '--format=%s', 'HEAD'])).trim());
    const from = merged ? 'HEAD^1' : base;
    return compared(from, `${from}...HEAD`, run, baseline);
  } catch (error) {
    return { changed: [], wasListed: null, error: `the guard cannot compare this pull request with ${base}: ${error.message}` };
  }
}

/** A local run's comparison: the working tree against its merge base with origin/main. */
function localState(run, baseline) {
  try { run(['rev-parse', '--verify', '--quiet', 'refs/remotes/origin/main']); } catch { return { changed: [], wasListed: null }; }
  try {
    const from = String(run(['merge-base', 'HEAD', 'refs/remotes/origin/main'])).trim();
    if (!/^[a-f0-9]{40}$/.test(from)) throw new Error(`git merge-base gave "${from}"`);
    return compared(from, from, run, baseline);
  } catch (error) {
    return { changed: [], wasListed: null, error: `the guard cannot compare this branch with origin/main: ${error.message}` };
  }
}

/** The specs changed since `from` (read over `range`) and the baseline `from` held. */
function compared(from, range, run, baseline) {
  const changed = String(run(['diff', '--no-ext-diff', '--no-renames', '--name-only', '--diff-filter=d', range, '--', 'tests/']))
    .split('\n').filter(file => file.endsWith('.spec.ts'));
  let wasListed = null;
  try { wasListed = JSON.parse(String(run(['show', `${from}:${baseline}`]))); } catch { /* the guard and its list are new in this pull request */ }
  return { changed, wasListed };
}

/**
 * Every way the tree and the baseline disagree, and every way this pull request's own change does, as sentences:
 * a use the baseline lacks, a line whose use is gone, an entry the base did not hold, and a changed spec still listed.
 * With no base (`wasListed` null) the last two are skipped; a comparison that could not be made is a fault, never a pass.
 * @param {{ calls: ReturnType<typeof treeBlocking>, listed: string[], changed?: string[], wasListed?: string[] | null, error?: string }} tree
 * @returns {string[]}
 */
export function blockingFaults({ calls, listed, changed = [], wasListed = null, error }) {
  /** @type {string[]} */
  const faults = [];
  if (error) faults.push(error);
  for (const [file, found] of calls) {
    if (listed.includes(file)) continue;
    const where = found.map(call => `${call.name} at line ${call.line}`).join(', ');
    faults.push(`${file}: ${where} starts a synchronous child process and the file is not in ${BLOCKING_BASELINE}: read and write the lane's database with laneRowsAsync and laneRunAsync (tests/fresh-seed.ts) instead`);
  }
  for (const file of listed) {
    if (!calls.has(file)) faults.push(`${file}: no synchronous child process is left, and ${file} is still in ${BLOCKING_BASELINE}: remove its line`);
  }
  if (Array.isArray(wasListed)) for (const file of listed) {
    if (!wasListed.includes(file)) faults.push(`${file}: it is in ${BLOCKING_BASELINE} and was not in the base's, and the list only shrinks: convert its calls instead of adding its line`);
  }
  for (const file of changed) {
    if (!listed.includes(file) || !calls.has(file)) continue;
    faults.push(`${file}: this pull request changes it and it still starts a synchronous child process: convert its calls to laneRowsAsync and laneRunAsync and remove its line from ${BLOCKING_BASELINE} (#2659)`);
  }
  return faults;
}
