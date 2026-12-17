import { test } from 'node:test';
import assert from 'node:assert/strict';
import { homePage } from '../addons/plan-board/pages.mjs';
import { drawn, pageInNode } from './plan-board-page.mjs';

// #3618: Create new board with a photo of the library makes the board through the API, then sets the photo as its
// background. A 2xx whose body the network cut was saved, and the board it made is not known: the board is read back
// as the newest of the workspace's by its name, its photo set on it, and it is opened; never `b/undefined`, and never a
// photo sent for no board. The workspace's page in its own process (plan-board-cut-writes.test.mjs has the board's, and
// Copy's board not read back, which this Create says the same way with the same `newestBoardNamed`).

const at = { language: 'en', theme: 'device', prefix: '/c/rs/plan/addon', role: 'member', person: 'p1', company: 'c1', companyName: 'RS', photos: true, makesCompanies: false };
const page = await pageInNode(homePage(at, []));
const { document } = page;
const only = (method, path) => { const open = page.open(method, path); assert.equal(open.length, 1, `one ${method} ${path} open, not ${open.length}`); return open[0]; };
const form = document.querySelector('#create-board form.make');
// The fake DOM has no FormData: a form's named field, the checked one of a choice, as the browser's gives it.
globalThis.FormData = class {
  constructor(of) { this.of = of; }
  get(name) {
    const field = this.of.querySelectorAll(`[name="${name}"]`).find(one => !['radio', 'checkbox'].includes(one.getAttribute('type')) || one.checked);
    return field ? field.value ?? field.getAttribute('value') : null;
  }
};

/** Create with the library's photo, the board named `name`: up to the board's write, its answer cut. */
async function createCut(name) {
  document.getElementById('create-board-button').click();
  await drawn();
  for (const read of page.open('GET', /^photos\?/)) read.answer({ photos: [{ id: 'ph1', thumb: 'https://images.test/ph1.jpg', by: 'Ana', byLink: 'https://images.test/ana' }], more: false });
  await drawn();
  document.getElementById('create-photo-ph1').click();
  form.querySelector('input[name="name"]').value = name;
  form.dispatchEvent(new Event('submit'));
  await drawn();
  only('POST', 'boards').answerCut(201);
  await drawn();
}

test('Create whose answer is cut opens the board read back by its name, its photo set on it (#3618)', async () => {
  await createCut('Launch week');
  only('GET', 'boards').answer([
    { id: 'b0', name: 'Launch week', made_at: '2026-11-01T10:00:00.000Z' },
    { id: 'b9', name: 'Launch week', made_at: '2026-12-17T10:00:00.000Z' },
  ]);
  await drawn();
  only('PUT', 'boards/b9/background').answer({});
  await drawn();
  assert.equal(page.sent.filter(one => /undefined/.test(one.path)).length, 0, 'nothing is sent for no board');
  assert.ok(String(globalThis.location.href).endsWith('/b/b9'), `the board made is opened, not ${globalThis.location.href}`);
});
