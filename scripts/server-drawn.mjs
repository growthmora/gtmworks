// A new screen is not drawn from the server's own reads, and a new server action is one the API answers (#5794, ADR 0115):
// screens move to the Device app one at a time, so what has not moved may only grow fewer. `tests/server-drawn.json` holds
// the two lists, and the pages that stay drawn by the server, each with its reason:
//   pages:   the pages that read for themselves instead of through a `ScreenRead`; it only shrinks.
//   actions: the exported server actions `POST /api/actions/<name>` does not answer, each with the screen that has it; it only shrinks.
//   stays:   the pages a link opens, which are no screen of a Company.
// A page or an action outside them is refused, a line whose page or action has moved is refused, and so is a line the base
// did not hold. How to build one: docs/agents/screen-reads.md.
import { globSync, readFileSync } from 'node:fs';
import ts from 'typescript';
import { serverActions } from './exported-names.mjs';

export const SERVER_DRAWN = 'tests/server-drawn.json';
const PAGE_GUIDE = 'docs/agents/screen-reads.md, "In this order"';
const ACTION_GUIDE = 'docs/agents/screen-reads.md, "A new server action"';

/** @typedef {{ pages: string[], actions: Record<string, string>, stays: Record<string, string> }} ServerDrawn */

/** What a callback gives back: an arrow's own expression, or each `return` of its body.
 * @param {ts.Node} callback @returns {ts.Expression[]} */
function givenBack(callback) {
  if (!ts.isArrowFunction(callback) && !ts.isFunctionExpression(callback)) return [];
  if (!ts.isBlock(callback.body)) return [callback.body];
  /** @type {ts.Expression[]} */
  const found = [];
  /** @param {ts.Node} node */
  const look = node => {
    if (ts.isFunctionLike(node)) return;
    if (ts.isReturnStatement(node) && node.expression) found.push(node.expression);
    ts.forEachChild(node, look);
  };
  look(callback.body);
  return found;
}

/**
 * The names of the calls an awaited expression waits for: a `Promise.all` waits for the calls in its list, `read().then(next)` for
 * `read` and what `next` gives back, and a name of this file (`locals`) for the call it was made with.
 * @param {ts.Expression} expression @param {Map<string, ts.Expression>} locals @returns {string[]}
 */
function awaitedCalls(expression, locals) {
  const calls = (/** @type {ts.Expression} */ one) => awaitedCalls(one, locals);
  if (ts.isParenthesizedExpression(expression) || ts.isAsExpression(expression) || ts.isSatisfiesExpression(expression) || ts.isNonNullExpression(expression) || ts.isSpreadElement(expression)) return calls(expression.expression);
  if (ts.isConditionalExpression(expression)) return [expression.whenTrue, expression.whenFalse].flatMap(calls);
  if (ts.isBinaryExpression(expression)) return [expression.left, expression.right].flatMap(calls);
  if (ts.isArrayLiteralExpression(expression)) return expression.elements.flatMap(calls);
  if (ts.isIdentifier(expression)) {
    const made = locals.get(expression.text);
    // Followed once: a name made from itself ends here.
    return made ? awaitedCalls(made, new Map([...locals].filter(([name]) => name !== expression.text))) : [];
  }
  if (!ts.isCallExpression(expression)) return [];
  /** @type {ts.Expression} */
  let called = expression.expression;
  while (ts.isPropertyAccessExpression(called)) called = called.expression;
  if (ts.isCallExpression(called)) return [...calls(called), ...expression.arguments.flatMap(givenBack).flatMap(calls)];
  const name = called.getText();
  return name === 'Promise' ? expression.arguments.flatMap(calls) : [name];
}

// The modules whose calls a page may await: Next's own, `drawnFrom`'s, and a screen read's, by its path from the page or the root.
const awaitable = /^next\/|^@\/lib\/screen-read$|^(?:\.{1,2}|@\/app)\/.*-read$/;
// The modules only a read uses: the database, and who the reader is in a Company.
const dataModules = /^@supabase\/|^@\/lib\/(?:supabase|company-reader)$/;

/**
 * Whether a page's file reads for itself. It does not when it draws from a screen read (`drawnFrom`), loads no module of the
 * database and awaits no call but Next's own (`headers()`) and a screen read's (`./screen-read`, `./home-read`), nor when it
 * draws nothing and only sends an old address on. It reads the page's own file: a read inside a component is not seen.
 * @param {string} text @returns {boolean}
 */
