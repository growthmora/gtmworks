import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { freePort } from './lane.mjs';

// scripts/web.sh stops at start when the Plan board Add-on or the worker does not come up (#2555), with one line naming the
// process and its address, instead of serving an app whose Add-on routes all answer 503. These run the real script with
// stubbed `npx` (the stack's status) and `node` (the Add-on, the worker and the app's server), at its one public seam: its
// exit status, its output and how long it took.

// The seconds web.sh may wait for the Add-on (GTMWORKS_START_WAIT_SECONDS).
const bound = 4;
// The holding PID is named only where `ss` or `lsof` is installed.
const canNameHolder = ['ss', 'lsof'].some(tool => spawnSync('bash', ['-c', `command -v ${tool}`]).status === 0);

// Runs scripts/web.sh in `lane` and `mode` with the Add-on at `address`. `addon` and `worker` are the bash each stub runs
// in place of the real program; the app's server stays up until `GTMWORKS_TEST_STOP` exists, so a start that works never
// exits on its own.
async function webSh(t, { lane = 0, mode = 'dev', address, addon, worker = 'exec sleep 30' }) {
 const dir = mkdtempSync(join(tmpdir(), `gtmworks-start-${lane}-`));
 t.after(() => rmSync(dir, { recursive: true, force: true }));
 const bin = join(dir, 'bin');
 mkdirSync(bin);
 const stub = (name, body) => { writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`); chmodSync(join(bin, name), 0o755); };
 stub('npx', 'printf \'%s\\n\' "$GTMWORKS_TEST_STATUS"');
 stub('node', `case \${1:-} in
 addons/plan-board/server.mjs) ${addon} ;;
 worker/index.mjs) ${worker} ;;
 scripts/web-server.mjs) echo 'the app started' ; sleep 0.5 ;;
 *) exec "$GTMWORKS_TEST_NODE" "$@" ;;
esac`);
 const started = Date.now();
 const child = spawn('bash', ['scripts/web.sh', mode], { env: {
  ...process.env, LANE: String(lane), PATH: `${bin}:${process.env.PATH}`, GTMWORKS_TEST_NODE: process.execPath,
  GTMWORKS_WEB_PREBUILT: 'true', GTMWORKS_START_WAIT_SECONDS: String(bound), PLAN_BOARD_ADDRESS: address,
  GTMWORKS_TEST_STATUS: ['API_URL="http://127.0.0.1:1"', 'ANON_KEY="anon"', 'SERVICE_ROLE_KEY="service"', 'DB_URL="postgresql://postgres:postgres@127.0.0.1:1/postgres"'].join('\n'),
 } });
 let output = '';
 child.stdout.on('data', chunk => { output += chunk; });
 child.stderr.on('data', chunk => { output += chunk; });
 t.after(() => child.kill());
 const status = await new Promise(resolve => child.on('close', resolve));
 return { status, output, seconds: (Date.now() - started) / 1000 };
}

// An Add-on that answers on its address, as the real one does once it listens: it tells its contract to the gate's key alone.
const listening = 'exec "$GTMWORKS_TEST_NODE" tests/fake-plan-board.mjs';

test('a held Add-on port stops the stack at start, naming the address and the holder', async t => {
 const holder = createServer();
 const port = await freePort();
 await new Promise(resolve => holder.listen(port, '127.0.0.1', resolve));
 t.after(() => holder.close());
 for (const [lane, mode] of [[0, 'dev'], [0, 'production'], [1, 'dev'], [1, 'production']]) {
  const address = `http://127.0.0.1:${port}`;
  const run = await webSh(t, { lane, mode, address, addon: listening });
  assert.notEqual(run.status, 0, `lane ${lane} ${mode}: ${run.output}`);
  assert.ok(run.seconds < bound, `lane ${lane} ${mode}: took ${run.seconds}s`);
  assert.match(run.output, new RegExp(`Plan board Add-on did not start on ${address.replaceAll('.', '\\.')}`), `lane ${lane} ${mode}`);
  if (canNameHolder) assert.match(run.output, new RegExp(`PID ${process.pid}\\b`), 'the holder is named when lsof or ss can');
  assert.doesNotMatch(run.output, /the app started/);
 }
});

