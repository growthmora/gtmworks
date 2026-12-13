import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { browserTestFiles } from '../scripts/fixed-waits.mjs';

// #1418: a browser test waits for a control's handlers with `hydrated(locator)` from tests/hydrated.ts, the one file
// that knows how React marks a hydrated element; a spec that reads those marks itself keeps that detail in two places.
test('only tests/hydrated.ts reads the marks React leaves on a hydrated element', () => {
  const readers = browserTestFiles().filter(file => /__react(Props|Fiber)\$/.test(readFileSync(file, 'utf8')));
  assert.deepEqual(readers, ['tests/hydrated.ts']);
});
