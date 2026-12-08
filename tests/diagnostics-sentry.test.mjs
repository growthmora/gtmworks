import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { beforeSend, clearWorkerError, reportRequestError, reportWorkerError, startErrorReporting } from '../lib/error-reporting.mjs';
import { clientErrorResponse, senderLimiter, withActionLog } from '../lib/diagnostics.mjs';

// A stand-in for the SDK and its transport: one object records the options it was started with and every event sent.
async function started(env) {
  const events = []; const options = [];
  const sentry = { init(value) { options.push(value); }, captureEvent(event) { events.push(event); } };
  return { started: await startErrorReporting({ env, load: async () => sentry }), events, options };
}

test('without SENTRY_DSN the reporter is never loaded, and a failed action writes its log line as before', async () => {
  let loaded = 0;
  assert.equal(await startErrorReporting({ env: {}, load: async () => { loaded++; return {}; } }), false);
  assert.equal(loaded, 0, 'the Sentry SDK is not imported');
  const lines = [];
  const action = withActionLog('saveThing', async () => { throw new Error('nope'); }, { write: line => lines.push(line), env: {} });
  await assert.rejects(action, /nope/);
  assert.equal(lines.length, 1);
  assert.deepEqual([JSON.parse(lines[0]).event, JSON.parse(lines[0]).action], ['server_action_failed', 'saveThing']);
});

test('with SENTRY_DSN one throwing action sends exactly one event, with its tags and a redacted message', async () => {
  const env = { SENTRY_DSN: 'https://key@sentry.example/1', GTMWORKS_VERSION: 'v9.9.9', SUPABASE_SERVICE_ROLE_KEY: 'service-role-value-1234' };
  const { started: running, events, options } = await started(env);
  assert.equal(running, true);
  assert.equal(options.length, 1);
  assert.equal(options[0].dsn, env.SENTRY_DSN);
  assert.equal(options[0].tracesSampleRate, 0);
  assert.equal(options[0].sendDefaultPii, false);
  assert.equal(typeof options[0].beforeSend, 'function');
  // Errors only: the default Http and ProcessSession integrations (release-health sessions, outside beforeSend) are
  // removed; an error-capturing integration stays.
  const kept = options[0].integrations([{ name: 'OnUncaughtException' }, { name: 'Http' }, { name: 'ProcessSession' }]);
  assert.deepEqual(kept.map(integration => integration.name), ['OnUncaughtException']);

  const form = new FormData();
  form.set('company', '0b7e3a52-1c4d-4f6a-9b8e-2d5c7f1a3e90'); form.set('slug', 'rs-learning');
  const failure = new Error(`invite failed for key service-role-value-1234 with token ${'x'.repeat(40)} and code 123456`);
  failure.status = 422;
  const action = withActionLog('changeMember', async () => { throw failure; }, { write() {}, env });
  await assert.rejects(action(form), /invite failed/);
  assert.equal(events.length, 1);
  const [event] = events;
  assert.deepEqual(event.tags, { event: 'server_action_failed', action: 'changeMember', company: 'rs-learning', release: 'v9.9.9' });
  assert.match(event.message, /invite failed for key \[redacted\]/);
  assert.match(event.exception.values[0].value, /\[redacted\]/);
  assert.match(event.exception.values[0].value, /\[digits\]/);
  assert.ok(!JSON.stringify(event).includes('service-role-value-1234'));
  // Next hands the same thrown action to onRequestError after withActionLog: it is not sent a second time. Another error
  // of the request is one event of its own, with its path and no query.
  reportRequestError(failure, { path: '/c/rs/settings?tab=members' });
  assert.equal(events.length, 1);
  reportRequestError(new Error('render failed'), { path: '/c/rs/settings?tab=members' });
  assert.equal(events.length, 2);
  assert.deepEqual([events[1].tags.event, events[1].tags.path], ['request_error', '/c/rs/settings']);
});

test('with SENTRY_DSN one client error within the limit sends one event; over the limit sends none', async () => {
  const env = { SENTRY_DSN: 'https://key@sentry.example/1', GTMWORKS_VERSION: 'v9.9.9' };
  const { events } = await started(env);
  const allowed = senderLimiter({ perSender: 1, ceiling: 100 });
  const send = body => clientErrorResponse(
    new Request('http://localhost/api/client-errors', { method: 'POST', body: JSON.stringify(body), headers: { 'user-agent': 'test-agent' } }),
    { sender: 'address:1', write() {}, env, allowed },
  );
  const report = { source: 'page', message: `Failed to fetch ${'j'.repeat(40)}`, stack: 'Error: Failed\n    at check (mfa.tsx:1:1)', path: '/all-brands?code=123456', stage: 'verify', status: '0', code: 'x' };
  assert.equal((await send(report)).status, 204);
  assert.equal(events.length, 1);
  assert.deepEqual([events[0].tags.event, events[0].tags.path], ['client_error', '/all-brands']);
  assert.match(events[0].message, /Failed to fetch \[redacted\]/);
  assert.equal((await send({ ...report, message: 'second report' })).status, 429);
  assert.equal(events.length, 1, 'a report over the route\'s limit is not sent');
});

