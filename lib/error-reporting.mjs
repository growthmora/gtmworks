// Error reporting to Sentry, when the install sets SENTRY_DSN (ADR 0052). Unset is the default: nothing is imported,
// nothing is sent, no network call is made. Errors only: no tracing, no replay, no browser SDK, no source maps.
import { redact } from './redact.mjs';

const EVENTS = ['server_action_failed', 'client_error', 'request_error', 'worker_error'];
const TAGS = ['event', 'action', 'path', 'company', 'release'];
const text = (value, limit) => String(value ?? '').slice(0, limit);
const messageOf = error => String(error instanceof Error || typeof error?.message === 'string' ? error.message : error ?? '');

// A thrown action is reported once by withActionLog; Next hands the same error to onRequestError afterwards, which must
// not send it a second time.
const REPORTED = Symbol.for('gtmworks.errorReported');
// Next may load a second copy of this module for a route or an action, so the started reporter lives on the process, not
// in one copy's variable.
const REPORTER = Symbol.for('gtmworks.errorReporter');
const activeReporter = () => globalThis[REPORTER] ?? null;

// The stack of a request error and of an action's cause; a client error brings the browser's own. V8 lists the newest
// frame first, Sentry the oldest first.
function stackFrames(stack) {
  return String(stack ?? '').split('\n').slice(1, 21).flatMap(line => {
    const match = line.match(/^\s*at (?:(.+?) \()?(.*?)(?::(\d+))(?::(\d+))?\)?$/);
    return match ? [{ function: match[1] || undefined, filename: match[2], lineno: Number(match[3]) || undefined, colno: Number(match[4]) || undefined }] : [];
  }).reverse();
}

function exceptionOf(error, stack) {
  const name = error && typeof error === 'object' && typeof error.name === 'string' && error.name ? error.name : 'Error';
  const frames = stackFrames(stack ?? (error instanceof Error ? error.stack : null));
  return { type: text(name, 80), value: messageOf(error), ...(frames.length ? { stacktrace: { frames } } : {}) };
}

