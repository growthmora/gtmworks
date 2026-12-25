import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #5156: a read of the open card's history that is never answered kept the card busy for ever and said nothing. Each has
// the page's limit on a read (`readLimit`, shared.js): one not answered whole by then failed, so the card says so, settles
// and offers the read again. The page's clock is the test's (`clock`), so the limit is met at once.

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }), { clock: true });
const board = await page.module('board'), card = await page.module('card'), comments = await page.module('comments');
const { busyOf } = await page.module('settled');
const { readLimit } = await page.module('shared');
const failed = 'Couldn’t load this card’s history.';
const linked = '00000000-0000-4000-8000-000000000001';
const reads = () => page.open('GET', /^cards\/c1\/history/);
const history = (said, cursor = null) => ({ card: 'c1', comments: [{ id: `m-${said}`, body: said, person: { id: 'p1', name: 'Mona' }, madeAt: '2026-12-12T10:00:00Z', reactions: [] }], activity: [], runs: [], cursor, entriesBefore: null });
const press = selector => comments.historyBox.querySelector(selector).click();
const shown = () => textOf(comments.historyBox);
const pass = async ms => { page.advance(ms); await drawn(); };

board.load();
page.open('GET', 'boards/b1')[0].answer({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [{ id: 'c1', name: 'Shoot the launch', list: 'l1', position: 16384, members: [], labels: [], checklists: [], attachments: [], stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '' }] }], archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] });
await drawn();

test('an open card whose history is never answered says it could not be read and settles, and Try again draws it (#5156)', { timeout: 10000 }, async () => {
  card.openCard('c1', { push: false });
  const region = () => card.cardWindow.querySelector('.card-window').getAttribute('aria-busy');
  await pass(readLimit - 1);
  assert.equal(region(), 'true', 'a slow answer inside the limit is still waited for');
  assert.ok(!shown().includes(failed));
  await pass(1);
  assert.ok(shown().includes(failed), 'the card says its history could not be read');
  assert.equal(region(), 'false', 'and is no longer reading');
  assert.equal(reads().length, 0, 'the read is let go');

  press('[data-focus="history-again"]');
  reads()[0].answer(history('Ready to shoot'));
  await drawn();
  assert.ok(shown().includes('Ready to shoot') && !shown().includes(failed), 'the read asked again draws the history');
  assert.equal(busyOf('card'), 'false');
  card.closeCard(false);
});

test('a history whose headers came and whose body never ends, or was cut, is a failed read, never one with nothing in it (#5156)', { timeout: 10000 }, async () => {
  card.openCard('c1', { push: false });
  reads()[0].answerHeaders();
  await pass(readLimit);
  assert.ok(shown().includes(failed), 'a body that never ends');
  assert.equal(busyOf('card'), 'false');
  press('[data-focus="history-again"]');
  reads()[0].answer(history('Back'));
  await drawn();
  assert.ok(!shown().includes(failed));
  comments.readHistory();
  reads()[0].answerCut(200);
  await drawn();
  assert.ok(shown().includes(failed), 'a body the network cut');
  assert.equal(busyOf('card'), 'false');
  card.closeCard(false);
});

test('older comments never answered are said as not loaded, and their button reads them again (#5156)', { timeout: 10000 }, async () => {
  card.openCard('c1', { push: false });
  reads()[0].answer(history('Newest', 'k1'));
  await drawn();
  press('#history-more');
  assert.equal(busyOf('card'), 'true');
  await pass(readLimit);
  assert.equal(busyOf('card'), 'false', 'the card settles');
  assert.ok(textOf(page.document.getElementById('status')).includes('Couldn’t load this.'));
  assert.ok(shown().includes('Newest'), 'what was read stays');
  assert.equal(comments.historyBox.querySelector('#history-more').getAttribute('disabled'), null, 'the older ones are offered again');
  press('#history-more');
  reads()[0].answer(history('Oldest'));
  await drawn();
  assert.ok(shown().includes('Oldest'));
  assert.equal(busyOf('card'), 'false');
  card.closeCard(false);
});

test('a comment\'s address whose older page is never answered is not read for again and again: the card settles (#5156)', { timeout: 10000 }, async () => {
  location.hash = `#comment-${linked}`;
  card.openCard('c1', { push: false });
  reads()[0].answer(history('Newest', 'k1'));
  await drawn();
  assert.equal(reads().length, 1, 'the older page is read for the linked comment');
  await pass(readLimit);
  assert.equal(reads().length, 0, 'a failed page is not asked again by the page itself');
  assert.equal(busyOf('card'), 'false');
  assert.ok(comments.historyBox.querySelector('#history-more'), 'the older comments are still offered');
  // Pressed, it goes on to the comment, a page after another.
  press('#history-more');
  reads()[0].answer(history('Older', 'k2'));
  await drawn();
  const last = history('Linked');
  last.comments[0].id = linked;
  reads()[0].answer(last);
  await drawn();
  assert.equal(comments.historyBox.querySelectorAll(`[data-comment="${linked}"]`).length, 1, 'the linked comment is reached');
  assert.equal(busyOf('card'), 'false');
  location.hash = '';
  card.closeCard(false);
});

test('a read never answered says nothing while a later one is on its way, which says how the history stands (#5156)', { timeout: 10000 }, async () => {
  card.openCard('c1', { push: false });
  await pass(readLimit / 2);
  comments.readHistory();
  await pass(readLimit / 2);
  assert.equal(reads().length, 1, 'the first is let go, the later one still open');
  assert.ok(!shown().includes(failed));
  await pass(readLimit / 2);
  assert.ok(shown().includes(failed), 'the later one, not answered either, says it');
  assert.equal(busyOf('card'), 'false');
  card.closeCard(false);
});
