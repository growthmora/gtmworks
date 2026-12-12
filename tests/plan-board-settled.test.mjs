import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { busyOf, hold, reading, region } from '../addons/plan-board/public/page/settled.js';
import { boardPage, companyViewsPage, homePage } from '../addons/plan-board/pages.mjs';
import { mePage } from '../addons/plan-board/account-pages.mjs';

// #2890: every Plan board region that reads says when it settled, as the app's do (app/settled.tsx, #2752). The page
// modules say it through settled.js; this holds its rule (busy while a read it owns is open, settled once every one is
// done, failed or not), and that a region the server draws empty and reads at once starts busy.

/** An element as settled.js writes it: its `aria-busy` alone. */
const element = () => { const attributes = new Map(); return { setAttribute: (name, value) => attributes.set(name, value), busy: () => attributes.get('aria-busy') }; };

test('a region is busy while a read it owns is open and settled once every one is done, failed or not, and an element drawn anew carries its state (#2890)', async () => {
  const shown = element();
  region('test-region', () => shown);
  assert.equal(shown.busy(), 'false', 'a region with no read open is settled');
  let answer, fail;
  const first = reading('test-region', () => new Promise(resolve => { answer = resolve; }));
  const second = reading('test-region', () => new Promise((resolve, reject) => { fail = reject; }));
  assert.equal(shown.busy(), 'true');
  assert.equal(busyOf('test-region'), 'true');
  answer('drawn');
  assert.equal(await first, 'drawn', 'reading gives what its work does');
  assert.equal(shown.busy(), 'true', 'busy while another read it owns is open');
  // Drawn anew: the region now lives in another element, which takes its state as it is drawn and as it changes.
  const redrawn = element();
  region('test-region', () => redrawn);
  assert.equal(redrawn.busy(), 'true');
  fail(new Error('loadFailed'));
  await assert.rejects(second, /loadFailed/);
  assert.equal(redrawn.busy(), 'false', 'a failed read settles the region too');
  assert.equal(busyOf('test-region'), 'false');
});

test('a hold is let go once however often it is called, and a region held before it is named is busy once it is (#2890)', () => {
  const done = hold('test-early');
  const shown = element();
  region('test-early', () => shown);
  assert.equal(shown.busy(), 'true');
  const other = hold('test-early');
  done(); done();
  assert.equal(shown.busy(), 'true', 'the second hold is still open');
  other();
  assert.equal(shown.busy(), 'false');
  assert.equal(busyOf('never-named'), 'false');
});

test('a region the server draws empty and reads at once starts busy, so nothing sees it settled before its first read (#2890)', () => {
  const at = { language: 'en', theme: 'device', prefix: '/c/rs-learning/plan/addon', role: 'member', person: 'p', company: 'c', companyName: 'RS Learning', photos: false, makesCompanies: false };
  const board = { id: 'b', name: 'Plan', role: 'member', member: true, visibility: 'company', closed: false };
  const settings = { colourBlind: false, shortcuts: true };
  assert.match(boardPage(at, board, null, settings), /id="canvas" aria-busy="true"/);
  assert.match(homePage(at, []), /id="bell-panel"[^>]*aria-busy="true"/);
  assert.match(companyViewsPage(at, settings), /id="company-views-body" aria-busy="true"/);
  assert.match(mePage(at, 'cards', settings), /id="mine-body" aria-busy="true"/);
  assert.match(mePage(at, 'activity', settings), /id="mine-body" aria-busy="true"/);
});

test('each page module that reads a region says it through settled.js (#2890)', () => {
  const modules = ['board', 'card', 'comments', 'drawer', 'planner', 'bell', 'inbox', 'dashboard', 'activity', 'automation', 'me', 'company-views', 'workspace', 'search'];
  for (const name of modules) {
    const source = readFileSync(new URL(`../addons/plan-board/public/page/${name}.js`, import.meta.url), 'utf8');
    assert.match(source, /from '\.\/settled\.js'/, `${name}.js names its region through settled.js`);
  }
});

test('an element drawn busy and drawn over while the region reads is told when it settles, so a wait on it ends (#2890)', async () => {
  let current = element();
  region('test-redrawn', () => current);
  const done = hold('test-redrawn');
  // Drawn anew while busy: the new element says so as it is drawn, and is noted once it is in place.
  const first = current;
  current = element();
  current.setAttribute('aria-busy', busyOf('test-redrawn'));
  await Promise.resolve();
  const second = current;
  current = element();
  current.setAttribute('aria-busy', busyOf('test-redrawn'));
  await Promise.resolve();
  done();
  assert.deepEqual([first.busy(), second.busy(), current.busy()], ['false', 'false', 'false']);
});
