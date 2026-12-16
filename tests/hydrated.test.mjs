import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { browserTestFiles } from '../scripts/fixed-waits.mjs';

// #1418, #3226: how a page says its controls are wired, React's marks on a hydrated element among it, is known in one
// file, tests/wired.ts, whose wait every act of a browser test takes; a spec that reads those marks itself keeps that
// detail in two places.
test('only tests/wired.ts reads the marks React leaves on a hydrated element', () => {
  const readers = browserTestFiles().filter(file => /__react(Props|Fiber)\$/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(readers, ['tests/wired.ts']);
});

// #3226: a spec does not wait for a control's handlers before it acts: every act already does (tests/wired.ts). The
// helpers that did it one spec at a time, `hydrated()`, `openRow()` and `menusReady()`, are gone, and none comes back.
test('no browser test waits for a control\'s handlers itself before it acts', () => {
  const waits = browserTestFiles().filter(file => file !== 'tests/wired.ts')
    .filter(file => /\b(hydrated|openRow|menusReady)\(/.test(readFileSync(file, 'utf8').replace(/\/\/.*$/gm, '')));
  assert.deepEqual(waits, []);
});
