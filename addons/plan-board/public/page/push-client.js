// This browser's push notifications for the Plan board's notifications (#1377, #1397, #4131): the switch in gtmworks's
// Settings › Your account and the page load's quiet renewal share the same registration, subscription and push route,
// which gtmworks answers with the Plan board on or off (#4439, lib/push-devices.mjs), so a browser allowed before the switch moved keeps its subscription and still receives notifications.
const webPush = () => typeof window !== 'undefined' && 'serviceWorker' in navigator && 'PushManager' in window && typeof PushManager !== 'undefined' && 'Notification' in window && typeof Notification !== 'undefined';
const rootOf = root => new URL(root, location.href);
const workerOf = root => new URL('sw.js', rootOf(root)).href;
const api = async (root, method, path, body) => {
  const answer = await fetch(new URL(`api/${path}`, rootOf(root)), {
    method, credentials: 'same-origin', cache: 'no-store',
    headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined,
  });
  if (!answer.ok) throw new Error(String(answer.status));
  return await answer.json();
};
const base64 = buffer => btoa(String.fromCharCode(...new Uint8Array(buffer))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** This browser's subscription to the person's notifications, if it has one. */
async function subscription(root) {
  const registration = await navigator.serviceWorker.getRegistration(workerOf(root));
  return registration ? registration.pushManager.getSubscription() : null;
}
/** A registration's worker once it is active (a page outside its scope waits for it here). */
function activated(registration) {
  const worker = registration.installing ?? registration.waiting ?? registration.active;
  if (!worker || worker.state === 'activated') return Promise.resolve();
  return new Promise((resolve, reject) => worker.addEventListener('statechange', () => {
    if (worker.state === 'activated') resolve();
    else if (worker.state === 'redundant') reject(new Error('The service worker was not installed.'));
  }));
}
/** Subscribes this browser with the install's push key and tells gtmworks, or with `refresh` only renews one already the person's. */
async function subscribe(root, refresh = false) {
  const registration = await navigator.serviceWorker.register(workerOf(root));
  await activated(registration);
  const { key } = await api(root, 'GET', 'push');
  let made = await registration.pushManager.getSubscription();
  let previous = null;
  if (made && made.options?.applicationServerKey && base64(made.options.applicationServerKey) !== key) { previous = made.endpoint; await made.unsubscribe(); made = null; }
  made ??= await registration.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: key });
  const renewal = refresh ? { refresh: true, ...previous ? { previous } : {} } : {};
  return (await api(root, 'PUT', 'push', { ...made.toJSON(), ...renewal })).subscribed === true;
}
/** What this device is, for the switch's words. */
export const pushDevice = () => ({
  phone: matchMedia('(pointer: coarse)').matches,
  installed: matchMedia('(display-mode: standalone)').matches || navigator.standalone === true,
  // An iPad's browser names itself a Mac's, and is told apart by its touch screen.
  apple: /iPhone|iPad|iPod/.test(navigator.userAgent) || (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1),
});
/** Whether notifications are on, off, blocked by the browser or unavailable here. */
export async function pushState(root) {
  if (!webPush()) return 'unavailable';
  if (Notification.permission === 'denied') return 'blocked';
  const made = await subscription(root).catch(() => null);
  if (!made || Notification.permission !== 'granted') return 'off';
  return await subscribe(root, true).catch(() => false) ? 'on' : 'off';
}
/** Turns notifications on (`true`) or off (`false`) in this browser; answers the state now. */
export async function setPush(root, on) {
  if (on) {
    const allowed = await Notification.requestPermission();
    if (allowed !== 'granted') return allowed === 'denied' ? 'blocked' : 'off';
    return await subscribe(root, false) ? 'on' : 'off';
  }
  const made = await subscription(root);
  if (made) {
    const { endpoint } = made;
    await made.unsubscribe();
    await api(root, 'DELETE', 'push', { endpoint });
  }
  return 'off';
}
/** A page load renews a browser that already allowed them, only when its subscription is the signed-in person's, and has it
 * take the service worker as it is now: a browser that opens no page of the Plan board would keep the old one (#4439). */
export async function refreshPush(root) {
  if (!webPush() || Notification.permission !== 'granted') return false;
  void navigator.serviceWorker.getRegistration(workerOf(root)).then(registration => registration?.update()).catch(() => {});
  return await subscription(root).then(made => Boolean(made) && subscribe(root, true)).catch(() => false);
}
