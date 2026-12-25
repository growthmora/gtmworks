import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { pageAreas } from '../addons/plan-board/areas.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// A list's own forms (a copy's name, a move's place, a card limit) stay as the person filled them while the board is drawn
// again under them, by someone's change, a read of the board or this page's own save (#4455, disorder seed 20261225-2: a
// place chosen went back to the list's own as the move before it was answered, so Move moved nothing). The page in node.
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const listOf = (id, position) => ({ id, name: id, position, pinned: false, collapsed: false, watching: false, cards: [], cardLimit: null });
const boardOf = lists => ({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, madeAt: '2026-12-01T00:00:00Z', lists, archivedLists: [], archivedCards: [], labels: [], people: [{ id: 'p1', name: 'Mona' }], members: ['p1'],
  features: { listLimits: true }, settings: {}, customFields: [], you: { mayComment: true, starred: false, watching: false } });
const three = () => boardOf([listOf('Done', 1), listOf('Ideas', 2), listOf('Doing', 3)]);
for (const area of pageAreas()) (await page.module(area.name)).start?.();
await drawn(); page.open('GET', 'boards/b1')[0].answer(three()); await drawn();
const { load } = await page.module('board'), { draw } = await page.module('lists'), { held } = await page.module('state');
const menu = () => document.querySelector('.list-menu');
const names = () => held.board.lists.map(one => one.name);
/** The list's own panel, opened from its menu as a person opens it. */
const opened = async (list, panel) => {
  held.menu = null; draw();
  document.querySelector(`[data-list="${list}"]`).querySelector('.list-menu-button').click(); await drawn();
  menu().querySelectorAll('.mi').find(one => one.textContent.startsWith(panel)).click(); await drawn();
  return menu();
};
const readAgain = async board => { load(); page.open('GET', 'boards/b1')[0].answer(board); await drawn(); };

test('a place chosen for a list stays as the board is read again, and Move moves it there', async () => {
  const panel = await opened('Ideas', 'Move list');
  const place = panel.querySelector('#move-position');
  assert.equal(place.value, '1');
  assert.equal(place.value, '1');
  place.value = '2'; place.dispatchEvent(new Event('change'));
  await readAgain(three());
  assert.ok(menu() === panel, 'the panel is the one the person is in');
  assert.equal(panel.querySelector('#move-position').value, '2');
  panel.querySelector('.primary').click(); await drawn();
  assert.deepEqual(names(), ['Done', 'Doing', 'Ideas']);
  page.open('PATCH', 'lists/Ideas')[0].answer({ id: 'Ideas', position: 4 }); await drawn();
});

test('an open Move panel offers the places the board has now, and keeps the one chosen', async () => {
  await readAgain(three());
  const panel = await opened('Done', 'Move list');
  const place = panel.querySelector('#move-position');
  place.value = '1'; place.dispatchEvent(new Event('change'));
  await readAgain(boardOf([...three().lists, listOf('Later', 4)]));
  assert.equal(place.querySelectorAll('option').length, 4);
  assert.equal(place.value, '1');
  // A list gone from the board takes its panel with it.
  await readAgain(boardOf([listOf('Ideas', 2)]));
  assert.ok(menu() === null);
});

test('a copy\'s name and a card limit stay as typed, with the focus where it was', async () => {
  await readAgain(three());
  for (const [panel, field, typed] of [['Copy list', '#copy-name', 'Next month'], ['Set card limit', '#card-limit', '7']]) {
    const box = (await opened('Ideas', panel)).querySelector(field);
    box.focus(); box.value = typed;
    await readAgain(three());
    assert.equal(menu().querySelector(field).value, typed);
    assert.ok(document.activeElement === box, `${field} keeps the focus`);
  }
  menu().querySelector('.primary').click(); await drawn();
  assert.equal(held.board.lists.find(one => one.id === 'Ideas').cardLimit, 7, 'the limit is set on the list the board holds now');
});
