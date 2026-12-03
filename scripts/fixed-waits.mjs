// A browser test may not wait a fixed time (#1222, spec #1215): the fixed waits a test file writes, read with TypeScript's
// own parser so a comment or a string never counts. tests/fixed-waits.test.mjs holds every browser test to them, past a
// list of today's waits that may only shrink.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

// The global timer, bare or through `window` or `globalThis`; a test's own `test.setTimeout` is its time limit, no wait.
const timerHosts = new Set(['window', 'globalThis']);
/** @param {ts.Expression} callee */
const isTimer = callee => ts.isIdentifier(callee)
  || (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && timerHosts.has(callee.expression.text));

/**
 * The fixed waits one file's text holds, each as its call is written: a `waitForTimeout` call (Playwright's fixed wait),
 * a `setTimeout` given a delay inside a `new Promise` (a timer sleep), and an awaited `setTimeout` (`node:timers/promises`).
 * A `setTimeout` with no delay is a task's turn, not a time, and one neither in a promise nor awaited waits for nothing.
 * @param {string} text @param {string} [file] @returns {string[]}
 */
export function fixedWaits(text, file = 'test.ts') {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  /** @type {string[]} */
  const found = [];
  /** @param {ts.Node} node @param {boolean} inPromise */
  const visit = (node, inPromise) => {
    inPromise ||= ts.isNewExpression(node) && ts.isIdentifier(node.expression) && node.expression.text === 'Promise';
    if (ts.isCallExpression(node)) {
      const callee = node.expression;
      const name = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isIdentifier(callee) ? callee.text : '';
      if (name === 'waitForTimeout' && ts.isPropertyAccessExpression(callee)) found.push(node.getText(source));
      else if (name === 'setTimeout' && isTimer(callee) && inPromise && node.arguments.length >= 2) found.push(node.getText(source));
      else if (name === 'setTimeout' && isTimer(callee) && ts.isAwaitExpression(node.parent)) found.push(node.getText(source));
    }
    ts.forEachChild(node, child => visit(child, inPromise));
  };
  visit(source, false);
  return found;
}

/** Every browser test file and helper: each tracked .ts file under tests/ but the component tests, which fake timers. */
export function browserTestFiles() {
  return execFileSync('git', ['ls-files', '-z', '--', 'tests/'], { encoding: 'utf8' }).split('\0')
    .filter(file => file.endsWith('.ts') && !file.startsWith('tests/components/'));
}

/** @returns {Map<string, string[]>} each browser test file that waits a fixed time, with its waits */
export function treeWaits() {
  const waits = new Map();
  for (const file of browserTestFiles()) {
    const found = fixedWaits(readFileSync(file, 'utf8'), file);
    if (found.length) waits.set(file, found);
  }
  return waits;
}

/**
 * The waits written past the list (`added`: one each beyond its count, or one the list does not name) and the entries
 * the files no longer write as many times as listed (`gone`), each as `file: call`.
 * @param {Map<string, string[]>} found @param {[string, string, number][]} listed
 */
export function waitsBeyond(found, listed) {
  const key = (/** @type {string} */ file, /** @type {string} */ wait) => `${file}: ${wait}`;
  const count = new Map();
  for (const [file, waits] of found) for (const wait of waits) count.set(key(file, wait), (count.get(key(file, wait)) ?? 0) + 1);
  const allowed = new Map(listed.map(([file, wait, times]) => [key(file, wait), times]));
  const added = [...count].filter(([entry, times]) => times > (allowed.get(entry) ?? 0)).map(([entry]) => entry).sort();
  const gone = [...allowed].filter(([entry, times]) => (count.get(entry) ?? 0) < times).map(([entry]) => entry).sort();
  return { added, gone };
}
