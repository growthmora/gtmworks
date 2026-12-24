import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { sharedUsername, withUsername } from '../addons/plan-board/store/access.mjs';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// Two Members named Ahmed Hassan stood as the same line in every list the Plan board gives people to choose from: who a
// card is given to, whom a comment mentions, who the board is filtered by, and who is taken off it. The store gives their
// usernames for those who share a name, and the page says them. The board's page in node.
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'admin', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const { held } = await page.module('state');
const board = await page.module('board');
const { calledApart } = await page.module('faces');
const { byChoices } = await page.module('rule-editor');
const { commentEditor } = await page.module('comment-editor');
const people = [{ id: randomUUID(), name: 'Ahmed Hassan', username: 'ahmed_h' }, { id: randomUUID(), name: 'Ahmed Hassan', username: 'ahmed_two' }, { id: randomUUID(), name: 'Mona Adel' }];
const said = ['Ahmed Hassan \u2066@ahmed_h\u2069', 'Ahmed Hassan \u2066@ahmed_two\u2069', 'Mona Adel'];

test('a list of people to choose from names two of one name with their usernames, and a mention keeps the name alone', async () => {
  board.load();
  page.open('GET', 'boards/b1')[0].answer({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [], archivedLists: [], archivedCards: [], labels: [], fields: [], members: people.map(one => one.id), people, features: {}, settings: {}, customFields: [] });
  await drawn();
  assert.deepEqual(held.board.people.map(calledApart), said);
  assert.deepEqual(byChoices(undefined).slice(1, 4).map(([, words]) => words), said.map(name => `By ${name}`));
  const editor = commentEditor({ body: '', label: 'Comment', cancel: () => {} });
  editor.area.value = '@Ahmed'; editor.area.selectionStart = editor.area.selectionEnd = 6;
  editor.area.dispatchEvent(new Event('input'));
  const options = editor.element.querySelectorAll('[data-person]');
  assert.deepEqual(options.map(one => textOf(one)), said.slice(0, 2).map(name => `AH${name}`));
  assert.equal(held.board.people[0].name, 'Ahmed Hassan');
});

test('the store gives a username for a name two people share, and none for anyone else', () => {
  assert.match(sharedUsername, /n\.person_id<>p\.person_id and lower\(btrim\(n\.name\)\)=lower\(btrim\(p\.name\)\)/);
  assert.deepEqual(withUsername({ id: 'a', username: 'ahmed_h' }), { id: 'a', username: 'ahmed_h' });
  assert.deepEqual(withUsername({ id: 'b', username: null }), { id: 'b' });
});
