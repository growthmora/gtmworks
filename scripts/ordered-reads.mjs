// Every read of a screen's state goes through one order (#4455, spec #2749, ADR 0063): the page asks for the same state
// more than once (a poll, a press, a tab come back to, a change's own answer) and the answers land in any order, so an
// answer drawn without asking whether a newer one is drawn already is a screen that goes back in time now and then. The one
// way is `ask` of `lib/read-order.ts` (`page/read-order.js` on the Plan board), which gives an answer to the screen only
// while no newer one is drawn. This names each read in the browser's code that reaches a screen any other way, read with
// TypeScript's own parser; tests/ordered-reads.test.mjs holds the tree to none. A read whose answer no screen draws is on
// `apart` below with its reason, and `scripts/ordered-reads-waiting.json` lists the reads of before, a list that only shrinks.
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { dirname, join, normalize } from 'node:path';
import ts from 'typescript';

/** A read: a `fetch` with no other method named; one whose method is worked out at run time counts, as it may be one. */
const writes = /\bmethod\s*:\s*(['"`])(POST|PUT|PATCH|DELETE|HEAD)\1/;
const component = /^(use[A-Z0-9]|[A-Z])/;
/** What an order gives a screen its answers through. */
const doors = ['ask', 'take'];

/**
 * The reads whose answers no screen draws as its state, so no order holds them, each with why. A `file#function` is a
 * module's own function, which is then no read where it is called; `file: words` is one read in a component, by how it begins.
 * @type {Record<string, string>}
 */
export const apart = {
  'lib/install-reach.ts#ask': 'asks only whether the install answers; the parts that wait on it read again through their own orders',
  'app/refresh-reached.ts#refreshOnceReached': 'asks only whether the server can be reached, before the page is drawn again',
  'app/agents-older.tsx#startWatch': 'asks only whether the Agents were updated, then the part that waits reads again through its own order',
  'app/card-window-actions.tsx#readNow': 'what Undo checks before it acts; nothing is drawn from it',
  'app/card-window-actions.tsx#boardIds': 'which Tasks were there before Decompose, for its Undo; nothing is drawn from it',
  'app/conversation-delete.tsx: fetch(`/c/${encodeURIComponent(slug)}/conversations/${chat.id}/export`': 'a file the person saves',
  'app/conversation/ask-again.ts: fetch(`/c/${slug}/files/conversation/': 'a message\'s own images, read to be sent again',
  'app/live-voice.tsx: fetch(`/api/live-voice?': 'how a call that is starting is to run; the call that asked checks that it is still the one',
  'app/wake-word.tsx: fetch(`/api/live-voice?': 'asks only whether the person is still signed in, before the ear connects again',
  'app/screen-notes-layer.ts#mountScreenNotes': 'the note taker\'s own layer, drawn from its own notes; its one read says whether a microphone may be used',
  'app/agent-usage.tsx: readRoutinesOf(': 'handed to `usePart` (app/agent-details-parts.tsx), which asks it through its own order',
  'app/agent-made-page.tsx#readFont': 'a font that never changes, put into a page an Agent made',
  'app/c/[slug]/team/[agent]/team-live.ts: fetch(`/api/team-chat-live?': 'one stream held open, one at a time, whose lines come in their own order; what its Turn left is read by the chat in its order',
  'app/conversation/engine-page.ts: read(': 'handed to the Conversation\'s store with the number the store gave the read (conversation-store.ts, ADR 0063)',
  'app/conversation/engine-run.ts: fetch(`/api/conversation-live?': 'the live stream, held open one at a time, whose lines the store files by their send\'s key (ADR 0063, point 4)',
  'app/turn-cards.tsx: fetch(`/api/conversation-live?': 'the sub-agents\' live stream, held open one at a time, whose lines come in their own order',
  'app/conversation/slash.ts#slashSource': 'hands the Message box its reads, which the box asks through its own orders (app/conversation-composer.tsx)',
  'app/conversation/mentions.tsx#mentionSource': 'hands the Message box its read, which the box asks through its own order (`useMentions` in the same file)',
  'app/conversation/composer.tsx#referenceSource': 'hands the Message box its reads, which the box asks through its own orders (app/conversation-composer.tsx)',
  'app/conversation/turn.tsx#stepLoader': 'one finished Step\'s detail, which never changes, kept by the Step it is of',
  'app/c/[slug]/work/whiteboards/canvas/canvas.tsx: openBoard(': 'an open whiteboard\'s answers go to its store, which files each by the number its board gave the change and takes none older (lib/whiteboards/sync.mjs, ADR 0091)',
  'app/c/[slug]/work/whiteboards/canvas/agree.ts#ask': 'what a person said of a node, whose answer goes to the board\'s store, which files it by the number its board gave the change and takes none older (ADR 0091)',
  'app/c/[slug]/work/whiteboards/canvas/use-live.ts: fetch(\'/api/whiteboards\'': 'an ordinary request that refreshes the sign-in before the socket opens again; nothing is drawn from it',
  'app/c/[slug]/work/whiteboards/canvas/actions/picture.tsx: savePicture(': 'a picture of the board as it is when pressed, which the person saves',
  'app/c/[slug]/work/whiteboards/canvas/agent-here.tsx: fetch(`${at}?company=': 'what an Agent did in one turn, read at the press that takes it back, one at a time, and played on the board as it is then',
  'addons/plan-board/public/page/board.js#connected': 'asks only whether the server can be reached, before the changes that waited for the connection are sent (#5231)',
  'addons/plan-board/public/page/board.js#mayStillBeTheirs': 'asks only whether a board that answered 404 may still be the person\'s',
  'addons/plan-board/public/page/live.js#dropped': 'asks only whether the person and the board are still there, before the socket opens again',
  'addons/plan-board/public/page/notes-live.js#connect': 'asks only whether the person is still who they were, before the socket opens again',
  'addons/plan-board/public/page/mention-links.js#askSoon': 'one batch of names at a time, each kept by the id it is of',
  'addons/plan-board/public/page/create-board.js#openCreateBoard': 'the empty form itself, read once and one at a time, before it is first shown',
  'addons/plan-board/public/page/menus.js#readProfile': 'the person\'s own name and photo, asked once for the life of the page',
  'addons/plan-board/public/page/push-client.js#api': 'whether this browser may be sent notifications; nothing is drawn from it',
  'addons/plan-board/public/page/workspace.js: fetch(new URL(`api/workspace/export.': 'a file the person saves',
  'lib/plan-board-open.ts#workAddress': 'where a press goes, asked once for each press, which `wanted` lets go of when the person went elsewhere',
  'device/app.tsx: follow(': 'reads nothing itself: it follows the browser\'s history, and the router draws the reads of the last page asked for (device/router.ts)',
  'lib/session-reaches-server.mjs#sessionReachesServer': 'asks only whether the sign-in just made reached the server',
};

/** @typedef {{ file: string, line: number, reads: string }} Found */
/** @typedef {{ file: string, name: string, node: ts.Node, source: ts.SourceFile }} Unit */

/** Whether a unit holds a screen's state: a component or a hook, never a class. @param {Unit} unit */
const screen = unit => component.test(unit.name) && !ts.isClassDeclaration(unit.node);
/** @param {string} file @param {string} text */
const parse = (file, text) => ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, file.endsWith('x') ? ts.ScriptKind.TSX : /\.m?js$/.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS);
/** @param {ts.Node} node @param {ts.SourceFile} source */
const lineOf = (node, source) => source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1;

/** Whether the node lies in what an order's `ask` is given (`reads.ask(() => fetch(…), …)`). @param {ts.Node} node */
function asked(node) {
  for (let at = node; at.parent; at = at.parent) {
    if (ts.isCallExpression(at.parent) && at.parent.arguments.includes(/** @type {ts.Expression} */ (at)) && ts.isPropertyAccessExpression(at.parent.expression) && doors.includes(at.parent.expression.name.text)) return true;
  }
  return false;
}

/** Whether a function takes its read's number and asks the order before it draws, as `ask` does for the rest: an owner whose
 * reads have rules of their own (the Conversation's store, the apps' list). @param {ts.Node} node */
function orders(node) {
  let next = false, drawn = false;
  const look = (/** @type {ts.Node} */ inner) => {
    if (ts.isCallExpression(inner) && ts.isPropertyAccessExpression(inner.expression)) {
      const name = inner.expression.name.text;
      if (['next', 'anew'].includes(name) && !inner.arguments.length) next = true;
      if (['draw', 'older'].includes(name) && inner.arguments.length === 1) drawn = true;
    }
    ts.forEachChild(inner, look);
  };
  look(node);
  return next && drawn;
}

/** Whether each function of a component's own, by its node, is only ever called inside an `ask`. @type {WeakMap<ts.Node, boolean>} */
const onlyAsked = new WeakMap();
/** Whether a read is made in a function of the component's own that is only ever called inside an `ask` (`const read = signal =>
 * fetch(…)`, then `reads.ask(read, …)` or `reads.ask(() => read(…), …)`). @param {ts.Node} node @param {Unit} unit @returns {boolean} */
function askedByName(node, unit) {
  for (let at = node.parent; at && at !== unit.node; at = at.parent) {
    if (!ts.isFunctionLike(at)) continue;
    const named = ts.isVariableDeclaration(at.parent) && at.parent !== unit.node ? at.parent.name : ts.isFunctionDeclaration(at) ? at.name : undefined;
    if (!named || !ts.isIdentifier(named)) continue;
    const own = at, known = onlyAsked.get(own);
    if (known !== undefined) return known;
    // While it is looked at, a call of itself, or of one that calls it, says nothing against it.
    onlyAsked.set(own, true);
    let used = 0, all = true;
    const look = (/** @type {ts.Node} */ inner) => {
      if (inner === own) return;
      if (ts.isIdentifier(inner) && inner.text === named.text && inner !== named && !(ts.isPropertyAccessExpression(inner.parent) && inner.parent.name === inner)) {
        used++;
        if (!asked(inner) && !askedByName(inner, unit)) all = false;
      }
      ts.forEachChild(inner, look);
    };
    look(unit.node);
    onlyAsked.set(own, used > 0 && all);
    return used > 0 && all;
  }
  return false;
}

/** Whether the function a read is made in, or one around it below the component, orders it itself. A component is too wide: one
 * read it orders would hide the next. @param {ts.Node} node @param {Unit} unit */
function ordered(node, unit) {
  for (let at = node.parent; at && at !== unit.node; at = at.parent) if (ts.isFunctionLike(at) && !(ts.isVariableDeclaration(at.parent) && at.parent === unit.node && screen(unit)) && orders(at)) return true;
  return !screen(unit) && orders(unit.node);
}

/** A file's functions and values by name, each a unit: what stands at the top of the module. @param {ts.SourceFile} source @param {string} file @returns {Unit[]} */
function unitsOf(source, file) {
  /** @type {Unit[]} */
  const units = [];
  for (const statement of source.statements) {
    if (ts.isVariableStatement(statement)) for (const made of statement.declarationList.declarations) units.push({ file, name: made.name.getText(source), node: made, source });
    else if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement))) units.push({ file, name: statement.name?.text ?? 'default', node: statement, source });
    // What a page's module runs as it loads: its listeners, and the reads they make.
    else if (!ts.isImportDeclaration(statement)) units.push({ file, name: 'loaded', node: statement, source });
  }
  return units;
}

