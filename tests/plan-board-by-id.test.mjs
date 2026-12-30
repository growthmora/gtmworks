import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #3082 (ADR 0064), #2546's rule made general: a control drawn before the board was read again holds the card the board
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

test('a read that draws the card again leaves the focus in its open popover, so Escape gives it back to the button that opened it (#4455)', async () => {
  await readAgain('Shoot');
  card.openCard('c1', { push: false });
  await drawn();
  card.openPopover('members');
  const popover = () => cardWindow.querySelector('.popover');
  const inIt = () => page.document.activeElement.closest('.popover') === popover();
  for (const on of ['.close', 'h3']) {
    popover().querySelector(on).focus();
    await readAgain('Shoot');
    assert.ok(popover(), 'the popover is still open');
    assert.ok(inIt(), `the focus on ${on} stays in it`);
  }
  // This page's events do not bubble: the key goes to the popover around the focus, whose listener it is.
  const escape = new Event('keydown', { cancelable: true }); escape.key = 'Escape'; page.document.activeElement.closest('.popover').dispatchEvent(escape);
  assert.ok(!popover(), 'Escape closed it');
  assert.equal(page.document.activeElement.getAttribute('data-focus'), 'members-action');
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

test('an item being edited when the board is read again stays open with what was typed, though its old box loses the focus (#3082)', async () => {
  const steps = [{ id: 'k1', name: 'Shoot', position: 16384, hideChecked: false, items: [{ id: 'i1', name: 'Edit', checked: false, member: null, due: null, position: 16384 }] }];
  board.load();
  only('GET', 'boards/b1').answer({ ...boardOf('Shoot'), lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [cardOf('Shoot', { checklists: steps })] }] });
  await drawn();
  card.openCard('c1', { push: false });
  await drawn();
  cardWindow.querySelector('[data-focus="item-i1"]').click();
  const box = cardWindow.querySelector('[data-focus="edit-i1"]');
  box.value = 'Edit the cut';
  box.dispatchEvent(new Event('input'));
  board.load();
  only('GET', 'boards/b1').answer({ ...boardOf('Shoot'), lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [cardOf('Shoot', { checklists: steps })] }] });
  await drawn();
  // The read drew the card again: a browser's focused box, removed, loses its focus.
  assert.equal(box.isConnected, false);
  box.dispatchEvent(new Event('blur'));
  await drawn();
  const editing = cardWindow.querySelector('[data-focus="edit-i1"]');
  assert.ok(editing, 'the item is still being edited');
  assert.equal(editing.value, 'Edit the cut', 'with what was typed');
  assert.deepEqual(page.open('PATCH', 'items/i1'), [], 'and nothing is saved before the person leaves it');
  editing.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter', isComposing: false }));
  await drawn();
  assert.deepEqual(only('PATCH', 'items/i1').body, { name: 'Edit the cut' });
  only('PATCH', 'items/i1').answer({ ...cardOf('Shoot'), checklists: [{ ...steps[0], items: [{ ...steps[0].items[0], name: 'Edit the cut' }] }] });
  await drawn();
  card.closeCard(false);
  await drawn();
});

/** The board read again with the card as `more` makes it, every object new. */
async function readWith(more) {
  board.load();
  only('GET', 'boards/b1').answer({ ...boardOf('Shoot'), lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [cardOf('Shoot', more)] }] });
  await drawn();
}

test('a repeat\'s due tick drawn before another person completed it marks the date drawn, not the next one (#3082, CodeRabbit on #3135)', async () => {
  await readWith({ repeat: 'weekly' });
  card.openCard('c1', { push: false });
  await drawn();
  const tick = cardWindow.querySelector('.card-due-tick');
  // Another person completed this week's date: the read brings next week's, while the tick drawn shows this week's.
  const next = '2026-12-27T12:00:00.000Z';
  await readWith({ repeat: 'weekly', due: next });
  tick.checked = true;
  tick.dispatchEvent(new Event('change'));
  await drawn();
  const save = only('PATCH', 'cards/c1');
  // The store finds the date sent is no longer the card's and leaves next week's as it is.
  assert.deepEqual(save.body, { complete: true, due }, 'the date the person saw is the one sent');
  save.answer(cardOf('Shoot', { repeat: 'weekly', due: next }));
  await drawn();
  card.closeCard(false);
  await drawn();
});

