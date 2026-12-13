import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #3082 (ADR 0058), #2546's rule made general: a control drawn before the board was read again holds the card the board
// then had, and a read puts new objects in the board's place. What the control writes or draws is put on the card the
// board holds when it is used, taken by its id, or nothing on the page shows it. Each test draws the open card, reads the
// board again (new objects, the same card), then uses the control the first drawing made.

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const { held } = await page.module('state');
const board = await page.module('board');
const card = await page.module('card');
const { cardWindow } = card;

const due = '2026-12-20T12:00:00.000Z';
const cardOf = (name, more = {}) => ({ id: 'c1', name, list: 'l1', position: 16384, start: null, due, complete: false, repeat: null, reminder: null, members: [], labels: [],
  checklists: [], attachments: [], cover: null, stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '', template: false, mirrorOf: null, ...more });
let change = 0;
const boardOf = (name, more = []) => ({ id: 'b1', name: 'Plan', closed: false, lastChange: ++change, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [cardOf(name), ...more] }],
  archivedLists: [], archivedCards: [], labels: [], people: [{ id: 'p1', name: 'Mona' }], features: {}, settings: {}, customFields: [] });
const only = (method, path) => { const open = page.open(method, path); assert.equal(open.length, 1, `one ${method} ${path} open, not ${open.length}`); return open[0]; };
/** The board read again: every list and card a new object, as a read from the store gives. */
async function readAgain(name, more = []) {
  board.load();
  only('GET', 'boards/b1').answer(boardOf(name, more.map(([id, called], n) => cardOf(called, { id, number: n + 2, position: 32768 * (n + 1) }))));
  await drawn();
}
const onBoard = () => held.board.lists[0].cards[0];
const front = () => textOf(page.document.getElementById('canvas'));

test('a title typed before the board is read again is saved on the card the board holds when it is left (#3082, #2546)', async () => {
  await readAgain('Shoot');
  card.openCard('c1', { push: false });
  await drawn();
  const title = cardWindow.querySelector('#card-title');
  const drawnWith = onBoard();
  title.focus();
  title.value = 'Shoot the launch';
  // Read again while the title is being typed: the textarea the person types in was drawn for the card the board had.
  await readAgain('Shoot');
  assert.notEqual(onBoard(), drawnWith, 'the read put a new card in the board\'s place');
  title.dispatchEvent(new Event('blur'));
  assert.equal(onBoard().name, 'Shoot the launch', 'the name is on the card the board holds');
  assert.ok(front().includes('Shoot the launch'), 'and its front shows it');
  await drawn();
  const save = only('PATCH', 'cards/c1');
  assert.deepEqual(save.body, { name: 'Shoot the launch' });
  save.answer(cardOf('Shoot the launch'));
  await drawn();
  assert.equal(onBoard().name, 'Shoot the launch');
  card.closeCard(false);
  await drawn();
});

test('the open card\'s due tick, pressed after a read, marks the card the board holds complete at once (#3082)', async () => {
  await readAgain('Shoot');
  card.openCard('c1', { push: false });
  await drawn();
  const tick = cardWindow.querySelector('.card-due-tick');
  await readAgain('Shoot');
  tick.checked = true;
  tick.dispatchEvent(new Event('change'));
  // Before the store answers: the page shows it done on the card it holds, not on the one it dropped.
  assert.equal(onBoard().complete, true);
  await drawn();
  const save = only('PATCH', 'cards/c1');
  assert.deepEqual(save.body, { complete: true, due });
  save.answer(cardOf('Shoot', { complete: true }));
  await drawn();
  card.closeCard(false);
  await drawn();
});

test('a card archived from a control drawn before a read is archived as the board holds it, renamed meanwhile (#3082)', async () => {
  await readAgain('Shoot');
  card.openCard('c1', { push: false });
  await drawn();
  const drawnWith = onBoard();
  // Another person renamed it; the read brings the new name.
  await readAgain('Shoot the launch');
  card.archiveCard(drawnWith);
  assert.deepEqual(held.board.lists[0].cards, []);
  assert.equal(held.board.archivedCards.length, 1);
  assert.equal(held.board.archivedCards[0].name, 'Shoot the launch', 'the card archived is the board\'s, with its name now');
  await drawn();
  only('PATCH', 'cards/c1').answer(cardOf('Shoot the launch', { archivedAt: '2026-12-13T10:00:00Z' }));
  await drawn();
  card.closeCard(false);
  await drawn();
});

test('a card merged in from a pick drawn before a read leaves its list, and no other card does (#3082)', async () => {
  const others = [['c2', 'Brief'], ['c3', 'Budget']];
  await readAgain('Shoot', others);
  card.openCard('c1', { push: false });
  held.popover = 'merge';
  card.drawCard();
  await drawn();
  const pick = cardWindow.querySelector('[data-focus="merge-c2"]');
  await readAgain('Shoot', others);
  pick.click();
  assert.deepEqual(held.board.lists[0].cards.map(one => one.id), ['c1', 'c3'], 'Brief is merged in; Budget stays');
  assert.deepEqual(held.board.archivedCards.map(one => one.id), ['c2']);
  await drawn();
  only('POST', 'cards/c1/merge').answer(cardOf('Shoot'));
  await drawn();
  card.closeCard(false);
  await drawn();
});
