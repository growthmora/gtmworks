import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fixedWaits, waitsBeyond, browserTestFiles, componentTestFiles, treeWaits } from '../scripts/fixed-waits.mjs';

// #1222 (spec #1215, vault decision 0100): a browser test may not wait a fixed time, so the suite grows no test that
// depends on the runner's speed. Playwright's own ESLint rule (`playwright/no-wait-for-timeout`) sees only
// `waitForTimeout`, and its exceptions would be disable comments scattered over the files; this check sees the timer
// sleeps too and keeps today's waits in one list, below, that may only shrink. Since #2752 (spec #2749) it also refuses a loop
// that waits a fixed count of steps, the shape of #2736, in the browser tests and the component tests: what a test waits
// for is a region's own signal (`settled`, tests/settled.ts), a locator, `expect.poll` or a response.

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

test('a loop that waits a fixed count of steps is a fixed wait: a counter bound with a second condition, or a clock or frame awaited', () => {
  assert.deepEqual(fixedWaits(`
    for (let step = 0; step < 200 && seen.tests.length < 14; step++) await vi.advanceTimersByTimeAsync(1000);
    for (let frame = 0; frame < 5; frame++) await new Promise(drawn => requestAnimationFrame(drawn));
    for(let tries=0;tries<600;tries++) { await page.evaluate(() => 1); await nextFrame(page); }
    while (waited < 30) { waited++; await sleep(100); }
    do { n++; await tick(); } while (n < 10);
  `, 'sample.test.tsx', { timers: false }), [
    'for (let step = 0; step < 200 && seen.tests.length < 14; step++)',
    'for (let frame = 0; frame < 5; frame++)',
    'for(let tries=0;tries<600;tries++)',
    'while (waited < 30)',
    'do while (n < 10)',
  ]);
});

test('a loop that repeats an act, or that is bounded by no number written in the test, waits for nothing', () => {
  assert.deepEqual(fixedWaits(`
    for (let redraw = 0; redraw < 3; redraw++) await screen.rerender(frame(segment));
    for (let n = 0; n < 1000; n++) messages.push(user(n), replied(n));
    for (const step of clickPath) await measureClick(page, step);
    while (!(await settled(region))) await advance();
    for (let n = 0; n < rows.length && await rows[n].isVisible(); n++) await rows[n].click();
  `), []);
});

test('a component test may move a fake clock, so its timer sleeps are no fixed wait, and its waitForTimeout still is', () => {
  const text = `await new Promise(resolve => setTimeout(resolve, 50)); await page.waitForTimeout(500);`;
  assert.deepEqual(fixedWaits(text, 'a.test.tsx', { timers: false }), ['page.waitForTimeout(500)']);
  assert.deepEqual(fixedWaits(text), ['setTimeout(resolve, 50)', 'page.waitForTimeout(500)']);
});

test('the browser tests are every .ts file under tests/ but the component tests, which run on fake timers', () => {
  const files = browserTestFiles();
  for (const file of ['tests/sign-in.ts', 'tests/board-live.spec.ts', 'tests/proxy/production-shape.spec.ts']) assert.ok(files.includes(file), file);
  assert.equal(files.some(file => file.startsWith('tests/components/')), false);
  assert.equal(files.some(file => !file.endsWith('.ts')), false);
  const components = componentTestFiles();
  for (const file of ['tests/components/apps-sheet.test.tsx', 'tests/components/fake-clock.ts']) assert.ok(components.includes(file), file);
  assert.equal(components.some(file => !file.startsWith('tests/components/')), false);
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
    ['tests/components/face-moments.test.tsx', 'for (let at = 0; at < 10; at++)', 1],
    ['tests/components/message-sending.test.tsx', 'for (let frame = 0; frame < 5; frame++)', 2],
    ['tests/components/sidebar-live.test.tsx', 'for (let n = 2; n <= 12; n++)', 1],
    ['tests/components/toast.test.tsx', 'for (let n = 0; n < 10 && !toasts().length; n++)', 1],
    ['tests/conversation-archive.spec.ts', 'page.waitForTimeout(16000)', 1],
    ['tests/conversation-as-today.spec.ts', 'page.waitForTimeout(600)', 1],
    ['tests/conversation-list.spec.ts', 'page.waitForTimeout(16000)', 1],
    ['tests/conversation-read.spec.ts', 'page.waitForTimeout(1100)', 2],
    ['tests/conversation-send.spec.ts', 'page.waitForTimeout(1500)', 1],
    ['tests/conversations.spec.ts', 'setTimeout(resolve,1000)', 2],
    ['tests/dictation.spec.ts', 'page.waitForTimeout(600)', 1],
    ['tests/engine-dashboard-sockets.spec.ts', 'setTimeout(resolve,line+2000)', 1],
    ['tests/face-frames.spec.ts', 'page.waitForTimeout(5000)', 1],
    ['tests/first-run.spec.ts', 'page.waitForTimeout(400)', 1],
    ['tests/frame.spec.ts', 'setTimeout(resolve,300)', 1],
    ['tests/good-morning-routine.spec.ts', 'page.waitForTimeout(5000)', 1],
    ['tests/home-agents.spec.ts', 'for(let press=0;press<40&&!await open.evaluate(node=>node===document.activeElement);press++)', 1],
    ['tests/navigation.spec.ts', 'for (let run = 0; run < 4; run++)', 1],
    ['tests/password-link.spec.ts', 'person.waitForTimeout(30000-Date.now()%30000+500)', 1],
    ['tests/password.spec.ts', 'page.waitForTimeout(30000-Date.now()%30000+500)', 1],
    ['tests/plan-board-phones.spec.ts', 'for(let frames=0;frames<10;frames++)', 1],
    ['tests/plan-board-phones.spec.ts', 'for(let frames=0;frames<120;frames++)', 1],
    ['tests/plan-board-phones.spec.ts', 'for(let tries=0;tries<600;tries++)', 1],
    ['tests/plan-board.spec.ts', "for(let presses=0;presses<60&&await page.evaluate(()=>document.activeElement?.tagName)!=='IFRAME';presses++)", 1],
    ['tests/provider-failover.spec.ts', 'page.waitForTimeout(12000)', 1],
    ['tests/provider-fallback.spec.ts', 'page.waitForTimeout(12000)', 1],
    ['tests/provider-fallback.spec.ts', 'page.waitForTimeout(5000)', 1],
    ['tests/settings-engine-wait.spec.ts', 'setTimeout(resolve,drawnWithin)', 1],
    ['tests/settings-engine-wait.spec.ts', 'for(let load=0;load<3&&quickest>=500;load++)', 1],
    ['tests/settings-overlay.spec.ts', 'for(let presses=0;presses<8&&!await agents.evaluate(node=>node===document.activeElement);presses++)', 1],
    ['tests/sign-in.ts', 'page.waitForTimeout(1000)', 1],
    ['tests/sign-in.ts', 'page.waitForTimeout(3000)', 1],
    ['tests/sign-in.ts', 'for(let i=0;i<30 && !link;i++)', 1],
    ['tests/slow-reads.ts', 'setTimeout(resolve, 400)', 1],
    ['tests/team-chat-agents.spec.ts', 'page.waitForTimeout(12000)', 1],
    ['tests/team-chat-team.spec.ts', 'page.waitForTimeout(20000)', 1],
    ['tests/team-chat-team.spec.ts', 'page.waitForTimeout(3000)', 1],
  ];
}
