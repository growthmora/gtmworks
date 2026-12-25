import { test } from 'node:test';
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { readFileSync } from 'node:fs';
import { watchModules } from '../scripts/vitest-modules.mjs';

// The component tests' browser says only "Failed to fetch dynamically imported module" (#5075): why the request failed is
// what Playwright knows, and the run writes it.
const watched = () => {
  const context = new EventEmitter(), lines = [];
  watchModules(context, line => lines.push(line));
  const request = (url, type, errorText) => ({ url: () => url, resourceType: () => type, failure: () => (errorText ? { errorText } : null) });
  return {
    lines,
    failed: (url, type, errorText) => context.emit('requestfailed', request(url, type, errorText)),
    answered: (url, type, status) => context.emit('response', { url: () => url, status: () => status, request: () => request(url, type) }),
  };
};
const page = 'http://localhost:63315/app/chat.tsx';

test('a module request that failed is written with its address and the browser\'s own reason', () => {
  const { lines, failed } = watched();
  failed(page, 'script', 'net::ERR_CONNECTION_RESET');
  assert.deepEqual(lines, [`component tests: the module ${page} did not load: net::ERR_CONNECTION_RESET\n`]);
});

test('a network change is said to be one, with what makes it', () => {
  const { lines, failed } = watched();
  failed(page, 'script', 'net::ERR_NETWORK_CHANGED');
  assert.equal(lines.length, 1);
  assert.match(lines[0], /net::ERR_NETWORK_CHANGED \(a network interface of this machine came or went, as when a Docker network is made or removed/);
});

test('a module the server refused is written with its status, and one it answered is not', () => {
  const { lines, answered } = watched();
  answered(page, 'script', 500);
  answered(page, 'script', 200);
  // Vite answers 304 for a module the browser already holds.
  answered(page, 'script', 304);
  assert.deepEqual(lines, [`component tests: the module ${page} did not load: status 500\n`]);
});

test('a screen\'s own requests, which tests refuse and leave on purpose, are not written', () => {
  const { lines, failed, answered } = watched();
  failed('http://localhost:63315/api/board', 'fetch', 'net::ERR_ABORTED');
  answered('http://localhost:63315/api/waits', 'fetch', 404);
  answered('http://localhost:63315/c/acme/plan/addon', 'document', 404);
  assert.deepEqual(lines, []);
});

test('the component tests\' browser is watched', () => {
  assert.match(readFileSync('vitest.config.mts', 'utf8'), /\n +watchModules\(context\);\n/);
});
