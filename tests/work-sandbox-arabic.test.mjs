import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runInNewContext } from 'node:vm';
import { WebSocketServer } from 'ws';
import { measureArabic } from '../sandbox/check/measure-arabic.mjs';

// The work sandbox image's Arabic drawing check runs in the image, against its Chromium (scripts/check-work-sandbox.mjs).
// The install proof failed when the check met the browser before the page had replaced the first, empty document (#3992).

const page = 'file:///tmp/check/arabic.html';
const context = { fillText() {}, measureText: text => ({ width: [...text].length * 10 }) };
const canvas = { getContext: () => context };
const line = { getBoundingClientRect: () => ({ width: 130 }) };

/**
 * Chromium's DevTools as recorded from a real one whose page was held back: /json/list already gives the page's address
 * while the document inside is still the empty about:blank one. Each Runtime.evaluate moves the navigation one step
 * (empty, parsing, loaded), so no clock decides what the check meets. A node id is known only to its own document.
 */
async function pendingBrowser(t, elements) {
  const documentAt = (href, readyState, held) => ({
    location: new URL(href),
    document: { readyState, fonts: { ready: Promise.resolve(), check: () => true }, getElementById: id => held[id] ?? null },
  });
  const steps = [documentAt('about:blank', 'complete', {}), documentAt(page, 'interactive', elements), documentAt(page, 'complete', elements)];
  let step = -1;
  const missing = { error: { code: -32000, message: 'Could not find node with given id' } };
  const known = nodeId => Math.floor(nodeId / 10) === step + 1;
  const answers = {
    'Runtime.evaluate': async ({ expression }) => {
      step = Math.min(step + 1, steps.length - 1);
      try {
        return { result: { result: { value: await runInNewContext(expression, steps[step]) } } };
      } catch (error) {
        return { result: { result: { type: 'object', subtype: 'error' }, exceptionDetails: { text: 'Uncaught (in promise)', exception: { description: String(error) } } } };
      }
    },
    'DOM.getDocument': () => ({ result: { root: { nodeId: (step + 1) * 10 } } }),
    // DevTools answers node 0 for a selector that matches nothing, and no later command finds node 0.
    'DOM.querySelector': ({ nodeId }) => (known(nodeId) ? { result: { nodeId: steps[step].document.getElementById('line') ? nodeId + 1 : 0 } } : missing),
    'CSS.getPlatformFontsForNode': ({ nodeId }) => (known(nodeId) ? { result: { fonts: [{ familyName: 'Noto Naskh Arabic', glyphCount: 12 }] } } : missing),
    'Page.captureScreenshot': () => ({ result: { data: Buffer.from('png').toString('base64') } }),
  };
  const server = createServer((request, response) => {
    response.end(JSON.stringify([{ type: 'page', url: page, webSocketDebuggerUrl: `ws://127.0.0.1:${server.address().port}/page` }]));
  });
  const sockets = new WebSocketServer({ server });
  sockets.on('connection', socket => socket.on('message', async data => {
    const { id, method, params } = JSON.parse(data);
    socket.send(JSON.stringify({ id, ...(await answers[method]?.(params) ?? { result: {} }) }));
  }));
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  const profile = mkdtempSync(join(tmpdir(), 'gtmworks-arabic-'));
  writeFileSync(join(profile, 'DevToolsActivePort'), `${server.address().port}\n/devtools`);
  t.after(() => {
    for (const socket of sockets.clients) socket.terminate();
    server.closeAllConnections();
    server.close();
    rmSync(profile, { recursive: true, force: true });
  });
  return profile;
}

test('the Arabic line is measured on its own page, not on the empty document the browser starts with', async t => {
  const profile = await pendingBrowser(t, { canvas, line });
  const shot = join(profile, 'arabic.png');
  const measured = await measureArabic(profile, shot);
  assert.equal(measured.fonts[0].familyName, 'Noto Naskh Arabic');
  assert.equal(measured.drawn, 130);
  assert.equal(readFileSync(shot, 'utf8'), 'png');
});

test('a page the line cannot be measured on fails with the page\'s own error', async t => {
  const profile = await pendingBrowser(t, { line });
  await assert.rejects(measureArabic(profile, join(profile, 'arabic.png')), /Cannot read properties of null \(reading 'getContext'\)/);
});
