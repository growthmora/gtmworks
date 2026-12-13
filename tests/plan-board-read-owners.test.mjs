import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #3082 (ADR 0064): each owner of a read on a board's page takes its read's number when it is asked, and an answer older
// than one already drawn never replaces it. The board's page is the Add-on's own HTML, its modules imported in their order
// (plan-board-page.mjs), and each test asks one owner for two reads and lands their answers out of order.

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const { held } = await page.module('state');
const board = await page.module('board');
const card = await page.module('card');
const comments = await page.module('comments');
const dashboard = await page.module('dashboard');
const inbox = await page.module('inbox');
const planner = await page.module('planner');
const lists = await page.module('lists');

const cardOf = (id, name) => ({ id, name, list: 'l1', position: 16384, members: [], labels: [], checklists: [], attachments: [], stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '' });
const boardOf = (name, lastChange = 1) => ({ id: 'b1', name: 'Plan', closed: false, lastChange, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [cardOf('c1', name)] }], archivedLists: [], archivedCards: [], labels: [], people: [{ id: 'p1', name: 'Mona' }], features: {}, settings: {}, customFields: [] });
const only = (method, path) => { const open = page.open(method, path); assert.equal(open.length, 1, `one ${method} ${path} open, not ${open.length}`); return open[0]; };

test('each owner of a read that can be asked again while one is open reads through read-order.js (#3082)', () => {
  for (const name of ['board', 'comments', 'dashboard', 'inbox', 'planner', 'search', 'bell', 'me']) {
    const source = readFileSync(new URL(`../addons/plan-board/public/page/${name}.js`, import.meta.url), 'utf8');
    assert.match(source, /import \{ readOrder \} from '\.\/read-order\.js';/, `${name}.js orders its reads with read-order.js`);
    const counter = /\b\w+Turn\s*=\s*0\b|\+\+[\w.]*(Turn|asks|loading)\b/.exec(source)?.[0];
    assert.equal(counter, undefined, `${name}.js keeps no counter of its own`);
  }
});

test('the board: a read asked while one is open is asked once it is back, and the newer one is drawn (#3082)', async () => {
  board.load();
  only('GET', 'boards/b1').answer(boardOf('First'));
  await drawn();
  assert.equal(held.board.lists[0].cards[0].name, 'First');
  board.load();
  board.load();
  const older = only('GET', 'boards/b1');
  older.answer(boardOf('Older', 2));
  await drawn();
  // The read asked while it was open goes once it is back, and holds what was saved after.
  only('GET', 'boards/b1').answer(boardOf('Newer', 3));
  await drawn();
  assert.equal(held.board.lists[0].cards[0].name, 'Newer');
  assert.ok(textOf(page.document.getElementById('canvas')).includes('Newer'));
});

test('the open card\'s history: an older read that lands after a newer one is not drawn over it (#3082)', async () => {
  card.openCard('c1', { push: false });
  const first = only('GET', 'cards/c1/history');
  comments.readHistory();
  const second = page.open('GET', 'cards/c1/history').find(one => one !== first);
  const history = said => ({ card: 'c1', comments: [{ id: `m-${said}`, body: said, person: { id: 'p1', name: 'Mona' }, madeAt: '2026-12-12T10:00:00Z', reactions: [] }], activity: [], runs: [], cursor: null });
  second.answer(history('newer'));
  await drawn();
  first.answer(history('older'));
  await drawn();
  const shown = textOf(comments.historyBox);
  assert.ok(shown.includes('newer'), 'the newer history is drawn');
  assert.ok(!shown.includes('older'), 'the older one, landing after it, is not');
  card.closeCard(false);
});

test('the Dashboard: the tiles of an opening since left are not drawn on the next (#3082)', async () => {
  held.view = 'dashboard';
  lists.draw();
  const first = only('GET', 'boards/b1/dashboard');
  dashboard.leaveDashboard();
  lists.draw();
  const second = page.open('GET', 'boards/b1/dashboard').find(one => one !== first);
  second.answer({ tiles: [{ id: 't2', data: 'list', chart: 'bar' }] });
  await drawn();
  first.answer({ tiles: [{ id: 't1', data: 'member', chart: 'pie' }] });
  await drawn();
  assert.deepEqual(held.dashboard.tiles.map(tile => tile.id), ['t2']);
  dashboard.leaveDashboard();
  held.view = null;
  lists.draw();
});

