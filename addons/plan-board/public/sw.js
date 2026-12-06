// The Plan board's service worker (#1377): shows a person's notification on their desktop or phone when the browser's
// push brings it (push-out.mjs sends it, written in their language), and opens its Plan card, under the Plan board's own
// address in gtmworks's frame, when they click it. It is served at the Add-on's root, so its scope is the Plan board.
// The frame's address is the Add-on's without its last part (/c/<slug>/plan/addon/ is shown at /c/<slug>/plan/).
const frame = () => self.registration.scope.replace(/addon\/$/, '');

self.addEventListener('push', event => {
  let message = {};
  try { message = event.data ? event.data.json() : {}; } catch { message = {}; }
  // Only an address under the Plan board: a card's or a board's.
  const path = typeof message.path === 'string' && /^[bc]\/[0-9a-f-]{36}$/i.test(message.path) ? message.path : '';
  event.waitUntil(self.registration.showNotification(String(message.title ?? ''), {
    body: String(message.body ?? ''), tag: typeof message.tag === 'string' ? message.tag : undefined,
    lang: message.lang === 'ar' ? 'ar' : 'en', dir: message.lang === 'ar' ? 'rtl' : 'ltr',
    data: { url: new URL(path, frame()).href },
  }));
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
