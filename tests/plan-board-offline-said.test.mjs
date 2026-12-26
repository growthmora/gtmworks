import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #4194: a change made while the connection is down is not saved, and the person is told so: the board read that fails after
// it never says something else in its place. The board's page in node, its clock the test's.
const { en } = cataloguesOf('addons/plan-board/messages');
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }), { clock: true });
const board = await page.module('board');
const said = () => page.document.getElementById('status').textContent;
const boardRead = (lastChange = 1) => ({ id: 'b1', name: 'Plan', closed: false, lastChange, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [] }], archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] });
const read = () => page.open('GET', 'boards/b1')[0];

test('offline, a change that was not saved stays said while the board cannot be read, and the page asks for no reload (#4194)', async () => {
  board.load();
  read().answer(boardRead());
  await drawn();
  const kept = board.write('PATCH', 'cards/c1', { name: 'Shoot it' });
  await drawn();
  page.open('PATCH', 'cards/c1')[0].drop();
  assert.equal(await kept, null);
  await drawn();
  read().drop();
  await drawn();
  assert.equal(said(), en.saveFailedAway);
  // The reads that follow fail too, and say nothing over it.
  for (let n = 0; n < 3; n++) { page.advance(60_000); await drawn(); read().drop(); await drawn(); assert.equal(said(), en.saveFailedAway); }
  // Back: the board is what was saved, with no reload.
  page.advance(60_000);
  await drawn();
  read().answer(boardRead(2));
  await drawn();
  assert.ok(textOf(page.document.getElementById('canvas')).includes('Doing'));
  // A read alone that fails says the board keeps trying, once.
  board.load();
  read().drop();
  await drawn();
  assert.equal(said(), en.boardBehind);
  assert.doesNotMatch(`${en.boardBehind} ${en.saveFailedAway}`, /reload/i);
});

test('while the browser is offline nothing is sent: what is changed stays on the board, and is saved in its order once the server answers (#5231)', async () => {
  board.load();
  read().answer(boardRead(3));
  await drawn();
  navigator.onLine = false;
  const first = board.write('POST', 'lists/l1/cards', { name: 'Call the roaster' });
  let saved = '';
  const second = board.write('PATCH', () => `cards/${saved}`, () => ({ due: '2026-12-30' }));
  first.then(made => { saved = made?.id; });
  await drawn();
  assert.equal(said(), en.savedOnceConnected);
  assert.deepEqual([...page.open('POST', 'lists/l1/cards'), ...page.open('PATCH', 'cards/')], []);
  // Nothing is said to be on its way for as long as that lasts, and the board is not read over what waits.
  assert.equal(page.document.getElementById('canvas').getAttribute('aria-busy'), 'false');
  board.load();
  await drawn();
  assert.deepEqual(page.open('GET', 'boards/b1'), []);
  // The network is back a moment before the server is reached: nothing is sent on the word of the browser alone.
  navigator.onLine = true;
  dispatchEvent(new Event('online'));
  await drawn();
  page.open('GET', 'me')[0].drop();
  await drawn();
  assert.deepEqual(page.open('POST', 'lists/l1/cards'), []);
  page.advance(60_000);
  await drawn();
  page.open('GET', 'me')[0].answer({ id: 'p1' });
  await drawn();
  // One after another, the second naming what the first was saved as.
  assert.deepEqual(page.open('PATCH', 'cards/'), []);
  page.open('POST', 'lists/l1/cards')[0].answer({ id: 'c9' });
  assert.equal((await first).id, 'c9');
  await drawn();
  page.open('PATCH', 'cards/c9')[0].answer({ entries: 1 });
  await second;
  await drawn();
  page.advance(0);
  await drawn();
  // Then the board is read again, for what others changed meanwhile.
  read().answer(boardRead(5));
  await drawn();
  assert.equal(page.document.getElementById('canvas').getAttribute('aria-busy'), 'false');
});
