import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #4281: several files attached to a Plan card together, some of them too large: those are named once the rest are on their
// way, so the word of the next file never takes the place of the refusal of the one before it. Files chosen, dropped and
// pasted are sent by the one function asked here. The board's page in node, its answers the test's.
const { en } = cataloguesOf('addons/plan-board/messages');
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const board = await page.module('board');
const { held } = await page.module('state');
const { uploadAll } = await page.module('attachments');
const said = () => page.document.getElementById('status').textContent;
const file = (name, size) => new File([new Uint8Array(size)], name, { type: 'application/pdf' });
const tooLarge = 10 * 1024 * 1024 + 1;

test('a file too large among several is said not attached, and the others are sent (#4281)', async () => {
  board.load();
  page.open('GET', 'boards/b1')[0].answer({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [{ id: 'c1', name: 'Post', list: 'l1',
    position: 16384, start: null, due: null, complete: false, repeat: null, reminder: null, members: [], labels: [], checklists: [], attachments: [], cover: null, stickers: [], voters: [], comments: 0,
    fields: {}, number: 1, description: '', template: false, mirrorOf: null }] }], archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] });
  await drawn();
  const card = held.board.lists[0].cards[0];
  uploadAll(card, [file('film.mov', tooLarge), file('brief.pdf', 10)]);
  assert.equal(said(), en.fileTooLarge.replace('{0}', 'film.mov'));
  await drawn();
  assert.equal(page.open('POST', 'cards/c1/attachments').length, 1);
  // Two too large, named together.
  uploadAll(card, [file('film.mov', tooLarge), file('cut.mov', tooLarge), file('notes.pdf', 10)]);
  assert.equal(said(), en.filesTooLarge.replace('{0}', 'film.mov, cut.mov'));
});
