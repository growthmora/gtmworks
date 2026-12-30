import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { pageAreas } from '../addons/plan-board/areas.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// The people and labels a new card's title offers stay offered while the board is drawn again under it, by someone's change
// or a read of the board (#5302, disorder seed 20261226-3: the list closed, so Enter added the card with half a name in its
// title). The page in node.
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const people = [{ id: 'p1', name: 'Mona' }, { id: 'p2', name: 'Mostafa' }, { id: 'p3', name: 'Rana' }];
const board = (over = {}) => ({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, madeAt: '2026-12-01T00:00:00Z', lists: [{ id: 'Ideas', name: 'Ideas', position: 1, pinned: false, collapsed: false, watching: false, cards: [], cardLimit: null }],
  archivedLists: [], archivedCards: [], labels: [{ id: 'l1', name: 'Social media', colour: 'orange' }], people, members: people.map(one => one.id),
  features: {}, settings: {}, customFields: [], you: { mayComment: true, starred: false, watching: false }, ...over });
for (const area of pageAreas()) (await page.module(area.name)).start?.();
await drawn(); page.open('GET', 'boards/b1')[0].answer(board()); await drawn();
const { load } = await page.module('board'), { openComposer } = await page.module('list-menu');
const title = () => document.querySelector('.composer textarea');
const offered = () => { const list = document.querySelector('.composer').querySelector('.suggestions'); return list.hidden ? null : list.children.map(one => [one.textContent, one.getAttribute('aria-selected')]); };
const typed = words => { const box = title(); box.focus(); box.value = words; box.setSelectionRange(words.length, words.length); box.dispatchEvent(new Event('input')); };
const press = key => title().dispatchEvent(Object.assign(new Event('keydown'), { key }));
const chosen = () => (offered() ?? []).findIndex(([, on]) => on === 'true');
const readAgain = async (over) => { load(); page.open('GET', 'boards/b1')[0].answer(board(over)); await drawn(); };

test('the names offered stay open as the board is read again, on the one chosen with the arrows', async () => {
  openComposer('Ideas', 'end'); typed('Reel @mo');
  assert.equal(offered().length, 2); assert.equal(chosen(), 0);
  press('ArrowDown'); assert.equal(chosen(), 1);
  const was = title(); await readAgain();
  assert.ok(title() !== was, 'the composer was drawn again');
  assert.equal(offered().length, 2); assert.equal(chosen(), 1);
});

test('one chosen stays chosen by who it is, and one no longer on the board leaves the first of the rest', async () => {
  openComposer('Ideas', 'end'); typed('Reel @mo'); press('ArrowDown');
  await readAgain({ people: [people[1], people[0]] });
  assert.equal(chosen(), 0, 'Mostafa, now the first');
  await readAgain({ people: [people[0], people[2]] });
  assert.equal(offered().length, 1); assert.equal(chosen(), 0);
});

test('a mark alone still chooses none, so Enter adds the card as typed', async () => {
  openComposer('Ideas', 'end'); typed('Call back #');
  assert.equal(offered().length, 1); assert.equal(chosen(), -1);
  await readAgain();
  assert.equal(offered().length, 1); assert.equal(chosen(), -1);
});

test('a list closed with Escape stays closed as the board is read again', async () => {
  openComposer('Ideas', 'end'); typed('Reel @mo'); press('Escape');
  assert.equal(offered(), null);
  await readAgain();
  assert.equal(offered(), null); assert.equal(title().value, 'Reel @mo');
});

test('a first name typed whole names that person, as one person has it, and Enter keeps the one the arrows chose (#5456)', async () => {
 const sam = { people: [{ id: 'p4', name: 'Sam Reed' }, { id: 'p5', name: 'Nour Samir' }] };
 const { namedIn } = await page.module('card-words');
 await readAgain(sam); openComposer('Ideas', 'end'); typed('Reel @sam');
 assert.equal(offered().length, 2);
 assert.deepEqual(namedIn('Reel @sam now'), { name: 'Reel now', people: ['p4'], labels: [] });
 // The page in node writes no range: the box is given the one a browser has.
 title().setRangeText = function (text, from, to) { this.value = this.value.slice(0, from) + text + this.value.slice(to); this.setSelectionRange(from + text.length, from + text.length); };
 press('ArrowDown'); press('Enter');
 assert.equal(title().value, 'Reel @NourSamir ', 'the one chosen, not the one the first name is');
});
