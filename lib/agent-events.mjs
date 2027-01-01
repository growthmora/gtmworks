import { heldNow } from './agent-pauses.mjs';
import { senderLimiter } from './diagnostics.mjs';
import { cappedBody } from './request-body.mjs';
import { serviceDb } from './company-engine.mjs';
import { companyEngine, isWebhookName } from './engine/handle.mjs';
import { appUrl } from './app-origin.mjs';
import { isUuid } from './uuid.mjs';

// The public door for an outside system's event (#4203, ADR 0078): POST /api/agent-events/<Agent>/<webhook> on the app's
// own address passes the event to that Agent's Engine, whose Hermes checks the signature, holds the secret, knows a
// repeat and starts the Run. The door checks nothing Hermes checks. What is its own: which headers go on, the limits
// before an Engine is asked, one answer for every refusal, and the Activity log's line. It never logs a body, a
// signature or a secret.

/** The largest event, Hermes's own limit (webhook.py `max_body_bytes`). */
export const largestEvent = 1048576;
const again = { 'Retry-After': '60' };
const reply = (status, body, headers = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
// Every refusal, so an answer never says whether the Agent, the webhook or the signature was wrong.
const refused = () => reply(401, { error: 'refused' });
const notTaken = () => reply(503, { error: 'unavailable' }, again);
const tooMany = () => reply(429, { error: 'tooMany' }, again);

// The signatures that go on: the three bound to a timestamp, then GitHub's own, which has none. Exactly one scheme's
// headers are passed, its own delivery id with it. Hermes knows a repeat by what the signature covers (webhook.py
// _SIGNED_DELIVERY_IDS): the id for Svix and Standard Webhooks, the time and the body for V2, the body for GitHub.
const schemes = [
 { signature: 'x-webhook-signature-v2', id: 'x-request-id', needs: ['x-webhook-timestamp'], event: null },
 { signature: 'svix-signature', id: 'svix-id', needs: ['svix-timestamp'], event: null },
 { signature: 'webhook-signature', id: 'webhook-id', needs: ['webhook-timestamp'], event: 'x-gitlab-event' },
 { signature: 'x-hub-signature-256', id: 'x-github-delivery', needs: [], event: 'x-github-event' },
];
const longestHeader = 1024, longestId = 200;

/** The headers of an event that go on to the Engine, or null when it is signed in no way the door passes, or has no
 * delivery id. @param {Headers} headers @returns {Record<string,string>|null} */
function passedHeaders(headers) {
 const scheme = schemes.find(one => headers.get(one.signature));
 if (!scheme) return null;
 const names = [scheme.signature, scheme.id, ...scheme.needs];
 const passed = Object.fromEntries(names.map(name => [name, headers.get(name)?.trim() ?? '']));
 if (names.some(name => !passed[name] || passed[name].length > longestHeader) || passed[scheme.id].length > longestId) return null;
 const event = scheme.event && headers.get(scheme.event);
 return event && event.length <= longestId ? { ...passed, [/** @type {string} */(scheme.event)]: event } : passed;
}

// A minute's requests, counted before a body is read or an Engine is asked. A webhook's allowance is ten senders', as its
// count cannot tell a signed event from junk: one address that knows a webhook's cannot use up what its real sender
// needs. Hermes then takes at most 30 signed events a minute for a webhook. The ceilings bound what the counts hold.
/** @param {{perSender?:number,perWebhook?:number,clock?:()=>number}} [limits] */
export function eventLimits({ perSender = 60, perWebhook = 600, clock = Date.now } = {}) {
 return { sender: senderLimiter({ perSender, ceiling: 6000, clock }), webhook: senderLimiter({ perSender: perWebhook, ceiling: 6000, clock }) };
}
const limits = eventLimits();

// Events the Engine gave no answer for: it may have taken one before the answer was lost, and then calls the sender's
// next try a repeat, which is the one time a repeat gets the log's line. Kept in memory, the newest thousand.
const unsure = new Set();

/** The public address of one webhook of an Agent. @param {string} agent @param {string} name */
export const eventAddress = (agent, name) => appUrl(`/api/agent-events/${agent}/${name}`).href;

/** The Company and the profile of an Agent, by its id alone. Throws when the database does not answer.
 * @param {any} db @param {string} agent @returns {Promise<{company:string,profile:string}|null>} */
async function agentOf(db, agent) {
 const { data, error } = await db.from('hermes_agents').select('company_id,profile').eq('id', agent).maybeSingle();
 if (error) throw new Error('The Agent could not be read');
 return data ? { company: data.company_id, profile: data.profile } : null;
}

/**
 * One event at the door, answered: 202 taken, 200 taken before or not one the webhook takes, 401 refused, 413 too large,
 * 429 too many, and 503 when the Engine did not take it or the Agent is paused (#5938), which a sender reads as "send it again".
 * @param {Request} request @param {{agent:string,name:string,sender:string,db?:any,allowed?:ReturnType<typeof eventLimits>,engine?:typeof companyEngine}} asked
 */
export async function agentEventIn(request, { agent, name, sender, db = serviceDb(), allowed = limits, engine = companyEngine }) {
 if (!allowed.sender(sender)) return tooMany();
 const headers = passedHeaders(request.headers);
 if (!headers || !isUuid(agent) || !isWebhookName(name)) return refused();
 const id = agent.toLowerCase();
 if (!allowed.webhook(`${id}/${name}`)) return tooMany();
 try {
  const body = await cappedBody(request, largestEvent);
  if (!body) return reply(413, { error: 'tooLarge' });
  const found = await agentOf(db, id);
  if (!found) return refused();
  const reached = await engine(found.company);
  if (!reached) return notTaken();
  // A paused Agent takes no event: the Engine would answer this one as taken and never start it (#5938, docs/engine-probes/agents-pause.md).
  if (await heldNow(reached, found.company, found.profile)) return notTaken();
  const { state: answered } = await reached.on(found.profile).webhooks.deliver({ name, headers, body });
  const event = `${id}/${name}/${schemes.map(scheme => headers[scheme.id]).find(Boolean)}`;
  const lost = unsure.delete(event);
  if (answered === 'unreachable') { unsure.add(event); if (unsure.size > 1000) unsure.delete(unsure.values().next().value); }
  const state = answered === 'duplicate' && lost ? 'accepted' : answered;
  if (state === 'refused') return refused();
  if (state === 'busy') return tooMany();
  if (state === 'unreachable') return notTaken();
  if (state !== 'accepted' && state !== 'routine') return reply(200, { status: state });
  // The Engine has it: a line that could not be written never makes the sender send the event again.
  const { error } = await Promise.resolve(db.rpc('record_agent_event', { c: found.company, agent: id, webhook: name, routine: state === 'routine' })).catch(() => ({ error: true }));
  if (error) console.error('An event was taken and its Activity log line was not written:', id, name);
  return reply(202, { status: 'accepted' });
 } catch { return notTaken(); }
}
