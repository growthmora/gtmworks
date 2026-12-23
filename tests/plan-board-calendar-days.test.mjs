import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #4173: a Plan card moved to another day on the Calendar view keeps its start as many days before its due date as it was,
// in the person's own time zone: across a change of the clocks the start stays at its own time of day, on its own day. The
// board's page in node (plan-board-page.mjs), its clock Cairo's, where the clocks go forward as Friday 30 April 2027 begins.
const zone = process.env.TZ;
process.env.TZ = 'Africa/Cairo';
after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const { held } = await page.module('state');
const board = await page.module('board');
const { drawCalendar } = await page.module('calendar-view');

const start = '2027-04-21T22:00:00.000Z', due = '2027-04-26T10:00:00.000Z';
const card = { id: 'c1', name: 'Launch', list: 'l1', position: 16384, start, due, complete: false, repeat: null, reminder: null, members: [], labels: [],
  checklists: [], attachments: [], cover: null, stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '', template: false, mirrorOf: null };
const only = (method, path) => { const open = page.open(method, path); assert.equal(open.length, 1, `one ${method} ${path} open, not ${open.length}`); return open[0]; };

test('a card moved a week on, over the day the clocks change, starts a week on too (#4173)', async () => {
  board.load();
  only('GET', 'boards/b1').answer({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [card] }],
    archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] });
  await drawn();
  held.calendar.around = new Date(2027, 3, 26);
  const entry = drawCalendar().querySelector('[data-key="card-c1"]');
  entry.dispatchEvent(Object.assign(new Event('keydown'), { key: 'ArrowDown', altKey: true }));
  await drawn();
  const { body } = only('PATCH', 'cards/c1');
  assert.equal(body.due, due, 'the due date the person saw');
  assert.equal(body.dates.due, '2027-05-03T09:00:00.000Z', 'noon a week on, in summer time');
  assert.equal(body.dates.start, '2027-04-28T22:00:00.000Z', 'midnight on Thursday the 29th, not eleven at night on Wednesday');
});
