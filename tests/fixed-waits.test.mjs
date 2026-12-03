import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixedWaits, waitsBeyond, browserTestFiles, treeWaits } from '../scripts/fixed-waits.mjs';

// #1222 (spec #1215, vault decision 0100): a browser test may not wait a fixed time, so the suite grows no test that
// depends on the runner's speed. Playwright's own ESLint rule (`playwright/no-wait-for-timeout`) sees only
// `waitForTimeout`, and its exceptions would be disable comments scattered over the files; this check sees the timer
// sleeps too and keeps today's waits in one list, below, that may only shrink.

test('a fixed wait is a waitForTimeout call, a timer with a delay inside a new Promise, or an awaited timer', () => {
  assert.deepEqual(fixedWaits(`
    await page.waitForTimeout(1500);
    await other.waitForTimeout(30000 - Date.now() % 30000 + 500);
    await new Promise(resolve => setTimeout(resolve, 16000));
    await page.evaluate(() => new Promise(r => setTimeout(r, 300)));
    await Promise.race([gate, new Promise(resolve => setTimeout(resolve, drawnWithin))]);
    await setTimeout(800);
    await page.evaluate(() => new Promise(resolve => window.setTimeout(resolve, 700)));
    await new Promise(resolve => globalThis.setTimeout(resolve, 900));
  `), [
    'page.waitForTimeout(1500)',
    'other.waitForTimeout(30000 - Date.now() % 30000 + 500)',
    'setTimeout(resolve, 16000)',
    'setTimeout(r, 300)',
    'setTimeout(resolve, drawnWithin)',
    'setTimeout(800)',
    'window.setTimeout(resolve, 700)',
    'globalThis.setTimeout(resolve, 900)',
  ]);
});

test('waiting for a state, a test\'s own time limit, a timer with no delay and a comment are no fixed wait', () => {
  assert.deepEqual(fixedWaits(`
    test.setTimeout(120000);
    await expect(page.getByRole('button')).toBeVisible({ timeout: 15000 });
    await expect.poll(() => count(), { intervals: [16] }).toBe(0);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => setTimeout(() => resolve(1)))));
    await page.evaluate(() => { setTimeout(() => { throw new Error('forced'); }); });
    // await page.waitForTimeout(500);
    const text = 'page.waitForTimeout(500)';
  `), []);
});

test('a new fixed wait fails the check, and a listed one no longer written fails it too, so the list only shrinks', () => {
  const listed = [['tests/a.spec.ts', 'page.waitForTimeout(500)', 2]];
  const found = new Map([['tests/a.spec.ts', ['page.waitForTimeout(500)', 'page.waitForTimeout(500)']]]);
  assert.deepEqual(waitsBeyond(found, listed), { added: [], gone: [] });
  // One more of a listed wait, and a wait in a file the list does not name, are both added.
  const grown = new Map([...found, ['tests/a.spec.ts', ['page.waitForTimeout(500)', 'page.waitForTimeout(500)', 'page.waitForTimeout(500)']], ['tests/b.spec.ts', ['setTimeout(resolve, 100)']]]);
  assert.deepEqual(waitsBeyond(grown, listed), { added: ['tests/a.spec.ts: page.waitForTimeout(500)', 'tests/b.spec.ts: setTimeout(resolve, 100)'], gone: [] });
  // One of the two removed: the entry must come down to 1.
  assert.deepEqual(waitsBeyond(new Map([['tests/a.spec.ts', ['page.waitForTimeout(500)']]]), listed), { added: [], gone: ['tests/a.spec.ts: page.waitForTimeout(500)'] });
});

test('the browser tests are every .ts file under tests/ but the component tests, which run on fake timers', () => {
  const files = browserTestFiles();
  for (const file of ['tests/sign-in.ts', 'tests/board-live.spec.ts', 'tests/proxy/production-shape.spec.ts']) assert.ok(files.includes(file), file);
  assert.equal(files.some(file => file.startsWith('tests/components/')), false);
  assert.equal(files.some(file => !file.endsWith('.ts')), false);
});

