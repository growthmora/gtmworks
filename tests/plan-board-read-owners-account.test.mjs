import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mePage } from '../addons/plan-board/account-pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #3082 (ADR 0058): the person's own cards (mine) take each read's number when it is asked, and the cards read for filters
// changed since are never drawn over the ones read for the filters now. The page is the Add-on's own HTML for the person's
// cards, its modules imported in their order (plan-board-page.mjs), with the API answered in the order each test chooses.

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(mePage(at, 'cards', { colourBlind: false, shortcuts: true }), { address: 'me/cards' });
const only = (method, path) => { const open = page.open(method, path); assert.equal(open.length, 1, `one ${method} ${path} open, not ${open.length}`); return open[0]; };
const cards = (...names) => ({ boards: [{ id: 'b1', name: 'Plan' }, { id: 'b2', name: 'Launch' }], cards: names.map((name, at) => ({ id: `c${at}`, name, list: { id: 'l1', name: 'Doing' }, board: { id: 'b1', name: 'Plan' }, labels: [], due: null, complete: false })) });

test('mine: the cards read for a filter changed since are not drawn over the ones read for it now (#3082)', async () => {
  only('GET', 'me/cards').answer(cards('Shoot the launch', 'Edit the cut'));
  await drawn();
  const board = page.document.getElementById('filter-board');
  board.value = 'b1';
  board.dispatchEvent(new Event('change'));
  const first = only('GET', 'me/cards?board=b1');
  // Chosen again before its answer: the board filter now names another board.
  const again = page.document.getElementById('filter-board');
  again.value = 'b2';
  again.dispatchEvent(new Event('change'));
  only('GET', 'me/cards?board=b2').answer(cards('Post the reel'));
  await drawn();
  first.answer(cards('Shoot the launch'));
  await drawn();
  const shown = textOf(page.document.getElementById('mine-body'));
  assert.ok(shown.includes('Post the reel'));
  assert.ok(!shown.includes('Shoot the launch'), 'the cards of the board chosen before are not drawn');
});
