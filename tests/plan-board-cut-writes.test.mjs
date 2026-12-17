import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #3618: a write made outside the board's queue whose 2xx came and whose body the network cut (`answerCut`, a `json()`
// that rejects with a TypeError) was saved, as the API answers a 2xx only then; what it made is not known. Each caller
// reads its own state back and draws what the store holds, never an answer with nothing in it (`b/undefined`, an address
// of `undefined`, a sticker with no file). The board's page here, as an Admin of the board; the workspace's Create and the
// import page have their own files, as each page is its own process (plan-board-cut-create, plan-board-cut-import).

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'owner', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false, receiving: true };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'admin', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const { held } = await page.module('state');
const board = await page.module('board');
const menu = await page.module('board-menu');
const sharing = await page.module('sharing');
const card = await page.module('card');
const { cardWindow } = card;
const { document } = page;

const only = (method, path) => { const open = page.open(method, path); assert.equal(open.length, 1, `one ${method} ${path} open, not ${open.length}`); return open[0]; };
const cardOf = name => ({ id: 'c1', name, list: 'l1', position: 16384, start: null, due: null, complete: false, repeat: null, reminder: null, members: [], labels: [],
  checklists: [], attachments: [], cover: null, stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '', template: false, mirrorOf: null });
const boardRead = { id: 'b1', name: 'Plan', closed: false, lastChange: 1, you: { role: 'admin' }, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [cardOf('Shoot the launch')] }],
  archivedLists: [], archivedCards: [], labels: [], people: [{ id: 'p1', name: 'Mona' }], features: { calendarSync: true, stickers: true }, settings: {}, customFields: [] };
const menuText = () => textOf(document.getElementById('board-menu') ?? document.body);

board.load();
only('GET', 'boards/b1').answer(boardRead);
await drawn();
// The board menu's drawer and the Share dialog are put on the page by their areas' start (start.js starts none here).
menu.start();
sharing.start();
// Where the page went: a copy's `location.href`, set by the page, kept by the test.
const went = () => String(globalThis.location.href);

test('Copy whose answer is cut opens the copy its 201 named in its header, never b/undefined nor a board of the same name (#3618)', async () => {
  menu.showPanel('copy');
  await drawn();
  document.getElementById('copy-board-name').value = 'Plan for May';
  document.getElementById('copy-board-button').click();
  await drawn();
  only('POST', 'boards/b1/copy').answerCut(201, { 'X-Plan-Board-Made': 'b9' });
  await drawn();
  assert.equal(page.open('GET', 'boards').length, 0, 'no board is looked for by its name');
  assert.ok(went().endsWith('/b/b9'), `the copy is opened, not ${went()}`);
});

test('Copy whose answer is cut with no board named says the board was made, and opens nothing (#3618)', async () => {
  globalThis.location = new URL('b/b1', document.baseURI);
  menu.showPanel('copy');
  await drawn();
  document.getElementById('copy-board-name').value = 'Plan for June';
  document.getElementById('copy-board-button').click();
  await drawn();
  only('POST', 'boards/b1/copy').answerCut(201);
  await drawn();
  assert.ok(went().endsWith('/b/b1'), 'the page stays where it is');
  assert.ok(menuText().includes('The board was made, but its answer was lost on the way. Look for “Plan for June” in your boards.'), menuText());
  menu.closeBoardMenu();
});

test('Calendar whose answer is cut reads its link back and draws it, never undefined (#3618)', async () => {
  menu.showPanel('calendar');
  await drawn();
  only('GET', 'boards/b1/calendar').answer({ link: null });
  await drawn();
  document.getElementById('make-calendar-link').click();
  await drawn();
  only('POST', 'boards/b1/calendar').answerCut(201);
  await drawn();
  only('GET', 'boards/b1/calendar').answer({ link: 'calendar/b1/abc.ics' });
  await drawn();
  assert.equal(document.getElementById('calendar-url').value, 'http://plan.test/c/rs/plan/addon/calendar/b1/abc.ics', 'the link the store holds is drawn');
  assert.ok(document.getElementById('regenerate-calendar-link'), 'with its controls');
  menu.closeBoardMenu();
});

