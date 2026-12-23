// A manual CI run that repeats chosen browser tests many times (#2566), so a session proving a flaky-test fix asks CI for
// the proof with one command and changes no CI file:
//
//   gh workflow run ci.yml --ref <branch> -f repeat='<spec file>[:<grep>] ...' -f repeat_each=<n>
//
// `repeat` is a space-separated list of entries, each a spec file and, after a colon, a Playwright `--grep` pattern that
// narrows it to some of its tests. A grep may hold spaces: a word that does not start with a spec file belongs to the
// grep of the entry before it. Each entry runs `repeat_each` times with no retry, so a failed repeat is Playwright's own count
// (docs/testing.md, "Recording an unstable test"), on as many shards as fit those repeats in the job's hour (#2865): an
// entry's repeats are split by count across shards by the file's measured time, and every shard runs one entry.
//
//   node scripts/ci-repeat.mjs plan
//       reads REPEAT and REPEAT_EACH (the run's inputs, empty on any other run); fails on a list it cannot place; writes
//       `repeat=true|false` and `repeat-shards=<json>` (the shards the browser suite runs) to GITHUB_OUTPUT
//   node scripts/ci-repeat.mjs args <repeat> <shard> <repeat_each>
//       prints the Playwright arguments of that shard's entry and its share of the repeats, one per line (ci.sh
//       integration); it plans again from the same input and times, so it names the same shards `plan` counted
import { appendFileSync, existsSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parallelMode, shardTimes } from './browser-shards.mjs';

/** The shards of the browser suite (the `integration` job's matrix, tests/ci-repeat.test.mjs reads both). */
export const SHARDS = 10;
/** The repeats of each entry when the run names none. */
export const DEFAULT_EACH = 20;
/** The minutes of tests a repeat shard is planned to: the job stops at 60, a shard spends about 4 before its first test
 * (the `integration` job's comment), and one file's minutes vary by half between runs (engine-conversation.spec.ts 859 to
 * 1340 s), so 35 planned minutes stay under 60 at half again plus the start (#2865). */
export const BUDGET_SECONDS = 35 * 60;
/** The browser test lanes of a shard (the `integration` step's GTMWORKS_TEST_LANES): each repeat of a file is a run of its
 * own that Playwright gives to the first free lane. */
export const LANES = 4;
/** One pass of a spec tests/browser-shard-times.json has not measured, counted as a slow one so it is split rather than
 * cut at the hour: conversation-socket.spec.ts, unmeasured, ran about 750 s a pass on run 48853759133 (a quarter of its
 * tests, 50 repeats, took 40 minutes on four lanes), past every measured file (the slowest, 340 s). */
export const UNMEASURED_SECONDS = 900;
/** GitHub's limit on the jobs of one matrix. */
export const MAX_SHARDS = 256;

/** Specs that match no test on a browser shard (playwright.config.ts leaves them to the jobs of their own: `chat-open` and
 * `budgets`, which measure with a machine to themselves; the empty-install journeys are not on a shard either). */
export const UNSHARDED = ['navigation.spec.ts', 'chat-steps.spec.ts', 'message-drawn.spec.ts', 'face-frames.spec.ts', 'settings-engine-fanout.spec.ts', 'takeover.spec.ts'];

const SPEC = /^(?<file>[^\s:]+\.spec\.ts)(?::(?<grep>.*))?$/;
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** The entries of a `repeat` input, `[{ file, grep }]` (`grep` is '' for a whole file). Throws a sentence that says what to
 * change: a word before any spec file, an empty grep, or a proxy spec, which runs through the proxy config and not on a
 * shard. */
