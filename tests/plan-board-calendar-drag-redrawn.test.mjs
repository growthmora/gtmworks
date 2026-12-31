import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #5771: on the Calendar view, an entry pressed just before the board is drawn again is still carried: the press holds a
// chip the page has replaced, so the drag takes the chip shown now for the same cards, by their ids (ADR 0064). The
// board's page in node (plan-board-page.mjs), whose DOM has no layout: the test says which day is under the pointer.
const at = { language: 'en', theme: 'device', prefix: '/c/pq/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'PQ', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const { held } = await page.module('state');
const board = await page.module('board');
const { canvas } = await page.module('shared');

const due = new Date(2027, 3, 14, 12).toISOString(), moved = new Date(2027, 3, 16, 12).toISOString();
const card = (id, more = {}) => ({ id, name: `Card ${id}`, list: 'l1', position: 16384, start: null, due, complete: false, repeat: null, reminder: null, members: [], labels: [],
  checklists: [], attachments: [], cover: null, stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '', template: false, mirrorOf: null, ...more });
const only = (method, path) => { const open = page.open(method, path); assert.equal(open.length, 1, `one ${method} ${path} open, not ${open.length}`); return open[0]; };
/** The board read, its answer holding these cards, and the Calendar drawn from it. */
async function read(...cards) {
  board.load();
  only('GET', 'boards/b1').answer({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards }],
    archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] });
  await drawn();
}
const chips = () => canvas.querySelectorAll('.cal-card');
const pointer = (type, on, x) => on.dispatchEvent(Object.assign(new Event(type), { button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: 100 }));
/** The pointer moved to Friday the 16th and let go there. */
async function carry() {
  document.elementsFromPoint = () => [canvas.querySelector('[data-day="2027-04-16"]')];
  pointer('pointermove', globalThis, 120);
  pointer('pointermove', globalThis, 200);
  const carried = held.dragging;
  pointer('pointerup', globalThis, 200);
  await drawn();
  return carried;
}
held.view = 'calendar';
held.calendar.around = new Date(2027, 3, 14);

test('a card pressed as the board is drawn again is dragged to another day, and its due date saved', async () => {
  await read(card('a'));
  const [pressed] = chips();
  pointer('pointerdown', pressed, 100);
  await read(card('a'));
  assert.equal(pressed.isConnected, false, 'the board drew another chip in its place');
  assert.equal(await carry(), true);
  const save = only('PATCH', 'cards/a');
  assert.equal(save.body.due, due, 'the due date the person saw');
  assert.equal(save.body.dates.due, moved);
  save.answer({ ...card('a'), due: moved });
  await drawn();
});

test('the cards of one piece, pressed as the board is drawn again in another order, are dragged together', async () => {
  const piece = { piece: 'reel' };
  await read(card('a', piece), card('b', piece));
  assert.equal(chips().length, 1, 'one entry for the piece');
  pointer('pointerdown', chips()[0], 100);
  await read(card('b', piece), card('a', piece));
  assert.equal(await carry(), true);
  const save = only('PUT', 'cards/a/piece/dates');
  assert.deepEqual(save.body.cards.map(one => [one.card, one.dates.due]), [['a', moved], ['b', moved]]);
  save.answer({ cards: [card('a', { ...piece, due: moved }), card('b', { ...piece, due: moved })] });
  await drawn();
});

test('a press whose entry is no longer shown drags nothing, not even the card it became', async () => {
  const piece = { piece: 'reel' };
  await read(card('a', piece), card('b', piece));
  pointer('pointerdown', chips()[0], 100);
  await read(card('a', piece));
  assert.equal(chips().length, 1, 'the other card alone is left');
  assert.ok(!await carry());
  assert.equal(page.open('PATCH', 'cards/a').length + page.open('PUT', 'cards/a/piece/dates').length, 0);
});

test('a press that ended its drag stays ended when its card is shown again', async () => {
  await read(card('a'));
  pointer('pointerdown', chips()[0], 100);
  await read();
  pointer('pointermove', globalThis, 120);
  await read(card('a'));
  assert.ok(!await carry());
  assert.equal(page.open('PATCH', 'cards/a').length, 0);
});
