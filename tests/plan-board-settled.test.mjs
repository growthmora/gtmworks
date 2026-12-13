import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { busyOf, hold, reading, region } from '../addons/plan-board/public/page/settled.js';
import { boardPage, companyViewsPage, homePage } from '../addons/plan-board/pages.mjs';
import { mePage } from '../addons/plan-board/account-pages.mjs';

// #2890: every Plan board region that reads says when it settled, as the app's do (app/settled.tsx, #2752). The page
// modules say it through settled.js; this holds its rule (busy while a read it owns is open, settled once every one is
// done, failed or not), and that a region the server draws empty and reads at once starts busy.

/** An element as settled.js writes it: its `aria-busy` alone. */
const element = () => { const attributes = new Map(); return { setAttribute: (name, value) => attributes.set(name, value), busy: () => attributes.get('aria-busy') }; };

test('a region is busy while a read it owns is open and settled once every one is done, failed or not, and an element drawn anew carries its state (#2890)', async () => {
  const shown = element();
  region('test-region', () => shown);
  assert.equal(shown.busy(), 'false', 'a region with no read open is settled');
  let answer, fail;
  const first = reading('test-region', () => new Promise(resolve => { answer = resolve; }));
  const second = reading('test-region', () => new Promise((resolve, reject) => { fail = reject; }));
  assert.equal(shown.busy(), 'true');
  assert.equal(busyOf('test-region'), 'true');
  answer('drawn');
  assert.equal(await first, 'drawn', 'reading gives what its work does');
  assert.equal(shown.busy(), 'true', 'busy while another read it owns is open');
  // Drawn anew: the region now lives in another element, which takes its state as it is drawn and as it changes.
  const redrawn = element();
  region('test-region', () => redrawn);
  assert.equal(redrawn.busy(), 'true');
  fail(new Error('loadFailed'));
  await assert.rejects(second, /loadFailed/);
  assert.equal(redrawn.busy(), 'false', 'a failed read settles the region too');
  assert.equal(busyOf('test-region'), 'false');
});

test('a hold is let go once however often it is called, and a region held before it is named is busy once it is (#2890)', () => {
  const done = hold('test-early');
  const shown = element();
  region('test-early', () => shown);
  assert.equal(shown.busy(), 'true');
  const other = hold('test-early');
  done(); done();
  assert.equal(shown.busy(), 'true', 'the second hold is still open');
  other();
  assert.equal(shown.busy(), 'false');
  assert.equal(busyOf('never-named'), 'false');
});

test('a region the server draws empty and reads at once starts busy, so nothing sees it settled before its first read (#2890)', () => {
  const at = { language: 'en', theme: 'device', prefix: '/c/rs-learning/plan/addon', role: 'member', person: 'p', company: 'c', companyName: 'RS Learning', photos: false, makesCompanies: false };
  const board = { id: 'b', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false };
  const settings = { colourBlind: false, shortcuts: true };
  assert.match(boardPage(at, board, null, settings), /id="canvas" aria-busy="true"/);
  assert.match(homePage(at, []), /id="bell-panel"[^>]*aria-busy="true"/);
  assert.match(companyViewsPage(at, settings), /id="company-views-body" aria-busy="true"/);
  assert.match(mePage(at, 'cards', settings), /id="mine-body" aria-busy="true"/);
  assert.match(mePage(at, 'activity', settings), /id="mine-body" aria-busy="true"/);
});

test('each page module that reads a region says it through settled.js (#2890)', () => {
  const modules = ['board', 'card', 'comments', 'drawer', 'planner', 'bell', 'inbox', 'dashboard', 'activity', 'automation', 'me', 'company-views', 'workspace', 'search'];
  for (const name of modules) {
    const source = readFileSync(new URL(`../addons/plan-board/public/page/${name}.js`, import.meta.url), 'utf8');
    assert.match(source, /from '\.\/settled\.js'/, `${name}.js names its region through settled.js`);
  }
});

test('an element drawn busy and drawn over while the region reads is told when it settles, so a wait on it ends (#2890)', async () => {
  let current = element();
  region('test-redrawn', () => current);
  const done = hold('test-redrawn');
  // Drawn anew while busy: the new element says so as it is drawn, and is noted once it is in place.
  const first = current;
  current = element();
  current.setAttribute('aria-busy', busyOf('test-redrawn'));
  await Promise.resolve();
  const second = current;
  current = element();
  current.setAttribute('aria-busy', busyOf('test-redrawn'));
  await Promise.resolve();
  done();
  assert.deepEqual([first.busy(), second.busy(), current.busy()], ['false', 'false', 'false']);
});

