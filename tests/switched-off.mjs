import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The checks that keep a switched-off feature off (#846, #883, #924): no product code names a table or a database function
// the feature kept. The tables stay, untouched, until Omar removes them himself (ADR 0033 item 9, ADR 0036 item 6).

// The product's code: what the install runs for a person or an Agent. Tests, fixtures and migrations are not. The old
// board's and the old Conversation record's checks read this; the Channel check reads every file of the scripts too
// (`productAndScripts`), the install proof and the design comparison tool among them.
export const productCode = ['app', 'components', 'lib', 'worker', 'middleware.ts', 'instrumentation.ts', 'server.js', 'scripts/web-server.mjs'];
const code = /\.(?:[cm]?[jt]sx?)$/;

/** Every code file under `roots`. @param {string[]} roots */
export const productFiles = roots => roots.flatMap(root => [...walk(root, path => code.test(path))]);
/** The product's code and every file of the scripts, whatever its kind (shell, SQL, Python, YAML). */
export const productAndScripts = () => [...productFiles(productCode.filter(root => !root.startsWith('scripts/'))), ...walk('scripts', () => true)];

/** @param {string} path @param {(path: string) => boolean} taken @returns {Generator<string>} */
function* walk(path, taken) {
 if (!existsSync(path)) return;
 if (!statSync(path).isDirectory()) { if (taken(path)) yield path; return; }
 for (const name of readdirSync(path)) yield* walk(join(path, name), taken);
}

const escaped = (/** @type {string} */ name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** A name that is also a plain word, as a database name only: read from or written into, or embedded in a select. */
const asDatabaseName = (/** @type {string} */ name) => new RegExp([
 `\\bfrom\\s*\\(\\s*['"\`]${name}['"\`]`, // db.from('channels')
 `\\btable\\s*:\\s*['"\`]${name}['"\`]`, // a realtime filter's table:'channels'
 `\\bpublic\\.${name}\\b`,
 `\\b(?:[Ff][Rr][Oo][Mm]|[Ii][Nn][Tt][Oo]|[Uu][Pp][Dd][Aa][Tt][Ee]|[Jj][Oo][Ii][Nn]|[Tt][Aa][Bb][Ll][Ee]|[Rr][Ee][Ff][Ee][Rr][Ee][Nn][Cc][Ee][Ss]|[Tt][Rr][Uu][Nn][Cc][Aa][Tt][Ee]|[Cc][Oo][Pp][Yy])\\s+(?:[Oo][Nn][Ll][Yy]\\s+)?${name}\\b`, // SQL
 `(?:^|['"\`,:])\\s*${name}\\s*(?:!\\w+)?\\s*\\(`, // a select's channels(name), ch:channels(name), channels!inner(name)
].join('|'));

/**
 * Every place a text names one of `names`, as `name` and its line. A name is matched whole: `work_cards` is not found
 * in `kanban_work_cards` or `work_cards_seen`. `word` holds the names that are also plain words (`channels`): one of
 * them counts only where the text uses it as a database name.
 * @param {string[]} names @param {string} text @param {{word?: string[]}} [options]
 */
export function namedIn(names, text, { word = [] } = {}) {
 const patterns = names.map(name => /** @type {const} */ ([name, word.includes(name) ? asDatabaseName(escaped(name)) : new RegExp(`(?<!\\w)${escaped(name)}(?!\\w)`)]));
 return text.split('\n').flatMap((line, at) => patterns.filter(([, pattern]) => pattern.test(line)).map(([name]) => ({ name, line: at + 1 })));
}
