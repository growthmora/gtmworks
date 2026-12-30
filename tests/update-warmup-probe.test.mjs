import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { probeCandidate } from '../lib/update-warmup-probe.mjs';

// #3504: the private candidate probe reads the Company's page rendered by the expected build and the Plan board's API behind
// the Add-on gate, signed in with the session it is given (#4544): its stand-in refuses every write, as the database refuses to
// delete a Member, so a probe that makes a person fails here. It runs over real local HTTP (bounded, no outside host) with a broken counterexample
// for each material check, and prints its observed cadence, blind intervals, closures and counts for the evidence.
const build = 'gcandidate3504';
const runCli = (args, env, cookie = '') => new Promise(resolve => {
  const child = spawn(process.execPath, args, { env: { ...process.env, ...env } });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.stdin.end(cookie);
  child.on('close', status => resolve({ status, stdout, stderr }));
});
const slug = 'probe-company';
const cookie = 'sb-gtmworks-auth-token=base64-the-session-it-was-given';
const given = { expectedIdentity: build, cookie, slug, board: true, role: 'page' };

function fixture(options = {}) {
  const state = {
    requests: [], refused: [], connections: 0, closures: 0,
  };
  const server = createServer((request, response) => {
    state.requests.push({ at: performance.now(), path: new URL(request.url, 'http://127.0.0.1').pathname, method: request.method });
    const url = new URL(request.url, 'http://127.0.0.1');
      const send = (status, value, headers = {}) => {
        const text = typeof value === 'string' ? value : JSON.stringify(value);
        response.writeHead(status, { 'content-type': typeof value === 'string' ? 'text/html; charset=utf-8' : 'application/json', ...headers });
        response.end(text);
      };
      const path = url.pathname;
      if (request.method !== 'GET') { state.refused.push(`${request.method} ${path}`); return send(403, { error: 'Nothing is written for a check' }); }
      if (path === '/api/health') {
        return send(options.healthFail ? 503 : 200, options.healthFail ? { ok: false, db: false } : { ok: true, db: true, version: '1.0.0' });
      }
      if (path === '/sign-in') {
        return send(200, `<!doctype html><body data-dpl-id="${options.wrongBuild ? 'gother3504' : build}"><p>Sign in</p></body>`);
      }
      const allowed = request.headers.cookie === cookie;
      if (path === `/c/${slug}/home`) {
        if (!allowed) return send(303, '', { location: '/sign-in' });
        return send(200, `<!doctype html><body data-dpl-id="${options.wrongBuild ? 'gother3504' : build}"><p>Company home</p></body>`);
      }
      if (path === `/c/${slug}/plan/addon/api/me`) {
        if (!allowed || options.boardDenied) return send(options.boardDenied ? 403 : 303, { error: 'Not allowed' });
        return send(200, { role: 'contributor', company: 'company-3504' });
      }
      if (path === `/c/${slug}/plan/addon/api/boards`) {
        if (!allowed || options.boardDenied) return send(options.boardDenied ? 403 : 303, { error: 'Not allowed' });
        return send(200, options.boardsMalformed ? { boards: 'not-an-array' } : []);
      }
      return send(404, { error: 'not found' });
  });
  server.on('connection', socket => {
    state.connections++;
    socket.on('close', () => { state.closures++; });
  });
  const listen = () => new Promise(resolve => server.listen(0, '127.0.0.1', () => resolve(`http://127.0.0.1:${server.address().port}`)));
  const close = () => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); });
  return { server, state, listen, close };
}

function metrics(timings) {
  const gaps = timings.slice(1).map((at, index) => at - timings[index]).sort((a, b) => a - b);
  const median = gaps.length ? gaps[Math.floor(gaps.length / 2)] : null;
  const longest = gaps.length ? Math.max(...gaps) : 0;
  return { probeCadenceMs: median === null ? null : Math.round(median * 10) / 10, longestBlindIntervalMs: Math.round(longest * 10) / 10 };
}

test('a real local candidate probe reads the app and board behind the Add-on gate with the session it is given, and writes nothing (seed 3504)', async () => {
  const f = fixture();
  const origin = await f.listen();
  try {
    const result = await probeCandidate({ origin, ...given });
    assert.equal(result.ok, true, result.reason);
    assert.equal(result.code, 'probed');
    assert.equal(result.identity, build);
    assert.equal(result.role, 'page');
    assert.deepEqual(result.checks.map(check => [check.name, check.ok, check.status]), [
      ['app-health', true, 200], ['sign-in-page', true, 200], ['page-role', true, null], ['authenticated-app', true, 200], ['board-gate', true, 200], ['board-read', true, 200]]);
    assert.deepEqual(f.state.refused, [], 'no person, Member or sign-in is made');
    const timing = metrics(f.state.requests.map(request => request.at));
    assert.ok(timing.probeCadenceMs !== null);
    process.stdout.write(`WARMUP_METRICS ${JSON.stringify({ ...timing, connectionClosures: 0, errors: 0, counts: { requests: f.state.requests.length } })}\n`);
  } finally { await f.close(); }
});

test('the candidate probe catches each broken control for its own reason, and asks a board only of a Company that has it on', async () => {
  const cases = [
    ['healthFail', { healthFail: true }, {}, 'app-health'],
    ['wrongBuild', { wrongBuild: true }, {}, 'sign-in-page'],
    ['boardDenied', { boardDenied: true }, {}, 'board-gate'],
    ['boardsMalformed', { boardsMalformed: true }, {}, 'board-read'],
    ['noCompany', {}, { slug: '' }, 'missing-company'],
    ['noSession', {}, { cookie: '' }, 'missing-company'],
    ['refusedSession', {}, { cookie: 'sb-gtmworks-auth-token=base64-another' }, 'authenticated-app'],
    // A candidate started as a second owner (no page role) is refused before it could serve another stateful consumer.
    ['secondOwner', {}, { role: 'owner' }, 'page-role'],
    ['noBoard', { boardDenied: true }, { board: false }, 'probed'],
  ];
  for (const [name, options, asked, code] of cases) {
    const f = fixture(options);
    const origin = await f.listen();
    try {
      const result = await probeCandidate({ origin, ...given, ...asked });
      assert.equal(result.code, code, `${name}: ${result.reason}`);
      assert.equal(result.ok, code === 'probed', name);
      assert.deepEqual(f.state.refused, [], `${name}: nothing is written`);
    } finally { await f.close(); }
  }
});

test('the probe CLI takes the cookie on its input, never prints it, and fails non-zero for a broken candidate', async () => {
  for (const [options, status] of [[{}, 0], [{ healthFail: true }, 3]]) {
    const f = fixture(options);
    const origin = await f.listen();
    try {
      const run = await runCli(['scripts/update-warmup-probe.mjs', origin, build, slug, 'true'], { GTMWORKS_WEB_ROLE: 'page' }, cookie);
      assert.equal(run.status, status, run.stderr + run.stdout);
      assert.equal(JSON.parse(run.stdout).ok, status === 0);
      assert.doesNotMatch(run.stdout + run.stderr, /the-session-it-was-given/);
    } finally { await f.close(); }
  }
});