/** What each name a file imports is called where it is made. @param {ts.SourceFile} source @param {string} file @param {Set<string>} files */
function importsOf(source, file, files) {
  /** @type {Map<string, string>} */
  const names = new Map();
  for (const statement of source.statements) {
    if (!ts.isImportDeclaration(statement) || !ts.isStringLiteral(statement.moduleSpecifier)) continue;
    const from = statement.moduleSpecifier.text;
    const at = from.startsWith('@/') ? from.slice(2) : from.startsWith('.') ? normalize(join(dirname(file), from)) : null;
    const made = at && ['', '.ts', '.tsx', '.mjs', '.js'].map(end => at + end).find(path => files.has(path));
    const bound = statement.importClause?.namedBindings;
    if (!made || !bound || !ts.isNamedImports(bound)) continue;
    for (const one of bound.elements) names.set(one.name.text, `${made}#${(one.propertyName ?? one.name).text}`);
  }
  return names;
}

/**
 * The reads of a group of files that reach a screen outside an order. A module's own function that reads and hands its
 * answer back (`readRuns`) is a read itself wherever it is called, in its own file or another; a component or a hook holds
 * a screen's state, so a read it makes must be inside an `ask`.
 * @param {Map<string, string>} texts each file's text by its path
 * @param {{ page?: boolean }} [options] `page`: the Plan board's page, whose modules hold their state themselves, so any `api('GET', …)` or `fetch` of a read there must be inside an `ask`
 * @returns {Found[]}
 */
