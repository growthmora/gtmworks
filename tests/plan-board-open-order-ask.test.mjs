import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { pageAreas } from '../addons/plan-board/areas.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #3492: a Member of the Company opening a board they are not on (sharing.js's `!visiting && !me.member`) reads whether
// they asked to join it already once the board's own read is back, never before it; the Ask to join button is there from
// the first drawing. Its own page in node (plan-board-page.mjs: one page a file), its areas started as start.js starts them.

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p2', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'observer', member: false, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const asked = (from = 0) => page.sent.slice(from).map(one => `${one.method} ${one.path}`);

test('a person not on the board reads its members once the board is back, not before (#3492)', async () => {
  for (const area of pageAreas()) (await page.module(area.name)).start?.();
  await drawn();
  assert.deepEqual(asked(), ['GET boards/b1']);
  assert.ok(page.document.getElementById('ask-button'), 'the Ask to join button is drawn from the start');
  const before = page.sent.length;
  page.open('GET', 'boards/b1')[0].answer({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, lists: [], archivedLists: [], archivedCards: [], labels: [], people: [], members: [], features: {}, settings: {}, customFields: [], you: { mayComment: false } });
  await drawn();
  assert.ok(asked(before).includes('GET boards/b1/members'), 'the members are read once the board is back');
  assert.equal(asked(before).filter(one => one === 'GET boards/b1/members').length, 1);
});
