import { execFileSync, spawn } from 'node:child_process';
import { appendFileSync, createWriteStream, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { rules } from './ci-classify.mjs';

// Node's test runner on `files`, offline as `npm test` runs them (#266; the flags must come before the files), its failing tests
// also written to $LEDGER/<step>-failures.jsonl.
export const nodeTests = (step, share, files) => `node --import ./tests/offline.mjs --test ${share}--test-reporter=spec --test-reporter-destination=stdout --test-reporter=./scripts/node-test-failures.mjs --test-reporter-destination="$LEDGER/${step}-failures.jsonl" ${files}`;

// The fast layer (#258, spec #255 D1): the static checks, the node tests and the component tests, run at the same time
// as one command that CI, an agent and a person run alike; only `device-size` waits for the types, and `networkTests`
// below for the component tests.
// Each step keeps its own output and result, so a red step is shown whole and the others stay green. Each step's output
// is also written to $LEDGER/<step>.log as it runs.
// The steps share the runner's four cores: one that `yields` runs at a lower CPU priority, so the one-thread checks
// (lint, types) keep a core each and the Device app's build and the test runners, which spread over every core, fill what is left.
export const steps = [
  // The gate: a test file no runner discovers is named before any other step starts.
  { name: 'discovery', command: 'node scripts/check-test-discovery.mjs', gate: true },
  { name: 'docs', command: 'python3 scripts/check-design-adr.py' },
  { name: 'i18n', command: 'node scripts/check-i18n.mjs' },
  // A browser spec that still asserts words this change took out of the catalogues is named (#4675).
  { name: 'stale-words', command: 'node scripts/stale-words.mjs' },
  // A line of ci.sh or ci.yml marked TEMPORARY is a proof hack that must not reach main (#2566).
  { name: 'temporary', command: 'node scripts/check-temporary.mjs' },
  // Every Engine probe parses (#2209): a duplicate `const` in one is a red step here, not a probe that cannot run. pipefail
  // keeps a `find` that cannot read a folder red, not a pass over the files it did list.
  { name: 'probes', command: "set -o pipefail; find docs/engine-probes -name '*.mjs' -print0 | xargs -0 -r -n 1 node --check" },
  { name: 'openapi', command: 'npm_config_cache="${NPX_CACHE:-$HOME/.npm}" npx --prefer-offline --yes @redocly/cli@2.76.0 lint docs/api/openapi.yaml --extends=spec' },
  { name: 'lint', command: 'npm run lint' },
  { name: 'typecheck', command: 'npm run typecheck' },
  // Unused files, exports and dependencies (knip.json), as T3 Code checks them (#81).
  { name: 'knip', command: 'npx --no-install knip --no-progress' },
  // The Device app builds from the components as they stand, and its first load keeps to its budget (#5783). Started with the
  // others, it held every core while the component tests' browser started, which on a slow runner then never connected in
  // Vitest's 60 s (#5791): by the end of the types that browser is long up.
  { name: 'device-size', command: 'node scripts/device-size.mjs', yields: true, after: 'typecheck' },
  // `npm test`'s files. `Full suite after merge` reads their failures to name them (#3633). CI gives them runners of their
  // own (the `node` job, #4182): NODE_SHARD=<n>/<of> runs that share of the files.
  { name: 'node', command: nodeTests('node', '${NODE_SHARD:+--test-shard="$NODE_SHARD"} ', "'tests/**/*.test.mjs'"), yields: true },
  // Screens as components in headless Chromium (#81), in one run: the tests take seconds, so shards would only repeat
  // the install and the browser (spec #255 D2). Naming the reporters replaces Vitest's own choice, so the GitHub one that
  // marks failures on the pull request is named too when it runs there. CI's workflow brings the browser; elsewhere the
  // step installs it, after the discovery gate. Vitest's JSON report, with each test's line, goes to
  // $LEDGER/components.json, which `Full suite after merge` reads to name a failing test (#3633). That report is written
  // only when the run ends; $LEDGER/components-unfinished.json (scripts/vitest-unfinished.mjs) names what a step stopped
  // at its limit still ran (#3690). DEBUG turns on Vitest's timeline of the browser's start, which the config writes to
  // $LEDGER/components-start.log and keeps off the output (scripts/vitest-start.mjs, #5898); `evidence` shows that file
  // in the log of a run whose browser never connected.
  { name: 'components', command: '{ [ "${CI:-}" = true ] || npx playwright install chromium; } && DEBUG=vitest:browser*,vite:deps COMPONENTS_START_LOG="$LEDGER/components-start.log" npm run test:components -- --reporter=default ${GITHUB_ACTIONS:+--reporter=github-actions} --reporter=json --outputFile.json="$LEDGER/components.json" --reporter=./scripts/vitest-unfinished.mjs --includeTaskLocation', yields: true,
    evidence: { when: /Failed to connect to the browser session/, file: 'components-start.log' } },
];

// The node tests that make and remove a Docker network. Chromium drops the requests it has pending when a network interface
// comes or goes, so one of these beside the component tests failed whole files of them ("Failed to fetch dynamically
// imported module", net::ERR_NETWORK_CHANGED, #5075), the more the busier the machine, as more requests are then pending.
export const networkTests = ['gateway-headers', 'gateway-outside-assistant', 'lane-gateway', 'pair-gateway'];
/** The steps of a run of both the node and the component tests: `networkTests` leave the node step for one of their own,
 * after the component tests. Any other run, CI's among them (its node tests have runners of their own), is as it was. */
export const splitNetworkTests = (list, skip = []) => {
  if (!['node', 'components'].every(name => !skip.includes(name) && list.some(step => step.name === name))) return list;
  const others = `'tests/**/!(${networkTests.join('|')}).test.mjs'`;
  return [...list.map(step => (step.name === 'node' ? { ...step, command: step.command.replace("'tests/**/*.test.mjs'", others) } : step)),
    { name: 'node-networks', command: nodeTests('node-networks', '', networkTests.map(name => `'tests/${name}.test.mjs'`).join(' ')), yields: true, after: 'components' }];
};

// The rules the repository holds its own files to: a test's row, a file's area, a list that only shrinks, an ADR's number,
// a file's length. Each reads the checkout and nothing else. They were behind most first runs a good pull request failed
// (#4182), so `./ci.sh tree` runs them alone, with the checks that read the checkout in seconds, before a push. CI runs
// them all in `fast` and `node`: one missing here is found there.
export const treeTests = ['adr-numbers', 'app-origin', 'area-specs', 'blocking-calls', 'component-imports', 'conversation-shape', 'design-values',
  'docs-entry', 'fixed-waits', 'hydrated-hook', 'license', 'member-roles', 'migration-statements', 'ordered-reads', 'plan-board-shape', 'provider-hosts',
  'public-tree', 'react-compiler', 'react-hooks-lint', 'register', 'repository', 'route-permissions', 'screen-strings', 'secret-probe-pins', 'server-drawn',
  'spec-awaits', 'spec-setup', 'stack-ports', 'staged-migrations', 'test-hooks', 'test-ports', 'testing-doc', 'testing-flaky', 'uuid'];
/** `./ci.sh tree`'s steps: the fast layer's quick checks of the checkout, then the tests above. */
export const treeSteps = [...steps.filter(({ name }) => ['discovery', 'docs', 'i18n', 'stale-words', 'temporary', 'knip'].includes(name)),
  { name: 'tree', command: nodeTests('tree', '', treeTests.map(name => `tests/${name}.test.mjs`).join(' ')) }];

// A step still running this long after the run began is stopped and red, and its log lists what still ran under it
// (#1635). One deadline for the whole run, so a slow gate leaves the steps after it less time, never more than the job
// has. The slowest step, components, ends in about two minutes on CI's runner; a node step of a push to main once hung for six
// hours, and its log named nothing, since a step's output is printed when it ends. The fast job's own limit leaves room
// for its setup after this one, so the listing is seen (tests/ci-fast.test.mjs).
export const stepLimit = 20 * 60 * 1000;

// What still runs in a step's session (each step leads one of its own), with how long each process has run. Linux's ps.
const listSession = pid => {
  try { return execFileSync('ps', ['-o', 'pid,ppid,etime,args', '--forest', '--sid', String(pid)], { encoding: 'utf8', timeout: 10000 }); } catch (error) { return `(ps could not list them: ${error.message})\n`; }
};
// Every process of the session, also one that moved to a process group of its own, as a browser does.
const killSession = pid => {
  try { process.kill(-pid, 'SIGKILL'); } catch {}
  try { execFileSync('pkill', ['-KILL', '-s', String(pid)], { stdio: 'ignore', timeout: 10000 }); } catch {}
};

const fatal = rules.filter(rule => rule.scope === 'fatal');
const infrastructure = output => output.split('\n').some(line => fatal.some(rule => rule.pattern.test(line)));
// The tests a red step's record names (scripts/node-test-failures.mjs), each on a line of its own after the step's output,
// and on GitHub as an error on its file, so the test and its reason are read without the log. GitHub shows ten of a step.
const namedFailures = (folder, name, github) => {
  let lines;
  try { lines = readFileSync(`${folder}/${name}-failures.jsonl`, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return ''; }
  const data = text => text.replaceAll('%', '%25').replaceAll('\r', '%0D').replaceAll('\n', '%0A');
  const property = text => data(text).replaceAll(':', '%3A').replaceAll(',', '%2C');
  return lines.map(({ file, line, name: test, failure, detail }, index) => (github && index < 10
    ? `::error file=${property(file)},line=${line},title=${property(test)}::${data(detail ?? failure)}\n`
    : `failed: ${file}:${line} ${test}: ${detail ?? failure}\n`)).join('');
};
// The file a red step kept of what its output only names, when the output names it (`evidence`). It is shown before that
// output, so the job's last lines are still the failure.
const evidenceText = (folder, evidence, output, github) => {
  if (!folder || !evidence?.when.test(output)) return '';
  let text;
  try { text = readFileSync(`${folder}/${evidence.file}`, 'utf8'); } catch (error) { text = `(not kept: ${error.message})\n`; }
  return github ? `::group::${evidence.file}\n${text}::endgroup::\n` : `${evidence.file}:\n${text}`;
};
const seconds = started => ((Date.now() - started) / 1000).toFixed(1);

/**
 * Runs the `gate` steps, then, when they passed, every other step at once, but one with `after` once the step it names has ended; when one failed the others are skipped. Prints each step's output when it ends. A step still running `limit` ms after the run began is stopped and red. Resolves to [{ name, result }] in step order, a stopped one's with `pastLimit: true`.
 */
export async function run(list, { skip = [], env = process.env, write = text => process.stdout.write(text), limit = stepLimit } = {}) {
  const github = env.GITHUB_ACTIONS === 'true';
  const deadline = Date.now() + limit;
  const running = new Set();
  const failed = [];
  const show = ({ name, evidence }, result, output, started, code) => {
    const header = `fast ${name}: ${result} (${seconds(started)} s)`;
    const text = output.endsWith('\n') || !output ? output : `${output}\n`;
    if (result === 'success') write(github ? `::group::${header}\n${text}::endgroup::\n` : `${header}\n${text}`);
    // A red step's output waits for the end, so the job's last lines are the failure (scripts/ci-classify.mjs reads them).
    else failed.push((infrastructure(output) ? '0' : '1') + (github ? `::error title=fast ${name}::${name} failed (exit ${code}); its output is in the log below\n` : '') + `${header}\n${evidenceText(env.LEDGER, evidence, output, github)}${text}${env.LEDGER ? namedFailures(env.LEDGER, name, github) : ''}`);
  };
  let stopped = false;
  const stop = () => { stopped = true; for (const child of running) try { process.kill(-child.pid, 'SIGTERM'); } catch {} };
  process.once('SIGINT', stop).once('SIGTERM', stop);
  const start = step => {
    const { name, command, yields } = step;
    if (skip.includes(name)) return { name, result: 'skipped' };
    write(`fast ${name}: started\n`);
    const started = Date.now();
    const chunks = [];
    // Written as it arrives: a step that hangs until the job's time limit still leaves its log for the ledger upload.
    let log = env.LEDGER ? createWriteStream(`${env.LEDGER}/${name}.log`) : null;
    log?.on('error', () => { log = null; });
    // A group of its own, so a stop reaches what npm and npx start under it.
    const child = spawn(yields ? 'nice' : 'bash', [...(yields ? ['-n', '10', 'bash'] : []), '-c', command], { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'], detached: true });
    running.add(child);
    // A step that cannot be started (no shell, no processes left) is red with the reason, like one that failed.
    child.on('error', error => chunks.push(Buffer.from(`${error.message}\n`)));
    const keep = chunk => { chunks.push(chunk); log?.write(chunk); };
    child.stdout.on('data', keep);
    child.stderr.on('data', keep);
    return new Promise(resolve => {
      // Set once the step outlived its limit: the note that opens its output, and the reason it is red.
      let pastLimit = '';
      let ended = false;
      let grace;
      const end = (code, signal) => {
        if (ended) return;
        ended = true;
        clearTimeout(timer);
        clearTimeout(grace);
        running.delete(child);
        const result = pastLimit ? 'failure' : code === 0 ? 'success' : signal ? 'cancelled' : 'failure';
        const output = pastLimit + Buffer.concat(chunks).toString();
        const settle = () => { show(step, result, output, started, pastLimit ? 'its limit' : code ?? signal); resolve({ name, result, ...(pastLimit && { pastLimit: true }) }); };
        // A step is settled once its log file is closed, so nothing writes into the ledger folder after the run returns.
        if (log) { log.once('close', settle); log.end(); } else settle();
      };
      child.on('close', end);
      // Past its limit the step's whole session is killed. A process that left the session can still hold the step's
      // output open, so the step ends a moment later whether or not its output has closed.
      const timer = setTimeout(() => {
        pastLimit = `fast ${name}: still running ${Math.round(limit / 1000)} s after the run began, its limit: stopped. What ran under it:\n${listSession(child.pid)}Its output until then:\n`;
        log?.write(pastLimit);
        killSession(child.pid);
        grace = setTimeout(() => { child.stdout.destroy(); child.stderr.destroy(); end(null, 'SIGKILL'); }, 2000);
      }, Math.max(0, deadline - Date.now()));
    });
  };
  const gates = new Map(list.filter(step => step.gate).map(step => [step.name, start(step)]));
  const open = Promise.all(gates.values()).then(done => done.every(({ result }) => result === 'success' || result === 'skipped'));
  const outcomes = new Map();
  const begin = async step => {
    // This wait also lets every step be listed below before one looks for the step it comes after.
    if (!await open) return { name: step.name, result: 'skipped' };
    await outcomes.get(step.after);
    return stopped ? { name: step.name, result: 'cancelled' } : start(step);
  };
  for (const step of list) outcomes.set(step.name, gates.get(step.name) ?? begin(step));
  const results = await Promise.all(list.map(step => outcomes.get(step.name)));
  process.off('SIGINT', stop).off('SIGTERM', stop);
  write(results.map(({ name, result }) => `fast ${name}: ${result}\n`).join(''));
  // Infrastructure-looking failures first, so a real one, if any, is what the job ends on.
  for (const text of failed.sort((a, b) => a[0].localeCompare(b[0]))) write(text.slice(1));
  return results;
}

/** The steps `--only` names, in table order, with the gate before them. */
export const choose = (list, only) => (only ? list.filter(step => step.gate || only.includes(step.name)) : list);

/** The fast job's `steps` output, which `check` lists (scripts/ci-verdict.mjs). */
export const outputLine = results => `steps=${results.map(({ name, result }) => `${name}=${result}`).join(' ')}`;

async function main(argv) {
  const { values, positionals: [ledger] } = parseArgs({ args: argv, allowPositionals: true, options: { skip: { type: 'string', multiple: true, default: [] }, only: { type: 'string', multiple: true }, tree: { type: 'boolean', default: false } } });
  if (!ledger) throw new Error('usage: node scripts/ci-fast.mjs <ledger folder> [--skip <step>]... [--only <step>]... [--tree]');
  const unknown = [...values.skip, ...(values.only ?? [])].filter(name => !steps.some(step => step.name === name));
  if (unknown.length) throw new Error(`no such step: ${unknown.join(', ')}`);
  mkdirSync(ledger, { recursive: true });
  const list = values.tree ? treeSteps : splitNetworkTests(choose(steps, values.only), values.skip);
  const results = await run(list, { skip: values.skip, env: { ...process.env, LEDGER: ledger } });
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${outputLine(results)}\n`);
  // Each step's result beside its log, so `Full suite after merge` knows which red steps its named tests account for (#3633).
  writeFileSync(`${ledger}/steps.json`, `${JSON.stringify(results)}\n`);
  process.exitCode = results.every(({ result }) => result !== 'failure' && result !== 'cancelled') ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv.slice(2));
