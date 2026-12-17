import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mePage } from '../addons/plan-board/account-pages.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #3618 (CodeRabbit on #3620): a search saved whose 201 came and whose body the network cut was saved, and its words are
// lost. The person's saved searches are read back, this one among them, and drawn as the store holds them: never an
// entry with no id, which its delete would send to `saved-searches/undefined`. The search page in its own process.

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(mePage(at, 'search', { colourBlind: false, shortcuts: true }, { q: 'launch' }), { address: 'me/search?q=launch' });
const { document } = page;
const only = (method, path) => { const open = page.open(method, path); assert.equal(open.length, 1, `one ${method} ${path} open, not ${open.length}`); return open[0]; };

test('a search saved whose answer is cut reads the saved searches back and draws each with its id (#3618)', async () => {
  for (const one of page.open('GET', /^(boards|search\?|me\/recent-cards)/)) one.answer(/^search\?/.test(one.path) ? { cards: [], boards: [], most: 200, search: { unknown: [] } } : []);
  only('GET', 'saved-searches').answer([]);
  await drawn();
  const save = document.getElementById('search-save');
  assert.equal(save.hidden, false, 'Save is offered for the search the page is on');
  save.click();
  await drawn();
  only('POST', 'saved-searches').answerCut(201, { 'X-Plan-Board-Made': 'q1' });
  await drawn();
  only('GET', 'saved-searches').answer([{ id: 'q1', query: 'q=launch', words: 'launch' }]);
  await drawn();
  const drawnSaved = document.querySelectorAll('.saved-search');
  assert.deepEqual(drawnSaved.map(one => one.getAttribute('data-saved')), ['q1'], 'the saved search the store holds, by its id');
  assert.equal(document.getElementById('search-is-saved').hidden, false, 'the search is shown as saved');
  drawnSaved[0].querySelector('.saved-search-delete').click();
  await drawn();
  assert.equal(page.open('DELETE', 'saved-searches/q1').length, 1, 'its delete names it');
});
