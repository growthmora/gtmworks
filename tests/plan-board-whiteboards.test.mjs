import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { after, before, test } from 'node:test';
import { planBoardServer } from '../addons/plan-board/app.mjs';
import { agentRole, guest, visitor } from '../addons/plan-board/contract.mjs';

// #5053 (ADR 0092): the Plan board's routes a whiteboard asks. Without a database: who reaches them. What each answers, the closed
// card, the card made once and the one gone are walked through the gate by whiteboards-work.spec.ts.
const key = randomBytes(32).toString('hex'); const company = '10000000-0000-0000-0000-000000000001'; const person = '20000000-0000-0000-0000-000000000001'; const asked = /** @type {any[]} */([]); const mine = ['cardPlaces', 'cardOnce', 'joinedCards']; let port = 0; /** @type {any} */ let addon;
const store = new Proxy(/** @type {any} */({ watch: () => () => {} }), { get: (target, name) => name in target ? target[name] : async (/** @type {any[]} */ ...given) => { if (mine.includes(String(name))) asked.push([name, ...given]); return name === 'cardPlaces' || name === 'joinedCards' ? [] : { id: 'x' }; } });
before(async () => { addon = planBoardServer({ key, store }); await new Promise(resolve => addon.listen(0, '127.0.0.1', () => resolve(null))); port = addon.address().port; }); after(() => { addon?.closeAllConnections(); addon?.close(); });
const ask = (/** @type {string} */ method, /** @type {string} */ path, /** @type {string} */ role, body = {}, who = person) => fetch(`http://127.0.0.1:${port}/api/whiteboards/${path}`, { method, headers: { 'x-gtmworks-gate': key, 'x-gtmworks-company': company, 'x-gtmworks-role': role, ...who ? { 'x-gtmworks-person': who } : {}, 'x-forwarded-prefix': '/c/rs-learning/plan/addon', ...method === 'GET' ? {} : { 'content-type': 'application/json' } }, body: method === 'GET' ? undefined : JSON.stringify(body) });

test('a Member asks where a card may go, for a card once by a key, and how many cards are going in one request', async () => {
 asked.length = 0; assert.equal((await ask('GET', 'places', 'contributor')).status, 200); assert.equal((await ask('POST', 'cards', 'contributor', { request: 'k', list: 'l', name: 'Flyers' })).status, 201); assert.equal((await ask('POST', 'joined', 'viewer', { cards: ['a', 'b'] })).status, 200);
 assert.deepEqual(asked.map(([name]) => name), ['cardPlaces', 'cardOnce', 'joinedCards']); assert.equal(asked[0][1].person, person); assert.deepEqual(asked[2][2], ['a', 'b']);
});
test('a Guest of the Plan board, a visitor and an Agent open no whiteboard, so nothing is asked for them', async () => {
 asked.length = 0; for (const role of [guest, visitor, agentRole]) for (const [method, path] of [['GET', 'places'], ['POST', 'cards'], ['POST', 'joined']]) { const said = await ask(method, path, role, { cards: [] }, role === visitor ? '' : person); assert.ok(said.status >= 400, `${role} ${path} ${said.status}`); } assert.deepEqual(asked, []);
});
