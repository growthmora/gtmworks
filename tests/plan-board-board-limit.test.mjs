import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #5166: a read of the board that is never answered kept the board, the open card and the Dashboard busy for ever, and no
// read was asked again. It has the page's limit on a read (`readLimit`, shared.js): one not answered whole by then failed,
// so the page says the board is behind and reads it again by itself. The page's clock is the test's (`clock`).

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }), { clock: true });
const board = await page.module('board');
const { canvas, later, readLimit } = await page.module('shared');
const { busyOf } = await page.module('settled');
const live = await page.module('live');
const behind = 'Couldn’t read the board again. Still trying.';
const reads = () => page.open('GET', 'boards/b1');
const holding = (name, lastChange) => ({ id: 'b1', name: 'Plan', closed: false, lastChange, lists: [{ id: 'l1', name, position: 16384, cards: [] }], archivedLists: [], archivedCards: [], labels: [], people: [], features: {}, settings: {}, customFields: [] });
const status = page.document.getElementById('status');
/** What the page says now: a notice is shown for a few seconds, and its words stay in the page after it. */
const said = () => status.classList.contains('is-shown') ? textOf(status) : '';
const settled = () => ['board', 'card', 'dashboard'].map(busyOf);
const pass = async ms => { page.advance(ms); await drawn(); };
/** The read asked again by itself is answered: it is drawn, the board settles, and the notice goes. */
const readAgain = async (name, lastChange) => {
  await pass(later(0));
  assert.equal(reads().length, 1, 'the board is read again by itself');
  reads()[0].answer(holding(name, lastChange));
  await drawn();
  assert.ok(textOf(canvas).includes(name), 'its answer is drawn');
  assert.equal(canvas.getAttribute('aria-busy'), 'false');
  assert.deepEqual(settled(), ['false', 'false', 'false']);
  await pass(6000);
  assert.equal(said(), '');
  assert.equal(reads().length, 0, 'no other read is asked');
};

test('the board\'s first read never answered is let go at the limit and asked again by itself (#5166)', { timeout: 10000 }, async () => {
  board.load();
  await pass(readLimit);
  assert.equal(reads().length, 0, 'the read is let go');
  assert.ok(textOf(canvas).includes('Couldn’t load this.'));
  await readAgain('Doing', 1);
});

test('a read of the board never answered is let go at the limit, said, and asked again by itself (#5166)', { timeout: 10000 }, async () => {
  board.load();
  await pass(readLimit - 1);
  assert.equal(reads().length, 1, 'a slow answer inside the limit is still waited for');
  assert.equal(canvas.getAttribute('aria-busy'), 'true');
  assert.ok(!said().includes(behind));
  await pass(1);
  assert.equal(reads().length, 0, 'the read is let go');
  assert.ok(said().includes(behind), 'the page says the board is behind');
  assert.ok(textOf(canvas).includes('Doing'), 'the board read last stays shown');
  await readAgain('Shooting', 2);
});

test('a read of the board whose headers came and whose body never ends, or was cut, is a failed read (#5166)', { timeout: 10000 }, async () => {
  board.load();
  reads()[0].answerHeaders();
  await pass(readLimit);
  assert.ok(said().includes(behind), 'a body that never ends');
  await readAgain('Editing', 3);
  board.load();
  reads()[0].answerCut(200);
  await drawn();
  assert.ok(said().includes(behind), 'a body the network cut');
  assert.ok(textOf(canvas).includes('Editing'), 'the board read last stays shown');
  await readAgain('Review', 4);
});

test('a board answered 404 whose checks are never answered is read again, never held busy for ever (#5166)', { timeout: 10000 }, async () => {
  // Who is signed in is never answered.
  board.load();
  reads()[0].fail(404);
  await drawn();
  assert.equal(page.open('GET', 'me').length, 1);
  await pass(readLimit);
  assert.equal(page.open('GET', 'me').length, 0, 'the check is let go');
  assert.ok(said().includes(behind));
  await readAgain('Ready', 5);
  // They are signed in, and the board asked of once more is never answered.
  board.load();
  reads()[0].fail(404);
  await drawn();
  page.open('GET', 'me')[0].answer({});
  await drawn();
  assert.equal(reads().length, 1);
  await pass(readLimit);
  assert.equal(reads().length, 0, 'the second check is let go');
  assert.ok(said().includes(behind));
  await readAgain('Published', 6);
});

test('a socket that dropped is opened again when the checks before it are never answered (#5166)', { timeout: 10000 }, async () => {
  /** The board's own sockets, or the notifications', which name no board. */
  const opened = (ofBoard = true) => page.sockets.filter(socket => new URL(socket.url).searchParams.has('board') === ofBoard);
  const mine = () => page.open('GET', 'me');
  live.start();
  reads()[0].answer(holding('Live', 7));
  await drawn();
  assert.equal(opened().length, 1);
  // Who the person is, never answered.
  opened()[0].dispatchEvent(new Event('close'));
  await drawn();
  assert.equal(mine().length, 1);
  await pass(readLimit);
  await pass(later(0));
  assert.equal(opened().length, 2, 'another socket is opened');
  // They are known, and whether the board is still there is never answered.
  opened()[1].dispatchEvent(new Event('close'));
  await drawn();
  mine()[0].answer({ role: at.role });
  await drawn();
  assert.equal(page.open('GET', 'boards/b1/activity?before=1').length, 1);
  await pass(readLimit);
  await pass(later(1));
  assert.equal(opened().length, 3, 'and another');
  // The notifications' own socket asks who they are too.
  assert.equal(opened(false).length, 1);
  opened(false)[0].dispatchEvent(new Event('close'));
  await pass(later(0));
  assert.equal(mine().length, 1);
  await pass(readLimit);
  assert.equal(opened(false).length, 2, 'the notifications\' socket is opened again');
});

test('a refusal whose body is cut or never ends is still that refusal: a board no longer the person\'s is taken off the page (#5166)', { timeout: 10000 }, async () => {
  board.load();
  reads()[0].answerHeaders(404);
  await pass(readLimit);
  page.open('GET', 'me').at(-1).answer({ role: at.role });
  await drawn();
  reads()[0].answerCut(404);
  await drawn();
  assert.ok(!textOf(canvas).includes('Live'), 'what was read of it is gone');
  await pass(later(0));
  assert.equal(reads().length, 0, 'and it is not read again');
});