export function readsForItself(text) {
  const source = ts.createSourceFile('page.tsx', text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
  /** Each imported name with its module, and with the name it has there. @type {Map<string, string>} */
  const imported = new Map(), /** @type {Map<string, string>} */ original = new Map();
  /** Each name a `const` of the file gives a value. @type {Map<string, ts.Expression>} */
  const locals = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    if (statement.importClause?.isTypeOnly) continue;
    const { name, namedBindings } = statement.importClause ?? {}, from = statement.moduleSpecifier.text;
    if (name) imported.set(name.text, from);
    if (namedBindings) for (const one of ts.isNamedImports(namedBindings) ? namedBindings.elements : [namedBindings]) {
      imported.set(one.name.text, from);
      original.set(one.name.text, ts.isImportSpecifier(one) && one.propertyName ? one.propertyName.text : one.name.text);
    }
  }
  let fromScreenRead = false, hasJsx = false, sendsOn = false, ownRead = [...imported.values()].some(from => dataModules.test(from));
  /** @param {ts.Node} node */
  const keep = node => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) locals.set(node.name.text, node.initializer);
    ts.forEachChild(node, keep);
  };
  keep(source);
  const waitsForItsOwn = (/** @type {ts.Expression} */ expression) => awaitedCalls(expression, locals).some(called => !awaitable.test(imported.get(called) ?? ''));
  /** @param {ts.Node} node */
  const visit = node => {
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const called = node.expression.text, from = imported.get(called), as = original.get(called) ?? '';
      if (as === 'drawnFrom' && from === '@/lib/screen-read') fromScreenRead = true;
      if (/^(permanentR|r)edirect$/.test(as) && from === 'next/navigation') sendsOn = true;
      if (as === 'use' && from === 'react' && node.arguments.some(waitsForItsOwn)) ownRead = true;
    }
    if (ts.isJsxOpeningLikeElement(node) || ts.isJsxFragment(node)) hasJsx = true;
    if ((ts.isAwaitExpression(node) || (ts.isForOfStatement(node) && node.awaitModifier)) && waitsForItsOwn(node.expression)) ownRead = true;
    ts.forEachChild(node, visit);
  };
  visit(source);
  return ownRead || !(fromScreenRead || (sendsOn && !hasJsx));
}

const sources = (/** @type {string} */ pattern) => globSync(pattern).map(file => file.replaceAll('\\', '/')).sort();
const readFile = (/** @type {string} */ file) => readFileSync(file, 'utf8');

/** Every page of the app, with whether it reads for itself.
 * @param {string[]} [files] @param {(file: string) => string} [read] @returns {Map<string, boolean>} */
export const treePages = (files = sources('app/**/page.{ts,tsx,js,jsx}'), read = readFile) => new Map(files.map(file => [file, readsForItself(read(file))]));

/** Every exported server action, each as its name and its file.
 * @param {string[]} [files] @param {(file: string) => string} [read] @returns {[string, string][]} */
export const treeActions = (files = sources('{app,lib,components}/**/*.{ts,tsx,js,jsx,mjs}'), read = readFile) => files.flatMap(file => serverActions(read(file)).map(name => /** @type {[string, string]} */ ([name, file])));

/** The lists as written. @returns {ServerDrawn} */
export const serverDrawn = () => JSON.parse(readFile(SERVER_DRAWN));

/**
 * Every way the tree and the lists disagree, as sentences. `answered` names the actions the API answers (lib/device-actions.ts);
 * `wasListed` is what the base held, or null when there is none to compare with.
 * @param {{ pages: Map<string, boolean>, actions: [string, string][], answered: string[], listed: ServerDrawn, wasListed?: ServerDrawn | null, error?: string }} tree
 * @returns {string[]}
 */
export function serverDrawnFaults({ pages, actions, answered, listed, wasListed = null, error }) {
  /** @type {string[]} */
  const faults = error ? [error] : [];
  const left = Object.keys(listed.actions), fileOf = new Map(actions);
  for (const [file, own] of pages) {
    if (own && !listed.pages.includes(file) && !Object.hasOwn(listed.stays, file)) faults.push(`${file}: the server draws this screen from reads of its own, and no new one is added. Read it through a ScreenRead, so that the Device app can open it: ${PAGE_GUIDE}`);
  }
  for (const [name, file] of actions) {
    // The lists know an action by its name alone, so a second one of a listed name would hide behind the first.
    if (fileOf.get(name) !== file) faults.push(`${file}: ${fileOf.get(name)} has a server action named ${name} too, and the API answers one of a name: give it another name`);
    if (!answered.includes(name) && !left.includes(name)) faults.push(`${file}: the API does not answer the server action ${name}, so the Device app cannot call it: ${ACTION_GUIDE}`);
  }
  for (const file of listed.pages) {
    if (!pages.get(file)) faults.push(`${file}: it ${pages.has(file) ? 'no longer reads for itself' : 'is gone'} and is still in ${SERVER_DRAWN}: remove its line`);
  }
  for (const name of left) {
    if (!fileOf.has(name) || answered.includes(name)) faults.push(`${name}: this server action ${fileOf.has(name) ? 'is answered by the API' : 'is gone'} and is still in ${SERVER_DRAWN}: remove its line`);
  }
  for (const [file, reason] of Object.entries(listed.stays)) {
    if (!pages.has(file)) faults.push(`${file}: it is gone and is still among the pages that stay in ${SERVER_DRAWN}: remove its line`);
    if (file.startsWith('app/c/') || listed.pages.includes(file)) faults.push(`${file}: a screen of a Company is not one of the pages that stay drawn by the server: ${PAGE_GUIDE}`);
    if (!reason.trim()) faults.push(`${file}: say in ${SERVER_DRAWN} why it stays drawn by the server`);
  }
  if (wasListed) {
    for (const file of listed.pages) if (!wasListed.pages.includes(file)) faults.push(`${file}: it was not in the base's ${SERVER_DRAWN}, and the list only shrinks: ${PAGE_GUIDE}`);
    for (const name of left) if (!Object.hasOwn(wasListed.actions, name)) faults.push(`${name}: it was not in the base's ${SERVER_DRAWN}, and the list only shrinks: ${ACTION_GUIDE}`);
  }
  return faults;
}
