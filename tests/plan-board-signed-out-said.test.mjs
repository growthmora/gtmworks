import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #4452: a session ended under an open board refuses the comment, and the board read that follows it is answered as a
// visitor's: 404, the page then asking who they are and being told the session ended, as the gate answers. The person is
// told they are signed out, and that read never says the connection is down in its place (#4194's sentence, which stays
// for a connection that is). The board's page in node, its clock the test's.
const { en } = cataloguesOf('addons/plan-board/messages');
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }), { clock: true });
const board = await page.module('board');
const card = await page.module('card');
const { historyBox } = await page.module('comments');
const said = () => page.document.getElementById('status').textContent;
const shoot = { id: 'c1', name: 'Shoot', list: 'l1', position: 16384, members: [], labels: [], checklists: [], attachments: [], stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '' };
const boardRead = () => ({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [{ ...shoot }] }], archivedLists: [], archivedCards: [], labels: [], members: ['p1'],
  people: [{ id: 'p1', name: 'Mona' }], features: {}, settings: {}, customFields: [], you: { role: 'member', member: true, mayComment: true } });
const read = () => page.open('GET', 'boards/b1')[0];
const signedOut = request => request.answer({ error: 'signedOut' }, 401);
const readRefused = async () => { read().answer({ error: 'Not found' }, 404); await drawn(); signedOut(page.open('GET', 'me')[0]); await drawn(); };
const box = () => historyBox.querySelector('.comment-input');

test('signed out while a comment is saved, the board goes on asking for a sign-in, and the words stay in the box (#4452)', async () => {
  board.load();
  read().answer(boardRead());
  await drawn();
  card.openCard('c1', { push: false });
  page.open('GET', 'cards/c1/history')[0].answer({ card: 'c1', comments: [], cursor: null, runs: [], activity: [] });
  await drawn();
  historyBox.querySelector('.comment-write').click();
  box().value = 'Looks good to me';
  box().dispatchEvent(new Event('input'));
  historyBox.querySelectorAll('button').find(one => one.textContent === en.postComment).click();
  await drawn();
  signedOut(page.open('POST', 'cards/c1/comments')[0]);
  await drawn();
  assert.equal(said(), en.signedOutHere);
  await readRefused();
  assert.equal(said(), en.signedOutHere, 'the read that follows says nothing in its place');
  // Nor do the reads it goes on trying.
  for (let n = 0; n < 2; n++) { page.advance(60_000); await drawn(); await readRefused(); assert.equal(said(), en.signedOutHere); }
  assert.equal(box().value, 'Looks good to me');
});
