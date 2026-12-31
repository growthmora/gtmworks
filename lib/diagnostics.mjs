import { settingsSections } from './settings-sections.mjs';
// What production writes to its container log when something fails, so a symptom seen only on the live site can be read
// from `docker logs` instead of guessed. Every line is one JSON object. Values that could be secrets never reach it.
import { cappedBody } from './request-body.mjs';
import { isUuid } from './uuid.mjs';
import { redact } from './redact.mjs';
import { readAheadHeader } from './read-ahead.mjs';
import { reportActionFailure, reportClientError } from './error-reporting.mjs';
const text = (value, limit) => String(value ?? '').slice(0, limit);

const controlFlow = error => typeof error?.digest === 'string' && /^NEXT_(REDIRECT|NOT_FOUND|HTTP_ERROR_FALLBACK)/.test(error.digest);
const errorClass = error => (error && typeof error === 'object' && error.name && error.name !== 'Error' ? error.name : error?.constructor?.name && error.constructor.name !== 'Object' ? error.constructor.name : 'Error');
const statusOf = error => (Number.isInteger(error?.status) ? error.status : null);

// Every company's data and logs carry the company (ADR 0004): the company and its slug come from the action's own form
// fields, or from the plain values it was called with (#5787), and only when they have the shape of an id and a slug, so
// nothing else they carry can reach the log.
export function companyContext(form) {
  const field = name => { try { const value = typeof form?.get === 'function' ? form.get(name) : form?.[name]; return typeof value === 'string' ? value : null; } catch { return null; } };
  const company = field('company'); const slug = field('slug');
  return { company: isUuid(company) ? company.toLowerCase() : null, slug: slug && /^[a-z0-9-]{1,60}$/.test(slug) ? slug : null };
}

function actionFailureLine(action, error, { outcome = 'threw', env = process.env, now = new Date(), form } = {}) {
  return JSON.stringify({
    event: 'server_action_failed', at: now.toISOString(), action: text(action, 80), ...companyContext(form), outcome, status: statusOf(error),
    errorClass: text(errorClass(error), 80), code: error?.code == null ? null : redact(error.code, env, 80),
    message: redact(error instanceof Error || typeof error?.message === 'string' ? error.message : error, env),
  });
}

// For a failure a server action handles itself (it shows a message and goes on), so the cause is not lost with the message.
export function logActionFailure(action, error, { outcome = 'returned', write = console.error, env = process.env, form } = {}) {
  try { write(actionFailureLine(action, error, { outcome, env, form })); } catch { /* A broken log must never break the action. */ }
}

// Wraps a server action: anything it throws is logged once with its name, then thrown again unchanged. Redirects are not failures.
export function withActionLog(action, run, { write = console.error, env = process.env } = {}) {
  return async (...args) => {
    try { return await run(...args); }
    catch (error) {
      if (!controlFlow(error)) {
        const form = args.find(arg => typeof arg?.get === 'function' || typeof arg?.company === 'string');
        logActionFailure(action, error, { outcome: 'threw', write, env, form });
        reportActionFailure(action, error, { env, slug: companyContext(form).slug });
      }
      throw error;
    }
  };
}

