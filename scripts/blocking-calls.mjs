// A browser spec never blocks the process the fake Engine answers from (#2659). The fake Engine (`laneHermes`) runs in
// the Playwright worker's own process, so a synchronous child process — `execFileSync`, `execSync` or `spawnSync`, 3 to
// 6 s a call on a loaded runner — leaves it silent for the call's length: an app test the server had sent meets a silent
// Engine past its 10 s bound, and the server then holds the Engine's queue of tests for 40 s (#1229, #1404, #1907,
// #2467, #2484). A spec reads and writes the lane's database with `laneRowsAsync` and `laneRunAsync`
// (tests/fresh-seed.ts), which do not block.
//
// `tests/blocking-calls.json` lists the spec files and helpers that still hold one today, and can only shrink: a use in a
// file the list does not name fails, and so does a line whose use is gone. A pull request that changes a spec still on
// the list fails until that spec's calls are gone and its line is removed, so the list empties with ordinary work.
// The seed's restore before a file's first test (tests/seed-restore.ts) is the one named exception.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';
import { browserTestFiles } from './fixed-waits.mjs';

export const BLOCKING_BASELINE = 'tests/blocking-calls.json';
/** The one synchronous database call a spec's tree may hold: the seed's restore, before a file's first test. */
export const SEED_RESTORE = 'tests/seed-restore.ts';
const blocking = new Set(['execFileSync', 'execSync', 'spawnSync']);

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

/** Every browser spec and helper with a synchronous child process, but the seed's restore, with its calls. */
export function treeBlocking() {
  /** @type {Map<string, { name: string, line: number, text: string }[]>} */
  const calls = new Map();
  for (const file of browserTestFiles()) {
    if (file === SEED_RESTORE) continue;
    const found = blockingCalls(readFileSync(file, 'utf8'), file);
    if (found.length) calls.set(file, found);
  }
  return calls;
}

/** The files tests/blocking-calls.json lists, as written. */
export function blockingBaseline() {
  return JSON.parse(readFileSync(BLOCKING_BASELINE, 'utf8'));
}

/**
 * Every way the tree and the baseline disagree, and every spec this pull request changes that still blocks, as
 * sentences. `changed` is empty locally, where there is no base to compare against.
 * @param {{ calls: ReturnType<typeof treeBlocking>, listed: string[], changed: string[] }} tree
 * @returns {string[]}
 */
export function blockingFaults({ calls, listed, changed }) {
  /** @type {string[]} */
  const faults = [];
  for (const [file, found] of calls) {
    if (listed.includes(file)) continue;
    const where = found.map(call => `${call.name} at line ${call.line}`).join(', ');
    faults.push(`${file}: ${where} starts a synchronous child process and the file is not in ${BLOCKING_BASELINE}: read and write the lane's database with laneRowsAsync and laneRunAsync (tests/fresh-seed.ts) instead`);
  }
  for (const file of listed) {
    if (!calls.has(file)) faults.push(`${file}: no synchronous child process is left, and ${file} is still in ${BLOCKING_BASELINE}: remove its line`);
  }
  for (const file of changed) {
    if (!listed.includes(file) || !calls.has(file)) continue;
    faults.push(`${file}: this pull request changes it and it still starts a synchronous child process: convert its calls to laneRowsAsync and laneRunAsync and remove its line from ${BLOCKING_BASELINE} (#2659)`);
  }
  return faults;
}

/**
 * The spec files this pull request changes, from the base it names; none when no base is named, as a local run has none.
 * CI sets GTMWORKS_BASE_SHA to the pull request's base. The checkout is the merge commit, "Merge <head> into <base>", so
 * its first parent is the base it merged into when the merge ref is newer than the event. `run` takes git's arguments and
 * answers its stdout, so the changed check is proved with a stand-in base.
 * @param {string | undefined} base @param {(args: string[]) => string} [run] @returns {string[]}
 */
export function changedSpecs(base = process.env.GTMWORKS_BASE_SHA, run = args => execFileSync('git', args, { encoding: 'utf8' })) {
  if (!/^[a-f0-9]{40}$/.test(base ?? '')) return [];
  try {
    const merged = /^Merge [0-9a-f]{40} into [0-9a-f]{40}$/.test(String(run(['log', '-1', '--format=%s', 'HEAD'])).trim());
    const from = merged ? 'HEAD^1' : base;
    return String(run(['diff', '--no-ext-diff', '--no-renames', '--name-only', '--diff-filter=d', `${from}...HEAD`, '--', 'tests/']))
      .split('\n').filter(file => file.endsWith('.spec.ts'));
  } catch {
    return [];
  }
}
