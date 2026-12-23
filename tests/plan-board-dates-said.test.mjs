import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #4277: dates saved over a due date someone else set a moment before are not kept (#1881), and the person who saved them is
// told so: the card alone, quietly showing another date, reads as theirs. The popover, the Calendar and the Timeline save
// a card's dates by the one function asked here. The board's page in node, its answers the test's.
const { en } = cataloguesOf('addons/plan-board/messages');
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const board = await page.module('board');
const { held } = await page.module('state');
const { saveDates } = await page.module('card');
const said = () => page.document.getElementById('status').textContent;
const was = '2026-12-20T12:00:00.000Z', mine = '2026-12-22T12:00:00.000Z', theirs = '2026-12-28T12:00:00.000Z';
const cardWith = due => ({ id: 'c1', name: 'Post', list: 'l1', position: 16384, start: null, due, complete: false, repeat: null, reminder: null, members: [], labels: [], checklists: [], attachments: [],
  cover: null, stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '', template: false, mirrorOf: null });

test('dates that lost to someone else\'s are said not saved, and those kept say nothing (#4277)', async () => {
  board.load();
  page.open('GET', 'boards/b1')[0].answer({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [cardWith(was)] }],
    archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] });
  await drawn();
  const card = () => held.board.lists[0].cards[0];
  const save = async (seen, answered) => {
    const saving = saveDates(card(), { start: null, due: mine, repeat: null, reminder: null, zone: 'Africa/Cairo' }, seen);
    await drawn();
    page.open('PATCH', 'cards/c1')[0].answer(cardWith(answered));
    await saving;
  };
  // Kept, however the store writes the same instant.
  await save(was, '2026-12-22T12:00:00Z');
  assert.notEqual(said(), en.datesNewer);
  await save(mine, theirs);
  assert.equal(said(), en.datesNewer);
  assert.equal(card().due, theirs);
});
