import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { maxLanes, portOf } from './lane.mjs';

// The services a generated stack configuration starts: each top-level section whose own `enabled` line is true.
function services(config) {
 const started = new Set();
 let section = '';
 for (const line of config.split('\n')) {
  section = line.match(/^\[([^\]]+)\]$/)?.[1] ?? section;
  if (!section.includes('.') && line === 'enabled = true') started.add(section);
 }
 return [...started].sort();
}

// The configuration scripts/local-db.sh writes for a lane, without starting anything.
function generated(t, lane, extra = {}) {
 const dir = mkdtempSync(join(tmpdir(), `gtmworks-lane-${lane}-`));
 t.after(() => rmSync(dir, { recursive: true, force: true }));
 const run = spawnSync('bash', ['scripts/local-db.sh', '--config-only', dir], { env: { ...process.env, GTMWORKS_LANE_GATEWAY: '', LANE: String(lane), ...extra }, encoding: 'utf8' });
 assert.equal(run.status, 0, run.stderr);
 return readFileSync(join(dir, 'supabase/config.toml'), 'utf8');
}

test('every lane starts the services lane 0 starts, and none starts Studio, the log services or the edge runtime (#259)', t => {
 const [first, ...others] = Array.from({ length: maxLanes }, (_, lane) => services(generated(t, lane)));
 assert.ok(first.includes('auth') && first.includes('storage'), `lane 0 starts ${first.join(', ')}`);
 for (const unused of ['studio', 'analytics', 'edge_runtime']) assert.ok(!first.includes(unused), `lane 0 starts ${unused}`);
 for (const [index, started] of others.entries()) assert.deepEqual(started, first, `lane ${index + 1}`);
});

test('a browser suite lane\'s Auth names the lane\'s own address as its tokens\' issuer; any other stack keeps the stack\'s own (#3814)', t => {
 for (const lane of [0, 4]) {
  assert.match(generated(t, lane, { GTMWORKS_LANE_GATEWAY: 'true' }), new RegExp(`^jwt_issuer = "http://127\\.0\\.0\\.1:${3000 + lane}/auth/v1"$`, 'm'), `lane ${lane}`);
  assert.doesNotMatch(generated(t, lane), /^jwt_issuer/m, `lane ${lane} without the gateway`);
 }
});

// A running stack keeps its Auth's settings through `supabase start` and `db reset` (#3814: the integration stage's lane 0,
// built first for the proxy suite, then again for the browser suite, kept the stack's issuer, and every sign-in on it
// came back to the sign-in page). scripts/local-db.sh stops a stack whose Auth names another issuer than this run's first;
// here against a stand-in `docker` whose Auth names `running`, and an `npx` that records each call and ends the run at start.
function rebuilt(t, { running, gateway }) {
 const bin = mkdtempSync(join(tmpdir(), 'gtmworks-issuer-'));
 t.after(() => rmSync(bin, { recursive: true, force: true }));
 const calls = join(bin, 'calls');
 writeFileSync(calls, '');
 const tool = (name, body) => { writeFileSync(join(bin, name), `#!/usr/bin/env bash\n${body}\n`); chmodSync(join(bin, name), 0o755); };
 tool('docker', `case $1 in inspect) ${running ? `echo GOTRUE_SITE_URL=x; echo GOTRUE_JWT_ISSUER=${running}` : 'exit 1'};; volume) exit 1;; esac`);
 tool('npx', `echo "$*" >> ${JSON.stringify(calls)}; [[ $* == *' start '* ]] && exit 7; exit 0`);
 const run = spawnSync('bash', ['scripts/local-db.sh'], { env: { ...process.env, LANE: '0', GTMWORKS_LANE_GATEWAY: gateway ? 'true' : '', PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8' });
 assert.equal(run.status, 7, run.stderr);
 return readFileSync(calls, 'utf8').trim().split('\n');
}

test('a running stack whose Auth names another issuer than this run\'s is stopped before it starts again, and one that names it is not (#3814)', t => {
 const stack = `http://127.0.0.1:${portOf('api', 0)}/auth/v1`;
 const stop = '--no-install supabase stop --project-id repo';
 const [first, second] = rebuilt(t, { running: stack, gateway: true });
 assert.equal(first, stop, 'the browser suite\'s build of a stack cloud:up left');
 assert.match(second, /^--no-install supabase start --workdir /);
 assert.match(rebuilt(t, { running: 'http://127.0.0.1:3000/auth/v1', gateway: false })[0], /stop --project-id repo$/, 'cloud:up\'s build of a stack the browser suite left');
 for (const [running, gateway] of [['http://127.0.0.1:3000/auth/v1', true], [stack, false], ['', true]]) {
  assert.match(rebuilt(t, { running, gateway })[0], /supabase start/, `${running || 'no stack running'}, gateway ${gateway}: started without a stop`);
 }
});
