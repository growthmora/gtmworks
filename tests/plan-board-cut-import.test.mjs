import { test } from 'node:test';
import assert from 'node:assert/strict';
import { importPage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode, textOf } from './plan-board-page.mjs';

// #3618: an import whose 201 came and whose body the network cut was saved, and its words are lost. Its board is the
// one its 201 named in its header (`X-Plan-Board-Made`), never one guessed by its name, and its report is read by it,
// the address keeping it, with a word that the Guests' links (in the answer alone) were lost; never a report or a retry
// for an undefined board. With no board named, the form says to look for it before trying again and stays as it was.

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'owner', person: 'p1', company: 'c1', companyName: 'RS', photos: false, makesCompanies: false };
const page = await pageInNode(importPage(at), { address: 'import' });
const { document } = page;
const only = (method, path) => { const open = page.open(method, path); assert.equal(open.length, 1, `one ${method} ${path} open, not ${open.length}`); return open[0]; };
const addresses = [];
globalThis.history.replaceState = (_, __, address) => addresses.push(address);
const body = () => textOf(document.getElementById('import-body'));

const exported = { name: 'Plan', lists: [], cards: [] };
const preview = { name: 'Plan', people: [{ id: 'x1', name: 'Sara', username: 'sara', role: 'member' }], company: [], host: null, keys: false,
  counts: { lists: { in: 1 }, cards: { in: 2 }, comments: { in: 0 }, attachments: { in: 0 } } };
const reportOf = board => ({ board, report: { from: 'Trello', counts: { lists: { in: 1, out: 0 } }, missed: [], changed: [] }, files: [], madeBy: 'Mona', madeAt: '2026-12-17T10:00:00.000Z', host: null, keys: false });

test('the export is read and its people matched, Sara as a Guest by her email', async () => {
  const file = document.getElementById('import-file');
  Object.defineProperty(file, 'files', { value: [new File([JSON.stringify(exported)], 'plan.json', { type: 'application/json' })], configurable: true });
  document.querySelector('form.import-choose').dispatchEvent(new Event('submit'));
  await drawn();
  only('POST', 'imports/preview').answer(preview);
  await drawn();
  const choice = document.getElementById('match-x1');
  choice.value = 'guest';
  choice.dispatchEvent(new Event('change'));
  document.getElementById('guest-x1').value = 'sara@outside.test';
  assert.ok(document.querySelector('form.import-match'), 'the people are offered to match');
});

test('an import whose answer is cut with no board named says to look for it, and the form stays (#3618)', async () => {
  document.querySelector('form.import-match').dispatchEvent(new Event('submit'));
  await drawn();
  only('POST', 'imports').answerCut(201);
  await drawn();
  assert.equal(page.sent.filter(one => /undefined/.test(one.path)).length, 0, 'nothing is read for an undefined board');
  assert.deepEqual(addresses, [], 'the address keeps no board');
  assert.ok(body().includes('The import may not have finished. Before you try again, look in your boards for “Plan”'), body());
  assert.ok(document.querySelector('form.import-match'), 'the form stays');
});

test('an import whose answer is cut reads the report of the board its 201 named, saying the Guests\' links were lost (#3618)', async () => {
  document.querySelector('form.import-match').dispatchEvent(new Event('submit'));
  await drawn();
  only('POST', 'imports').answerCut(201, { 'X-Plan-Board-Made': 'b5' });
  await drawn();
  assert.equal(page.open('GET', 'boards').length, 0, 'no board is looked for by its name');
  assert.deepEqual(addresses, ['/c/rs/plan/addon/import?board=b5'], 'the address keeps the board read back');
  only('GET', 'imports/b5').answer(reportOf('b5'));
  await drawn();
  assert.equal(page.sent.filter(one => /undefined/.test(one.path)).length, 0, 'nothing is read for an undefined board');
  assert.ok(document.getElementById('import-report-title'), 'the report is drawn');
  assert.ok(body().includes('The board was imported, but its Guests’ links were lost on the way'), body());
});