test('beforeSend redacts the message, each exception value and each frame\'s vars, and drops request data and breadcrumbs', () => {
  const token = 'Z'.repeat(40);
  const clean = beforeSend({
    event_id: 'abc123',
    tags: { event: 'server_action_failed', action: 'saveThing', path: '/c/rs?code=123456', company: 'rs-learning', release: 'v9.9.9', person: 'a@example.test' },
    message: `failed with ${token} and code 123456`,
    exception: { values: [{ type: 'Error', value: `cause ${token} and 654321`, stacktrace: { frames: [{ filename: `lib/${token}/x.mjs?token=abc123`, function: token, lineno: 3, colno: 4, vars: { password: token, code: '123456', count: 2 } }] } }] },
    request: { data: { password: 'secret' }, cookies: { session: 'cookie-value' }, headers: { authorization: 'Bearer secret' }, query_string: 'code=123456' },
    breadcrumbs: [{ message: 'the last step' }], user: { id: 'person-id' }, extra: { token },
  }, {});
  assert.equal(clean.event_id, 'abc123');
  assert.deepEqual(clean.tags, { event: 'server_action_failed', action: 'saveThing', path: '/c/rs', company: 'rs-learning', release: 'v9.9.9' });
  assert.doesNotMatch(clean.message, /ZZZZ/);
  assert.match(clean.message, /\[redacted\].*\[digits\]/);
  assert.doesNotMatch(clean.exception.values[0].value, /ZZZZ|654321/);
  assert.match(clean.exception.values[0].value, /\[redacted\].*\[digits\]/);
  const [frame] = clean.exception.values[0].stacktrace.frames;
  assert.equal(frame.filename, 'lib/[redacted]/x.mjs', 'a frame filename drops its query and is redacted');
  assert.equal(frame.function, '[redacted]', 'a frame function name is redacted');
  assert.match(frame.vars.password, /\[redacted\]/);
  assert.match(frame.vars.code, /\[digits\]/);
  for (const key of ['request', 'breadcrumbs', 'user', 'extra']) assert.equal(clean[key], undefined, `${key} is not sent`);
});

test('a worker loop that keeps failing sends one event until a pass succeeds', async () => {
  const env = { SENTRY_DSN: 'https://key@sentry.example/1', GTMWORKS_VERSION: 'v9.9.9' };
  const { events } = await started(env);
  reportWorkerError('Plan board files', new Error('database down'), { env });
  reportWorkerError('Plan board files', new Error('database down'), { env });
  reportWorkerError('Plan board files', new Error('still down'), { env });
  assert.equal(events.length, 1, 'a loop failing on every pass sends once');
  assert.deepEqual([events[0].tags.event, events[0].tags.action], ['worker_error', 'Plan board files']);
  clearWorkerError('Plan board files');
  reportWorkerError('Plan board files', new Error('down again'), { env });
  assert.equal(events.length, 2, 'the next outage after a pass sends once more');
});

test('a separately loaded copy of the reporter sends through the one started instance', async () => {
  const env = { SENTRY_DSN: 'https://key@sentry.example/1', GTMWORKS_VERSION: 'v9.9.9' };
  const { events } = await started(env);
  // Next compiles a route or an action into its own server entry; this is that entry's second copy of the module.
  const copy = await import('../lib/error-reporting.mjs?second-entry');
  copy.reportActionFailure('fromCopy', new Error('boom'), { env, slug: 'rs-learning' });
  assert.equal(events.length, 1);
  assert.equal(events[0].tags.action, 'fromCopy');
});

test('only the server imports the reporter, and no browser SDK is installed', () => {
  const pkg = JSON.parse(readFileSync('package.json', 'utf8'));
  assert.ok(pkg.dependencies['@sentry/node']);
  for (const name of ['@sentry/nextjs', '@sentry/react', '@sentry/browser']) assert.equal(pkg.dependencies[name], undefined, `${name} is not a browser SDK`);
  const sources = ['app', 'components', 'lib', 'worker'].flatMap(folder => readdirSync(folder, { recursive: true }).map(file => `${folder}/${file}`)).filter(file => /\.(mjs|tsx?)$/.test(file));
  const importers = [...sources, 'instrumentation.ts'].filter(file => /from ['"].*error-reporting\.mjs['"]|import\(['"].*error-reporting\.mjs['"]\)/.test(readFileSync(file, 'utf8'))).sort();
  assert.deepEqual(importers, ['instrumentation.ts', 'lib/diagnostics.mjs', 'worker/index.mjs']);
  for (const file of [...sources.filter(file => /^['"]use client['"]/.test(readFileSync(file, 'utf8'))), 'instrumentation.ts']) {
    const text = readFileSync(file, 'utf8');
    if (file === 'instrumentation.ts') assert.match(text, /NEXT_RUNTIME === 'nodejs'[\s\S]*error-reporting\.mjs/);
    else assert.doesNotMatch(text, /@sentry|error-reporting\.mjs/, `${file} is a client module`);
  }
});