test('no browser test waits a fixed time past the listed exceptions, and every exception is still written', () => {
  const { added, gone } = waitsBeyond(treeWaits(), fixedWaitExceptions());
  assert.deepEqual(added.map(wait => `${wait}: wait for what the test needs (a locator, expect.poll, a response) instead of a fixed time`), []);
  assert.deepEqual(gone.map(wait => `${wait} is no longer written: lower or remove its entry in fixedWaitExceptions (tests/fixed-waits.test.mjs)`), []);
});

// Today's fixed waits (#1222), each as [file, the call as written, how many times the file writes it]. The list only
// shrinks: an entry goes, or its count falls, when its test waits for what it needs instead; a new fixed wait is never
// an entry to add.
function fixedWaitExceptions() {
  return [
    ['tests/agent-memory.spec.ts', 'page.waitForTimeout(6500)', 1],
    ['tests/agent-models.spec.ts', 'page.waitForTimeout(1500)', 1],
    ['tests/agent-routine-face.spec.ts', 'setTimeout(resolve,16000)', 1],
    ['tests/agent-routine-face.spec.ts', 'setTimeout(resolve,20000)', 2],
    ['tests/agent-screen.spec.ts', 'page.waitForTimeout(500)', 4],
    ['tests/board-live.spec.ts', 'page.waitForTimeout(1500)', 1],
    ['tests/board-live.spec.ts', 'page.waitForTimeout(2500)', 1],
    ['tests/company-settings-apply.spec.ts', 'page.waitForTimeout(12000)', 2],
    ['tests/conversation-archive.spec.ts', 'page.waitForTimeout(16000)', 1],
    ['tests/conversation-as-today.spec.ts', 'page.waitForTimeout(600)', 1],
    ['tests/conversation-list.spec.ts', 'page.waitForTimeout(16000)', 1],
    ['tests/conversation-read.spec.ts', 'page.waitForTimeout(1100)', 2],
    ['tests/conversation-return.spec.ts', 'again.waitForTimeout(300)', 1],
    ['tests/conversation-send.spec.ts', 'page.waitForTimeout(1500)', 1],
    ['tests/conversation-send.spec.ts', 'page.waitForTimeout(2500)', 1],
    ['tests/conversations.spec.ts', 'setTimeout(resolve,1000)', 2],
    ['tests/dictation.spec.ts', 'page.waitForTimeout(600)', 1],
    ['tests/engine-dashboard-sockets.spec.ts', 'setTimeout(resolve,line+2000)', 1],
    ['tests/face-frames.spec.ts', 'page.waitForTimeout(5000)', 1],
    ['tests/first-run.spec.ts', 'page.waitForTimeout(400)', 1],
    ['tests/frame.spec.ts', 'setTimeout(resolve,300)', 1],
    ['tests/good-morning-routine.spec.ts', 'page.waitForTimeout(5000)', 1],
    ['tests/password-link.spec.ts', 'person.waitForTimeout(30000-Date.now()%30000+500)', 1],
    ['tests/password.spec.ts', 'page.waitForTimeout(30000-Date.now()%30000+500)', 1],
    ['tests/provider-failover.spec.ts', 'page.waitForTimeout(12000)', 1],
    ['tests/provider-fallback.spec.ts', 'page.waitForTimeout(12000)', 1],
    ['tests/provider-fallback.spec.ts', 'page.waitForTimeout(5000)', 1],
    ['tests/settings-engine-wait.spec.ts', 'setTimeout(resolve,drawnWithin)', 1],
    ['tests/sign-in.ts', 'page.waitForTimeout(1000)', 1],
    ['tests/sign-in.ts', 'page.waitForTimeout(3000)', 1],
    ['tests/slow-reads.ts', 'setTimeout(resolve, 400)', 1],
    ['tests/team-chat-agents.spec.ts', 'page.waitForTimeout(12000)', 1],
    ['tests/team-chat-team.spec.ts', 'page.waitForTimeout(20000)', 1],
    ['tests/team-chat-team.spec.ts', 'page.waitForTimeout(3000)', 1],
  ];
}