// The only fields an event may carry, rebuilt from the event the SDK made: the message, each exception value and each
// frame's variables are redacted; a request's body, cookies, headers and query string, breadcrumbs, user and extras are
// dropped. Tags keep only the four the install needs.
export function beforeSend(event, env = process.env, defaultEvent) {
  if (!event || typeof event !== 'object') return null;
  const clean = { level: 'error' };
  if (event.event_id) clean.event_id = event.event_id;
  if (event.timestamp) clean.timestamp = event.timestamp;
  if (event.platform) clean.platform = event.platform;
  const raw = event.tags && typeof event.tags === 'object' ? event.tags : {};
  const tags = {};
  for (const name of TAGS) {
    if (raw[name] == null) continue;
    const value = name === 'path' ? text(raw[name], 400).split(/[?#]/)[0] : text(raw[name], 120);
    if (value) tags[name] = redact(value, env, 200);
  }
  if (!EVENTS.includes(tags.event)) {
    if (EVENTS.includes(defaultEvent)) tags.event = defaultEvent; else delete tags.event;
  }
  if (Object.keys(tags).length) clean.tags = tags;
  const message = typeof event.message === 'string' ? event.message : typeof event.message?.formatted === 'string' ? event.message.formatted : null;
  if (message) clean.message = redact(message, env);
  if (Array.isArray(event.exception?.values)) {
    const values = event.exception.values.slice(0, 10).flatMap(value => {
      if (!value || typeof value !== 'object') return [];
      const cleaned = { type: redact(text(value.type || 'Error', 80), env, 80) };
      if (value.value != null) cleaned.value = redact(value.value, env, 1500);
      const frames = Array.isArray(value.stacktrace?.frames) ? value.stacktrace.frames.slice(0, 50).flatMap(frame => {
        if (!frame || typeof frame !== 'object') return [];
        const filename = redact(text(frame.filename, 400).split(/[?#]/)[0], env, 400);
        const out = { filename, function: frame.function == null ? undefined : redact(text(frame.function, 200), env, 200), lineno: frame.lineno, colno: frame.colno };
        if (frame.vars && typeof frame.vars === 'object') out.vars = Object.fromEntries(Object.entries(frame.vars).slice(0, 40).map(([name, value]) => [text(name, 120), redact(value, env, 200)]));
        return [out];
      }) : [];
      if (frames.length) cleaned.stacktrace = { frames };
      return [cleaned];
    });
    if (values.length) clean.exception = { values };
  }
  return clean;
}

// Starts the Node SDK once, with the install's DSN. Without a DSN the loader is never called, so nothing of the SDK is
// imported and no connection can be made. `load` lets a test stand in a fake SDK and transport.
// webpackIgnore: instrumentation.ts is compiled for the Edge runtime too, where this Node-only SDK cannot be bundled; the
// import stays a runtime one and only the nodejs branch ever reaches it.
const loadSentry = () => import(/* webpackIgnore: true */ '@sentry/node');
export async function startErrorReporting({ env = process.env, load = loadSentry, defaultEvent = 'request_error' } = {}) {
  if (!String(env.SENTRY_DSN ?? '').trim()) return false;
  try {
    const sentry = await load();
    sentry.init({
      dsn: env.SENTRY_DSN,
      release: env.GTMWORKS_VERSION || undefined,
      sendDefaultPii: false,
      tracesSampleRate: 0,
      // This SDK's own switch for what it may collect; unset would collect headers, cookies and bodies in whole.
      dataCollection: { userInfo: false, cookies: false, httpHeaders: false, httpBodies: [], urlQueryParams: false, graphQL: { document: false, variables: false }, genAI: { inputs: false, outputs: false } },
      beforeSend: event => beforeSend(event, env, defaultEvent),
      // Errors only: the default Http and ProcessSession integrations send release-health sessions, which bypass
      // beforeSend and are not errors. Everything that captures an error stays.
      integrations: defaults => defaults.filter(integration => integration.name !== 'Http' && integration.name !== 'ProcessSession'),
    });
    globalThis[REPORTER] = { sentry, env, defaultEvent };
    return true;
  } catch (error) {
    // A reporting failure must never stop the app or the worker.
    console.error('Error reporting did not start:', error instanceof Error ? error.message : error);
    return false;
  }
}

function tagsFor(event, { action, path, company, env }) {
  const tags = { event };
  if (action) tags.action = text(action, 80);
  if (path) tags.path = text(path, 400).split(/[?#]/)[0].slice(0, 200);
  if (company) tags.company = company;
  if (env.GTMWORKS_VERSION) tags.release = text(env.GTMWORKS_VERSION, 120);
  return tags;
}

// One event, through the same beforeSend the SDK's own captures pass. Redacting here too means the fake a test stands in
// receives exactly what Sentry would, and the real SDK's second pass over the cleaned event changes nothing.
function capture(event, env) {
  const reporter = activeReporter();
  if (!reporter) return null;
  try {
    const clean = beforeSend(event, env ?? reporter.env, reporter.defaultEvent);
    if (!clean) return null;
    reporter.sentry.captureEvent(clean);
    return clean;
  } catch { return null; }
}

// A server action that threw (lib/diagnostics.mjs withActionLog): its name, the Company's slug from its own form, and
// the cause. One that handled the failure itself (`returned`) is not sent.
export function reportActionFailure(action, error, { env = activeReporter()?.env, slug } = {}) {
  if (!activeReporter()) return;
  try { if (error && typeof error === 'object') error[REPORTED] = true; } catch { /* A frozen error keeps its mark nowhere; one extra report is harmless. */ }
  capture({ message: messageOf(error), tags: tagsFor('server_action_failed', { action, company: slug, env }), exception: { values: [exceptionOf(error)] } }, env);
}

// A client error the browser reported and the route accepted (within its limit): path without query, message and the
// browser's stack.
export function reportClientError(body, { env = activeReporter()?.env } = {}) {
  if (!activeReporter() || !body || typeof body.message !== 'string' || !body.message) return;
  capture({ message: body.message, tags: tagsFor('client_error', { path: String(body.path ?? ''), env }), exception: { values: [exceptionOf(body.message, typeof body.stack === 'string' ? body.stack : null)] } }, env);
}

// An error Next could not answer, from instrumentation.ts's onRequestError. One that withActionLog already sent is not
// sent again.
export function reportRequestError(error, request, { env = activeReporter()?.env } = {}) {
  if (!activeReporter()) return;
  if (error && typeof error === 'object' && error[REPORTED]) return;
  capture({ message: messageOf(error), tags: tagsFor('request_error', { path: String(request?.path ?? ''), env }), exception: { values: [exceptionOf(error)] } }, env);
}

// An error a worker loop met; the loop's name is the action. A loop that keeps failing on every pass (a database that
// never answers) sends one event until a pass succeeds, so a long outage cannot use up the shared error quota.
const workerFailures = new Set();
export function reportWorkerError(name, error, { env = activeReporter()?.env } = {}) {
  if (!activeReporter() || workerFailures.has(name)) return;
  workerFailures.add(name);
  capture({ message: messageOf(error), tags: tagsFor('worker_error', { action: name, env }), exception: { values: [exceptionOf(error)] } }, env);
}
export function clearWorkerError(name) { workerFailures.delete(name); }
