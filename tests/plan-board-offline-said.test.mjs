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