export function unorderedReads(texts, { page = false } = {}) {
  const files = new Set(texts.keys());
  const sources = [...texts].map(([file, text]) => ({ file, source: parse(file, text) }));
  const units = sources.flatMap(({ file, source }) => unitsOf(source, file));
  const imports = new Map(sources.map(({ file, source }) => [file, importsOf(source, file, files)]));
  const own = new Map(sources.map(({ file }) => [file, new Set(units.filter(unit => unit.file === file).map(unit => unit.name))]));
  /** @type {Set<string>} */
  const readers = new Set();
  /** @type {Map<string, Found>} */
  const found = new Map();
  /** The read a call is, by the words it is named by, or null. @param {ts.CallExpression} call @param {Unit} unit */
  const readOf = (call, unit) => {
    const { source, file } = unit, callee = call.expression;
    const name = ts.isIdentifier(callee) ? callee.text : ts.isPropertyAccessExpression(callee) && ['window', 'globalThis'].includes(callee.expression.getText(source)) ? callee.name.text : '';
    if (page && name !== 'fetch') return name === 'api' && call.arguments[0]?.getText(source) === "'GET'" ? `api('GET', ${call.arguments[1]?.getText(source) ?? ''})` : null;
    if (name === 'fetch') {
      const init = call.arguments[1]?.getText(source) ?? '';
      // In a component a method worked out at run time is a press's; a module's helper that takes one may be given GET.
      if (writes.test(init) || (screen(unit) && /\bmethod\b/.test(init))) return null;
      return `fetch(${call.arguments[0]?.getText(source) ?? ''})`;
    }
    const key = imports.get(file)?.get(name) ?? (own.get(file)?.has(name) ? `${file}#${name}` : '');
    // A helper that takes its method (`addon(slug, 'PUT', …)`) reads only where it is given none, or GET.
    return readers.has(key) && !call.arguments.some(given => writes.test(given.getText(source)) || (ts.isStringLiteral(given) && /^(POST|PUT|PATCH|DELETE)$/.test(given.text))) ? `${name}(…)` : null;
  };
  for (let again = true; again;) {
    again = false;
    for (const unit of units) {
      const visit = (/** @type {ts.Node} */ node) => {
        if (ts.isCallExpression(node)) {
          const reads = readOf(node, unit);
          if (reads && !asked(node) && !askedByName(node, unit) && !ordered(node, unit)) {
            const key = `${unit.file}#${unit.name}`;
            if (key in apart || Object.keys(apart).some(one => `${unit.file}: ${reads}`.startsWith(one))) { /* No screen draws it. */ }
            else if (page || screen(unit) || unit.name === 'default') found.set(`${unit.file}:${node.pos}`, { file: unit.file, line: lineOf(node, unit.source), reads });
            else if (!readers.has(key)) { readers.add(key); again = true; }
          }
        }
        ts.forEachChild(node, visit);
      };
      visit(unit.node);
    }
  }
  return [...found.values()].sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
}

