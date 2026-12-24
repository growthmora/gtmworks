import { test } from 'node:test';
import assert from 'node:assert/strict';
import { boardPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// A star pressed in Switch boards moved the focus back to itself once its save and the read after it were answered: out of
// the search someone had gone on to type in, or of the switcher they had closed and opened again. What they typed next went
// to the board as its shortcuts. The board's page in node.
const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(boardPage(at, { id: 'b1', name: 'Plan', role: 'admin', member: true, visibility: 'company', closed: false }, null, { colourBlind: false, shortcuts: true }));
const { switcher, toggleSwitcher } = await page.module('board-switcher');
const boards = starred => ['b1', 'b2', 'b3'].map(id => ({ id, name: `Board ${id}`, visibility: 'company', starred: starred.includes(id) }));
const search = () => switcher.querySelector('#switch-q');
const stars = () => switcher.querySelectorAll('.switch-star');
/** The read or save on its way, once the page has asked for it. */
const asked = async (method, path) => { for (let turn = 0; turn < 20 && !page.open(method, path).length; turn++) await drawn(); return page.open(method, path)[0]; };
const opened = async () => {
  toggleSwitcher(null);
  (await asked('GET', 'boards')).answer(boards([])); (await asked('GET', 'me/recent-boards')).answer({ company: 'RS', boards: [] }); await drawn(); await drawn();
};
const saved = async starred => { (await asked('PUT', 'boards/b2/star')).answer({}); (await asked('GET', 'boards')).answer(boards(starred)); await drawn(); await drawn(); };

test('a star\'s save leaves the focus in the search its person went on to', async () => {
  await opened();
  stars()[1].focus(); stars()[1].click();
  search().focus();
  await saved(['b2']);
  assert.ok(document.activeElement === search(), 'the search keeps the focus');
  assert.equal(switcher.querySelectorAll('.switch-star').filter(star => star.getAttribute('aria-pressed') === 'true').length, 2);
});

test('a star pressed keeps the focus on its own row at once and after its save, and a board stepped to keeps it too', async () => {
  switcher.hidden = true; await opened();
  stars()[1].focus(); stars()[1].click();
  const row = () => document.activeElement.closest('.switch-row');
  assert.equal(row()?.dataset.row, 'b2');
  assert.equal(switcher.querySelectorAll('.switch-row').indexOf(row()), 2, 'the row it was pressed on, under the new Starred one');
  switcher.querySelectorAll('.switch-board').at(-1).focus();
  await saved(['b2']);
  assert.equal(document.activeElement.className, 'switch-board');
  assert.equal(row()?.dataset.row, 'b3');
});
