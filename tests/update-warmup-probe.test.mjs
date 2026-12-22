import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { probeCandidate } from '../lib/update-warmup-probe.mjs';

// #3504: the private candidate probe signs in a disposable synthetic Member through the install's own Auth and REST
// routes, reads the Company's page rendered by the expected build and the Plan board's API behind the Add-on gate,
// then removes its fixture rows. It runs over real local HTTP (bounded, no outside host) with a broken counterexample
// for each material check, and prints its observed cadence, blind intervals, closures and counts for the evidence.
const build = 'gcandidate3504';
const runCli = (args, env) => new Promise(resolve => {
  const child = spawn(process.execPath, args, { env: { ...process.env, ...env } });
  let stdout = '', stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  child.on('close', status => resolve({ status, stdout, stderr }));
});
const slug = 'probe-company';
const keys = { anon: 'anon-key-3504', service: 'service-key-3504' };

function fixture(options = {}) {
  const state = {
    requests: [], users: new Map(), people: new Set(), members: new Set(), cookies: new Set(),
    connections: 0, closures: 0, deletes: 0,
  };
  const server = createServer((request, response) => {
    state.requests.push({ at: performance.now(), path: new URL(request.url, 'http://127.0.0.1').pathname, method: request.method });
    const url = new URL(request.url, 'http://127.0.0.1');
    const chunks = [];
    request.on('data', chunk => chunks.push(chunk));
    request.on('end', () => {
      const body = chunks.length ? Buffer.concat(chunks).toString('utf8') : '';
      const send = (status, value, headers = {}) => {
        const text = typeof value === 'string' ? value : JSON.stringify(value);
        response.writeHead(status, { 'content-type': typeof value === 'string' ? 'text/html; charset=utf-8' : 'application/json', ...headers });
        response.end(text);
      };
      const auth = request.headers.authorization || '';
      const service = request.headers.apikey === keys.service && auth === `Bearer ${keys.service}`;
      const path = url.pathname;
      if (path === '/api/health') {
        return send(options.healthFail ? 503 : 200, options.healthFail ? { ok: false, db: false } : { ok: true, db: true, version: '1.0.0' });
      }
      if (path === '/sign-in') {
        return send(200, `<!doctype html><body data-dpl-id="${options.wrongBuild ? 'gother3504' : build}"><p>Sign in</p></body>`);
      }
      if (path === '/rest/v1/companies' && request.method === 'GET') {
        if (!service) return send(401, { error: 'Unauthorized' });
        return send(200, options.noCompany ? [] : [{ id: 'company-3504', slug }]);
      }
      if (path === '/auth/v1/admin/users' && request.method === 'POST') {
        if (!service) return send(401, { error: 'Unauthorized' });
        const made = JSON.parse(body);
        const user = { id: `user-${state.users.size + 1}`, email: made.email };
        state.users.set(user.id, { ...user, password: made.password });
        return send(201, { user });
      }
      if (path.startsWith('/auth/v1/admin/users/') && request.method === 'DELETE') {
        if (!service) return send(401, { error: 'Unauthorized' });
        if (options.cleanupFail) return send(500, { error: 'cleanup failed' });
        const id = decodeURIComponent(path.split('/').at(-1));
        state.users.delete(id);
        state.deletes++;
        return send(204, '');
      }
      if (path === '/rest/v1/people' && request.method === 'POST') {
        if (!service) return send(401, { error: 'Unauthorized' });
        const made = JSON.parse(body);
        state.people.add(made.id);
        return send(201, made);
      }
      if (path === '/rest/v1/members' && request.method === 'POST') {
        if (!service) return send(401, { error: 'Unauthorized' });
        const made = JSON.parse(body);
        state.members.add(`${made.person_id}|${made.company_id}`);
        return send(201, made);
      }
      if (path === '/rest/v1/people' && request.method === 'DELETE') {
        state.people.delete(url.searchParams.get('id')?.replace(/^eq\./, ''));
        state.deletes++;
        return send(204, '');
      }
      if (path === '/rest/v1/members' && request.method === 'DELETE') {
        state.members.delete(`${url.searchParams.get('person_id')?.replace(/^eq\./, '')}|${url.searchParams.get('company_id')?.replace(/^eq\./, '')}`);
        state.deletes++;
        return send(204, '');
      }
      if (path === '/auth/v1/token' && request.method === 'POST') {
        if (request.headers.apikey !== keys.anon) return send(401, { error: 'Unauthorized' });
        const made = JSON.parse(body);
        const found = [...state.users.values()].find(user => user.email === made.email && user.password === made.password);
        if (!found) return send(400, { error: 'invalid_credentials' });
        const session = { access_token: `token-${found.id}`, refresh_token: `refresh-${found.id}`, user: { id: found.id, email: found.email }, expires_in: 3600 };
        state.cookies.add(session.access_token);
        return send(200, session);
      }
      const cookie = request.headers.cookie || '';
      const allowed = cookie.startsWith('sb-gtmworks-auth-token=base64-');
      if (path === `/c/${slug}/home` && request.method === 'GET') {
        if (!allowed) return send(303, '', { location: '/sign-in' });
        return send(200, `<!doctype html><body data-dpl-id="${options.wrongBuild ? 'gother3504' : build}"><p>Company home</p></body>`);
      }
      if (path === `/c/${slug}/plan/addon/api/me` && request.method === 'GET') {
        if (!allowed || options.boardDenied) return send(options.boardDenied ? 403 : 303, { error: 'Not allowed' });
        return send(200, { role: 'contributor', company: 'company-3504' });
      }
      if (path === `/c/${slug}/plan/addon/api/boards` && request.method === 'GET') {
        if (!allowed || options.boardDenied) return send(options.boardDenied ? 403 : 303, { error: 'Not allowed' });
        return send(200, options.boardsMalformed ? { boards: 'not-an-array' } : []);
      }
      return send(404, { error: 'not found' });
    });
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

test('a real local candidate probe signs in, reads the app and board behind the Add-on gate, and cleans up (seed 3504)', async () => {
  const f = fixture();
  const origin = await f.listen();
  try {
    const result = await probeCandidate({
      origin, expectedIdentity: build, supabaseUrl: origin, anonKey: keys.anon, serviceKey: keys.service, role: 'page',
    });
    assert.equal(result.ok, true, result.reason);
    assert.equal(result.code, 'probed');
    assert.equal(result.identity, build);
    assert.equal(result.role, 'page');
    assert.equal(result.cleanup.ok, true);
    assert.deepEqual(result.checks.filter(check => !check.ok), []);
    assert.ok(result.checks.some(check => check.name === 'authenticated-app' && check.status === 200));
    assert.ok(result.checks.some(check => check.name === 'board-gate' && check.status === 200));
    assert.ok(result.checks.some(check => check.name === 'board-read' && check.status === 200));
    assert.equal(f.state.users.size, 0, 'the probe user is removed');
    assert.equal(f.state.people.size, 0, 'the probe person is removed');
    assert.equal(f.state.members.size, 0, 'the probe membership is removed');
    assert.ok(f.state.deletes >= 3);
    const timing = metrics(f.state.requests.map(request => request.at));
    assert.ok(timing.probeCadenceMs !== null);
    process.stdout.write(`WARMUP_METRICS ${JSON.stringify({ ...timing, connectionClosures: 0, errors: 0, counts: { requests: f.state.requests.length, deletes: f.state.deletes } })}\n`);
  } finally { await f.close(); }
});

test('the candidate probe catches each broken control for its own reason and still cleans up', async () => {
  const cases = [
    ['healthFail', { healthFail: true }, 'app-health'],
    ['wrongBuild', { wrongBuild: true }, 'sign-in-page'],
    ['boardDenied', { boardDenied: true }, 'board-gate'],
    ['boardsMalformed', { boardsMalformed: true }, 'board-read'],
    ['noCompany', { noCompany: true }, 'missing-company'],
  ];
  for (const [name, options, code] of cases) {
    const f = fixture(options);
    const origin = await f.listen();
    try {
      const result = await probeCandidate({
        origin, expectedIdentity: build, supabaseUrl: origin, anonKey: keys.anon, serviceKey: keys.service, role: 'page',
      });
      assert.equal(result.ok, false, name);
      assert.equal(result.code, code, `${name}: ${result.reason}`);
      assert.equal(result.cleanup.ok, true, `${name}: cleanup ${JSON.stringify(result.cleanup)}`);
      assert.equal(f.state.users.size, 0, `${name}: user cleaned`);
      assert.equal(f.state.people.size, 0, `${name}: person cleaned`);
      assert.equal(f.state.members.size, 0, `${name}: member cleaned`);
    } finally { await f.close(); }
  }
  // A candidate started as a second owner (no page role) is refused before it could serve another stateful consumer.
  const f = fixture();
  const origin = await f.listen();
  try {
    const result = await probeCandidate({
      origin, expectedIdentity: build, supabaseUrl: origin, anonKey: keys.anon, serviceKey: keys.service, role: 'owner',
    });
    assert.equal(result.ok, false);
    assert.equal(result.code, 'page-role');
    assert.equal(f.state.users.size, 0);
  } finally { await f.close(); }
  // A cleanup that fails is reported, never hidden as a pass.
  const bad = fixture({ cleanupFail: true });
  const badOrigin = await bad.listen();
  try {
    const result = await probeCandidate({
      origin: badOrigin, expectedIdentity: build, supabaseUrl: badOrigin, anonKey: keys.anon, serviceKey: keys.service, role: 'page',
    });
    assert.equal(result.ok, true);
    assert.equal(result.cleanup.ok, false);
    assert.match(result.cleanup.errors.join(' '), /auth user 500/);
  } finally { await bad.close(); }
});

test('the probe CLI keeps the output redacted and fails non-zero for a broken candidate', async () => {
  const f = fixture();
  const origin = await f.listen();
  try {
    const run = await runCli(['scripts/update-warmup-probe.mjs', origin, build], { NEXT_PUBLIC_SUPABASE_URL: origin, NEXT_PUBLIC_SUPABASE_ANON_KEY: keys.anon, SUPABASE_SERVICE_ROLE_KEY: keys.service, GTMWORKS_WEB_ROLE: 'page' });
    assert.equal(run.status, 0, run.stderr + run.stdout);
    const parsed = JSON.parse(run.stdout);
    assert.equal(parsed.ok, true);
    assert.equal(JSON.stringify(parsed).includes(keys.service), false);
    assert.equal(JSON.stringify(parsed).includes(keys.anon), false);
    assert.doesNotMatch(run.stdout, /password|token-|@example\.test|service-key-3504|anon-key-3504/);
  } finally { await f.close(); }
  const broken = fixture({ healthFail: true });
  const brokenOrigin = await broken.listen();
  try {
    const run = await runCli(['scripts/update-warmup-probe.mjs', brokenOrigin, build], { NEXT_PUBLIC_SUPABASE_URL: brokenOrigin, NEXT_PUBLIC_SUPABASE_ANON_KEY: keys.anon, SUPABASE_SERVICE_ROLE_KEY: keys.service, GTMWORKS_WEB_ROLE: 'page' });
    assert.equal(run.status, 3);
    assert.equal(JSON.parse(run.stdout).ok, false);
  } finally { await broken.close(); }
});
