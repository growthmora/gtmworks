import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busyOf } from '../addons/plan-board/public/page/settled.js';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #3166: a write whose request never settles keeps every write queued behind it waiting (board.js's `write`, ADR 0064), so
// the page's `api` gives a write a limit (`writeLimit`, shared.js): one not answered by then counts as lost, and the board
// is read again as after a refusal, since a lost write may still have been saved. The page's clock is the test's (`clock`),
// so the limit is met at once, and the value is the page's own name, not a number here.

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }), { clock: true });
const board = await page.module('board');
const { writeLimit } = await page.module('shared');
const canvas = page.document.getElementById('canvas');

const cardOf = (id, name) => ({ id, name, list: 'l1', position: 16384, members: [], labels: [], checklists: [], attachments: [], stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '' });
const boardRead = { id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [cardOf('c1', 'Shoot the launch'), cardOf('c2', 'Edit the second cut')] }], archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] };

test('a write the API never answers counts as lost at its limit: the write after it is sent and the board is read again (#3166)', { timeout: 10000 }, async () => {
  board.load();
  page.open('GET', 'boards/b1')[0].answer(boardRead);
  await drawn();
  assert.equal(canvas.getAttribute('aria-busy'), 'false', 'the board is settled before the writes');

  // Two writes: the first is never answered, and the second waits its turn behind it.
  const lost = board.write('PATCH', 'cards/c1', { name: 'Shoot' });
  const next = board.write('PATCH', 'cards/c2', { name: 'Edit' });
  await drawn();
  assert.equal(page.open('PATCH', 'cards/c1').length, 1, 'the first write is sent');
  assert.equal(page.open('PATCH', 'cards/c2').length, 0, 'the write after it waits its turn');
  assert.equal(canvas.getAttribute('aria-busy'), 'true', 'they hold the board busy');

  // The page's clock moves past the limit: the first counts as lost, and the second is sent behind it.
  page.advance(writeLimit);
  await drawn();
  assert.equal(page.open('PATCH', 'cards/c2').length, 1, 'the write after a lost one goes on');
  assert.equal(await lost, null, 'a lost write is its caller\'s null, as a refusal');

  page.open('PATCH', 'cards/c2')[0].answer({ id: 'c2', name: 'Edit' });
  assert.deepEqual(await next, { id: 'c2', name: 'Edit' });
  const again = page.open('GET', 'boards/b1');
  assert.equal(again.length, 1, 'the board is read again, as after a refusal');
  again[0].answer(boardRead);
  await drawn();
  page.advance(0);
  assert.equal(busyOf('board'), 'false', 'the regions the writes held stop being busy');
  assert.equal(canvas.getAttribute('aria-busy'), 'false');
});

test('a write answered inside its limit is saved as it was, and nothing is read after it (#3166)', { timeout: 10000 }, async () => {
  const saved = board.write('PATCH', 'cards/c1', { name: 'Shoot the launch' });
  await drawn();
  const patch = page.open('PATCH', 'cards/c1')[0];
  page.advance(writeLimit - 1);
  await drawn();
  assert.equal(patch.answered, false, 'a slow answer inside the limit is still waited for');
  patch.answer({ id: 'c1', name: 'Shoot the launch' });
  assert.deepEqual(await saved, { id: 'c1', name: 'Shoot the launch' });
  page.advance(0);
  assert.equal(page.open('GET', 'boards/b1').length, 0, 'nothing is read again');
  assert.equal(busyOf('board'), 'false', 'the board is settled once its answer is drawn');
});
