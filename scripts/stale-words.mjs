// A browser spec that still asserts words the change took off the screen is named before the push (#4675). A pull
// request runs no browser suite (#2494), so a spec left on an old label was found by a full run, one round of CI at a
// time: #4290 took two pushes more to find the last of ten. This reads the interface's English catalogues at the
// branch's merge base with origin/main, the app's and the Plan board's own (#4712), and names each line of a spec that
// quotes, in a string or a regular expression of two words or more, a message that is gone or says something else now.
// Words another message still says, or a file under app/, components/, lib/ or addons/ still holds, are never named,
// and neither is a line that says the words are not there (`toHaveCount(0)`, `.not.toContainText`): it is how a change
// that takes words out proves it. A test's own data that happens to say what a message said is named too; it says
// something else, and the line is gone. Where the merge base cannot be read, it says so and passes.
import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import ts from 'typescript';

const CATALOGUES = ['lib/messages', 'addons/plan-board/messages'];
const SOURCES = ['app', 'components', 'device', 'lib', 'addons'];
const twoWords = /[\p{L}\p{N}][^\s]*\s+(?:[^\p{L}\p{N}\s]+\s+)*[^\p{L}\p{N}\s]*[\p{L}\p{N}]/u;

/**
 * Whether the assertion around `node` says it is not on the screen: `node` in what `expect` reads, and a matcher of
 * absence; or `node` in the matcher's own words, and a `.not`. The nearest assertion decides; with none, it is there.
 * @param {ts.Node} node
 */
