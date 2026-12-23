import { test } from 'node:test';
import assert from 'node:assert/strict';
import { pushState, refreshPush, setPush } from '../addons/plan-board/public/page/push-client.js';

// #4131: the browser notifications switch in Settings › Your account and the page load's quiet renewal share this
// browser's push subscription and the Add-on's push routes. No browser here: the APIs are a small fake with the shape
// the browser gives them, and the calls and their outcomes are asserted.
const root = 'https://gtm.example/c/rs-learning/plan/addon/';
const keyBytes = new Uint8Array([1, 2, 3]);
const key = 'AQID';
const subscriptionOf = () => {
  let endpoint = 'https://push.invalid/send/one';
  const made = { endpoint, options: { applicationServerKey: keyBytes }, toJSON: () => ({ endpoint, keys: { p256dh: 'point', auth: 'auth' } }), unsubscribe: async () => { made.gone = true; return true; } };
  return made;
};
/** A browser with the push APIs, or without them when `hasApi` is false. */
function aBrowser({ permission = 'default', hasApi = true, existing = null, subscribed = true } = {}) {
  const calls = [];
  const updates = [];
  let held = existing;
  const registration = {
    installing: null, waiting: null, active: { state: 'activated' }, update: async () => { updates.push('asked'); },
    pushManager: {
      getSubscription: async () => held && !held.gone ? held : null,
      subscribe: async options => {
        assert.deepEqual(options, { userVisibleOnly: true, applicationServerKey: key });
        held = subscriptionOf();
        held.options = { applicationServerKey: keyBytes };
        return held;
      },
    },
  };
  Object.defineProperty(globalThis, 'location', { value: new URL(root), configurable: true });
  globalThis.window = globalThis;
  globalThis.matchMedia = () => ({ matches: false });
  Object.defineProperty(globalThis, 'navigator', { value: { userAgent: 'test', maxTouchPoints: 0, serviceWorker: { register: async () => registration, getRegistration: async () => held ? registration : undefined } }, configurable: true });
  if (hasApi) {
    globalThis.Notification = { permission, requestPermission: async () => 'granted' };
    globalThis.PushManager = function PushManager() {};
  } else {
    delete globalThis.Notification;
    delete globalThis.PushManager;
  }
  globalThis.fetch = async (url, init = {}) => {
    const path = new URL(url).pathname.replace('/c/rs-learning/plan/addon/api/', '');
    const body = init.body ? JSON.parse(init.body) : undefined;
    calls.push({ method: init.method ?? 'GET', path, ...body === undefined ? {} : { body } });
    const answer = path === 'push' && (init.method ?? 'GET') === 'GET' ? { key }
      : path === 'push' && init.method === 'DELETE' ? { subscribed: false }
      : path === 'push' && init.method === 'PUT' ? { subscribed: body.refresh ? subscribed : true }
      : {};
    return { ok: true, status: 200, json: async () => answer };
  };
  return { calls, subscription: () => held && !held.gone ? held : null, registration, updates };
}

test('a browser that cannot show notifications is unavailable, and one that blocks them is blocked', async () => {
  aBrowser({ hasApi: false });
  assert.equal(await pushState(root), 'unavailable');
  aBrowser({ permission: 'denied' });
  assert.equal(await pushState(root), 'blocked');
});

test('a browser already allowed is on and refreshed on load without turning it on again', async () => {
  const browser = aBrowser({ permission: 'granted', existing: subscriptionOf() });
  assert.equal(await pushState(root), 'on');
  assert.deepEqual(browser.calls, [{ method: 'GET', path: 'push' }, { method: 'PUT', path: 'push', body: { endpoint: 'https://push.invalid/send/one', keys: { p256dh: 'point', auth: 'auth' }, refresh: true } }]);
  browser.calls.length = 0;
  assert.equal(await refreshPush(root), true);
  // It takes the service worker as it is now, for a browser that opens no page of the Plan board (#4439).
  assert.deepEqual(browser.updates, ['asked']);
  assert.deepEqual(browser.calls.at(-1), { method: 'PUT', path: 'push', body: { endpoint: 'https://push.invalid/send/one', keys: { p256dh: 'point', auth: 'auth' }, refresh: true } });
  // Another person signed in on the same browser: the Add-on answers that it is not theirs, and the switch is off.
  const other = aBrowser({ permission: 'granted', existing: subscriptionOf(), subscribed: false });
  assert.equal(await pushState(root), 'off');
  assert.equal(await refreshPush(root), false);
  assert.equal(other.subscription()?.gone, undefined, 'their subscription is left alone');
});

test('the switch turns notifications off, unsubscribes the browser and tells the Add-on, and turns them on again', async () => {
  const browser = aBrowser({ permission: 'granted', existing: subscriptionOf() });
  const existing = browser.subscription();
  assert.equal(await setPush(root, false), 'off');
  assert.ok(existing.gone, 'the browser is unsubscribed first');
  assert.deepEqual(browser.calls, [{ method: 'DELETE', path: 'push', body: { endpoint: 'https://push.invalid/send/one' } }]);
  assert.equal(browser.subscription(), null);
  browser.calls.length = 0;
  assert.equal(await setPush(root, true), 'on');
  assert.deepEqual(browser.calls, [{ method: 'GET', path: 'push' }, { method: 'PUT', path: 'push', body: { endpoint: 'https://push.invalid/send/one', keys: { p256dh: 'point', auth: 'auth' } } }]);
});