// #3082 (from #3068, and #3074's finding): a write whose answer draws a region anew holds it busy from its send until the
// answer is drawn, once, in board.js's `write`, for the board, the open card and the Dashboard; a read of the board holds
// the same regions, as drawing its answer draws each of them anew. The board's page is the Add-on's own HTML in node
// (plan-board-page.mjs), made once for the two tests below.
let boardInNode = null;
const onBoard = () => boardInNode ??= (async () => {
  const { pageInNode, drawn, textOf } = await import('./plan-board-page.mjs');
  const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
  const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
  const cardOf = name => ({ id: 'c1', name, list: 'l1', position: 16384, members: [], labels: [], checklists: [], attachments: [], stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '' });
  const read = name => ({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [cardOf(name)] }], archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] });
  return { page, drawn, textOf, cardOf, read, board: await page.module('board'), card: await page.module('card'), held: (await page.module('state')).held, canvas: page.document.getElementById('canvas') };
})();
const regionsBusy = () => ['board', 'card', 'dashboard'].map(name => busyOf(name));

test('a read of the board holds the board, the open card and the Dashboard busy until its answer is drawn, as drawing it draws each anew (#3082, #3074)', async () => {
  const { page, drawn, read, board, canvas } = await onBoard();
  board.load();
  assert.deepEqual(regionsBusy(), ['true', 'true', 'true'], 'a read of the board holds every region its answer draws');
  page.open('GET', 'boards/b1')[0].answer(read('Shoot'));
  await drawn();
  assert.deepEqual(regionsBusy(), ['false', 'false', 'false']);
  assert.equal(canvas.getAttribute('aria-busy'), 'false');
});

test('a write holds the board, the open card and the Dashboard busy from its send until its answer is drawn (#3082, #3068)', async () => {
  const { page, drawn, textOf, cardOf, read, board, card, held, canvas } = await onBoard();
  if (!held.board) { board.load(); page.open('GET', 'boards/b1')[0].answer(read('Shoot')); await drawn(); }
  assert.deepEqual(regionsBusy(), ['false', 'false', 'false'], 'settled before the write');
  const saved = card.saveCard(held.board.lists[0].cards[0], '', 'PATCH', { name: 'Shoot the launch' }, { front: true });
  assert.equal(canvas.getAttribute('aria-busy'), 'true', 'busy from the write\'s send');
  assert.deepEqual(regionsBusy(), ['true', 'true', 'true']);
  await drawn();
  const patch = page.open('PATCH', 'cards/c1')[0];
  assert.equal(canvas.getAttribute('aria-busy'), 'true', 'still busy while the answer is on its way');
  patch.answer(cardOf('Shoot the launch'));
  await saved;
  // The answer is read: the regions are let go once it is drawn, on the page's next task, never before.
  assert.equal(canvas.getAttribute('aria-busy'), 'true', 'not settled before the answer is drawn');
  await drawn();
  assert.deepEqual(regionsBusy(), ['false', 'false', 'false']);
  assert.ok(textOf(canvas).includes('Shoot the launch'), 'settled once the answer is drawn');
});

test('a read drawn under a held finger holds the open card busy until the draw it put off is drawn (#3082, CodeRabbit on #3135)', async () => {
  const { page, drawn, read, board, card, held } = await onBoard();
  if (!held.board) { board.load(); page.open('GET', 'boards/b1')[0].answer(read('Shoot')); await drawn(); }
  card.openCard('c1', { push: false });
  for (const one of page.open('GET', /^cards\/c1\//)) one.answer({ card: 'c1', comments: [], activity: [], runs: [], cursor: null });
  await drawn();
  assert.equal(busyOf('card'), 'false', 'the open card is settled before the read');
  held.fingerHeld = 1;
  board.load();
  page.open('GET', 'boards/b1')[0].answer(read('Shoot the launch'));
  await drawn();
  for (const one of page.open('GET', /^cards\/c1\//)) one.answer({ card: 'c1', comments: [], activity: [], runs: [], cursor: null });
  await drawn();
  assert.equal(busyOf('card'), 'true', 'the open card waits for the draw the finger put off');
  held.fingerHeld = 0;
  board.idle();
  await drawn();
  // The card drawn again reads its history again, which holds it too.
  for (const one of page.open('GET', /^cards\/c1\//)) one.answer({ card: 'c1', comments: [], activity: [], runs: [], cursor: null });
  await drawn();
  assert.deepEqual(regionsBusy(), ['false', 'false', 'false']);
  card.closeCard(false);
  await drawn();
});