test('Board Email whose renewal answer is cut reads the address back and shows the new one (#3618)', async () => {
  menu.showPanel('email');
  await drawn();
  only('GET', 'boards/b1/email').answer({ address: 'plan-old@in.test', list: 'l1', position: 'bottom' });
  only('GET', 'email').answer({ sending: false });
  await drawn();
  document.getElementById('renew-board-email').click();
  await drawn();
  only('PUT', 'boards/b1/email').answerCut(200);
  await drawn();
  only('GET', 'boards/b1/email').answer({ address: 'plan-new@in.test', list: 'l1', position: 'bottom' });
  await drawn();
  assert.equal(document.getElementById('board-email-address').value, 'plan-new@in.test', 'the renewed address is shown');
  assert.ok(menuText().includes('A new address is ready.'));
  menu.closeBoardMenu();
});

test('Share\'s Guest invitation whose answer is cut says the link was lost, offers it again, and shows no address (#3618)', async () => {
  sharing.showShare();
  await drawn();
  only('GET', 'boards/b1/members').answer({ you: { id: 'p1', role: 'admin', mayAdd: true }, members: [], requests: [], link: null, visibility: 'company' });
  await drawn();
  const who = document.getElementById('invite-who');
  who.value = 'sara@outside.test';
  who.dispatchEvent(new Event('input'));
  await drawn();
  for (const one of page.open('GET', /people\?q=/)) one.answer([]);
  await drawn();
  document.querySelector('form.invite').dispatchEvent(new Event('submit'));
  await drawn();
  // Nobody of the Company has that email: the Admin is offered to invite them as a Guest.
  only('POST', 'boards/b1/members').answer({ error: 'noSuchPerson' }, 404);
  await drawn();
  document.getElementById('invite-guest').click();
  await drawn();
  only('POST', 'boards/b1/guests').answerCut(201);
  await drawn();
  only('GET', 'boards/b1/members').answer({ you: { id: 'p1', role: 'admin', mayAdd: true }, members: [], requests: [], link: null, visibility: 'company' });
  await drawn();
  assert.equal(document.getElementById('guest-link-address'), null, 'no address is shown');
  assert.ok(textOf(document.getElementById('share')).includes('was invited, but the link was lost on the way'), textOf(document.getElementById('share')));
  assert.ok(document.getElementById('invite-guest'), 'the offer to invite them again stays');
});

test('A sticker uploaded whose answer is cut is read back with the person\'s stickers, never one with no file (#3618)', async () => {
  card.openCard('c1', { push: false });
  await drawn();
  held.myStickers = [{ id: 's0', file: 'f0', name: 'Old' }];
  held.myStickersRead = true;
  card.openPopover('stickers');
  await drawn();
  const input = cardWindow.querySelector('.picker input[type="file"]');
  Object.defineProperty(input, 'files', { value: [new File(['png'], 'star.png', { type: 'image/png' })], configurable: true });
  input.dispatchEvent(new Event('change'));
  await drawn();
  only('POST', 'me/stickers').answerCut(201);
  await drawn();
  only('GET', 'me/stickers').answer([{ id: 's1', file: 'f1', name: 'star.png' }, { id: 's0', file: 'f0', name: 'Old' }]);
  await drawn();
  assert.deepEqual(held.myStickers.map(one => one.id), ['s1', 's0'], 'the stickers the store holds');
  assert.ok(held.myStickers.every(one => one.file), 'none without its file');
});

