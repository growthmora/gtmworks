import { test } from 'node:test';
import assert from 'node:assert/strict';
import { busyOf } from '../addons/plan-board/public/page/settled.js';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #3166: a write whose request never settles keeps every write queued behind it waiting (board.js's `write`, ADR 0064), so
// the page's `api` gives a write of that queue a limit (`writeLimit`, shared.js): one not answered by then counts as lost,
// and the board is read again as after a refusal, since a lost write may still have been saved. The page's clock is the
// test's (`clock`), so the limit is met at once, and the value is the page's own name, not a number here. A write made for
// the person alone (an import) holds no queue and is not cut (CodeRabbit's architecture review of #3166).

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }), { clock: true });
const board = await page.module('board');
const changes = await page.module('changes');
const shared = await page.module('shared');
const canvas = page.document.getElementById('canvas');
const { writeLimit } = shared;

const cardOf = (id, name) => ({ id, name, list: 'l1', position: 16384, members: [], labels: [], checklists: [], attachments: [], stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '' });
const boardRead = (shoot = 'Shoot the launch', lastChange = 1) => ({ id: 'b1', name: 'Plan', closed: false, lastChange, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [cardOf('c1', shoot), cardOf('c2', 'Edit the second cut')] }], archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] });

test('a write the API never answers counts as lost at its limit: the write after it is sent and the board is read again (#3166)', { timeout: 10000 }, async () => {
  board.load();
  page.open('GET', 'boards/b1')[0].answer(boardRead());
  await drawn();
  assert.equal(canvas.getAttribute('aria-busy'), 'false', 'the board is settled before the writes');

  // Two writes: the first is never answered, and the second waits its turn behind it.
  const lost = board.write('PATCH', 'cards/c1', { name: 'Shoot it' });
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
  again[0].answer(boardRead());
  await drawn();
  page.advance(0);
  assert.equal(busyOf('board'), 'false', 'the regions the writes held stop being busy');
  assert.equal(canvas.getAttribute('aria-busy'), 'false');

  // The lost write was saved after that read: its change comes back marked as this page's, and the board is read again
  // for it rather than taken as one the page already drew.
  changes.received({ id: 2, own: true, entry: { kind: 'card.renamed', card: 'c1', after: { name: 'Shoot it' } } });
  await drawn();
  assert.equal(page.open('GET', 'boards/b1').length, 1, 'the board is read again for a lost write\'s own change');
  page.open('GET', 'boards/b1')[0].answer(boardRead('Shoot it', 2));
  await drawn();
  assert.ok(textOf(canvas).includes('Shoot it'), 'the board holds what the lost write saved');
  page.advance(0);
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

test('a write whose headers came and whose body the limit cut counts as lost, not as a success with nothing in it (#3166)', { timeout: 10000 }, async () => {
  const cut = board.write('PATCH', 'cards/c2', { name: 'Edit the second cut' });
  await drawn();
  const patch = page.open('PATCH', 'cards/c2')[0];
  patch.answerHeaders();
  await drawn();
  page.advance(writeLimit);
  await drawn();
  assert.equal(await cut, null, 'the body the limit cut is a lost write');
  const again = page.open('GET', 'boards/b1');
  assert.equal(again.length, 1, 'the board is read again, as after a refusal');
  again[0].answer(boardRead('Shoot the launch', 3));
  await drawn();
  page.advance(0);
  assert.equal(canvas.getAttribute('aria-busy'), 'false');
});

test('a write whose 201 the network cut after its headers counts as lost, and one answered whole with an empty body is saved as before (#3613)', { timeout: 10000 }, async () => {
  const cut = board.write('PATCH', 'cards/c2', { name: 'Edit the second cut' });
  await drawn();
  page.open('PATCH', 'cards/c2')[0].answerCut();
  assert.equal(await cut, null, 'a body cut short is a lost write, never a success with nothing in it');
  const again = page.open('GET', 'boards/b1');
  assert.equal(again.length, 1, 'the board is read again, as after a lost write');
  again[0].answer(boardRead('Shoot the launch', 4));
  await drawn();
  page.advance(0);

  const empty = board.write('PATCH', 'cards/c2', { name: 'Edit the second cut' });
  await drawn();
  page.open('PATCH', 'cards/c2')[0].answerEmpty();
  assert.deepEqual(await empty, {}, 'a write answered with no words of its own is saved');
  page.advance(0);
  assert.equal(page.open('GET', 'boards/b1').length, 0, 'nothing is read again');
});

test('a write made outside the board\'s queue whose body is cut is answered as saved and marked cut for its caller to read back (#3613, #3618)', { timeout: 10000 }, async () => {
  const visibility = shared.api('PATCH', 'boards/b1', { visibility: 'public' });
  await drawn();
  page.open('PATCH', 'boards/b1')[0].answerCut(200);
  const answered = await visibility;
  assert.deepEqual(Object.keys(answered), [], 'the write is taken as answered, with nothing in it to draw');
  assert.equal(shared.cutShort(answered), true, 'and marked cut, so a caller that draws what it made reads it back');
  page.advance(0);
  assert.equal(page.open('GET', 'boards/b1').length, 0, 'the board\'s queue reads nothing again for it');

  const empty = shared.api('PATCH', 'boards/b1', { visibility: 'company' });
  await drawn();
  page.open('PATCH', 'boards/b1')[0].answerEmpty();
  assert.equal(shared.cutShort(await empty), false, 'a body read whole and empty is no cut one');
});

test('a write whose answer its caller cannot use counts as lost before it is counted or drawn (#3613)', { timeout: 10000 }, async () => {
  const half = board.write('POST', 'cards/c1/comments', { body: 'Ready', request: 'k' }, { usable: made => typeof made?.id === 'string' });
  await drawn();
  page.open('POST', 'cards/c1/comments')[0].answer({ card: 'c1' }, 201);
  assert.equal(await half, null, 'an answer without what its caller draws is its caller\'s null');
  const again = page.open('GET', 'boards/b1');
  assert.equal(again.length, 1, 'the board is read again, as after a lost write');
  again[0].answer(boardRead('Shoot the launch', 5));
  await drawn();
  page.advance(0);
});

test('a write made for the person alone, an import, is not cut at the queue\'s limit (#3166)', { timeout: 10000 }, async () => {
  const imported = shared.api('POST', 'imports/preview', { exported: {} });
  await drawn();
  const request = page.open('POST', 'imports/preview')[0];
  page.advance(writeLimit * 2);
  await drawn();
  assert.equal(request.answered, false, 'no write waits behind it, and its answer may be the only copy of what it made');
  request.answer({ name: 'Plan' });
  assert.deepEqual(await imported, { name: 'Plan' });
});
