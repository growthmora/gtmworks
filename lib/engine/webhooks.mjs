import { manage, reachable, refusal, query, boundedJson } from './wire.mjs';
import { pluginKnows } from './older-plugin.mjs';
import { engineRequest, onProfile } from './transport.mjs';

// Incoming webhooks that wake one Agent (#3707 closing slice; design-reference-layout/app/agent-tools.js "Webhooks that
// wake it"; v0.23.0 hermes_cli/web_routers/ops.py): each webhook is a route on the Agent's own profile that takes an event
// and starts a Run. gtmworks makes, toggles and deletes one through the Engine's own routes and keeps nothing of them. A
// route's HMAC secret is shown once by the Engine when it is made, and only its presence is read afterwards.
//
// The Engine's one listener does not answer for a route in an Agent's own file alone, so each change is followed by
// gtmworks's plugin, which copies the profile's routes to the listener's file and gives them back
// (gtmworks-plugin/webhooks.py, #4203, ADR 0078). A change the plugin did not take is a change that failed: the next read
// asks the plugin again. In the Engine a route's name starts with its Agent's profile; here it is the person's own.
const namePattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;
/** Whether a webhook may have this name. @param {unknown} name @returns {name is string} */
export const isWebhookName = name => typeof name === 'string' && namePattern.test(name);
const keyOf = (connection, name) => `${connection.profile}-${name}`;
const none = state => ({ state, items: null });
const summary = route => ({
 name: route.name,
 description: typeof route.description === 'string' ? route.description : '',
 events: Array.isArray(route.events) ? route.events.filter(event => typeof event === 'string' && event).slice(0, 100) : [],
 deliver: typeof route.deliver === 'string' && route.deliver ? route.deliver : 'log',
 prompt: typeof route.prompt === 'string' ? route.prompt : '',
 enabled: route.enabled !== false,
 secretSet: route.secret_set === true,
 power: route.power === 'full' ? 'full' : 'read',
 routine: typeof route.routine?.id === 'string' ? { name: typeof route.routine.name === 'string' ? route.routine.name : null, own: route.routine.own === true, toTeamChat: route.routine.to_team_chat === true } : null,
 filters: route.filters && typeof route.filters === 'object' ? route.filters : null,
 skills: Array.isArray(route.skills) ? route.skills.filter(skill => typeof skill === 'string') : [],
});

/** One Agent profile's incoming webhooks, each made to answer on the Engine's listener. @param {any} connection */
export async function readWebhooks(connection) {
 if (!reachable(connection)) return none('unreachable');
 try {
  const { response, result } = await manage(connection, `/api/plugins/gtmworks/webhooks${query(connection.profile)}`, { method: 'POST', timeout: 15000 });
  if (!response.ok) return none(refusal(response));
  if (!Array.isArray(result?.webhooks)) return none('failed');
  return { state: 'found', items: result.webhooks.filter(route => typeof route?.name === 'string').map(summary) };
 } catch { return none('unreachable'); }
}

/** Add a route that wakes the Agent on an event. `taken`: the Agent has one by that name (#4222). The Engine would replace it,
 * its secret with it (v0.23.0 hermes_cli/web_routers/ops.py create_webhook), and the sender that signs with the old one would
 * be refused with nobody told. `kept`: the Engine made it, though the listener may not have it yet (#5335). @param {any} connection @param {{name:string,events:string[],prompt:string,description?:string}} input */
export async function createWebhook(connection, { name, events, prompt, description = '' }) {
 const not = state => ({ state, item: null, secret: null });
 if (!reachable(connection)) return not('unreachable');
 const key = typeof name === 'string' ? name.trim().toLowerCase() : '';
 if (!isWebhookName(key)) return not('invalid');
 const list = Array.isArray(events) ? events.map(event => typeof event === 'string' ? event.trim() : '').filter(Boolean).slice(0, 20) : [];
 const words = typeof prompt === 'string' ? prompt.trim().slice(0, 4000) : '';
 if (!words) return not('invalid');
 const held = await readWebhooks(connection);
 if (held.state !== 'found') return not(held.state);
 if (held.items?.some(item => item.name === key)) return not('taken');
 try {
  const { response, result } = await manage(connection, `/api/webhooks${query(connection.profile)}`, { method: 'POST', timeout: 15000, body: { name: keyOf(connection, key), description: description || `Webhook: ${key}`, events: list, prompt: words, deliver: 'log' } });
  if (!response.ok) return not(refusal(response));
  if (typeof result?.secret !== 'string') return { ...not('failed'), kept: true };
  const after = await readWebhooks(connection);
  const item = after.items?.find(one => one.name === key);
  return item ? { state: 'saved', item, secret: result.secret, kept: true } : { ...not(after.state === 'found' ? 'failed' : after.state), kept: true };
 } catch { return not('unreachable'); }
}

