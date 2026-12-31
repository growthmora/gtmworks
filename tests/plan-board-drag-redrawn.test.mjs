import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #5765 (ADR 0064): a press on a list or a Plan card, then the board drawn again by a read answered before the pointer
// moved, then the drag. The read replaced every element, the pressed one too: the drag carries the one the board shows now,
// by its id, and its drop is saved. It was dropped without a word, so the list stayed where it was.
const at = { language: 'en', theme: 'device', prefix: '/c/pq/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'PQ', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const board = await page.module('board');
const { held } = await page.module('state');
const canvas = page.document.getElementById('canvas');

const card = (id, position) => ({ id, name: id, list: 'l1', position, start: null, due: null, complete: false, repeat: null, reminder: null, members: [], labels: [],
  checklists: [], attachments: [], cover: null, stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '', template: false, mirrorOf: null });
let change = 0;
const list = (id, position, cards = []) => ({ id, name: id, position, pinned: false, collapsed: false, cardLimit: null, watching: false, colour: null, cards });
const lists = () => [list('l1', 16384, [card('c1', 16384), card('c2', 32768)]), list('l2', 32768)];
const only = (method, path) => { const open = page.open(method, path); assert.equal(open.length, 1, `one ${method} ${path} open, not ${open.length}`); return open[0]; };
async function readAgain(held = lists()) {
  board.load();
  only('GET', 'boards/b1').answer({ id: 'b1', name: 'Plan', closed: false, lastChange: ++change, lists: held, archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] });
  await drawn();
}
// Lists stand side by side, 300 px each, and cards one under another, 100 px each, as they are drawn at that moment.
const stand = () => {
  for (const [n, one] of canvas.querySelectorAll('.list').entries()) one.getBoundingClientRect = () => ({ left: n * 300, right: n * 300 + 280, top: 0, bottom: 600, width: 280, height: 600 });
  for (const one of canvas.querySelectorAll('.card')) one.getBoundingClientRect = () => { const n = one.parentElement.children.indexOf(one); return { left: 0, right: 280, top: n * 100, bottom: n * 100 + 90, width: 280, height: 90 }; };
};
const pointer = (type, x, y) => Object.assign(new Event(type), { button: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, clientX: x, clientY: y });
const press = (on, x, y) => on.dispatchEvent(Object.defineProperty(pointer('pointerdown', x, y), 'target', { value: on }));

test('a list pressed, and the board drawn again before the pointer moves, is still carried and saved where it is dropped (#5765)', async () => {
  await readAgain(); stand();
  const head = canvas.querySelectorAll('.list-head')[1];
  press(head, 400, 10);
  await readAgain(); stand();
  assert.equal(head.isConnected, false, 'the read drew the pressed list anew');
  dispatchEvent(pointer('pointermove', 10, 10));
  dispatchEvent(pointer('pointerup', 10, 10));
  await drawn();
  assert.deepEqual(held.board.lists.map(one => one.id), ['l2', 'l1']);
  only('PATCH', 'lists/l2').answer({ id: 'l2', position: 8192 });
  await drawn();
});

test('a Plan card pressed, and the board drawn again before the pointer moves, is still carried; one that left the board drags nothing (#5765)', async () => {
  await readAgain(); stand();
  press(canvas.querySelector('[data-card="c1"]'), 100, 10);
  await readAgain(); stand();
  dispatchEvent(pointer('pointermove', 400, 10));
  dispatchEvent(pointer('pointerup', 400, 10));
  await drawn();
  assert.deepEqual(held.board.lists.map(one => one.cards.map(each => each.id)), [['c2'], ['c1']]);
  only('PATCH', 'cards/c1').answer({ id: 'c1', list: 'l2', position: 16384 });
  await drawn();

  await readAgain(); stand();
  press(canvas.querySelector('[data-card="c1"]'), 100, 10);
  await readAgain([list('l1', 16384, [card('c2', 32768)]), list('l2', 32768)]); stand();
  dispatchEvent(pointer('pointermove', 400, 10));
  assert.equal(held.dragging, false);
  dispatchEvent(pointer('pointerup', 400, 10));
  assert.equal(page.open('PATCH', 'cards/c1').length, 0);
});

test('a Plan card the board drew elsewhere since the press is carried under the pointer, where it was grabbed (#5765)', async () => {
  await readAgain(); stand();
  press(canvas.querySelector('[data-card="c1"]'), 100, 10);
  await readAgain([list('l1', 16384, [card('c0', 8192), card('c1', 16384), card('c2', 32768)]), list('l2', 32768)]); stand();
  dispatchEvent(pointer('pointermove', 120, 10));
  assert.match(page.document.querySelector('.ghost').style.transform, /^translate\(20px, 0px\)/);
  dispatchEvent(pointer('pointercancel', 120, 10));
});
