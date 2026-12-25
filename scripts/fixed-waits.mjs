// A test may not wait a fixed time, nor a fixed count of steps (#1222, spec #1215; #2752, spec #2749): the fixed waits a test
// file writes, read with TypeScript's own parser so a comment or a string never counts. tests/fixed-waits.test.mjs holds
// every browser test and component test to none, with no exception since #2753. What a test waits for instead is a
// region's own signal, `aria-busy="false"` (tests/settled.ts), a locator, `expect.poll`, a response, the page's own clock,
// or the lane's server clock and its worker's passes (tests/server-time.ts). A node test may not give up on a state after a
// count of pauses either (#4857): `until` (tests/until.mjs) is its one wait.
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
  // A counter (a bare name, or one counted in the condition itself, `n++ < 50`) held under a number written in the test; a state (`seen.length < 4`) is waited for, not counted.
  const counter = (/** @type {ts.Expression} */ term) => ts.isIdentifier(term) || ((ts.isPostfixUnaryExpression(term) || ts.isPrefixUnaryExpression(term)) && ts.isIdentifier(term.operand));
  const bound = (/** @type {ts.Expression} */ term) => ts.isBinaryExpression(term) && (
    [ts.SyntaxKind.LessThanToken, ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken].includes(term.operatorToken.kind)
    && ((counter(term.left) && ts.isNumericLiteral(term.right)) || (ts.isNumericLiteral(term.left) && counter(term.right))));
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

// What a locator answers once, as the page is at that moment.
const looks = /^(textContent|innerText|innerHTML|getAttribute|count|isVisible|isChecked|isEnabled|isDisabled|isEditable|inputValue|allTextContents|allInnerTexts)$/;
// The looks that do not even wait for their element, so one kept in a value first (`const names = await rows.allTextContents()`)
// is as early as one in the `expect` itself. `getAttribute`, `inputValue` and the like wait for the element, and are kept for a use of their own.
const looksAtOnce = /^(count|isVisible|allTextContents|allInnerTexts)$/;
/** The value a name was given by a `const` of the block it is read in, or of one around it. @param {ts.Identifier} name @returns {ts.Expression | undefined} */
function kept(name) {
  for (let node = name.parent; node; node = node.parent) {
    if (!ts.isBlock(node) && !ts.isSourceFile(node)) continue;
    for (const statement of node.statements) {
      if (!ts.isVariableStatement(statement) || !(statement.declarationList.flags & ts.NodeFlags.Const)) continue;
      const found = statement.declarationList.declarations.find(one => ts.isIdentifier(one.name) && one.name.text === name.text);
      if (found) return found.initializer;
    }
  }
  return undefined;
}
/** Whether an expression is one look at the page, or made of it alone: `await row.textContent()`, `(await rows.allTextContents()).slice(0, 3)`, `Number(await badge.textContent())`, `[await a.count(), await b.count()]`, and `names.length` where `names` was kept from a look that waits for nothing. @param {ts.Node} node @param {RegExp} [which] @returns {boolean} */
function looked(node, which = looks) {
  if (ts.isParenthesizedExpression(node)) return looked(node.expression, which);
  if (ts.isAwaitExpression(node)) return ts.isCallExpression(node.expression) && ts.isPropertyAccessExpression(node.expression.expression) && which.test(node.expression.expression.name.text);
  if (ts.isArrayLiteralExpression(node)) return node.elements.some(one => looked(one, which));
  if (ts.isPropertyAccessExpression(node) || ts.isElementAccessExpression(node)) return looked(node.expression, which);
  if (ts.isNewExpression(node)) return !!node.arguments?.some(one => looked(one, which));
  if (ts.isCallExpression(node)) return (ts.isPropertyAccessExpression(node.expression) && looked(node.expression.expression, which)) || (ts.isIdentifier(node.expression) && node.expression.text === 'Number' && node.arguments.some(one => looked(one, which)));
  if (ts.isIdentifier(node)) { const value = kept(node); return !!value && looked(value, looksAtOnce); }
  return false;
}

