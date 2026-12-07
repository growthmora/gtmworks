// The Plan board's service worker (#1377): shows a person's notification on their desktop or phone when the browser's
// push brings it (push-out.mjs sends it, written in their language), and opens its Plan card, under the Plan board's own
// address in gtmworks's frame, when they click it. It is served at the Add-on's root, so its scope is the Plan board.
// The frame's address is the Add-on's without its last part (/c/<slug>/plan/addon/ is shown at /c/<slug>/plan/).
const frame = () => self.registration.scope.replace(/addon\/$/, '');
const api = path => new URL(`api/${path}`, self.registration.scope).href;

/** Who the gate says is signed in to this browser, asked with its own cookies: their id, or null for nobody (an ended
 * session, a visitor) or a question that failed (offline). */
async function signedIn() {
  try {
    const answer = await fetch(api('me'), { credentials: 'same-origin', cache: 'no-store', redirect: 'error' });
    if (!answer.ok || !/json/.test(answer.headers.get('content-type') ?? '')) return null;
    const { person } = await answer.json();
    return typeof person === 'string' && person ? person : null;
  } catch { return null; }
}

/** The subscription a push for another person was sent to (`sent`, its endpoint, with the push's `mark`) ended (#1799):
 * the Add-on forgets its row while the row is still that person's (`person`), and only then does the browser stop it,
 * when it still holds it. A subscription the person signed in now has since made theirs, even at the same address (the
 * bell gives the browser's subscription to whoever allows it), is kept, in the Add-on and in the browser. */
async function dropSubscription(sent, person, mark) {
  if (typeof sent !== 'string' || !sent || typeof mark !== 'string') return;
  const answer = await fetch(api('push'), { method: 'DELETE', credentials: 'same-origin', redirect: 'error', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ endpoint: sent, person, mark }) });
  if (!answer.ok || !(await answer.json().catch(() => ({}))).forgotten) return;
  const held = await self.registration.pushManager.getSubscription().catch(() => null);
  if (held && held.endpoint === sent) await held.unsubscribe().catch(() => false);
}

/** The neutral line in the push's language, for a push that carries none (one sent before #1799). */
const neutralLine = { en: 'New activity on the Plan board', ar: 'فيه جديد على بورد الخطة' };

// A push is shown as it was written only to the person it is for, while they are the one signed in to the browser
// (#1799). Anyone else, or no one, sees the neutral line, with no board, card or person in it, and a click opens the Plan
// board, where the gate asks for sign-in as usual. Another person signed in here ends the first one's subscription; a
// session that ended keeps it, so the person is told again once they sign back in.
self.addEventListener('push', event => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { message = {}; }
  if (!message || typeof message !== 'object') message = {};
  const lang = message.lang === 'ar' ? 'ar' : 'en';
  const dir = lang === 'ar' ? 'rtl' : 'ltr';
  event.waitUntil((async () => {
    const meant = typeof message.for === 'string' && message.for ? message.for : null;
    const person = meant ? await signedIn() : null;
    if (meant && person === meant) {
      // Only an address under the Plan board: a card's or a board's.
      const path = typeof message.path === 'string' && /^[bc]\/[0-9a-f-]{36}$/i.test(message.path) ? message.path : '';
      return self.registration.showNotification(String(message.title ?? ''), {
        body: String(message.body ?? ''), tag: typeof message.tag === 'string' ? message.tag : undefined, lang, dir,
        data: { url: new URL(path, frame()).href },
      });
    }
    if (meant && person) await dropSubscription(message.endpoint, meant, message.mark).catch(() => {});
    return self.registration.showNotification(typeof message.neutral === 'string' && message.neutral ? message.neutral : neutralLine[lang], {
      body: '', tag: 'plan-board', lang, dir, data: { url: frame() },
    });
  })());
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  const url = event.notification.data?.url || frame();
  event.waitUntil((async () => {
    const open = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const same = open.find(client => client.url === url);
    if (same) return same.focus();
    return self.clients.openWindow(url);
  })());
});
