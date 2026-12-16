import { execFileSync } from 'node:child_process';

// `gh api` over REST, shared by the scripts that file issues from a workflow or a session (scripts/finding.mjs,
// scripts/full-suite-tickets.mjs): a cloud session's `gh issue` and every GraphQL call fail, so what a session runs calls
// REST paths alone, and a body goes on stdin (`--input -`) so no length of it meets the limit of one argument. The
// full-suite ticketer runs in a workflow, whose token may call GraphQL: it reads who closed a ticket there, and falls back
// to REST when it cannot (#3513).

/** `gh` itself: the arguments, and what goes on its stdin. */
export const realGh = (args, input) => execFileSync('gh', args, { encoding: 'utf8', input, stdio: [input === undefined ? 'ignore' : 'pipe', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });

/** Every page of a REST list, up to `cap` pages; past the cap it fails, so a list cut short is never read as whole (#2927). */
export function pages(gh, path, cap = 50) {
  const all = [];
  // One page past the cap is read too: a list of exactly `cap` full pages is whole when that page is empty.
  for (let page = 1; page <= cap + 1; page++) {
    const items = JSON.parse(gh(['api', `${path}${path.includes('?') ? '&' : '?'}per_page=100&page=${page}`]));
    if (page > cap && items.length > 0) break;
    all.push(...items);
    if (items.length < 100) return all;
  }
  throw new Error(`${path} has more than ${cap} pages of 100`);
}

/** A write whose JSON goes on stdin; its answer, parsed. */
export const post = (gh, method, path, data) => JSON.parse(gh(['api', '--method', method, path, '--input', '-'], JSON.stringify(data)) || '{}');

/** The first line of a failed call's error, for a warning. */
export const firstLineOf = error => String(error?.stderr || error?.message || error).trim().split('\n')[0];