test('the Inbox: an address read asked while Make a new address is on its way never replaces the address it made (#3082)', async () => {
  const panel = page.document.createElement('div'), head = page.document.createElement('div');
  page.document.body.append(panel);
  panel.append(head);
  inbox.startMore(panel, head, { read: async () => {}, list: async () => 'l1' });
  const email = inbox.sourcesRing().querySelector('#inbox-source-email');
  const box = panel.querySelector('#inbox-more-box');
  email.click();
  only('GET', 'me/inbox/email').answer({ address: 'old@in.example' });
  await drawn();
  box.querySelector('#renew-inbox-email').click();
  const renewed = only('PUT', 'me/inbox/email');
  // The panel opened again while the new address is made: its read may be answered before the new one is saved.
  email.click();
  const reread = only('GET', 'me/inbox/email');
  renewed.answer({ address: 'new@in.example' });
  await drawn();
  reread.answer({ address: 'old@in.example' });
  await drawn();
  assert.equal(box.querySelector('#inbox-email-address')?.value, 'new@in.example');
});

test('the Planner: a day\'s answer that lands after another day was shown is not drawn under it (#3082)', async () => {
  const panel = page.document.createElement('section');
  page.document.body.append(panel);
  planner.startPlanner(panel);
  for (const one of page.open('GET', /^me\/planner\/settings/)) one.answer({ weekends: true });
  await drawn();
  planner.readPlanner(true);
  const today = only('GET', /^me\/planner\?/);
  panel.querySelectorAll('.planner-step')[1].click();
  const nextDay = page.open('GET', /^me\/planner\?/).find(one => one !== today);
  assert.ok(nextDay, 'the next day is read');
  const day = title => ({ cards: [], items: [], blocks: [{ id: `f-${title}`, title, start: '2026-12-12T09:00:00Z', end: '2026-12-12T10:00:00Z' }], events: [] });
  nextDay.answer(day('Edit the second cut'));
  await drawn();
  today.answer(day('Shoot the first cut'));
  await drawn();
  const shown = textOf(panel);
  assert.ok(shown.includes('Edit the second cut'), 'the day shown is drawn');
  assert.ok(!shown.includes('Shoot the first cut'), 'the day no longer shown is not drawn');
});

test('the search drop: what the box held before is never drawn over what it holds now (#3082)', async () => {
  const box = page.document.getElementById('search-q'), suggestions = page.document.getElementById('search-suggestions');
  box.value = 'sh';
  box.dispatchEvent(new Event('focus'));
  const first = only('GET', /^search\?q=sh&/);
  box.value = 'shoot';
  box.dispatchEvent(new Event('focus'));
  const found = name => ({ cards: [{ id: `c-${name}`, name, board: { id: 'b1', name: 'Plan' }, list: { id: 'l1', name: 'Doing' } }], boards: [] });
  only('GET', /^search\?q=shoot&/).answer(found('Shoot the launch'));
  await drawn();
  first.answer(found('Share the plan'));
  await drawn();
  const shown = textOf(suggestions);
  assert.ok(shown.includes('Shoot the launch'));
  assert.ok(!shown.includes('Share the plan'), 'the answer for words no longer in the box is not drawn');
});

test('the bell: the panel read for a filter since changed is not drawn over the one read for it now (#3082)', async () => {
  // The panel's first read, asked as the page was read, is answered.
  for (const one of page.open('GET', /^notifications\?/)) one.answer({ notifications: [], unread: 0 });
  await drawn();
  const unread = page.document.getElementById('bell-unread'), count = page.document.getElementById('bell-count');
  unread.checked = true;
  unread.dispatchEvent(new Event('change'));
  const onlyUnread = only('GET', /^notifications\?unread=1/);
  unread.checked = false;
  unread.dispatchEvent(new Event('change'));
  only('GET', 'notifications?').answer({ notifications: [], unread: 2 });
  await drawn();
  onlyUnread.answer({ notifications: [], unread: 7 });
  await drawn();
  assert.equal(count.textContent, '2');
});