test('a repeat\'s complete circle drawn before another person completed it marks the date drawn (#3082, CodeRabbit on #3135)', async () => {
  await readWith({ repeat: 'weekly' });
  card.openCard('c1', { push: false });
  await drawn();
  const circle = cardWindow.querySelector('[data-focus="done"]');
  const next = '2026-12-27T12:00:00.000Z';
  await readWith({ repeat: 'weekly', due: next });
  circle.click();
  await drawn();
  const save = only('PATCH', 'cards/c1');
  assert.deepEqual(save.body, { complete: true, due });
  save.answer(cardOf('Shoot', { repeat: 'weekly', due: next }));
  await drawn();
  card.closeCard(false);
  await drawn();
});

test('a repeat\'s tick and circle kept drawn while a save\'s answer moves the card on mark the date drawn (#3082, CodeRabbit on #3135)', async () => {
  for (const press of [() => cardWindow.querySelector('.card-due-tick'), () => cardWindow.querySelector('[data-focus="done"]')]) {
    await readWith({ repeat: 'weekly' });
    card.openCard('c1', { push: false });
    await drawn();
    // The Add checklist form is open: the card behind it is not drawn again under the person's hands.
    card.openPopover('checklist', null, 'checklist');
    await drawn();
    const title = cardWindow.querySelector('#card-title');
    title.value = 'Shoot again';
    title.dispatchEvent(new Event('blur'));
    await drawn();
    // The controls as the rename drew them, with this week's date.
    const control = press();
    // Another person completed this week's date meanwhile: the rename's answer brings next week's onto the same card.
    const next = '2026-12-27T12:00:00.000Z';
    only('PATCH', 'cards/c1').answer(cardOf('Shoot again', { repeat: 'weekly', due: next }));
    await drawn();
    assert.equal(onBoard().due, next, 'the card the board holds has moved on');
    assert.equal(press(), control, 'while the control drawn with this week\'s date stays');
    if (control.classList.contains('card-due-tick')) { control.checked = true; control.dispatchEvent(new Event('change')); } else control.click();
    await drawn();
    const save = only('PATCH', 'cards/c1');
    assert.deepEqual(save.body, { complete: true, due }, 'the date the person saw is the one sent');
    save.answer(cardOf('Shoot again', { repeat: 'weekly', due: next }));
    await drawn();
    card.closeCard(false);
    await drawn();
  }
});

test('an attachment\'s name form left untouched while another person renamed it saves nothing over the new name (#3082, CodeRabbit on #3135)', async () => {
  const link = name => ({ id: 'a1', name, url: 'https://example.com/brief', at: '2026-12-12T10:00:00Z' });
  await readWith({ attachments: [link('Brief')] });
  card.openCard('c1', { push: false });
  await drawn();
  cardWindow.querySelector('[data-focus="edit-a1"]').click();
  await readWith({ attachments: [link('Launch brief')] });
  card.drawCard();
  const form = cardWindow.querySelector('.popover input[type="text"]');
  assert.equal(form.value, 'Brief', 'the form goes on with what it held');
  form.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter' }));
  await drawn();
  assert.deepEqual(page.open('PATCH', 'attachments/a1'), [], 'nothing is sent');
  assert.equal(onBoard().attachments[0].name, 'Launch brief', 'and the new name stays');
  card.closeCard(false);
  await drawn();
});

test('an item\'s name being typed when the card is closed is saved, as leaving its box saves it (#3082, CodeRabbit on #3135)', async () => {
  const steps = [{ id: 'k1', name: 'Shoot', position: 16384, hideChecked: false, items: [{ id: 'i1', name: 'Edit', checked: false, member: null, due: null, position: 16384 }] }];
  await readWith({ checklists: steps });
  card.openCard('c1', { push: false });
  await drawn();
  cardWindow.querySelector('[data-focus="item-i1"]').click();
  const box = cardWindow.querySelector('[data-focus="edit-i1"]');
  box.value = 'Edit the cut';
  box.dispatchEvent(new Event('input'));
  // Back (Alt+Left) closes the card: the box is taken away with no editor drawn in its place, and loses its focus.
  card.closeCard(false);
  box.dispatchEvent(new Event('blur'));
  await drawn();
  const save = only('PATCH', 'items/i1');
  assert.deepEqual(save.body, { name: 'Edit the cut' });
  save.answer({ ...cardOf('Shoot'), checklists: [{ ...steps[0], items: [{ ...steps[0].items[0], name: 'Edit the cut' }] }] });
  await drawn();
});
