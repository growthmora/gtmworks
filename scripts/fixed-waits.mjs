// A test may not wait a fixed time, nor a fixed count of steps (#1222, spec #1215; #2752, spec #2749): the fixed waits a test
// file writes, read with TypeScript's own parser so a comment or a string never counts. tests/fixed-waits.test.mjs holds
// every browser test and component test to none, with no exception since #2753. What a test waits for instead is a
// region's own signal, `aria-busy="false"` (tests/settled.ts), a locator, `expect.poll`, a response, the page's own clock,
// or the lane's server clock and its worker's passes (tests/server-time.ts).
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import ts from 'typescript';

// The global timer, bare or through `window` or `globalThis`; a test's own `test.setTimeout` is its time limit, no wait.
const timerHosts = new Set(['window', 'globalThis']);
/** @param {ts.Expression} callee */
const isTimer = callee => ts.isIdentifier(callee)
  || (ts.isPropertyAccessExpression(callee) && ts.isIdentifier(callee.expression) && timerHosts.has(callee.expression.text));

// What a loop awaits that is a wait on the clock or on the page's frames: a fake clock moved on, a frame, a tick, a sleep.
const clockCalls = /^(advanceTimers\w*|runAllTimers\w*|runOnlyPendingTimers\w*|nextFrame|requestAnimationFrame|tick|waitForTimeout|waitFor|sleep|setTimeout|flush\w*)$/;
/** @param {ts.Node} node @returns {string} */
const calledName = node => ts.isCallExpression(node)
  ? (ts.isPropertyAccessExpression(node.expression) ? node.expression.name.text : ts.isIdentifier(node.expression) ? node.expression.text : '') : '';

/**
 * Whether a loop's condition counts a counter to a number written in the test (`step < 200`, `n <= 10`), and whether anything else
 * joins it (`&& seen.length < 4`, which makes the loop a poll that gives up after a fixed count).
 * @param {ts.Expression | undefined} condition @returns {{ counted: boolean, joined: boolean }}
 */
function counts(condition) {
  /** @type {ts.Expression[]} */
  const terms = [];
  /** @param {ts.Expression} expression */
  const split = expression => {
    if (ts.isParenthesizedExpression(expression)) return split(expression.expression);
    if (ts.isBinaryExpression(expression) && expression.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken) { split(expression.left); split(expression.right); } else terms.push(expression);
  };
  if (condition) split(condition);
  // A counter (a bare name) held under a number written in the test; a state (`seen.length < 4`) is waited for, not counted.
  const bound = (/** @type {ts.Expression} */ term) => ts.isBinaryExpression(term) && (
    [ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken].includes(term.operatorToken.kind)
    && ((ts.isIdentifier(term.left) && ts.isNumericLiteral(term.right)) || (ts.isNumericLiteral(term.left) && ts.isIdentifier(term.right))));
  return { counted: terms.some(bound), joined: terms.length > 1 };
}

/**
 * The loops of one file's text that wait a fixed count of steps, each as its header is written (the shape of #2736: `for (let
 * step = 0; step < 200 && seen.tests.length < 14; step++) await vi.advanceTimersByTimeAsync(1000)`): a `for`, `while` or
 * `do` loop whose condition counts to a number written in the test, and that either also tests something else (a poll
 * that gives up after a fixed count) or awaits the clock or a frame (`advanceTimersByTimeAsync`, `requestAnimationFrame`,
 * a tick). A loop that repeats an act a fixed number of times (a key pressed ten times, rows made) waits for nothing.
 * @param {ts.SourceFile} source @returns {string[]}
 */
