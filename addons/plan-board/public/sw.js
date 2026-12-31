// The Plan board's service worker (#1377): shows a person's notification on their desktop or phone when the browser's
// push brings it (push-out.mjs sends it, written in English), and opens its Plan card, under the Plan board's own
// address in gtmworks's frame, when they click it. It is served at the Add-on's root, so its scope is the Plan board.
// It shows an Administrator's alert too (#4439, lib/company-alert-push.mjs), with the Plan board on or off, and opens the
// page that puts its fault right, and that an Agent answered (#5081, lib/agent-answer-push.mjs), whose press opens the chat, and that a Member was mentioned in a Team chat (#5084); gtmworks itself answers this file and api/push (lib/push-devices.mjs).
// The frame's address is the Add-on's without its last part (/c/<slug>/plan/addon/ is shown at /c/<slug>/plan/).
const frame = () => self.registration.scope.replace(/addon\/$/, '');
/** An address of the Company itself that a push names (`message.open`), under /c/<slug>/ and nowhere else, or null. */
const companyPage = open => {
  if (typeof open !== 'string') return null;
  const root = frame().replace(/plan\/$/, '');
  try { const { href } = new URL(open, root); return href.startsWith(root) ? href : null; } catch { return null; }
};
/** The message of a Team chat a mention opens it at (#5084, lib/team-chat-mentions.mjs), or null. */
const messageOf = url => new URL(url).searchParams.get('message');
/** An Agent's answer in a chat (#5081, lib/agent-answer-push.mjs), by the tag its chat gives it. */
const ofChat = message => typeof message.tag === 'string' && message.tag.startsWith('chat-');
const api = path => new URL(`api/${path}`, self.registration.scope).href;

/** Whether an address of the Company is a chat with an Agent. */
const chatPage = url => /^\/c\/[^/]+\/(?:conversations|team)\/[^/]+$/.test(new URL(url).pathname);

/** Who the gate says is signed in to this browser, asked with its own cookies: their id, or null for nobody (an ended
 * session, a visitor) or a question that failed (offline). */
async function signedIn() {
  try {
    // A question that does not answer within a few seconds is one that failed: the push is shown all the same.
    const answer = await fetch(api('push'), { credentials: 'same-origin', cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(5000) });
    if (!answer.ok || !/json/.test(answer.headers.get('content-type') ?? '')) return null;
    const { person } = await answer.json();
    return typeof person === 'string' && person ? person : null;
  } catch { return null; }
}

/** The subscription a push for another person was sent to (`sent`, its endpoint, given to them at `made`, with the push's
 * `mark`) ended (#1799): the Add-on forgets its row while the row is still that registration of that person's
 * (`person`). The browser's own subscription is left alone: with no row nothing is sent to it, and one the bell has
 * given since to whoever is signed in now, even at the same address, stays theirs. */
function dropSubscription(sent, person, made, mark) {
  if (typeof sent !== 'string' || !sent || typeof made !== 'string' || typeof mark !== 'string') return Promise.resolve();
  return fetch(api('push'), { method: 'DELETE', credentials: 'same-origin', redirect: 'error', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ endpoint: sent, person, made, mark }), signal: AbortSignal.timeout(30000) });
}

/** The neutral line for a push that carries none (one sent before #1799). */
const neutralLine = 'New activity on the Plan board';

/** A notification the browser did not store (a rejection of its own, seen once in a run of fifty, #2101) is asked for once
 * more, the same tag replacing the first if it was stored after all; what failed is in the worker's console. */
async function show(title, options) {
  try { return await self.registration.showNotification(title, options); } catch (error) {
    console.error('showNotification failed', String(error));
    return self.registration.showNotification(title, options);
  }
}

// A push is shown as it was written only to the person it is for, while they are the one signed in to the browser
// (#1799). Anyone else, or no one, sees the neutral line, with no board, card or person in it, and a click opens the Plan
// board (an alert's, its page), where gtmworks asks for sign-in as usual. Another person signed in here ends the first one's subscription; a
// session that ended keeps it, so the person is told again once they sign back in.
self.addEventListener('push', event => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { message = {}; }
  if (!message || typeof message !== 'object') message = {};
  // English, as the interface is (ADR 0070); what it says reads in its own words' direction.
  const lang = 'en', dir = 'auto';
  const opens = companyPage(message.open);
  event.waitUntil((async () => {
    const meant = typeof message.for === 'string' && message.for ? message.for : null;
    const person = meant ? await signedIn() : null;
    if (meant && person === meant) {
      // Only an address a notification opens under the Plan board (page/note-path.js): a card's, at a comment of it or not; a
      // board's, at its requests to join or not; or its Review content, at a piece or not. A push written before #5006 names
      // the comment after `#`.
      const path = typeof message.path === 'string' && /^(?:c\/[0-9a-f-]{36}(?:(?:\?comment=|#comment-)[0-9a-f-]{36})?|b\/[0-9a-f-]{36}(?:\?requests|\/content(?:\?piece=[0-9a-f-]{36})?)?)$/i.test(message.path) ? message.path : '';
      const tag = typeof message.tag === 'string' ? message.tag : undefined;
      return show(String(message.title ?? ''), {
        // One of a chat with an Agent takes the place of the chat's last, and is told as a new one is (#5081).
        body: String(message.body ?? ''), tag, ...(ofChat(message) ? { renotify: true } : {}), lang, dir,
        data: { url: opens ?? new URL(path, frame()).href },
      });
    }
    // The neutral line is shown first; forgetting the first person's subscription never holds it back.
    const cleared = meant && person ? dropSubscription(message.endpoint, meant, message.made, message.mark).catch(() => {}) : null;
    await show(typeof message.neutral === 'string' && message.neutral ? message.neutral : neutralLine, {
      body: '', tag: ofChat(message) ? 'agent' : opens && messageOf(opens) ? 'mention' : opens ? 'alert' : 'plan-board', lang, dir, data: { url: opens ?? frame() },
    });
    await cleared;
  })());
});

// The browser or its push service gave this browser a new subscription, or ended the one it had: nothing sent to the old
// address arrives. The Add-on moves the row to the new address while the old one is still the signed-in person's, as a page
// load does when the install's key changed (page/push-client.js); one that is not theirs is given to nobody.
self.addEventListener('pushsubscriptionchange', event => {
  const old = event.oldSubscription;
  if (!old?.endpoint) return;
  event.waitUntil((async () => {
    const made = event.newSubscription ?? await self.registration.pushManager.getSubscription()
      ?? await self.registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: old.options.applicationServerKey });
    await fetch(api('push'), { method: 'PUT', credentials: 'same-origin', redirect: 'error', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...made.toJSON(), refresh: true, previous: old.endpoint }), signal: AbortSignal.timeout(30000) });
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data?.url || frame();
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    // A chat open in a tab is the one meant whatever its address holds after it (a message's place, a panel), and is told to
    // go to its newest message, or to the one a mention names (#5081, #5084, app/chat-told.ts).
    const chat = chatPage(url), { pathname } = new URL(url);
    const same = open.find(client => chat ? new URL(client.url).pathname === pathname : client.url === url);
    if (!same) return self.clients.openWindow(url);
    const message = messageOf(url);
    if (chat) same.postMessage({ gtmworks: 'newest', ...(message ? { message } : {}) });
    return same.focus();
  })());
});
