import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cardOf, guardedLookup, nextHop, pictureAddress, publicAddress, readableAddress, readLinkCard } from '../lib/link-card.mjs';

// #1489: a link card's words are read by the server from a public page alone, never from the install's own network.

test('only a public address is reached', () => {
 for (const inside of ['127.0.0.1', '10.1.2.3', '172.20.0.1', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '::1', 'fd00::1', 'fe80::1', '::ffff:127.0.0.1', '::7f00:1', '::ffff:0:7f00:1'])
  assert.equal(publicAddress(inside), false, inside);
 for (const outside of ['93.184.216.34', '1.1.1.1', '2606:4700:4700::1111']) assert.equal(publicAddress(outside), true, outside);
});

test('an address that is not a public web page on its usual port is refused', () => {
 for (const refused of ['http://127.0.0.1/', 'http://[::1]/', 'http://localhost/', 'http://db/', 'http://printer.local/', 'https://example.com:8443/', 'ftp://example.com/', 'https://a:b@example.com/', 'file:///etc/passwd'])
  assert.equal(readableAddress(refused), null, refused);
 assert.equal(readableAddress('https://example.com/a')?.href, 'https://example.com/a');
});

test('a name that resolves inside the network is refused when connecting', async () => {
 const resolve = answer => (_host, _options, done) => done(null, answer);
 const ask = lookup => new Promise(done => guardedLookup(lookup)('example.com', {}, (error, address) => done({ error, address })));
 assert.equal((await ask(resolve([{ address: '10.0.0.5', family: 4 }]))).error.code, 'EREFUSED');
 assert.equal((await ask(resolve([{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }]))).error.code, 'EREFUSED');
 assert.equal((await ask(resolve([{ address: '93.184.216.34', family: 4 }]))).address, '93.184.216.34');
});

test('readLinkCard reads nothing from an address inside', async () => {
 for (const inside of ['http://127.0.0.1/', 'http://[::1]/', 'http://localhost/', 'http://169.254.169.254/latest/meta-data/']) assert.equal(await readLinkCard(inside), null, inside);
});

test("a page's card is its Open Graph words, else its title; a picture only from its own site", () => {
 const at = new URL('https://www.brewtrade.example/rtd');
 const card = cardOf('<head><title>Fallback</title><meta property="og:title" content="Launch &amp; week"><meta name="description" content="Five launches."><meta property="og:image" content="/p.jpg"></head><body>…', at);
 assert.deepEqual(card, { title: 'Launch & week', description: 'Five launches.', site: 'brewtrade.example', image: 'https://www.brewtrade.example/p.jpg' });
 assert.equal(cardOf('<title>T</title><meta property="og:image" content="https://tracker.example/p.jpg">', at).image, null);
 assert.equal(cardOf('<title>Only a title</title>', at).title, 'Only a title');
 assert.equal(cardOf('<title>Only a title</title>', at).image, null);
});

test("a page's head is read in one pass: a head of unclosed tags costs no more than its length", () => {
 const at = new URL('https://slow.example/');
 for (const head of ['<meta '.repeat(43690), '<title'.repeat(43690), `<meta ${'a'.repeat(262000)}>`, `<title>${'<title>'.repeat(37000)}`]) {
  const started = performance.now();
  cardOf(head, at);
  assert.ok(performance.now() - started < 500, `${head.slice(0, 12)}… took ${Math.round(performance.now() - started)} ms`);
 }
 assert.equal(cardOf('<meta property="og:title" content="One"><meta property="og:title" content="Two">', at).title, 'One');
});

test("a page's picture reaches the browser as the picture itself, never as an address it would ask", () => {
 const png = Buffer.from('89504e470d0a1a0a', 'hex');
 assert.equal(pictureAddress({ type: 'image/png', body: png }), `data:image/png;base64,${png.toString('base64')}`);
 assert.equal(pictureAddress({ type: 'image/jpeg; charset=binary', body: png }), `data:image/jpeg;base64,${png.toString('base64')}`);
 for (const type of ['image/svg+xml', 'text/html', '']) assert.equal(pictureAddress({ type, body: png }), null, type);
 assert.equal(pictureAddress({ type: 'image/png', body: Buffer.alloc(0) }), null);
 assert.equal(pictureAddress({ type: 'image/png', body: Buffer.alloc(512 * 1024 + 1) }), null);
});

test('a redirect is followed only to a readable address on the same site; a malformed one ends the card', () => {
 const at = new URL('https://www.brewtrade.example/a');
 assert.equal(nextHop('/b', at, 'brewtrade.example')?.href, 'https://www.brewtrade.example/b');
 assert.equal(nextHop('https://shop.brewtrade.example/c', at, 'brewtrade.example')?.href, 'https://shop.brewtrade.example/c');
 for (const away of ['https://tracker.example/', 'http://[', 'http://127.0.0.1/', 'https://brewtrade.example:8443/']) assert.equal(nextHop(away, at, 'brewtrade.example'), null, away);
});
