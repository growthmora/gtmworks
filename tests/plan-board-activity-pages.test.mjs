import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// The board's Activity panel is read a page of 50 at a time and read anew at each change of the board. On a board people
// work on all day, a person who had loaded older pages was put back at the newest 50 by anyone's next change, so the
// history could not be read back. The board's page in node, its answers the test's.
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
await page.module('board');
const { held } = await page.module('state');
const { readActivity } = await page.module('activity');
const entries = (newest, count) => Array.from({ length: count }, (_, n) => ({ id: newest - n, kind: 'board.renamed', at: '2026-12-01T10:00:00Z', person: { id: 'p2', name: 'Mona' }, before: { name: 'A' }, after: { name: 'B' } }));
/** The panel's next read, answered. @param {Promise<void>} reading @param {any[]} read */
const answered = async (reading, read) => { page.open('GET', /^boards\/b1\/activity/)[0].answer(read); await reading; await drawn(); };
const ids = () => held.activity.map(entry => entry.id);

test('a change of the board keeps the older activity a person has loaded, the new entry above it', async () => {
  held.menuPanel = null;
  await answered(readActivity(), entries(120, 50));
  await answered(readActivity(true), entries(70, 50));
  await answered(readActivity(true), entries(20, 20));
  assert.equal(held.activityMore, false);
  await answered(readActivity(), entries(121, 50));
  assert.deepEqual(ids(), entries(121, 121).map(entry => entry.id), 'every entry once, the newest first');
  assert.equal(held.activityMore, false, 'nothing older is offered: it is all there');
});

test('a page that no longer meets the one held takes its place, and the rest is offered again', async () => {
  await answered(readActivity(), entries(300, 50));
  assert.deepEqual(ids(), entries(300, 50).map(entry => entry.id), 'no gap is hidden between the two');
  assert.equal(held.activityMore, true);
});
