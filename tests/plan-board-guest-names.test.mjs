import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardCsv } from '../addons/plan-board/export.mjs';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #4452: a Guest's board read names its members (`people`), the only ones they may choose, and apart from them (`named`)
// those the board already holds. Their page draws both, offers the first alone, and reads the board again for a change
// that brings a name it was not told. The board's page in node.
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'guest', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const { held } = await page.module('state');
const board = await page.module('board');
const changes = await page.module('changes');
const { personOf } = await page.module('card');
const { commentEditor } = await page.module('comment-editor');
const { drawMarkdown } = await page.module('description');
const sharing = await page.module('sharing');
const [mona, nour, sami] = ['a', 'b', 'c'].map(one => `0b0a0000-0000-4000-8000-00000000000${one}`);
const card = { id: 'c1', name: 'Shoot', list: 'l1', position: 16384, members: [nour], labels: [], checklists: [], attachments: [], stickers: [], voters: [], comments: 0, fields: {}, number: 1, description: '' };
const boardRead = (lastChange, named = [{ id: nour, name: 'Nour' }]) => ({ id: 'b1', name: 'Plan', closed: false, lastChange, lists: [{ id: 'l1', name: 'Doing', position: 16384, cards: [{ ...card }] }], archivedLists: [], archivedCards: [], labels: [],
  members: [mona], people: [{ id: mona, name: 'Mona' }], named, features: {}, settings: {}, customFields: [] });
const reads = () => page.open('GET', 'boards/b1');
const readAs = async read => { board.load(); reads()[0].answer(read); await drawn(); };

test('a Guest\'s page draws whom the board already names, on a card and in a mention, though it offers them nowhere (#4452)', async () => {
  await readAs(boardRead(1));
  assert.equal(personOf(nour).name, 'Nour');
  assert.equal(textOf(drawMarkdown(`For [@Nour](mention:${nour})`)[0]), 'For @Nour');
  assert.deepEqual(held.board.people.map(one => one.name), ['Mona']);
});

test('a change that names someone the Guest was not told of, takes a member off the board or makes a rule, has the board read again (#4452)', async () => {
  const entries = [
    { kind: 'card.member_added', card: 'c1', after: { person: sami } },
    { kind: 'card.voted', card: 'c1', after: { person: sami } },
    { kind: 'card.described', card: 'c1', after: { description: `Ask [@Sami](mention:${sami})` } },
    { kind: 'member.removed', before: { person: mona } },
    { kind: 'rule.made', after: { rule: 'r1', name: 'Hand to Sami' } },
  ];
  let last = 1;
  for (const entry of entries) {
    await readAs(boardRead(++last));
    changes.received({ id: ++last, entry });
    await drawn();
    assert.equal(reads().length, 1, entry.kind);
    reads()[0].answer(boardRead(last));
    await drawn();
  }
  // One who is already named is put on the page as it stands.
  await readAs(boardRead(++last));
  changes.received({ id: ++last, entry: { kind: 'card.voted', card: 'c1', after: { person: nour } } });
  await drawn();
  assert.equal(reads().length, 0);
  assert.deepEqual(held.board.lists[0].cards[0].voters, [nour]);
});

test('a comment being edited shows by name someone it mentions whom the board names no more (#4452)', () => {
  const { area } = commentEditor({ body: `Ask [@Sami](mention:${sami})`, known: [{ id: sami, name: 'Sami' }], label: 'Edit', cancel: () => {} });
  assert.equal(area.value, 'Ask @Sami');
});

test('a Guest\'s CSV export names a card\'s member who is not on the board (#4452)', () => {
  assert.match(boardCsv(boardRead(1), { words: name => name, link: id => id }), /Nour/);
});

// #4471 stopped answering a Guest who is in the Company, and the dialog still searched: an email they typed whole, which
// adds the person, read "No one in this Company matches that."
test('a Guest who adds a member is asked for an email, and is never told that nobody has it (#4452)', async () => {
  await readAs(boardRead(100));
  sharing.start(); sharing.showShare(); await drawn();
  page.open('GET', 'boards/b1/members')[0].answer({ you: { role: 'member', mayAdd: true }, visibility: 'company', members: [], asked: [] });
  await drawn();
  const typed = async text => { const who = page.document.getElementById('invite-who'); who.value = text; who.dispatchEvent(new globalThis.Event('input')); await drawn(); };
  await typed('mona@example.com');
  assert.equal(page.document.getElementById('invite-who').getAttribute('placeholder'), 'Their email address');
  assert.deepEqual(page.open('GET', 'boards/b1/people?q=mona%40example.com'), []);
  assert.doesNotMatch(textOf(page.document.getElementById('share')), /No one in this Company/);
});