export function parseRepeat(text) {
  const entries = [];
  for (const word of String(text ?? '').split(/\s+/).filter(Boolean)) {
    const spec = SPEC.exec(word);
    if (spec) entries.push({ file: spec.groups.file, grep: spec.groups.grep ?? '', colon: word.includes(':') });
    else if (entries.length === 0) throw new Error(`repeat: "${word}" is no spec file; an entry is <file>.spec.ts or <file>.spec.ts:<grep>`);
    else {
      const last = entries.at(-1);
      if (!last.colon) throw new Error(`repeat: "${word}" follows ${last.file}, which has no :<grep>, and is no spec file`);
      last.grep = last.grep ? `${last.grep} ${word}` : word;
    }
  }
  if (entries.length === 0) return [];
  return entries.map(({ file, grep, colon }) => {
    if (colon && !grep) throw new Error(`repeat: ${file}: has an empty grep; leave the colon out to repeat the whole file`);
    if (file.startsWith('tests/proxy/')) throw new Error(`repeat: ${file} is a proxy spec, which runs on the proxy stack and not on a shard`);
    if (UNSHARDED.includes(file.replace(/^.*\//, ''))) throw new Error(`repeat: ${file} is measured by the chat-open or budgets job with a machine to itself, and matches no test on a shard`);
    return { file, grep };
  });
}

/** The repeats per entry: a whole number of 1 or more, the default when the input is empty. */
export function parseEach(text) {
  const value = String(text ?? '').trim();
  if (!value) return DEFAULT_EACH;
  if (!/^[1-9]\d*$/.test(value)) throw new Error(`repeat_each: "${value}" is not a whole number of 1 or more`);
  return Number(value);
}

/** The shards of a repeat run, in order, `[{ entry, each }]`: each entry's repeats split as evenly as they go over the
 * fewest shards whose planned minutes fit BUDGET_SECONDS. A shard of `each` repeats runs ceil(each / LANES) passes in a
 * row on its busiest lane; a pass is the file's measured seconds (by name, as tests/browser-shard-times.json keys them),
 * the whole file's even when a grep narrows it, so a narrowed entry is planned long, never short. A file in parallel mode
 * shares each pass between the lanes. A pass longer than the
 * budget runs one repeat a shard, the smallest piece a split by count makes. Throws past GitHub's matrix limit. */
export function planShards(entries, each, times = shardTimes()) {
  // Counted before any shard is made, so a huge repeat_each fails with the limit rather than filling the memory.
  const counts = entries.map(entry => {
    const name = entry.file.replace(/^.*\//, '');
    const pass = times[name] ?? UNMEASURED_SECONDS;
    return Math.ceil(each / Math.max(1, parallelMode(name) ? Math.floor(BUDGET_SECONDS * LANES / pass) : Math.floor(BUDGET_SECONDS / pass) * LANES));
  });
  const total = counts.reduce((sum, count) => sum + count, 0);
  if (total > MAX_SHARDS) throw new Error(`repeat: ${total} shards to fit each one's repeats in the job's hour, past GitHub's ${MAX_SHARDS}; name fewer entries or a smaller repeat_each`);
  return entries.flatMap((entry, n) => Array.from({ length: counts[n] }, (_, index) => ({ entry, each: Math.floor(each / counts[n]) + (index < each % counts[n] ? 1 : 0) })));
}

/** The Playwright arguments of one entry: its file as a path filter (a regex, so escaped), its grep, and the repeats with no
 * retry and a trace kept for a failed repeat. */
export function playwrightArgs({ file, grep }, each) {
  return [escapeRegex(file), ...(grep ? [`--grep=${grep}`] : []), `--repeat-each=${each}`, '--retries=0', '--trace=retain-on-failure'];
}

function main([command, ...rest], env = process.env) {
  if (command === 'plan') {
    const entries = parseRepeat(env.REPEAT);
    // A blank list is not an empty one (#3662's review): GitHub names a run whose `repeat` is not empty as a repeat run
    // (ci.yml's `run-name`), and an edit's `check` reads no repeat run as code, so it must not run the ordinary suites.
    if (String(env.REPEAT ?? '') !== '' && entries.length === 0) throw new Error('repeat: the list holds only spaces; leave it empty to run the ordinary suites, or name a spec file');
    const each = parseEach(env.REPEAT_EACH);
    const missing = entries.filter(({ file }) => !existsSync(file));
    if (missing.length) throw new Error(`repeat: no such spec file: ${missing.map(({ file }) => file).join(', ')}`);
    const shards = Array.from({ length: planShards(entries, each).length || SHARDS }, (_, index) => index + 1);
    const lines = `repeat=${entries.length > 0}\nrepeat-shards=${JSON.stringify(shards)}\n`;
    if (env.GITHUB_OUTPUT) appendFileSync(env.GITHUB_OUTPUT, lines);
    else process.stdout.write(lines);
  } else if (command === 'args') {
    const [text, shard, each] = rest;
    const planned = planShards(parseRepeat(text), parseEach(each))[Number(shard) - 1];
    if (!planned) throw new Error(`repeat: shard ${shard} has no entry`);
    process.stdout.write(`${playwrightArgs(planned.entry, planned.each).join('\n')}\n`);
  } else {
    throw new Error('usage: node scripts/ci-repeat.mjs plan | args <repeat> <shard> <repeat_each>');
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try { main(process.argv.slice(2)); } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