// One change of a route through the Engine's own management route, then the listener's copy. `absent` is what the change comes
// to when the Agent has no such webhook, one somebody else deleted meanwhile (#5090). `kept` says whether the Engine did it: a
// webhook somebody else deleted is `saved` and not kept, and one whose listener was not reached is kept and not `saved` (#5335).
async function change(connection, name, path, call, absent) {
 if (!isWebhookName(name)) return { state: 'invalid' };
 if (!reachable(connection)) return { state: 'unreachable' };
 // The Engine's own route changes the webhook first: one the running plugin cannot give the listener is not changed (#4491).
 if (!await pluginKnows(connection, 'POST', '/webhooks')) return { state: 'older' };
 try {
  const { response } = await manage(connection, `/api/webhooks/${encodeURIComponent(keyOf(connection, name))}${path}${query(connection.profile)}`, { timeout: 15000, ...call });
  // Asked after a refusal too: a route already deleted, whose copy an earlier try left on the listener, is taken out now.
  const after = await readWebhooks(connection);
  if (!response.ok && response.status !== 404) return { state: refusal(response), kept: false };
  // The Engine's 404 is also its answer for a profile it does not have, whose webhooks are then not read either.
  if (after.state !== 'found') return { state: after.state, kept: response.ok };
  return { state: response.ok ? 'saved' : absent, kept: response.ok };
 } catch { return { state: 'unreachable' }; }
}

/** Turn one webhook on or off. `gone`: the Agent has none by that name. @param {any} connection @param {string} name @param {boolean} enabled */
export async function toggleWebhook(connection, name, enabled) {
 if (typeof enabled !== 'boolean') return { state: 'invalid' };
 return change(connection, name, '/enabled', { method: 'PUT', body: { enabled } }, 'gone');
}

/** Delete one webhook; one already gone is deleted. @param {any} connection @param {string} name */
export async function removeWebhook(connection, name) {
 return change(connection, name, '', { method: 'DELETE' }, 'saved');
}

/**
 * An outside system's event handed to the Engine's webhook listener, body and headers as they came, which checks the
 * signature and starts the Run (gateway/platforms/webhook.py `_handle_webhook`). States: accepted (a Run starts), routine
 * (it is handed to the webhook's Routine, which Hermes answers before that runs),
 * duplicate (it was taken before), ignored (an event the webhook does not take), refused (the signature, the webhook or
 * the Agent; the Engine's own answers tell them apart and this does not), busy (over the Engine's own limit) and
 * unreachable (not taken: the sender must send it again).
 * @param {any} connection @param {{name:string,headers:Record<string,string>,body:Uint8Array}} event
 * @returns {Promise<{state:'accepted'|'routine'|'duplicate'|'ignored'|'refused'|'busy'|'unreachable'}>}
 */
export async function deliverEvent(connection, { name, headers, body }) {
 if (!isWebhookName(name)) return { state: 'refused' };
 try {
  // GitHub waits ten seconds for an answer, the shortest wait of the senders read for this.
  const response = await engineRequest(connection, { listener: 'webhook', path: onProfile(connection.profile, `/webhooks/${keyOf(connection, name)}`), method: 'POST', headers, body, key: null, deadline: 8000 });
  if (response.ok) {
   const said = await boundedJson(response);
   // `queued`: it waits with others for that Routine's next run (#5330).
   if (said?.status === 'queued') return { state: 'routine' };
   if (said?.status === 'accepted') return { state: said.cron_job ? 'routine' : 'accepted' };
   return { state: said?.status === 'duplicate' ? 'duplicate' : 'ignored' };
  }
  if (response.status === 429) return { state: 'busy' };
  return { state: response.status < 500 ? 'refused' : 'unreachable' };
 } catch { return { state: 'unreachable' }; }
}
