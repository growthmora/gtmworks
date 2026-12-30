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
const lists = await page.module('lists');

const cardOf = (id, name) => ({ id, name, list: 'l1', position: 16384, members: [], labels: [], checklists: [], attachments: [], stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '' });
const boardOf = (name, lastChange = 1) => ({ id: 'b1', name: 'Plan', closed: false, lastChange, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [cardOf('c1', name)] }], archivedLists: [], archivedCards: [], labels: [], people: [{ id: 'p1', name: 'Mona' }], features: {}, settings: {}, customFields: [] });
const only = (method, path) => { const open = page.open(method, path); assert.equal(open.length, 1, `one ${method} ${path} open, not ${open.length}`); return open[0]; };

test('each owner of a read that can be asked again while one is open reads through read-order.js (#3082)', () => {
  for (const name of ['board', 'comments', 'dashboard', 'search', 'notes-live', 'me']) {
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

test('the Dashboard: a change sent before the view was left leaves the next opening\'s change waiting (#3082, CodeRabbit on #3135)', async () => {
  held.view = 'dashboard';
  lists.draw();
  const tiles = ids => ({ tiles: ids.map(id => ({ id, data: 'list', chart: 'bar' })) });
  only('GET', 'boards/b1/dashboard').answer(tiles(['t1', 't2']));
  await drawn();
  const remove = async id => { held.dashboard.menu = id; lists.draw(); page.document.querySelector('.tile-menu .danger').click(); await drawn(); };
  await remove('t1');
  const first = only('DELETE', 'boards/b1/dashboard/tiles/t1');
  dashboard.leaveDashboard();
  lists.draw();
  only('GET', 'boards/b1/dashboard').answer(tiles(['t2']));
  await drawn();
  await remove('t2');
  assert.equal(held.dashboard.changing, true);
  first.answer(tiles(['t2']));
  await drawn();
  assert.equal(held.dashboard.changing, true, 'the change of this opening still waits for its answer');
  only('DELETE', 'boards/b1/dashboard/tiles/t2').answer(tiles([]));
  await drawn();
  assert.equal(held.dashboard.changing, false);
  dashboard.leaveDashboard();
  held.view = null;
  lists.draw();
});

test('the board\'s people: an older read that lands after a newer one never brings back who was taken off (#4455)', async () => {
  const sharing = await page.module('sharing');
  for (const one of page.open('GET', 'boards/b1/members')) one.answer({ people: [], you: {}, visibility: 'company' });
  await drawn();
  const before = sharing.readPeople(), older = only('GET', 'boards/b1/members');
  const after = sharing.readPeople(), newer = page.open('GET', 'boards/b1/members').find(one => one !== older);
  newer.answer({ people: [], you: {}, visibility: 'private' });
  await after;
  older.answer({ people: [], you: {}, visibility: 'company' });
  await before;
  assert.equal(held.visibility, 'private', 'the newest answer stands');
});

test('the board switcher: a list asked as it opened before never takes back what a newer one holds (#4455)', async () => {
  const switching = await page.module('board-switcher');
  const boards = starred => [{ id: 'b2', name: 'Launch', role: 'admin', starred, closed: false, visibility: 'company' }];
  const first = switching.toggleSwitcher();
  await drawn();
  const older = only('GET', 'boards');
  only('GET', 'me/recent-boards').answer({ company: 'RS', boards: [] });
  switching.closeSwitcher();
  const second = switching.toggleSwitcher();
  await drawn();
  page.open('GET', 'me/recent-boards').at(-1).answer({ company: 'RS', boards: [] });
  page.open('GET', 'boards').find(one => one !== older).answer(boards(true));
  await second;
  const star = () => switching.switcher.querySelector('.switch-star[data-board="b2"]').getAttribute('aria-pressed');
  assert.equal(star(), 'true');
  older.answer(boards(false));
  await first;
  assert.equal(star(), 'true', 'the older list, landing after it, is not drawn');
  switching.closeSwitcher();
});