/**
 * A test's one look at the page (#4772), each as it is written: `expect(await row.textContent()).toBe('Launch')` reads the page
 * once, before what it expects is drawn on one run in many, where `await expect(row).toHaveText('Launch')` or
 * `await expect.poll(() => row.textContent()).toBe('Launch')` waits for it. A look that expects nothing there (`.not`, 0,
 * null, false, an empty list) passes at once either way and is left as it is. One kept in a value first is seen
 * when it waits for nothing at all (`count`, `allTextContents`); an address read off its element (`getAttribute`) waits for
 * the element, and is kept to be asked for.
 * @param {ts.SourceFile} source @returns {ts.CallExpression[]} the matchers' calls
 */
export function onceLooks(source) {
  /** @type {ts.CallExpression[]} */
  const found = [];
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && ts.isCallExpression(node.expression.expression)) {
      const { name, expression: expected } = node.expression;
      const nothing = /^toBe(Null|Falsy|Undefined)$/.test(name.text) || name.text !== 'toBeGreaterThan' && /^(0|null|false|undefined|''|\[\])$/.test(node.arguments[0]?.getText(source) ?? '');
      if (ts.isIdentifier(expected.expression) && expected.expression.text === 'expect' && expected.arguments.length && looked(expected.arguments[0]) && !nothing) found.push(node);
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

// What a person does to a page, on a locator, the page's keyboard or its mouse.
const acts = /^(click|dblclick|dblClick|tap|press|pressSequentially|type|fill|check|uncheck|setChecked|selectOption|hover|dragTo|down)$/;
/**
 * The acts one file's text makes again until they take (#4772), each as it is written: a press, a word typed or a hover inside
 * `expect.poll(…)`, `expect(async () => …).toPass()` or `vi.waitFor(…)`. Each was written before an act waited for its
 * target to be wired (tests/wired.ts); since then a second press hides one the page lost, or undoes the first (#4887).
 * @param {ts.SourceFile} source @returns {string[]}
 */
function repeatedActs(source) {
  /** @type {string[]} */
  const found = [];
  /** @param {ts.Node} node @returns {boolean} */
  const does = node => (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && acts.test(node.expression.name.text)) || !!ts.forEachChild(node, does);
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)) {
      const { name, expression: host } = node.expression;
      const again = (name.text === 'poll' && host.getText(source) === 'expect') || (name.text === 'waitFor' && host.getText(source) === 'vi') ? node.arguments[0]
        : name.text === 'toPass' && ts.isCallExpression(host) ? host.arguments[0] : undefined;
      if (again && does(again)) found.push(node.getText(source).replace(/\s+/g, ' '));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

// What a locator reads off its element, waiting for one to be there as long as the test lasts.
const readsOfOne = /^(textContent|innerText|innerHTML|getAttribute|inputValue|boundingBox|isChecked|isEnabled|isDisabled|isEditable)$/;
/**
 * The looks one file's text makes at an element that may not be there (#4772), each as it is written: `row.textContent().catch(() => null)`
 * reads as a glance that answers null when there is no row, and it waits for the row instead, to the end of the test. A poll
 * that looks so looks once, and what it does between two looks is never done (`update-ready.spec.ts` moved its page's
 * clock there, and sat out a real minute). `allTextContents()` and `count()` answer at once; a `timeout` of its own is left.
 * @param {ts.SourceFile} source @returns {string[]}
 */
function waitingGlances(source) {
  /** @type {string[]} */
  const found = [];
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'catch') {
      const read = node.expression.expression;
      if (ts.isCallExpression(read) && ts.isPropertyAccessExpression(read.expression) && readsOfOne.test(read.expression.name.text) && !read.arguments.some(given => /\btimeout\b/.test(given.getText(source)))) {
        found.push(node.getText(source).replace(/\s+/g, ' '));
      }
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
 * refused too: each copy chose its own limit and what counts, where `motionEnded` is the one wait; and so are a lock the
 * database holds for a time (`databaseSleeps`) and a one-time look at the page that expects something there (`onceLooks`),
 * an act made again until it takes (`repeatedActs`), and a glance that waits for its element (`waitingGlances`).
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
  // A component test's page is drawn by the test itself, and its looks have rules of their own (`vitest-browser`).
  const once = timers ? onceLooks(source).map(node => node.getText(source).replace(/\s+/g, ' ')) : [];
  return [...found, ...countedLoops(source), ...animationWaits(source), ...databaseSleeps(source), ...repeatedActs(source), ...(timers ? waitingGlances(source) : []), ...once];
}

/**
 * The loops of one node test's text that wait for a state and give up after a count of pauses (#4857), each as its header is
 * written: `for (let wait = 0; !tests().length && wait < 200; wait++) await new Promise(resolve => setTimeout(resolve, 5))`
 * outlasted a busy runner's second, and the test went on without what it waited for. The one wait is `until`
 * (tests/until.mjs), or the event itself. A loop that asks a set number of times and pauses for nothing (a seed after a seed, a
 * fake clock moved on) is no wait.
 * @param {string} text @param {string} [file] @returns {string[]}
 */
export function countedPauses(text, file = 'test.mjs') {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
  /** @type {string[]} */
  const found = [];
  /** A pause: a timer given a time, or a call of a name that says so. @param {ts.Node} node @returns {boolean} */
  const pauses = node => (calledName(node) === 'setTimeout' && ts.isCallExpression(node) && node.arguments.length >= 2) || /^(sleep|pause|delay)$/.test(calledName(node))
    || !!ts.forEachChild(node, pauses);
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isForStatement(node) || ts.isWhileStatement(node) || ts.isDoStatement(node)) {
      const condition = ts.isForStatement(node) ? node.condition : node.expression;
      const { counted, joined } = counts(condition);
      if (counted && joined && pauses(node)) found.push(ts.isDoStatement(node) ? `do while (${node.expression.getText(source)})` : source.text.slice(node.getStart(source), node.statement.getStart(source)).trim().replace(/\s+/g, ' '));
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** Every node test and helper: each tracked .mjs file under tests/ but this check's own test, which writes the shape. */
export function nodeTestFiles() {
  return execFileSync('git', ['ls-files', '-z', '--', 'tests/'], { encoding: 'utf8' }).split('\0')
    .filter(file => file.endsWith('.mjs') && file !== 'tests/fixed-waits.test.mjs');
}

/** @returns {string[]} each wait of the node tests that gives up after a count of pauses, as `file:line: the wait` */
export function treePauses() {
  return nodeTestFiles().flatMap(file => {
    const text = readFileSync(file, 'utf8'), found = countedPauses(text, file), lines = linesOf(text, found);
    return found.map((wait, at) => `${file}:${lines[at]}: ${wait}`);
  });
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

/**
 * The line each of a file's fixed waits stands on: the first place its text is written that no earlier wait of the list took.
 * @param {string} text @param {string[]} waits as `fixedWaits` gives them, their white space joined @returns {number[]}
 */
export function linesOf(text, waits) {
  /** @type {Map<string, number>} */
  const after = new Map();
  return waits.map(wait => {
    const written = new RegExp(wait.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s+'), 'g');
    written.lastIndex = after.get(wait) ?? 0;
    const at = written.exec(text)?.index ?? 0;
    after.set(wait, at + 1);
    return text.slice(0, at).split('\n').length;
  });
}

/** The files whose one act made again is what they mean, each with why. */
export const ACTED_AGAIN = new Map([
  ['tests/sign-in.ts', 'the auth service limits how often one address signs in, and a refused sign-in is asked again as the allowance refills'],
  ['tests/role-check.spec.ts', 'a walk that presses every control of the shell, whatever it opens: a page or a dialog a press brought late closes the drawer it opens next'],
]);

/** @returns {string[]} each fixed wait of the browser and component tests, as `file:line: the wait` */
export function treeWaits() {
  /** @type {string[]} */
  const waits = [];
  for (const [files, options] of /** @type {const} */ ([[browserTestFiles(), {}], [componentTestFiles(), { timers: false }]])) {
    for (const file of files) {
      const text = readFileSync(file, 'utf8'), found = fixedWaits(text, file, options);
      if (ACTED_AGAIN.has(file)) for (const act of repeatedActs(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true)).slice(0, 1)) found.splice(found.indexOf(act), 1);
      const lines = linesOf(text, found);
      waits.push(...found.map((wait, at) => `${file}:${lines[at]}: ${wait}`));
    }
  }
  return waits;
}