/**
 * The Plan board page's changes of the board it holds that are saved beside the board's writes: a function that sets a part of
 * `held.board` and saves it with `api('PUT', …)`. The board's own `write` (page/board.js) is what a read of the board on its
 * way asks about; a save beside it is unknown to that read, which then takes the change back as it lands (#4455).
 * @param {Map<string, string>} texts each file's text by its path @returns {Found[]}
 */
export function savedBeside(texts) {
  /** @type {Found[]} */
  const found = [];
  for (const [file, text] of texts) for (const unit of unitsOf(parse(file, text), file)) {
    let sets = false;
    /** @type {Found[]} */
    const saves = [];
    const look = (/** @type {ts.Node} */ node) => {
      if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken && /^held\.board\??\./.test(node.left.getText(unit.source))) sets = true;
      if (ts.isCallExpression(node) && node.expression.getText(unit.source) === 'api' && /^'(POST|PUT|PATCH|DELETE)'$/.test(node.arguments[0]?.getText(unit.source) ?? '')) {
        saves.push({ file, line: lineOf(node, unit.source), reads: `api(${node.arguments.slice(0, 2).map(given => given.getText(unit.source)).join(', ')})` });
      }
      ts.forEachChild(node, look);
    };
    look(unit.node);
    if (sets) found.push(...saves);
  }
  return found;
}

const list = (/** @type {string[]} */ ...places) => execFileSync('git', ['ls-files', '-z', '--', ...places], { encoding: 'utf8' }).split('\0').filter(Boolean);
const texts = (/** @type {string[]} */ files) => new Map(files.map(file => [file, readFileSync(file, 'utf8')]));

/** The app's own files a browser runs: no route, no page the server draws, no type file. */
export function appFiles() {
  return texts(list('app', 'components', 'device', 'lib').filter(file => /\.(tsx?|mjs)$/.test(file) && !/\.d\.m?ts$/.test(file) && !file.startsWith('app/api/') && !file.startsWith('lib/engine/') && !/\/(route\.ts|page\.tsx|layout\.tsx)$/.test(file)));
}
/** The Plan board page's modules. */
export const pageFiles = () => texts(list('addons/plan-board/public/page').filter(file => file.endsWith('.js') && !file.endsWith('/shared.js')));

/** Every read of the tree that reaches a screen outside an order. @returns {Found[]} */
export const treeReads = () => [...unorderedReads(appFiles()), ...unorderedReads(pageFiles(), { page: true })];

/** The files whose reads of before this check still wait to be moved to an order. It only shrinks. It names files and never
 * counts reads: two pull requests that each change a waiting file would else meet in the merge queue. @returns {string[]} */
export const waiting = () => JSON.parse(readFileSync('scripts/ordered-reads-waiting.json', 'utf8'));

if (process.argv[1] && import.meta.url === new URL(process.argv[1], 'file://').href) for (const { file, line, reads } of treeReads()) console.log(`${file}:${line}: ${reads.slice(0, 110)}`);
// Usage: node scripts/ordered-reads.mjs   prints each read of the tree outside an order; tests/ordered-reads.test.mjs judges them
