import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #1816, #3535: Move all cards counts each card it moved as a change of the page's own still on its way, and a move of
// none counts none (list-menu.js `moveAllCards`). The count decides what another person's change does: drawn as it came
// at zero, the board read again above it (changes.js `drain`). A read of the board sets the count back to zero
// (board.js `load`), so a browser spec whose page reads its board after each write (the test stack's disorder, #3082)
// cannot tell a wrong count from a right one. Here the order is the test's: each answer lands when it says, no read is
// made unless the page asks for it, and the count is read by what the page does with the next person's change.

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const board = await page.module('board');
const changes = await page.module('changes');
const canvas = page.document.getElementById('canvas');

const cardOf = (id, name, list, position) => ({ id, name, list, position, members: [], labels: [], checklists: [], attachments: [], stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '' });
const boardRead = () => ({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [
  { id: 'l1', name: 'Ideas', position: 16384, cards: [cardOf('c1', 'One', 'l1', 16384), cardOf('c2', 'Two', 'l1', 32768), cardOf('c3', 'Three', 'l1', 49152)] },
  { id: 'l2', name: 'Done', position: 32768, cards: [] }], archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] });

/** Every element under `from` that `holds` says yes to. */
const all = (from, holds) => [from, ...from.children.flatMap(child => typeof child === 'object' ? all(child, holds) : [])].filter(node => node.children && holds(node));
/** The list's actions opened, Move all cards chosen and `to` picked. */
const moveAll = async (from, to) => {
  const list = all(canvas, node => node.getAttribute?.('data-list') === from)[0];
  all(list, node => node.classList?.contains('list-menu-button'))[0].click();
  await drawn();
  all(canvas, node => node.getAttribute?.('role') === 'menuitem' && textOf(node) === 'Move all cards in this list…')[0].click();
  await drawn();
  all(canvas, node => node.classList?.contains('choices'))[0].children.find(button => textOf(button) === to).click();
  await drawn();
};
/** The names of a list's cards as drawn. */
const namesIn = list => board.listOf(list).cards.map(card => card.name);
/** Another person renames a card: the change comes on the socket, not marked as this page's. */
let lastChange = 1;
const othersRename = async (card, name) => {
  changes.received({ id: ++lastChange, entry: { kind: 'card.renamed', card, after: { name }, at: new Date().toISOString() } });
  await drawn();
};
/** This page's own change, come back on its socket. */
const ownComesBack = async card => {
  changes.received({ id: ++lastChange, own: true, entry: { kind: 'card.moved', card, at: new Date().toISOString() } });
  await drawn();
};

test('a move of three cards counts three changes on their way, and a move of none counts none, before any read of the board (#1816, #3535)', { timeout: 10000 }, async () => {
  board.load();
  page.open('GET', 'boards/b1')[0].answer(boardRead());
  await drawn();
  assert.equal(canvas.getAttribute('aria-busy'), 'false', 'the board is settled before the moves');

  // Three cards moved: until all three come back, another person's change makes the page read the board.
  await moveAll('l1', 'Done');
  const three = page.open('POST', 'lists/l1/move-cards');
  assert.equal(three.length, 1, 'the move is sent');
  three[0].answer({ cards: [{ id: 'c1', position: 16384 }, { id: 'c2', position: 32768 }, { id: 'c3', position: 49152 }] });
  await drawn();
  assert.equal(page.open('GET', 'boards/b1').length, 0, 'the move\'s answer reads nothing');
  await ownComesBack('c1');
  await ownComesBack('c2');
  await othersRename('c2', 'Second');
  const read = page.open('GET', 'boards/b1');
  assert.equal(read.length, 1, 'with one of the three still on its way, another person\'s change reads the board');
  read[0].answer({ ...boardRead(), lastChange, lists: [{ ...boardRead().lists[0], cards: [] }, { ...boardRead().lists[1], cards: [cardOf('c1', 'One', 'l2', 16384), cardOf('c2', 'Second', 'l2', 32768), cardOf('c3', 'Three', 'l2', 49152)] }] });
  await drawn();
  assert.deepEqual(namesIn('l2'), ['One', 'Second', 'Three']);
  // The third comes back after the read that held it: it is older than what was read, and counts nothing.
  changes.received({ id: lastChange - 1, own: true, entry: { kind: 'card.moved', card: 'c3' } });
  await drawn();

  // None moved: the one write counted is taken away as its answer lands, so another person's change that comes next is
  // drawn as it came, with no read, and no own change is waited for.
  await moveAll('l1', 'Done');
  const none = page.open('POST', 'lists/l1/move-cards');
  assert.equal(none.length, 1, 'the empty move is sent');
  none[0].answer({ cards: [] });
  await drawn();
  await othersRename('c2', 'Two');
  assert.equal(page.open('GET', 'boards/b1').length, 0, 'another person\'s change after a move of none is drawn as it came');
  assert.deepEqual(namesIn('l2'), ['One', 'Two', 'Three']);

  // Nor below zero: one card moved is one change on its way, so the next person's change before it reads the board.
  board.listOf('l1').cards.push(cardOf('c4', 'Solo', 'l1', 16384));
  await moveAll('l1', 'Done');
  page.open('POST', 'lists/l1/move-cards')[0].answer({ cards: [{ id: 'c4', position: 65536 }] });
  await drawn();
  await othersRename('c2', 'Again');
  assert.equal(page.open('GET', 'boards/b1').length, 1, 'one own change on its way makes another person\'s change a read of the board');
});