test('a neighbour lane\'s listener on the same port is not named as the holder', async t => {
 // The lanes' Add-ons share a port on different loopback addresses (scripts/web.sh): lane 1's must not be named for lane 0's.
 const neighbour = createServer();
 const port = await freePort();
 await new Promise(resolve => neighbour.listen(port, '127.0.0.2', resolve));
 t.after(() => neighbour.close());
 const run = await webSh(t, { address: `http://127.0.0.1:${port}`, addon: 'exit 1' });
 assert.notEqual(run.status, 0, run.output);
 assert.ok(run.output.includes(`Plan board Add-on did not start on http://127.0.0.1:${port}`), run.output);
 assert.doesNotMatch(run.output, /PID/);
});

test('an Add-on that exits at start stops the stack within the bound, naming its address', async t => {
 const address = `http://127.0.0.1:${await freePort()}`;
 const run = await webSh(t, { address, addon: 'exit 1' });
 assert.notEqual(run.status, 0, run.output);
 assert.ok(run.seconds < bound, `took ${run.seconds}s`);
 assert.ok(run.output.includes(`Plan board Add-on did not start on ${address}`), run.output);
 assert.doesNotMatch(run.output, /the app started/);
});

test('an Add-on that never answers stops the stack once the bound has passed', async t => {
 const address = `http://127.0.0.1:${await freePort()}`;
 const run = await webSh(t, { address, addon: 'exec sleep 30' });
 assert.notEqual(run.status, 0, run.output);
 assert.ok(run.seconds >= bound - 0.5 && run.seconds < bound + 3, `took ${run.seconds}s`);
 assert.ok(run.output.includes(`Plan board Add-on did not start on ${address}`), run.output);
});

test('another program that takes the port while the Add-on is starting is not taken for the Add-on (#5577)', async t => {
 // Alive as the Add-on is, and answering on its address: one that says yes to every request, and one that never says a word.
 await Promise.all([['yes to everything', 'response.end("ok")'], ['nothing', '']].map(async ([says, answer]) => {
  const address = `http://127.0.0.1:${await freePort()}`;
  const stranger = `"$GTMWORKS_TEST_NODE" -e 'setTimeout(() => require("http").createServer((request, response) => { ${answer} }).listen(+process.env.PORT, process.env.HOST), 1000); setTimeout(() => process.exit(), 15000)' > /dev/null 2>&1 & exec sleep 30`;
  const run = await webSh(t, { address, addon: stranger });
  assert.notEqual(run.status, 0, `${says}: ${run.output}`);
  assert.ok(run.output.includes(`Plan board Add-on did not start on ${address}`), `${says}: ${run.output}`);
  assert.doesNotMatch(run.output, /the app started/, says);
 }));
});

test('a worker that exits at start stops the stack, naming the worker', async t => {
 const address = `http://127.0.0.1:${await freePort()}`;
 const run = await webSh(t, { address, addon: listening, worker: 'exit 1' });
 assert.notEqual(run.status, 0, run.output);
 assert.ok(run.seconds < bound, `took ${run.seconds}s`);
 assert.match(run.output, /the worker did not start/);
 assert.doesNotMatch(run.output, /the app started/);
});

test('with the port free and both up, the stack starts as before in each lane and mode', async t => {
 for (const [lane, mode] of [[0, 'dev'], [0, 'production'], [2, 'dev'], [2, 'production']]) {
  const run = await webSh(t, { lane, mode, address: `http://127.0.0.1:${await freePort()}`, addon: listening });
  assert.equal(run.status, 0, `lane ${lane} ${mode}: ${run.output}`);
  assert.match(run.output, /the app started/);
  assert.doesNotMatch(run.output, /did not start/);
 }
});