function countedLoops(source) {
  /** @type {string[]} */
  const found = [];
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isForStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) {
      const { counted, joined } = counts(ts.isDoStatement(node) ? node.expression : ts.isWhileStatement(node) ? node.expression : node.condition);
      let waits = false;
      /** @param {ts.Node} inner */
      const look = inner => { if (clockCalls.test(calledName(inner))) waits = true; ts.forEachChild(inner, look); };
      look(node);
      // A `do` loop's condition comes after its body: it is named by that.
      if (counted && (joined || waits)) found.push(ts.isDoStatement(node) ? `do while (${node.expression.getText(source)})` : source.text.slice(node.getStart(source), node.statement.getStart(source)).trim().replace(/\s+/g, ' '));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * A test's own copy of the wait for motion to end (#3924, spec #2749), each as it is written: a `Promise.all` over the
 * `finished` of what `getAnimations` found, or an `expect.poll` that reads `getAnimations`. Each copy chose for itself
 * whether an endless animation counts and how long to wait, and one that read too early let a test measure a box mid-rise
 * (#2381); the one wait is `motionEnded` (tests/settled.ts), which ignores endless motion, has a limit and names the element.
 * @param {ts.SourceFile} source @returns {string[]}
 */
function animationWaits(source) {
  /** @type {string[]} */
  const found = [];
  /** @param {ts.Node} node @param {(inner: ts.Node) => boolean} test */
  const holds = (node, test) => { let seen = false; const look = (/** @type {ts.Node} */ inner) => { if (test(inner)) seen = true; else ts.forEachChild(inner, look); }; look(node); return seen; };
  const readsAnimations = (/** @type {ts.Node} */ node) => holds(node, inner => calledName(inner) === 'getAnimations');
  const awaitsEnd = (/** @type {ts.Node} */ node) => holds(node, inner => ts.isPropertyAccessExpression(inner) && inner.name.text === 'finished');
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isIdentifier(node.expression.expression) && node.arguments.length) {
      const [host, call] = [node.expression.expression.text, node.expression.name.text];
      const [first] = node.arguments;
      if ((host === 'Promise' && call === 'all' && readsAnimations(first) && awaitsEnd(first)) || (host === 'expect' && call === 'poll' && readsAnimations(first))) {
        found.push(node.getText(source).replace(/\s+/g, ' '));
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * The database's own sleeps one file's text writes in its SQL (#4772): a transaction that holds a lock for `pg_sleep(3)`
 * lets it go by the clock, before a slow machine has looked at what waits for it. `laneHeld` and `laneWaits`
 * (tests/lane-db.mjs) hold it until the test is done. A `perform pg_sleep` is a loop's pause between two looks inside
 * the database, which ends when what it looks for is there, and is not refused.
 * @param {ts.SourceFile} source @returns {string[]}
 */
function databaseSleeps(source) {
  /** @type {string[]} */
  const found = [];
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      // A template cut by its own `${…}` still shows the call's name in the part before it.
      for (const [call] of node.text.matchAll(/(?<!perform\s+)\bpg_sleep(_for|_until)?\s*\([^)]*\)?/gi)) found.push(call);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/**
 * The fixed waits one file's text holds, each as it is written: a `waitForTimeout` call (Playwright's fixed wait),
 * a `setTimeout` given a delay inside a `new Promise` (a timer sleep), an awaited `setTimeout` (`node:timers/promises`), and
 * a loop that waits a fixed count of steps (`countedLoops`). A `setTimeout` with no delay is a task's turn, not a time,
 * and one neither in a promise nor awaited waits for nothing. A component test moves a fake clock on and holds no timer
 * sleep, so `timers: false` leaves the timer sleeps out for it. A test's own wait for motion to end (`animationWaits`) is
 * refused too: each copy chose its own limit and what counts, where `motionEnded` is the one wait; and so is a
 * lock the database holds for a time (`databaseSleeps`).
 * @param {string} text @param {string} [file] @param {{ timers?: boolean }} [options] @returns {string[]}
 */
export function fixedWaits(text, file = 'test.ts', { timers = true } = {}) {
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
      else if (!timers) { /* A component test's fake clock is its own. */ }
      else if (name === 'setTimeout' && isTimer(callee) && inPromise && node.arguments.length >= 2) found.push(node.getText(source));
      else if (name === 'setTimeout' && isTimer(callee) && ts.isAwaitExpression(node.parent)) found.push(node.getText(source));
    }
    ts.forEachChild(node, child => visit(child, inPromise));
  };
  visit(source, false);
  return [...found, ...countedLoops(source), ...animationWaits(source), ...databaseSleeps(source)];
}

/** Every browser test file and helper: each tracked .ts file under tests/ but the component tests, which fake timers. */
export function browserTestFiles() {
  return execFileSync('git', ['ls-files', '-z', '--', 'tests/'], { encoding: 'utf8' }).split('\0')
    .filter(file => file.endsWith('.ts') && !file.startsWith('tests/components/'));
}

/** Every component test and helper: each tracked .ts and .tsx file under tests/components/. */
export function componentTestFiles() {
  return execFileSync('git', ['ls-files', '-z', '--', 'tests/components/'], { encoding: 'utf8' }).split('\0')
    .filter(file => file.endsWith('.ts') || file.endsWith('.tsx'));
}

/** @returns {Map<string, string[]>} each browser or component test file that waits a fixed time or a fixed count, with its waits */
export function treeWaits() {
  const waits = new Map();
  for (const [files, options] of /** @type {const} */ ([[browserTestFiles(), {}], [componentTestFiles(), { timers: false }]])) {
    for (const file of files) {
      const found = fixedWaits(readFileSync(file, 'utf8'), file, options);
      if (found.length) waits.set(file, found);
    }
  }
  return waits;
}
