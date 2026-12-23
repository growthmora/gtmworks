import { manage, reachable, refusal, query } from './wire.mjs';

// Incoming webhooks that wake one Agent (#3707 closing slice; design-reference-layout/app/agent-tools.js "Webhooks that
// wake it"; v0.23.0 hermes_cli/web_routers/ops.py): each webhook is a route on the Agent's own profile that posts an event
// and starts a Run. gtmworks reads the Engine's list, turns its webhook platform on, adds a route, toggles and deletes one,
// and keeps nothing of them. Delivery is the Engine's log, since messaging channels left the product (ADR 0036). A route's
// HMAC secret is shown once by the Engine when it is made, and only its presence is read afterwards.
const namePattern = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const none = state => ({ state, enabled: false, items: null });
const summary = (route, name) => ({
 name: typeof route?.name === 'string' && route.name ? route.name : name,
 description: typeof route?.description === 'string' ? route.description : '',
 events: Array.isArray(route?.events) ? route.events.filter(event => typeof event === 'string' && event).slice(0, 100) : [],
 deliver: typeof route?.deliver === 'string' && route.deliver ? route.deliver : 'log',
 prompt: typeof route?.prompt === 'string' ? route.prompt : '',
 url: typeof route?.url === 'string' ? route.url : '',
 enabled: route?.enabled !== false,
 secretSet: route?.secret_set === true,
});

/** One Agent profile's incoming webhooks, read from the Engine's own route. @param {any} connection */
export async function readWebhooks(connection) {
 if (!reachable(connection)) return none('unreachable');
 try {
  const { response, result } = await manage(connection, `/api/webhooks${query(connection.profile)}`);
  if (!response.ok) return none(refusal(response));
  const subscriptions = Array.isArray(result?.subscriptions) ? result.subscriptions : Array.isArray(result?.webhooks) ? result.webhooks : null;
  if (!subscriptions) return none('failed');
  const base = typeof result?.base_url === 'string' ? result.base_url : '';
  return { state: 'found', enabled: result?.enabled === true, items: subscriptions.filter(row => row && typeof row === 'object').map(row => {
   const item = summary(row, '');
   return { ...item, url: item.url || (base && item.name ? `${base}/webhooks/${item.name}` : '') };
  }) };
 } catch { return none('unreachable'); }
}

/** Turn the Engine's webhook platform on for the profile. @param {any} connection */
export async function enableWebhooks(connection) {
 if (!reachable(connection)) return { state: 'unreachable' };
 try {
  const { response } = await manage(connection, `/api/webhooks/enable${query(connection.profile)}`, { method: 'POST', timeout: 15000 });
  return { state: response.ok ? 'saved' : refusal(response) };
 } catch { return { state: 'unreachable' }; }
}

/** Add a route that wakes the Agent on an event. `taken`: the Agent has one by that name (#4222). The Engine would replace it,
 * its secret with it (v0.23.0 hermes_cli/web_routers/ops.py create_webhook), and the sender that signs with the old one would
 * be refused with nobody told. @param {any} connection @param {{name:string,events:string[],prompt:string,description?:string}} input */
export async function createWebhook(connection, { name, events, prompt, description = '' }) {
 if (!reachable(connection)) return { state: 'unreachable', item: null, secret: null };
 const key = typeof name === 'string' ? name.trim().toLowerCase() : '';
 if (!namePattern.test(key)) return { state: 'invalid', item: null, secret: null };
 const list = Array.isArray(events) ? events.map(event => typeof event === 'string' ? event.trim() : '').filter(Boolean).slice(0, 20) : [];
 const words = typeof prompt === 'string' ? prompt.trim().slice(0, 4000) : '';
 if (!words) return { state: 'invalid', item: null, secret: null };
 const held = await readWebhooks(connection);
 if (held.state !== 'found') return { state: held.state, item: null, secret: null };
 if (held.items?.some(item => item.name === key)) return { state: 'taken', item: null, secret: null };
 try {
  const { response, result } = await manage(connection, `/api/webhooks${query(connection.profile)}`, { method: 'POST', timeout: 15000, body: { name: key, description: description || `Webhook: ${key}`, events: list, prompt: words, deliver: 'log' } });
  if (!response.ok) return { state: refusal(response), item: null, secret: null };
  if (!result || typeof result !== 'object') return { state: 'failed', item: null, secret: null };
  const item = summary(result, key);
  return { state: 'saved', item, secret: typeof result.secret === 'string' ? result.secret : null };
 } catch { return { state: 'unreachable', item: null, secret: null }; }
}

/** Turn one webhook on or off. @param {any} connection @param {string} name @param {boolean} enabled */
export async function toggleWebhook(connection, name, enabled) {
 if (!namePattern.test(name) || typeof enabled !== 'boolean') return { state: 'invalid' };
 if (!reachable(connection)) return { state: 'unreachable' };
 try {
  const { response } = await manage(connection, `/api/webhooks/${encodeURIComponent(name)}/enabled${query(connection.profile)}`, { method: 'PUT', timeout: 15000, body: { enabled } });
  return { state: response.ok ? 'saved' : refusal(response) };
 } catch { return { state: 'unreachable' }; }
}

/** Delete one webhook. @param {any} connection @param {string} name */
export async function removeWebhook(connection, name) {
 if (!namePattern.test(name)) return { state: 'invalid' };
 if (!reachable(connection)) return { state: 'unreachable' };
 try {
  const { response } = await manage(connection, `/api/webhooks/${encodeURIComponent(name)}${query(connection.profile)}`, { method: 'DELETE', timeout: 15000 });
  return { state: response.ok ? 'saved' : refusal(response) };
 } catch { return { state: 'unreachable' }; }
}
