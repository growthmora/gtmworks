import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mePage } from '../addons/plan-board/account-pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #3082 (ADR 0064): the search page's results take each read's number when it is asked, and Show more's answer, of more
// cards, is never replaced by an older answer of fewer that lands after it (#1878). The page is the Add-on's own HTML for a
// search, its modules imported in their order (plan-board-page.mjs), with the API answered in the order the test chooses.

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(mePage(at, 'search', { colourBlind: false, shortcuts: true }, { q: 'launch' }), { address: 'me/search?q=launch' });
const found = count => ({ cards: Array.from({ length: count }, (_, at) => ({ id: `c${at}`, name: `Launch card ${at + 1}`, list: { id: 'l1', name: 'Doing' }, board: { id: 'b1', name: 'Plan' }, labels: [], due: null, complete: false })), boards: [], most: 200, search: { unknown: [] } });

test('the search page: an older answer of fewer cards that lands after Show more\'s is not drawn over it (#3082)', async () => {
  for (const one of page.open('GET', /^boards/)) one.answer([]);
  const first = page.open('GET', /^search\?/);
  assert.equal(first.length, 1);
  first[0].answer(found(25));
  await drawn();
  const results = page.document.getElementById('search-results');
  results.querySelector('#search-more').click();
  const fewer = page.open('GET', /^search\?.*limit=50/)[0];
  results.querySelector('#search-more').click();
  page.open('GET', /^search\?.*limit=75/)[0].answer(found(75));
  await drawn();
  fewer.answer(found(50));
  await drawn();
  assert.ok(textOf(results).includes('Launch card 75'), 'the newest answer, of 75 cards, stays drawn');
});

test('the search page: an answer drawn after a larger Show more failed pages on by the cards it asked for (#3082, CodeRabbit on #3135)', async () => {
  // 75 cards are drawn (the test before): Show more asks for 100, then for 125.
  const results = page.document.getElementById('search-results');
  results.querySelector('#search-more').click();
  const hundred = page.open('GET', /^search\?.*limit=100/)[0];
  results.querySelector('#search-more').click();
  page.open('GET', /^search\?.*limit=125/)[0].fail(500, { error: 'saveFailed' });
  await drawn();
  hundred.answer(found(100));
  await drawn();
  assert.ok(textOf(results).includes('Launch card 100'));
  assert.ok(results.querySelector('#search-more'), 'Show more is offered: the 100 asked for came, of up to 200');
});
