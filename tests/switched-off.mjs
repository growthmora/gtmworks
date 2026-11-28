import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

// The checks that keep a switched-off feature off (#846, #883, #924): no product code names a table or a database function
// the feature kept. The tables stay, untouched, until Omar removes them himself (ADR 0033 item 9, ADR 0036 item 6).

// The product's code: what the install runs for a person or an Agent. Tests, fixtures and migrations are not.
export const productCode = ['app', 'components', 'lib', 'worker', 'middleware.ts', 'instrumentation.ts', 'server.js', 'scripts/web-server.mjs'];
const code = /\.(?:[cm]?[jt]sx?)$/;

/** Every file under `roots`; `all` takes every file, otherwise code only. @param {string[]} roots @param {{all?: boolean}} [options] */
export function productFiles(roots, { all = false } = {}) {
 return roots.flatMap(root => [...walk(root, all)]);
}
/** @param {string} path @param {boolean} all @returns {Generator<string>} */
function* walk(path, all) {
 if (!existsSync(path)) return;
 if (!statSync(path).isDirectory()) { if (all || code.test(path)) yield path; return; }
 for (const name of readdirSync(path)) yield* walk(join(path, name), all);
}

const escaped = (/** @type {string} */ name) => name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/**
 * Every place a text names one of `names`, as `name` and its line. A name is matched whole: `work_cards` is not found
 * in `kanban_work_cards` or `work_cards_seen`. `word` holds the names that are also plain words (`channels`): one of
 * them counts only where the text uses it as a database name, read from or written into (`from('channels')`,
 * `public.channels`, `insert into channels`, a select's `channels(name)`).
 * @param {string[]} names @param {string} text @param {{word?: string[]}} [options]
 */
export function namedIn(names, text, { word = [] } = {}) {
 const patterns = names.map(name => [name, word.includes(name)
  ? new RegExp(`(?:\\bfrom\\s*\\(\\s*['"\`]${escaped(name)}['"\`]|\\bpublic\\.${escaped(name)}\\b|\\b(?:from|into|update|join|table)\\s+(?:only\\s+)?${escaped(name)}\\b|['"\`,]\\s*${escaped(name)}\\s*(?:![\\w]+)?\\s*\\()`, 'i')
  : new RegExp(`(?<![\\w])${escaped(name)}(?![\\w])`)]);
 return text.split('\n').flatMap((line, at) =>
  patterns.filter(([, pattern]) => /** @type {RegExp} */ (pattern).test(line)).map(([name]) => ({ name: /** @type {string} */ (name), line: at + 1 })));
}
