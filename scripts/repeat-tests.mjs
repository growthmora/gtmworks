import { execFileSync } from 'node:child_process';
import { appendFileSync, copyFileSync, mkdirSync, readFileSync, rmSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { pathToFileURL } from 'node:url';
import { stripVTControlCharacters } from 'node:util';
import { nodeTests, run, stepLimit } from './ci-fast.mjs';

// The node and component test files a pull request adds or changes, run again and again with no retry (#4182), as the `specs`
// stage repeats its browser specs (#2342): a test that fails one run in ten passed its own pull request's one run, then threw
// others out of the merge queue, three in twenty minutes (#4362). A round alone on a quiet runner finds none of them, so each
// kind is repeated as CI meets it, measured on the tests that had broken the queue:
// - component tests share a browser with the rest of the suite, so a round is copies of each file side by side in one
//   (numbers-tiles.test.tsx: 0 of 50 runs alone, 3 of 30 as copies);
// - node tests ran at a low priority beside the other checks, so a round has a busy process on every core (four tries of the
//   whole stage on each as it was: pair-driver.test.mjs red in 4, pair-probes.test.mjs in 3, engine-transport.test.mjs in 1;
//   none in ten rounds alone).
// No round of a kind begins after `LIMIT`, so slow files are repeated less and the job says how often. The first red round ends
// it, its failing tests named as the `node` and `fast` jobs name theirs.
//
//   node scripts/repeat-tests.mjs list <base sha> [<part>]       writes `node=<n>` and `components=<n>`, how many files of each
//                                                                there are, to GITHUB_OUTPUT (stdout without it)
//   node scripts/repeat-tests.mjs run <base sha> <dir> [<part>]  repeats them, the red round's logs under <dir>/<kind>-<round>
//
// <part> is a node shard's share, as `2/3` (partOf); without it, every file.
export const ROUNDS = 10;
/** No round of a kind begins this long after its first one did. */
export const LIMIT = 2 * 60 * 1000;

/** One node shard's share of the changed files (#4492), `<shard>/<shards>`: the node files dealt out in turn, so neighbours in
 * name, often one long file split, go to different runners; the component files in the first, the one that gets a browser. */
export function partOf(files, part = '1/1') {
  const [shard, shards] = /^[1-9]\d*\/[1-9]\d*$/.test(part) ? part.split('/').map(Number) : [];
  if (!shard || shard > shards) throw new Error(`"${part}" is no part of the changed tests: <shard>/<shards>, as 2/3`);
  const node = files.filter(file => file.endsWith('.test.mjs')), components = files.filter(file => file.endsWith('.test.tsx'));
  return { node: node.filter((_, at) => at % shards === shard - 1), components: shard === 1 ? components : [] };
}

const quoted = files => files.map(file => `'${file.replaceAll("'", "'\\''")}'`).join(' ');

/** How many copies of each component test file a round runs side by side: ten of a few files, fewer of many. */
export const copiesOf = files => Math.max(2, Math.min(10, Math.floor(40 / files)));
/** A test that copies or pastes for real uses the browser's one clipboard, which its own copies would take from each other
 * (message-box-input.test.tsx, one red in a hundred with nothing wrong): such a file is one copy in a round. */
const usesClipboard = file => /userEvent\.(?:copy|cut|paste)\(/.test(readFileSync(file, 'utf8'));
/** Each file with its copies' names, each beside its file, where its own imports still resolve. */
export const copiesFor = (files, alone = usesClipboard) => files.map(file => ({ file, copies: Array.from({ length: alone(file) ? 1 : copiesOf(files.length) }, (_, n) => file.replace(/\.test\.tsx$/, `.again-${n + 1}.test.tsx`)) }));

/** The busy processes are the step's own, not this script's: Linux shares the processor between sessions first, and each step
 * leads one, so busy processes of another session would weigh no more on it than one process does. They go with the step. */
export const nodeStep = (files, cores = availableParallelism()) => ({ name: 'node', command: `for core in $(seq ${cores}); do node -e 'for (;;);' & done; trap 'kill $(jobs -p)' EXIT; nice -n 10 ${nodeTests('node', '', quoted(files))}` });
export const componentStep = copies => ({ name: 'components', command: `npm run test:components -- --reporter=default \${GITHUB_ACTIONS:+--reporter=github-actions} ${quoted(copies)}` });

/** Whether a round's output marks a test as failed, as Node's `spec` reporter (✖) and Vitest's (×) do when the test ends. */
const namesFailure = output => /^\s*[✖×] /m.test(stripVTControlCharacters(output));

/** Runs `step` until a round is red, `rounds` are done or `limit` has passed; a round still running after `roundLimit` is stopped and red. Resolves to `{ rounds, passed }`. */
export async function repeat(step, dir, { rounds = ROUNDS, limit = LIMIT, roundLimit = stepLimit, now = Date.now, env = process.env, write = text => process.stdout.write(text) } = {}) {
  const began = now();
  for (let done = 1; ; done++) {
    const ledger = `${dir}/${step.name}-${done}`;
    mkdirSync(ledger, { recursive: true });
    const output = [];
    const [{ result, pastLimit }] = await run([step], { env: { ...env, LEDGER: ledger }, limit: roundLimit, write: text => output.push(text) });
    if (result !== 'success') {
      if (pastLimit && !namesFailure(output.join(''))) write(`round ${done} of the changed ${step.name} tests was stopped by its limit, ${roundLimit / 1000} s, and no test had failed: one round takes too long, so the changed tests are made to do less (docs/testing.md, "Changed tests are repeated")\n${output.join('')}`);
      else write(`round ${done} of the changed ${step.name} tests is red, after ${done - 1} green: a test that fails now and then throws other pull requests out of the merge queue, so its cause is fixed here (docs/testing.md, "Changed tests are repeated")\n${output.join('')}`);
      return { rounds: done, passed: false };
    }
    rmSync(ledger, { recursive: true, force: true });
    if (done >= rounds || now() - began >= limit) {
      write(`${step.name}: ${done} rounds green in ${((now() - began) / 1000).toFixed(0)} s\n`);
      return { rounds: done, passed: true };
    }
  }
}

/** The files, from the list the `specs` stage's own script reads (scripts/pr-specs.sh). */
const changed = base => execFileSync('bash', ['scripts/pr-specs.sh', base, 'tests'], { encoding: 'utf8' }).split('\0').filter(Boolean);

async function main([mode, base, ...rest]) {
  const [dir, part] = mode === 'list' ? [undefined, rest[0]] : rest;
  if (!['list', 'run'].includes(mode) || !base || (mode === 'run' && !dir)) throw new Error('usage: node scripts/repeat-tests.mjs list <base sha> [<part>] | run <base sha> <folder> [<part>]');
  const { node, components } = partOf(changed(base), part);
  if (mode === 'list') {
    const lines = `node=${node.length}\ncomponents=${components.length}\n`;
    if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, lines); else process.stdout.write(lines);
    return;
  }
  if (!node.length && !components.length) { console.log('this pull request adds or changes no node or component test for this part'); return; }
  let passed = true;
  if (components.length) {
    const each = copiesFor(components), copies = each.flatMap(one => one.copies);
    console.log(`component tests, side by side: ${each.map(one => `${one.file} × ${one.copies.length}`).join(', ')}`);
    try {
      for (const { file, copies } of each) for (const copy of copies) copyFileSync(file, copy);
      ({ passed } = await repeat(componentStep(copies), dir));
    } finally { for (const copy of copies) rmSync(copy, { force: true }); }
  }
  if (node.length) {
    console.log(`node tests, beside a busy process on every core: ${node.join(' ')}`);
    passed = (await repeat(nodeStep(node), dir)).passed && passed;
  }
  process.exitCode = passed ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
