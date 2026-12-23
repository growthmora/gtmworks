import { mock, test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #4191: a board left open follows the clock. A due date that goes by is drawn overdue, and today on the Calendar view is
// today, with no change of the board and no reload. The board's page in node (plan-board-page.mjs), the test's own clock.
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const { held } = await page.module('state');
const board = await page.module('board');
const clock = await page.module('clock');
const lists = await page.module('lists');
const canvas = page.document.getElementById('canvas');

// Five to midnight on the runner's own calendar, a card due at midnight.
const now = new Date(2027, 2, 9, 23, 55).getTime(), minute = 60_000;
mock.timers.enable({ apis: ['Date'], now });
let ticks = [];
globalThis.setInterval = run => { ticks.push(run); return 0; };
const pass = minutes => { mock.timers.setTime(Date.now() + minutes * minute); for (const tick of ticks) tick(); };
const card = more => ({ id: 'c1', name: 'Launch', list: 'l1', position: 16384, start: null, due: new Date(now + 5 * minute).toISOString(), complete: false, repeat: null, reminder: null, members: [], labels: [],
  checklists: [], attachments: [], cover: null, stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '', template: false, mirrorOf: null, ...more });
const badge = () => canvas.querySelector('.dates-badge').getAttribute('data-state');

test('a due date that goes by on an open board is drawn overdue, and the calendar\'s today moves on at midnight (#4191)', async () => {
  board.load();
  page.open('GET', 'boards/b1')[0].answer({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [card()] }],
    archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] });
  await drawn();
  clock.start();
  assert.equal(ticks.length, 1, 'the page looks at the clock once a minute');
  assert.equal(badge(), 'soon');
  const front = canvas.querySelector('[data-card="c1"]');
  pass(1);
  assert.equal(canvas.querySelector('[data-card="c1"]'), front, 'nothing the clock changed, nothing drawn again');
  // Carried, nothing is drawn under the hand; the next minute draws it.
  held.dragging = true;
  pass(5);
  assert.equal(badge(), 'soon');
  held.dragging = false;
  pass(1);
  assert.equal(badge(), 'overdue');

  held.view = 'calendar'; held.calendar.around = new Date();
  lists.draw();
  const today = () => canvas.querySelector('.today').getAttribute('data-day');
  assert.equal(today(), '2027-03-10');
  // A page hidden overnight, whose timers slept, is drawn as it comes back in view.
  mock.timers.setTime(Date.now() + 24 * 60 * minute);
  page.document.dispatchEvent(new Event('visibilitychange'));
  assert.equal(today(), '2027-03-11');
  assert.equal(page.sent.filter(one => one.path.startsWith('boards/')).length, 1, 'and nothing is read for it');
});