function clientErrorLine(body, { env = process.env, userAgent = '', now = new Date() } = {}) {
  if (!body || typeof body !== 'object' || typeof body.message !== 'string' || !body.message) return null;
  const field = (value, limit) => (typeof value === 'string' || typeof value === 'number' ? redact(value, env, limit) : null);
  return JSON.stringify({
    event: 'client_error', at: now.toISOString(), source: field(body.source, 40) || 'unknown', path: field(String(body.path ?? '').split(/[?#]/)[0], 200),
    stage: field(body.stage, 60), status: field(body.status, 20), code: field(body.code, 80), digest: field(body.digest, 80),
    message: redact(body.message, env, 400), stack: field(body.stack, 1500), userAgent: text(userAgent, 160),
  });
}

// At most `perSender` lines a minute from one sender (the signed-in person, else the address) and `ceiling` from all of
// them together (#778): one sender posting junk at the limit leaves every other sender's real line through, and no flood
// of senders writes more than the ceiling. The counts start again each window, so the map never outgrows one minute.
export function senderLimiter({ perSender = 20, ceiling = 300, windowMs = 60000, clock = Date.now } = {}) {
  let start = 0; let total = 0; let counts = new Map();
  return sender => {
    const now = clock();
    if (now - start >= windowMs) { start = now; total = 0; counts = new Map(); }
    const key = String(sender || 'unknown');
    const count = (counts.get(key) || 0) + 1;
    if (count > perSender || total >= ceiling) return false;
    counts.set(key, count); total++;
    return true;
  };
}

const allow = senderLimiter();
// The body is read only once the sender is within its limit, and never beyond 8000 bytes (lib/request-body.mjs).
export async function clientErrorResponse(request, { sender = 'unknown', write = console.error, env = process.env, allowed = allow } = {}) {
  if (!allowed(sender)) return new Response(null, { status: 429 });
  const bytes = await cappedBody(request, 8000).catch(() => new Uint8Array());
  if (!bytes) return new Response(null, { status: 413 });
  const raw = new TextDecoder().decode(bytes);
  let body; try { body = JSON.parse(raw); } catch { return new Response(null, { status: 400 }); }
  const line = clientErrorLine(body, { env, userAgent: request.headers.get('user-agent') || '' });
  if (!line) return new Response(null, { status: 400 });
  write(line);
  reportClientError(body, { env });
  return new Response(null, { status: 204 });
}

// How long opening one chat took (decision 0042: within a second): one line per open, each step's elapsed ms from the
// page's start. Only ids and whole numbers reach it, never a body or a key.
const chatOpenSteps = ['frame', 'reads', 'details', 'sidebar', 'firstByte', 'done'];
const id = value => (isUuid(value) ? value.toLowerCase() : null);
// `render` says what the render was (#762): a person's open, a link's prefetch, or the page drawn again (a refresh).
const renders = ['open', 'prefetch', 'refresh'];
const renderOf = render => (renders.includes(render) ? render : 'open');
// The steps an open took, each in whole ms; a step it did not take is left out.
const stepTimes = (names, steps) => Object.fromEntries(names.flatMap(step => (Number.isFinite(steps?.[step]) ? [[step, Math.round(steps[step])]] : [])));
export function chatOpenLine({ company, conversation, steps, render = 'open' }, { now = new Date() } = {}) {
  return JSON.stringify({ event: 'chat_opened', at: now.toISOString(), company: id(company), conversation: id(conversation), render: renderOf(render), ms: stepTimes(chatOpenSteps, steps) });
}

// How long opening one Agent's new chat took (#4909): the same shape, with no Conversation, since none is made yet.
// `opening` is the visit's check for Lead's opening (#434), the one step that may ask the Engine.
const newChatOpenSteps = ['frame', 'opening', 'reads', 'details', 'sidebar', 'firstByte', 'done'];
export function newChatOpenLine({ company, steps, render = 'open' }, { now = new Date() } = {}) {
  return JSON.stringify({ event: 'new_chat_opened', at: now.toISOString(), company: id(company), render: renderOf(render), ms: stepTimes(newChatOpenSteps, steps) });
}

// How long opening one Settings page took (#898, ADR 0030): the same shape as chat_opened, with the section in place of
// the Conversation. Steps: `frame` (sign-in, the Company and the reader's Role), `reads` (the section's own database
// reads), `firstByte` (the page is drawn and its first bytes leave) and `done`. Only ids, a section's key and whole
// numbers reach it.
const settingsOpenSteps = ['frame', 'reads', 'firstByte', 'done'];
const settingsSectionKeys = settingsSections.map(([key]) => key);
export function settingsOpenLine({ company, section, steps, render = 'open' }, { now = new Date() } = {}) {
  return JSON.stringify({ event: 'settings_opened', at: now.toISOString(), company: id(company), section: settingsSectionKeys.includes(section) ? section : null, render: renderOf(render), ms: stepTimes(settingsOpenSteps, steps) });
}
// How long one Settings part took to read (#2477, ADR 0030): one line per read of GET /api/settings-parts. `source` says
// where the answer came from: `engine` (the part was read from the Engine) or `kept` (the web process's last good read
// answered at once). `profiles` is how many Engine profiles the read opened (0 for a kept read of nothing, and for parts
// that open none). An `engine` read also says what it spent on the Engine's answers (#3216, lib/engine/read-scope.mjs):
// `engineMs` waiting on them, and how many routes it `asked` itself, `joined` while another read asked them, and took as
// `landed` since its page was drawn; the rest of `ms` is the server's own work. It also counts its own `calls` of the
// Engine and the batches a write `dropped`, and names the `slowest` call by its route alone with its `slowestMs` (#3266).
// What no call of its own shows is said too (#4215): `authMs` before the part's own read, `joinMs` waiting only on another
// read's call, `callsMs` on its own, `queueMs` behind the Company's other key reads, the `last` route to land with its
// `lastMs`, and how many routes were `lost`.
// Only ids, a part's name, a bare route and whole numbers reach it.
const partSources = ['engine', 'kept'];
export function settingsPartReadLine({ company, part, ms, profiles = 0, source, engine = undefined, authMs = undefined }, { now = new Date() } = {}) {
  const whole = value => (Number.isFinite(value) && value >= 0 ? Math.round(value) : 0);
  const named = route => (typeof route === 'string' && /^\/[a-zA-Z0-9/:_.-]{0,99}$/.test(route) ? route : null);
  const spent = engine && source !== 'kept' ? { ...(authMs === undefined ? {} : { authMs: whole(authMs) }), engineMs: whole(engine.engineMs), joinMs: whole(engine.joinMs), callsMs: whole(engine.callsMs), queueMs: whole(engine.queueMs), asked: whole(engine.asked), joined: whole(engine.joined), landed: whole(engine.landed), calls: whole(engine.calls), dropped: whole(engine.dropped), lost: whole(engine.lost),
    ...(engine.slowest ? { slowest: named(engine.slowest), slowestMs: whole(engine.slowestMs) } : {}), ...(engine.last ? { last: named(engine.last), lastMs: whole(engine.lastMs) } : {}) } : {};
  return JSON.stringify({ event: 'settings_part_read', at: now.toISOString(), company: id(company), part: typeof part === 'string' && /^[a-zA-Z]{1,30}$/.test(part) ? part : null, ms: whole(ms), profiles: whole(profiles), source: partSources.includes(source) ? source : 'engine', ...spent });
}
// The reads a page asked in the same moment and got in one request (#4510, app/api/reads): each by its route, with the part or
// the intent it names, its status and its own time, so the one a page waited for is still told apart. `authMs` is before the
// first was asked. Only a route, a part's name and whole numbers reach it.
export function readsTogetherLine({ ms, authMs, reads }, { now = new Date() } = {}) {
  const whole = value => (Number.isFinite(value) && value >= 0 ? Math.round(value) : 0); const word = value => (typeof value === 'string' && /^[a-zA-Z]{1,30}$/.test(value) ? value : null);
  return JSON.stringify({ event: 'reads_together', at: now.toISOString(), ms: whole(ms), authMs: whole(authMs), reads: reads.map(({ url, status, ms: took }) => {
    const named = word(url.searchParams.get('part') ?? url.searchParams.get('intent'));
    return { route: url.pathname.replace('/api/', ''), ...(named ? { of: named } : {}), status: whole(status), ms: whole(took) };
  }) });
}
// A page that is not the one shown: an open, or by our mark one read whole ahead of a press (#5459).
const openOrAhead = headers => (headers.get(readAheadHeader) ? 'prefetch' : 'open');
// A Settings render's kind: Settings is one address whose query names the page, so a router request for the same
// address and query the browser already shows (its Referer, in any order) is that page drawn again; moving to another
// section or Agent is an open.
const sortedQuery = params => [...params].filter(([, value]) => value !== '').sort(([a], [b]) => a.localeCompare(b)).map(pair => pair.join('=')).join('&');
export function settingsRenderKind(headers, slug, query) {
  if (headers.get('next-router-prefetch')) return 'prefetch';
  if (headers.get('rsc')) {
    try {
      const referer = new URL(headers.get('referer') || '');
      const shown = new URLSearchParams(Object.entries(query || {}).filter(([, value]) => typeof value === 'string'));
      if (referer.pathname === `/c/${slug}/settings` && sortedQuery(referer.searchParams) === sortedQuery(shown)) return 'refresh';
    } catch { /* No Referer: an open. */ }
  }
  return openOrAhead(headers);
}

// What kind of render a page request is (#762), from the headers Next.js's router sends: a prefetch says so, by Next.js's own
// header or, read whole, by ours (#5459); a router request for the page the browser already shows (its Referer) is that page
// drawn again; anything else is an open.
export function renderKind(headers, path) {
  if (headers.get('next-router-prefetch')) return 'prefetch';
  if (headers.get('rsc')) {
    try { if (new URL(headers.get('referer') || '').pathname === path) return 'refresh'; } catch { /* No Referer: an open. */ }
  }
  return openOrAhead(headers);
}
// Whether the page drawn is one a person gets: an open's, or the one read whole ahead, which the press then opens as it is.
export function carriesWholePage(headers, path) {
  const kind = renderKind(headers, path);
  return kind === 'open' || (kind === 'prefetch' && Boolean(headers.get(readAheadHeader)));
}

// What a person waited for in a Conversation (#762, spec #759), one line each, with its Company and Conversation and
// never a message's text, both reported by the browser: `message_drawn` (from pressing Send until their own message was
// drawn) and `reply_drawn` (from the moment the live read said the Run ended until its reply was drawn, #1066).
const waits = ['message_drawn', 'reply_drawn'];
export function waitLine({ event, company, conversation, ms }, { now = new Date() } = {}) {
  if (!waits.includes(event) || !Number.isFinite(ms) || ms < 0 || ms > 3600000) return null;
  return JSON.stringify({ event, at: now.toISOString(), company: id(company), conversation: id(conversation), ms: Math.round(ms) });
}
// How long a person's message took to reach the Engine (#4379): the part of a reply's wait that is gtmworks's own, which no
// line said while a provider's silent model list held every message for half a minute. `checked` is until the database let
// the message go to its Agent; `session` until its session was open on the Engine, with how (`held` open already, `resumed`
// or `made`); `open` until it was marked too; `done` until the Engine took the words, or the send was refused (`refused`).
const sendSteps = ['checked', 'session', 'open', 'done'];
const sendSessions = ['held', 'resumed', 'made'];
const sendStates = ['started', 'refused'];
export function messageSentLine({ company, conversation, state, session, steps }, { now = new Date() } = {}) {
  const ms = Object.fromEntries(sendSteps.flatMap(step => (Number.isFinite(steps?.[step]) ? [[step, Math.round(steps[step])]] : [])));
  return JSON.stringify({ event: 'message_sent', at: now.toISOString(), company: id(company), conversation: id(conversation), state: sendStates.includes(state) ? state : 'refused', ...(sendSessions.includes(session) ? { session } : {}), ms });
}
// The browser's report of a wait: rate-limited per sender as a client error is, and read only up to its limit as one is.
const allowWaits = senderLimiter({ perSender: 60, ceiling: 600 });
export async function waitResponse(request, { sender = 'unknown', write = console.log, allowed = allowWaits } = {}) {
  if (!allowed(sender)) return new Response(null, { status: 429 });
  const bytes = await cappedBody(request, 1000).catch(() => new Uint8Array());
  if (!bytes) return new Response(null, { status: 413 });
  let body; try { body = JSON.parse(new TextDecoder().decode(bytes)); } catch { return new Response(null, { status: 400 }); }
  const line = body && typeof body === 'object' ? waitLine(body) : null;
  if (!line) return new Response(null, { status: 400 });
  write(line);
  return new Response(null, { status: 204 });
}

// How long one save of an Agent's or the Company's Engine setting took (#661): one line per POST /api/agent-settings,
// each step's elapsed ms from the request's start. The route passes a setting's name only when it is one it knows (and
// this keeps only a name's shape); its value, the body and any key never reach the line.
const settingSaveSteps = ['signIn', 'allowed', 'queue', 'owner', 'reads', 'engineWrite', 'record', 'done'];
export function settingSaveLine({ company, setting, status, steps }, { now = new Date() } = {}) {
  const ms = Object.fromEntries(settingSaveSteps.flatMap(step => (Number.isFinite(steps?.[step]) ? [[step, Math.round(steps[step])]] : [])));
  const name = typeof setting === 'string' && /^[a-z][a-z0-9_.]{0,59}$/.test(setting) ? setting : null;
  return JSON.stringify({ event: 'agent_setting_saved', at: now.toISOString(), company: id(company), setting: name, status: Number.isInteger(status) ? status : null, ms });
}

// An Agent's apps that could not be listed (#770): one line per failed read, with its cause as the read named it
// (unreachable, timedOut, refused, failed, noProfile, database). Ids only.
const appsCauses = ['unreachable', 'timedOut', 'refused', 'noNetwork', 'errorAnswer', 'failed', 'noProfile', 'database', 'missing'];
export function appsUnreadLine({ company, agent, cause }, { now = new Date() } = {}) {
  return JSON.stringify({ event: 'apps_unread', at: now.toISOString(), company: id(company), agent: id(agent), cause: appsCauses.includes(cause) ? cause : 'failed' });
}

// One dictation's POST (#3587): how long its recording took to read and to turn into words, so a slow transcription can be
// measured. `bytes` and `mimeType` describe the recording, `state` is the route's answer (`transcribed`, `unavailable`,
// `unreachable` or `failed`) and `ms` is split into `read` (the body read and parsed) and `engine` (the Engine's transcribe call). Ids,
// a MIME type's shape and whole numbers only: never the words, the audio or the person.
const dictationStates = ['transcribed', 'unavailable', 'unreachable', 'failed'];
export function dictationDoneLine({ company, agent, bytes, mimeType, state, ms }, { now = new Date() } = {}) {
  const whole = value => (Number.isFinite(value) && value >= 0 ? Math.round(value) : null);
  const type = typeof mimeType === 'string' && /^audio\/[a-z0-9.+-]{1,40}(;[ a-z0-9=.+-]{0,60})?$/i.test(mimeType) ? mimeType : null;
  return JSON.stringify({ event: 'dictation_done', at: now.toISOString(), company: id(company), agent: id(agent), bytes: whole(bytes), mimeType: type,
    state: dictationStates.includes(state) ? state : 'failed', ms: { read: whole(ms?.read), engine: whole(ms?.engine) } });
}

// A GPT-Live session asked for while the Company's GPT-Live switch was being written (#1716): the open waits for the
// switch and then reads the Company as it left it. One line per open held. Ids only.
export function liveVoiceHeldLine({ company }, { now = new Date() } = {}) {
  return JSON.stringify({ event: 'live_voice_held', at: now.toISOString(), company: id(company) });
}

// A sign-in to an app that the Engine could not start (#914): one line each, with the app's key, the Agent it was for, the
// reason gtmworks names (`registration`: the vendor refuses OAuth dynamic client registration; `redirect`: it registers an
// App but with neither way back, #4621; `silent`: it could not be reached or gave no page in time; `other`: it answered
// otherwise; `engine`: the Engine's own failure) and Hermes's own words. They are redacted whole (the driver bounds them,
// cutting only between words) and only then cut to 400 characters, so no part of a secret is left.
const signInReasons = ['registration', 'redirect', 'silent', 'other', 'engine'];
export function appSignInFailedLine({ company, agent, app, reason, detail }, { env = process.env, now = new Date() } = {}) {
  const words = String(detail ?? '');
  return JSON.stringify({ event: 'app_sign_in_failed', at: now.toISOString(), company: id(company), agent: id(agent),
    app: typeof app === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(app) ? app : null, reason: signInReasons.includes(reason) ? reason : 'other',
    message: redact(words, env, words.length + 1).slice(0, 400) });
}

// A listener of an Engine whose health changed (#772, #781): one line per change, written by the one transport
// (lib/engine/transport.mjs). `state` is slow (a call timed out), down (nothing could connect) or up (it answers again);
// `cause` names why: timedOut, refused, nameNotFound, noNetwork or failed; null when up. `engine` is its host and port,
// never a key, and `listener` which of its two it is: api or management.
const engineCauses = ['timedOut', 'refused', 'nameNotFound', 'noNetwork', 'failed'];
export function engineStateLine({ engine, listener = 'api', state, cause }, { now = new Date() } = {}) {
  return JSON.stringify({ event: 'engine_state', at: now.toISOString(), engine: text(String(engine ?? ''), 200), listener: ['management', 'webhook'].includes(listener) ? listener : 'api',
    state: ['up', 'slow'].includes(state) ? state : 'down',
    cause: state === 'up' ? null : engineCauses.includes(cause) ? cause : 'failed' });
}
