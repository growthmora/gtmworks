import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { phoneViewport } from '../lib/phone-viewport.mjs';

const iPhone = 'Mozilla/5.0 (iPhone; CPU iPhone OS 26_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Mobile/15E148 Safari/604.1';
const android = 'Mozilla/5.0 (Linux; Android 16; Pixel 10) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Mobile Safari/537.36';
const computer = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.1 Safari/605.1.15';

test('an iPhone is asked not to zoom in on a field, and only an iPhone, as others would take two-finger zoom away', () => {
  assert.equal(phoneViewport(iPhone).maximumScale, 1);
  for (const other of [android, computer, '', null, undefined]) assert.equal('maximumScale' in phoneViewport(other), false, String(other));
});

test('the keyboard makes the page shorter instead of lying over it, and the page keeps its own width', () => {
  for (const agent of [iPhone, android, computer]) assert.deepEqual([phoneViewport(agent).interactiveWidget, phoneViewport(agent).width, phoneViewport(agent).initialScale], ['resizes-content', 'device-width', 1]);
  assert.match(readFileSync('app/layout.tsx', 'utf8'), /generateViewport[^\n]+phoneViewport\(/);
});