test('a sticker read back after a cut upload keeps one uploaded while the read was on its way (#3618, CodeRabbit on #3620)', async () => {
  card.openCard('c1', { push: false });
  await drawn();
  held.myStickers = [{ id: 's1', file: 'f1', name: 'star.png' }, { id: 's0', file: 'f0', name: 'Old' }];
  card.openPopover('stickers');
  await drawn();
  const input = cardWindow.querySelector('.picker input[type="file"]');
  Object.defineProperty(input, 'files', { value: [new File(['png'], 'moon.png', { type: 'image/png' })], configurable: true });
  input.dispatchEvent(new Event('change'));
  await drawn();
  only('POST', 'me/stickers').answerCut(201, { 'X-Plan-Board-Made': 's2' });
  await drawn();
  const back = only('GET', 'me/stickers');
  // Another upload finished while the read was on its way: it is in the list the page holds, not in the read.
  held.myStickers = [{ id: 's3', file: 'f3', name: 'sun.png' }, ...held.myStickers];
  back.answer([{ id: 's2', file: 'f2', name: 'moon.png' }, { id: 's1', file: 'f1', name: 'star.png' }, { id: 's0', file: 'f0', name: 'Old' }]);
  await drawn();
  assert.deepEqual(held.myStickers.map(one => one.id), ['s3', 's2', 's1', 's0'], 'the newer upload is kept beside what the store holds');
  card.closeCard(false);
  await drawn();
});

test('From template whose answer is cut opens the board its 201 named, never b/undefined (#3618, CodeRabbit on #3620)', async () => {
  globalThis.location = new URL('b/b1', document.baseURI);
  held.board.template = true;
  menu.showPanel('fromTemplate');
  await drawn();
  document.getElementById('from-template-name').value = 'May launch';
  document.getElementById('from-template-button').click();
  await drawn();
  only('POST', 'boards/b1/from-template').answerCut(201, { 'X-Plan-Board-Made': 'b7' });
  await drawn();
  assert.ok(went().endsWith('/b/b7'), `the board made is opened, not ${went()}`);
  held.board.template = false;
  menu.closeBoardMenu();
});

test('a collection made whose answer is cut puts this board in the collection its 201 named, never collections/undefined (#3618, CodeRabbit on #3620)', async () => {
  menu.showPanel('collections');
  await drawn();
  only('GET', 'collections').answer([]);
  await drawn();
  document.getElementById('new-collection-name').value = 'Launches';
  document.getElementById('make-collection').click();
  await drawn();
  only('POST', 'collections').answerCut(201, { 'X-Plan-Board-Made': 'k1' });
  await drawn();
  only('PUT', 'collections/k1/boards/b1').answer({});
  await drawn();
  assert.equal(page.sent.filter(one => /undefined/.test(one.path)).length, 0, 'nothing is sent for an undefined collection');
  only('GET', 'collections').answer([{ id: 'k1', name: 'Launches', boards: ['b1'] }]);
  await drawn();
  assert.notEqual(document.getElementById('collection-k1').getAttribute('checked'), null, 'the board is shown in it, as the store holds it');
  menu.closeBoardMenu();
});

test('a notification marked read whose answer is cut reads the notifications again for their count, never undefined (#3618, CodeRabbit on #3620)', async () => {
  const note = { id: 9, read: false, at: '2026-12-17T10:00:00.000Z', kind: 'comment.added', card: { id: 'c1', name: 'Shoot the launch' }, board: { id: 'b1', name: 'Plan' }, by: { id: 'p2', name: 'Sara' }, about: {} };
  document.getElementById('bell').click();
  await drawn();
  for (const one of page.open('GET', /^notifications\?/)) one.answer({ notifications: [note], unread: 1 });
  await drawn();
  assert.equal(document.getElementById('bell-count').hidden, false, 'one unread is counted');
  document.querySelector('.bell-note-mark').click();
  await drawn();
  only('PUT', 'notifications/9').answerCut(200);
  await drawn();
  only('GET', /^notifications\?/).answer({ notifications: [{ ...note, read: true }], unread: 0 });
  await drawn();
  const shown = document.getElementById('bell-count');
  assert.ok(shown.hidden && !textOf(shown).includes('undefined'), `the count the store holds, none, not ${textOf(shown)}`);
});
