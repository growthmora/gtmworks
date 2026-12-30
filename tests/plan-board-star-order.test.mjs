import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { pageAreas } from '../addons/plan-board/areas.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// The person's own star and watch of the board are part of the board the page holds, but were saved beside its writes, so a
// read of the board asked before the press and answered after it took the star back and left it so (#4455, disorder seed
// 20261225-4). The board's page in node, its answers landed in the order each test chooses.
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const boardOf = (you = {}) => ({ id: 'b1', name: 'Plan', closed: false, lastChange: 1, madeAt: '2026-12-01T00:00:00Z', lists: [], archivedLists: [], archivedCards: [], labels: [], people: [{ id: 'p1', name: 'Mona' }], members: ['p1'],
  features: {}, settings: {}, customFields: [], you: { mayComment: true, starred: false, watching: false, ...you } });
const read = async you => { page.open('GET', 'boards/b1')[0].answer(boardOf(you)); await drawn(); };
const star = () => document.getElementById('star-button');
const starred = () => star().getAttribute('aria-pressed') === 'true';
for (const area of pageAreas()) (await page.module(area.name)).start?.();
await drawn(); await read();
const board = await page.module('board'), { held } = await page.module('state');

test('a star pressed while the board is read stays, whichever of the two lands first', async () => {
  for (const readFirst of [true, false]) {
    const now = !starred();
    board.load();
    star().click(); await drawn();
    assert.equal(starred(), now, 'the star is drawn at the press');
    const saved = () => page.open('PUT', 'boards/b1/star')[0].answer({ id: 'b1', starred: now });
    if (readFirst) { await read({ starred: !now }); assert.equal(starred(), now, 'the read asked before the press takes nothing back'); saved(); }
    else { saved(); await drawn(); await read({ starred: !now }); }
    await drawn();
    assert.equal(starred(), now);
    // The board is read again once the star is saved, for what else the read that was let go held.
    assert.equal(page.open('GET', 'boards/b1').length, 1);
    await read({ starred: now });
    assert.equal(starred(), now);
  }
});

test('a star that was refused goes back to what it was', async () => {
  const was = starred();
  star().click(); await drawn();
  page.open('PUT', 'boards/b1/star')[0].fail(500); await drawn();
  assert.equal(starred(), was);
  await read({ starred: was });
  assert.equal(starred(), was);
});

test('a watch pressed while the board is read stays, and one that was refused goes back', async () => {
  document.getElementById('board-menu-button').click(); await drawn();
  const watch = () => document.getElementById('menu-watch');
  board.load();
  watch().click(); await drawn();
  await read({ watching: false });
  assert.equal(held.board.you.watching, true, 'the read asked before the press takes nothing back');
  page.open('PUT', 'boards/b1/watch')[0].answer({ id: 'b1', watching: true }); await drawn();
  await read({ watching: true });
  assert.equal(watch().getAttribute('aria-checked'), 'true');
  watch().click(); await drawn();
  page.open('PUT', 'boards/b1/watch')[0].fail(500); await drawn();
  assert.equal(watch().getAttribute('aria-checked'), 'true');
  await read({ watching: true });
});
