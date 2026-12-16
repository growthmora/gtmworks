import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { pageAreas } from '../addons/plan-board/areas.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #3492: a Plan board opened cold sends its own read first, the one its first Plan card waits for, and the reads nothing
// on the first drawing needs after it is back: the board's rules (for its buttons and the card's Automation popover, one
// read for both), the person's acts, and the Agents a comment box offers only when one is opened; the bell reads its
// notifications on its socket's hello alone. The board's page in node (plan-board-page.mjs), its areas started in the
// order start.js starts them, as a board Member opens it.

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const asked = (from = 0) => page.sent.slice(from).map(one => `${one.method} ${one.path}`);
const cardOf = id => ({ id, name: 'First', list: 'l1', position: 16384, members: [], labels: [], checklists: [], attachments: [], stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '' });
const boardOf = () => ({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [cardOf('c1')] }], archivedLists: [], archivedCards: [],
  labels: [], people: [{ id: 'p1', name: 'Mona' }], members: ['p1'], features: {}, settings: {}, customFields: [], you: { mayComment: true } });

test('a board opened cold sends its own read first and nothing else before it is back (#3492)', async () => {
  for (const area of pageAreas()) (await page.module(area.name)).start?.();
  await drawn();
  assert.deepEqual(asked(), ['GET boards/b1'], 'the board\'s read is the one request sent until it is back');
});

test('once the board is back, its rules and the person\'s acts are read once each, and no Agents or notifications (#3492)', async () => {
  const before = page.sent.length;
  page.open('GET', 'boards/b1')[0].answer(boardOf());
  await drawn();
  assert.deepEqual(asked(before).sort(), ['GET boards/b1/acts', 'GET boards/b1/rules']);
  page.open('GET', 'boards/b1/rules')[0].answer({ rules: [] });
  page.open('GET', 'boards/b1/acts')[0].answer({ acts: [], administrator: false });
  await drawn();
  assert.ok(!page.sent.some(one => one.path === 'me/agents' || one.path.startsWith('notifications')), 'no Agents and no notifications are read at the open');
});

test('the Agents a comment box offers are read when a card\'s comment box is first opened, once (#3492)', async () => {
  const card = await page.module('card');
  const before = page.sent.length;
  card.openCard('c1', { push: false });
  await drawn();
  assert.equal(page.open('GET', 'me/agents').length, 1, 'the box opened asks for the Agents');
  page.open('GET', 'me/agents')[0].answer([]);
  card.closeCard(false);
  card.openCard('c1', { push: false });
  await drawn();
  assert.equal(page.sent.slice(before).filter(one => one.path === 'me/agents').length, 1, 'read once, not again by the next box');
});
