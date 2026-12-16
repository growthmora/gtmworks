import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Duplex } from 'node:stream';
import { webRole } from '../lib/web-role.mjs';
import { webUpgrades } from '../lib/web-upgrades.mjs';
import { screenStreamPath } from '../lib/screen-stream.mjs';
import { boardStreamPath } from '../lib/board-stream.mjs';
import { engineSocket } from '../lib/engine/transport.mjs';
import { checkSettings } from '../lib/settings.mjs';

// #3523: a web process is the owner (the default, the install's one web process) or a page process, a candidate warmed
// beside the owner that serves only pages. A page process holds no state: it opens no Engine socket (the Turns', the
// Screen's, a board's), takes no WebSocket and resumes nothing at its start, so the owner keeps every stateful piece
// for both generations.

test('a web process is the owner unless it is told it is a page process; any other role stops it', () => {
  assert.equal(webRole({}), 'owner');
  assert.equal(webRole({ GTMWORKS_WEB_ROLE: '' }), 'owner');
  assert.equal(webRole({ GTMWORKS_WEB_ROLE: 'owner' }), 'owner');
  assert.equal(webRole({ GTMWORKS_WEB_ROLE: 'page' }), 'page');
  assert.throws(() => webRole({ GTMWORKS_WEB_ROLE: 'Page' }), /GTMWORKS_WEB_ROLE/);
  const production = { NODE_ENV: 'production', NEXT_PUBLIC_SUPABASE_URL: 'https://db.example.com', NEXT_PUBLIC_SUPABASE_ANON_KEY: 'anon', SUPABASE_SERVICE_ROLE_KEY: 'service', WEBHOOK_ENCRYPTION_KEY: Buffer.alloc(32, 1).toString('base64'), APP_ORIGIN: 'https://app.example.com' };
  assert.doesNotThrow(() => checkSettings(production));
  assert.doesNotThrow(() => checkSettings({ ...production, GTMWORKS_WEB_ROLE: 'page' }));
  assert.throws(() => checkSettings({ ...production, GTMWORKS_WEB_ROLE: 'worker' }), /GTMWORKS_WEB_ROLE must be owner or page/);
});

test('a page process refuses every upgrade, the Screen\'s and the board\'s included, calls no handler and closes each refused connection', async () => {
  const taken = [];
  const socket = () => { const written = []; const duplex = new Duplex({ read() {}, write(chunk, _encoding, done) { written.push(String(chunk)); done(); } }); return { duplex, written }; };
  const asked = path => new URL(path, 'http://gtmworks');
  const route = webUpgrades({ dev: false, page: true, streams: {
    [screenStreamPath]: () => { taken.push('screen'); },
    [boardStreamPath]: () => { taken.push('board'); },
  }, dashboard: () => { taken.push('dashboard'); }, planBoard: () => { taken.push('plan board'); } });
  for (const path of [`${screenStreamPath}?agent=a`, `${boardStreamPath}?company=c`, '/c/rs-learning/hermes/api/ws', '/c/rs-learning/plan/addon/live?board=b', '/_next/webpack-hmr']) {
    const { duplex, written } = socket();
    assert.equal(route(asked(path), /** @type {any} */ ({}), duplex, Buffer.alloc(0)), true, path);
    // The client may keep its sending side open: the refused connection is still destroyed once the answer is written.
    await new Promise(resolve => setImmediate(resolve));
    assert.match(written.join(''), /^HTTP\/1\.1 421 Misdirected Request\r\n/, path);
    assert.equal(duplex.destroyed, true, path);
  }
  assert.deepEqual(taken, []);
});

test('a page process holds no Engine socket, yet makes a call of one answer as the owner does', () => {
  const connection = { address: 'http://127.0.0.1:9', key: 'engine-key' };
  const before = process.env.GTMWORKS_WEB_ROLE;
  try {
    process.env.GTMWORKS_WEB_ROLE = 'page';
    assert.throws(() => engineSocket(connection, { path: '/api/ws' }), error => error.cause === 'notAllowed' && error.sent === false);
    // One call and its answer (the Screen's state, a Bot's marking) is the request's own work, not the install's state.
    const call = engineSocket(connection, { path: '/api/ws', call: true });
    call.addEventListener('error', () => {});
    call.close();
    delete process.env.GTMWORKS_WEB_ROLE;
    const socket = engineSocket(connection, { path: '/api/ws' });
    socket.addEventListener('error', () => {});
    socket.close();
  } finally {
    if (before === undefined) delete process.env.GTMWORKS_WEB_ROLE; else process.env.GTMWORKS_WEB_ROLE = before;
  }
});
