import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { pageAreas } from '../addons/plan-board/areas.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #4483: a Plan board that says it has settled is not drawn again by the person's own AI acts. A board whose read says
// the person has acts they have not decided (`you.acts`) stays busy until those are drawn, through a read of them that
// fails and one an act asked meanwhile makes stale. The board's page in node (plan-board-page.mjs), as an Administrator with an act opens it, its clock the test's.

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'owner', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'admin', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }), { clock: true });
const card = { id: 'k1', name: 'First', list: 'l1', position: 16384, members: [], labels: [], checklists: [], attachments: [], stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '' };
const board = { id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [card] }], archivedLists: [], archivedCards: [],
  labels: [], people: [{ id: 'p1', name: 'Mona' }], members: ['p1'], features: {}, settings: {}, customFields: [], you: { mayComment: true, acts: true } };
const act = { id: 'a1', act: 'card', card: null, list: 'l1', state: 'completed', suggestion: { name: 'From a picture' } };
const canvas = page.document.getElementById('canvas');
const busy = () => canvas.getAttribute('aria-busy');
const acts = () => page.open('GET', 'boards/b1/acts');
const shown = () => canvas.querySelectorAll('[data-act]').length;

test('a board whose read says the person has acts is busy until they are drawn, and never again for them (#4483)', async () => {
  for (const area of pageAreas()) (await page.module(area.name)).start?.();
  await drawn();
  page.open('GET', 'boards/b1')[0].answer(board);
  await drawn();
  assert.equal(canvas.querySelectorAll('[data-card]').length, 1, 'the board is drawn, its card with it, while the acts are read');
  assert.deepEqual([busy(), shown()], ['true', 0], 'and says it still reads');

  // A read that fails leaves the board settled as it is, and the one after it holds it again until it is drawn.
  acts()[0].fail(500);
  await drawn();
  assert.deepEqual([busy(), acts().length], ['false', 0], 'a failed read does not leave the board busy');
  page.advance(2000);
  await drawn();
  assert.deepEqual([busy(), acts().length], ['true', 1], 'the read tried again holds it');

  // An act asked while that read is out: the read is dropped, and the one sent in its place still holds the board.
  const [popover, asked] = [(await page.module('acts')).drawPopoverAct(card, 'checklist', () => {}), { id: 'a2', act: 'checklist', card: 'k1', list: null, state: 'waiting', suggestion: null }];
  popover.querySelector('button').click();
  page.open('POST', 'cards/k1/acts')[0].answer(asked, 201);
  await drawn();
  acts()[0].answer({ acts: [act], administrator: true });
  await drawn();
  assert.deepEqual([busy(), acts().length, shown()], ['true', 1, 0], 'busy until the acts it had are drawn');
  acts()[0].answer({ acts: [{ ...act, state: 'working', suggestion: null }, asked], administrator: true });
  await drawn();
  assert.deepEqual([busy(), shown()], ['false', 1], 'settled once the act is drawn');

  // The reads that follow a working act are a change on a settled board, as any other: they never make it busy.
  page.advance(2000);
  await drawn();
  assert.deepEqual([busy(), acts().length], ['false', 1]);
  acts()[0].answer({ acts: [act], administrator: true });
  await drawn();
  assert.deepEqual([busy(), shown()], ['false', 1]);
});
