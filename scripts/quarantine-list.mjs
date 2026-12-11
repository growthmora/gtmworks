// What the Playwright config and the quarantine commands share (#2747): the list's file, its limits, and the patterns the
// merge queue's browser run leaves out. Kept apart from scripts/quarantine.mjs because Playwright loads its config as
// CommonJS, which cannot load a module that uses `import.meta`.
import { readFileSync } from 'node:fs';

export const FILE = 'tests/quarantine.json';
/** The most entries the list holds at a time: it can never quietly grow into a second, weaker suite. */
export const LIMIT = 10;
/** The days an entry may stay; an older one reopens its issue at `priority:p0`. */
export const MAX_DAYS = 7;
/** The same bar the queue watch raises an issue to p0 by: groups of this many different pull requests, inside these hours. */
export const MIN_PULL_REQUESTS = 2;
export const WINDOW_HOURS = 4;

export const SEPARATOR = ' › ';
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The entries of a list file's text; a missing or empty file is an empty list. */
export function parseList(text) {
  if (!String(text ?? '').trim()) return [];
  const list = JSON.parse(text);
  if (!Array.isArray(list)) throw new Error(`${FILE} must hold a list`);
  return list;
}

/** A test's file and its title path (the describe titles and its own), from the name an entry holds; null for any other text. */
export function parseTest(name) {
  const [file, ...path] = String(name ?? '').split(SEPARATOR);
  if (!/^[\w./@-]+\.spec\.ts$/.test(file) || path.length === 0 || path.some(part => !part.trim())) return null;
  return { file, path };
}

/** A sign-in or Company-isolation test is never set aside (vault decision 0036, tests/set-aside.test.mjs), so it is never
 * quarantined either: a spec whose file name says so. */
export const isProtected = name => /sign-in|isolation/i.test(parseTest(name)?.file ?? '');

/** The patterns the queue's browser run leaves out (Playwright's `grepInvert`, which matches the project, the file, every
 * describe title and the test's title, joined by spaces): one per entry, the file and then the whole title path, to the
 * title's end. */
export function grepInvert(entries) {
  return entries.flatMap(({ test }) => {
    const parsed = parseTest(test);
    // A title may hold the separator itself ("Settings › Routines"), so between two parts the title has a space or the separator.
    return parsed ? [new RegExp(`(?:^|\\s)${escapeRegex(parsed.file)}\\s${parsed.path.map(escapeRegex).join(`(?:${escapeRegex(SEPARATOR)}|\\s)`)}$`)] : [];
  });
}

/** What the queue's browser run skips: the list, only when the run is a merge-queue run (`GTMWORKS_QUARANTINE=true`, set by
 * ci.yml for a group). A pull request's own run and a push to `main` run every test. `undefined` leaves Playwright's own
 * `grepInvert` unset. `GTMWORKS_QUARANTINE_FILE` names another list file, for the tests alone. */
export function queueGrepInvert(env = process.env, read = () => readFileSync(env.GTMWORKS_QUARANTINE_FILE || FILE, 'utf8')) {
  if (env.GTMWORKS_QUARANTINE !== 'true') return undefined;
  const patterns = grepInvert(parseList(read()));
  return patterns.length > 0 ? patterns : undefined;
}