function saysAbsent(node) {
  for (let inner = node, call = node.parent; call; inner = call, call = call.parent) {
    if (!ts.isCallExpression(call) || !ts.isPropertyAccessExpression(call.expression)) continue;
    /** @type {ts.Expression} */
    let subject = call.expression.expression;
    let not = false;
    while (ts.isPropertyAccessExpression(subject)) { not ||= subject.name.text === 'not'; subject = subject.expression; }
    // `expect(…)`, `expect.poll(…)` or `expect.soft(…)`, then the matcher.
    if (!ts.isCallExpression(subject) || !/^expect(?:\.\w+)?$/.test(subject.expression.getText())) continue;
    if (inner !== call.expression) return not;
    const matcher = `${call.expression.name.text}(${call.arguments.map(argument => argument.getText()).join()})`;
    if (not) return /^toBe(?:Visible|Attached|InViewport)\(/.test(matcher);
    // `toBe(0)` and `toBe(false)` say it only of a count and of a visibility.
    const measured = subject.arguments.map(argument => argument.getText()).join();
    return /^(?:toBeHidden\(|toHaveCount\(0\b)/.test(matcher) || (matcher === 'toBe(0)' && /\.count\(\)/.test(measured)) || (matcher === 'toBe(false)' && /\.isVisible\(/.test(measured));
  }
  return false;
}

/**
 * What a spec says is on the screen, each with its line: the text of a string, each fixed part of a template, and a regular expression.
 * Read with TypeScript's parser, so a comment never counts. One word alone says too little to be told apart.
 * @param {string} text @param {string} [file] @returns {{ line: number, words: string | RegExp }[]}
 */
function quoted(text, file = 'a.spec.ts') {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  /** @type {{ line: number, words: string | RegExp }[]} */
  const found = [];
  /** @param {ts.Node} node */
  const visit = node => {
    /** @type {string | RegExp | undefined} */
    let words;
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) words = node.text.trim();
    else if (ts.isRegularExpressionLiteral(node)) {
      const end = node.text.lastIndexOf('/');
      // `g` and `y` would make a test remember where the last one ended.
      words = new RegExp(node.text.slice(1, end), node.text.slice(end + 1).replace(/[gy]/g, ''));
    }
    // In a regular expression `\s+` and `.*` stand between words, and an escape (`\b`) is no word.
    if (words && twoWords.test(words instanceof RegExp ? words.source.replace(/(?:\\s|(?<!\\)\.)[+*]?/g, ' ').replace(/\\[a-z]/gi, '') : words) && !saysAbsent(node)) {
      found.push({ line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, words });
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  return found;
}

/** @param {string | RegExp} words @param {string} text */
const says = (words, text) => (typeof words === 'string' ? text.includes(words) : words.test(text));

/**
 * Each line of a spec that quotes a removed message, as a sentence.
 * @param {{ before: string[], now: string[], sources: () => string[], specs: () => [file: string, text: string][] }} tree
 *   the messages at the base and today, and the texts of the app's own files and of the specs, read only when a message is gone
 */
function staleLines({ before, now, sources, specs }) {
  const current = new Set(now);
  const gone = [...new Set(before)].filter(message => !current.has(message));
  if (!gone.length) return [];
  const stale = specs().flatMap(([file, text]) => quoted(text, file).flatMap(({ line, words }) => {
    const message = gone.find(one => says(words, one));
    return message === undefined || now.some(one => says(words, one)) ? [] : [{ file, line, words, message }];
  }));
  if (!stale.length) return [];
  // A quote inside a file's string is written with a backslash.
  const written = sources().map(text => text.replace(/\\(['"`])/g, '$1'));
  return stale.filter(({ words }) => {
    // The ends of a regular expression are the message's, not the file's that holds it.
    const inside = typeof words === 'string' ? words : new RegExp(words.source.replace(/^\^/, '').replace(/(?<!\\)\$$/, ''), words.flags);
    return !written.some(text => says(inside, text));
  }).map(({ file, line, words, message }) => `${file}:${line}: ${typeof words === 'string' ? `"${words}"` : words} is no message any more; it was in "${message}"`);
}

/** @param {string[]} args */
const git = args => execFileSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28, stdio: ['ignore', 'pipe', 'pipe'] });

/**
 * The commit the change is compared with: the merge base with origin/main. A pull request's CI checkout is GitHub's merge
 * commit, "Merge <head> into <base>", whose first parent is the `main` it was merged into.
 */
function mergeBase() {
  return /^Merge [0-9a-f]{40} into [0-9a-f]{40}$/.test(git(['log', '-1', '--format=%s']).trim())
    ? git(['rev-parse', '--verify', 'HEAD^1']).trim()
    : git(['merge-base', 'HEAD', 'refs/remotes/origin/main']).trim();
}

/** @param {string} folder @param {RegExp} [named] */
const files = (folder, named = /./) => readdirSync(folder, { recursive: true, withFileTypes: true })
  .filter(entry => entry.isFile() && named.test(entry.name)).map(entry => `${entry.parentPath}/${entry.name}`).filter(file => !file.includes('/node_modules/')).sort();
/** @param {string} file */
const read = file => readFileSync(file, 'utf8');
/** @param {string[]} catalogues @returns {string[]} */
const messages = catalogues => catalogues.flatMap(text => Object.values(JSON.parse(text)));

function main() {
  /** @type {string[]} */
  let old;
  try {
    const base = mergeBase();
    const changed = git(['diff', '--no-ext-diff', '--no-renames', '--name-only', '--diff-filter=MD', base, '--', ...CATALOGUES]).split('\n').filter(file => file.endsWith('.en.json'));
    old = changed.map(file => git(['show', `${base}:${file}`]));
  } catch (error) {
    console.log(`stale words: not checked, the merge base with origin/main cannot be read: ${error instanceof Error ? error.message.trim() : error}`);
    return;
  }
  const stale = staleLines({
    before: messages(old),
    now: messages(CATALOGUES.flatMap(folder => files(folder, /\.en\.json$/)).map(read)),
    sources: () => SOURCES.flatMap(folder => files(folder)).map(read),
    specs: () => files('tests', /\.spec\.ts$/).map(file => [file, read(file)]),
  });
  for (const line of stale) console.error(line);
  if (stale.length) console.error('Write the words the screen shows now, or, where the words are the test\'s own data, other words (#4675).');
  console.log(`stale words: ${stale.length} line(s) of a spec quote words this change took out of ${CATALOGUES.map(folder => `${folder}/`).join(' or ')}`);
  process.exitCode = stale.length ? 1 : 0;
}

main();
