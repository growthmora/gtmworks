import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTED_AGAIN, countedPauses, fixedWaits, linesOf, browserTestFiles, componentTestFiles, nodeTestFiles, treePauses, treeWaits } from '../scripts/fixed-waits.mjs';

// #1222 (spec #1215, vault decision 0100): a browser test may not wait a fixed time, so the suite grows no test that
// depends on the runner's speed. Playwright's own ESLint rule (`playwright/no-wait-for-timeout`) sees only
// `waitForTimeout`, and its exceptions would be disable comments scattered over the files; this check sees the timer
// sleeps too. Since #2752 (spec #2749) it also refuses a loop that waits a fixed count of steps, the shape of #2736, in the
// browser tests and the component tests, and since #2753 it allows no exception: what a test waits for is a region's own
// signal (`settled`, tests/settled.ts), a locator, `expect.poll`, a response, or the lane's server clock and its worker's
// passes (tests/server-time.ts). Since #3924 it refuses a test's own copy of the wait for motion to end: the one wait is
// `motionEnded` (tests/settled.ts).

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

test('a loop that waits a fixed count of steps is a fixed wait: a counter bound with a second condition, or a clock or frame awaited', () => {
  assert.deepEqual(fixedWaits(`
    for (let step = 0; step < 200 && seen.tests.length < 14; step++) await vi.advanceTimersByTimeAsync(1000);
    for (let frame = 0; frame < 5; frame++) await new Promise(drawn => requestAnimationFrame(drawn));
    for(let tries=0;tries<600;tries++) { await page.evaluate(() => 1); await nextFrame(page); }
    while (waited < 30) { waited++; await sleep(100); }
    do { n++; await tick(); } while (n < 10);
    for (let frame = 5; frame > 0; frame--) await nextFrame();
    while (left >= 1) { left--; await tick(); }
  `, 'sample.test.tsx', { timers: false }), [
    'for (let step = 0; step < 200 && seen.tests.length < 14; step++)',
    'for (let frame = 0; frame < 5; frame++)',
    'for(let tries=0;tries<600;tries++)',
    'while (waited < 30)',
    'do while (n < 10)',
    'for (let frame = 5; frame > 0; frame--)',
    'while (left >= 1)',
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

test('a test\'s own copy of the wait for motion to end is refused: the one wait is motionEnded (tests/settled.ts, #3924)', () => {
  assert.deepEqual(fixedWaits(`
    const settled=async(page)=>{ await composer(page).evaluate(node=>Promise.all(node.getAnimations().map(animation=>animation.finished))); };
    await expect.poll(() => open.evaluate(found => found.getAnimations().length)).toBe(0);
    await Promise.all(document.getAnimations().filter(one => !face(one)).map(one => one.finished.catch(() => {})));
  `), [
    'Promise.all(node.getAnimations().map(animation=>animation.finished))',
    'expect.poll(() => open.evaluate(found => found.getAnimations().length))',
    'Promise.all(document.getAnimations().filter(one => !face(one)).map(one => one.finished.catch(() => {})))',
  ]);
});

test('the shared wait, an animation finished by the test, and a look at what moves are no copy of it', () => {
  assert.deepEqual(fixedWaits(`
    await motionEnded(composer(page), 'the box');
    part.getAnimations().forEach(animation => animation.finish());
    expect(face.getAnimations({ subtree: true })).toHaveLength(0);
    await expect.poll(() => running(page)).toEqual([]);
    await Promise.all(rows.map(row => row.click()));
  `), []);
});

test('a component test may move a fake clock, so its timer sleeps are no fixed wait, and its waitForTimeout still is', () => {
  const text = `await new Promise(resolve => setTimeout(resolve, 50)); await page.waitForTimeout(500);`;
  assert.deepEqual(fixedWaits(text, 'a.test.tsx', { timers: false }), ['page.waitForTimeout(500)']);
  assert.deepEqual(fixedWaits(text), ['setTimeout(resolve, 50)', 'page.waitForTimeout(500)']);
});

test('one look at the page that expects something there is refused, and one that waits, or expects nothing, is not (#4772)', () => {
  const once = text => fixedWaits(`async function look(){ ${text} }`);
  assert.deepEqual(once(`expect(await row.textContent()).toBe('Launch');`), [`expect(await row.textContent()).toBe('Launch')`]);
  assert.deepEqual(once(`expect((await rows.allTextContents()).slice(0,2), 'the newest two').toEqual(['A','B']);`), [`expect((await rows.allTextContents()).slice(0,2), 'the newest two').toEqual(['A','B'])`]);
  assert.deepEqual(once(`expect(Number(await badge.textContent())).toBe(3);`).length, 1);
  assert.deepEqual(once(`expect([await a.count(), await b.count()]).toEqual([1, 2]);`).length, 1);
  assert.deepEqual(once(`await expect(row).toHaveText('Launch'); await expect.poll(() => row.textContent()).toBe('Launch');`), []);
  assert.deepEqual(once(`expect(await row.count()).toBe(0); expect(await row.innerHTML()).not.toMatch(/co-/); expect(await row.getAttribute('dir')).toBeNull();`), []);
  // Kept in a value first, a look that does not even wait for its element is as early; an address read off its element is not.
  assert.deepEqual(once(`const names = await rows.allTextContents(); expect(names).toEqual(['A']); expect(names.length).toBeGreaterThan(0); expect(names).not.toContain('B');`), [`expect(names).toEqual(['A'])`, `expect(names.length).toBeGreaterThan(0)`]);
  assert.deepEqual(once(`const total = await rows.count(); { expect(total).toBe(7); }`), ['expect(total).toBe(7)']);
  assert.deepEqual(once(`const href = await link.getAttribute('href'); expect(href).toMatch(/files/); const total = await rows.count(); await expect(other).toHaveCount(total);`), []);
  // What a look gives a request is no comparison, and a component test's page is the test's own.
  assert.deepEqual(once(`expect((await send(await address.inputValue())).status).toBe(201);`), []);
  assert.deepEqual(fixedWaits(`expect(await row.textContent()).toBe('Launch');`, 'a.test.tsx', { timers: false }), []);
});

test('a lock the database holds for a time is refused, and a pause between two looks inside it is not (#4772)', () => {
  assert.deepEqual(fixedWaits("spawn('docker', [`begin; select 1 from t where id='${id}' for update; select pg_sleep(3); commit;`]);"), ['pg_sleep(3)']);
  assert.deepEqual(fixedWaits('const holding = (sql, seconds) => run(`begin; ${sql}; select pg_sleep(${seconds}); commit;`);'), ['pg_sleep(']);
  assert.deepEqual(fixedWaits(`run("select pg_sleep_for('2 seconds')");`), ["pg_sleep_for('2 seconds')"]);
  assert.deepEqual(fixedWaits('run(`do $$ begin loop exit when ${seen}; perform pg_sleep(0.05); end loop; end $$`); // pg_sleep(8)'), []);
});

test('an act made again until it takes is refused, and one act whose outcome is waited for is not (#4772)', () => {
  assert.deepEqual(fixedWaits(`
    await expect(async () => { await add.click(); await expect(form).toBeVisible({ timeout: 2000 }); }).toPass({ timeout: 30000 });
    await expect.poll(async () => { if (!await box.isVisible()) await page.keyboard.press('Control+k'); return box.isVisible(); }).toBe(true);
    await vi.waitFor(async () => { await button.click(); expect(sent).toHaveBeenCalled(); });
  `), [
    'expect(async () => { await add.click(); await expect(form).toBeVisible({ timeout: 2000 }); }).toPass({ timeout: 30000 })',
    "expect.poll(async () => { if (!await box.isVisible()) await page.keyboard.press('Control+k'); return box.isVisible(); })",
    'vi.waitFor(async () => { await button.click(); expect(sent).toHaveBeenCalled(); })',
  ]);
  assert.deepEqual(fixedWaits(`
    await add.click(); await expect(form).toBeVisible();
    await expect(async () => { await page.goto('/c/home'); expect(await read()).toBe(3); }).toPass();
    await vi.waitFor(() => expect(sent).toHaveBeenCalledOnce());
  `), []);
});

test('a glance at an element that may not be there is refused when it waits for the element, and one that answers at once is not (#4772)', () => {
  assert.deepEqual(fixedWaits(`
    await expect.poll(async () => { const shown = await toast.textContent().catch(() => null) ?? ''; if (!shown) await page.clock.runFor(250); return shown; }).toContain('Saved');
    if (await fold.getAttribute('aria-expanded').catch(() => null) === 'false') await fold.click();
  `), ['toast.textContent().catch(() => null)', "fold.getAttribute('aria-expanded').catch(() => null)"]);
  assert.deepEqual(fixedWaits(`
    const shown = (await toast.allTextContents()).join(' ');
    const time = await clock.textContent({ timeout: 1000 }).catch(() => '');
    const text = await toast.textContent();
    await toast.click().catch(() => {});
  `), []);
});

test('a file that means to act again says why, and still holds that one act', () => {
  for (const [file, why] of ACTED_AGAIN) { assert.ok(why.length > 40, file); assert.equal(fixedWaits(readFileSync(file, 'utf8'), file).length, 1, file); }
});

test('a node test that gives up on a state after a count of pauses is refused, and one that asks a set number of times is not (#4857)', () => {
  assert.deepEqual(countedPauses(`
    for(let wait=0;!tests().length&&wait<200;wait++) await new Promise(resolve=>setTimeout(resolve,5));
    let n = 0; while (!started.closed && n++ < 50) await sleep(20);
    let tries = 0; do { await sleep(20); tries++; } while (!seen() && tries < 50);
  `), ['for(let wait=0;!tests().length&&wait<200;wait++)', 'while (!started.closed && n++ < 50)', 'do while (!seen() && tries < 50)']);
  assert.deepEqual(countedPauses(`
    await until(() => tests().length, 'the first test to reach the Engine');
    for (let seed = 1; seed <= 50 && !passed; seed++) passed = await order(seed);
    for (let round = 0; !settled && round < 1000; round++) { await drain(); t.mock.timers.tick(hold); }
    for (let reload = 0; reload < 20; reload++) { await sleep(60); again(); }
    for (const ends = Date.now() + 5000; !ready();) { assert.ok(Date.now() < ends, 'it is ready'); await sleep(5); }
  `), []);
});

test('each fixed wait is named by the line it stands on, one written twice by each of its lines (#4772)', () => {
  const text = "a();\nawait page.waitForTimeout(5);\nexpect(await row\n  .textContent()).toBe('A');\nawait page.waitForTimeout(5);\n";
  assert.deepEqual(linesOf(text, fixedWaits(text)), [2, 5, 3]);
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

test('no browser test or component test waits a fixed time or a fixed count of steps', () => {
  // The list of exceptions emptied with #2753 (spec #2749) and is gone: a test waits for what it needs, a region's
  // `settled`, a locator, `expect.poll`, a response, the page's own clock (`page.clock`), the lane's server clock or a pass
  // of its worker (tests/server-time.ts).
  const found = treeWaits().map(wait => `${wait}: wait for what the test needs (a locator, expect.poll, a response, tests/server-time.ts) instead of a fixed time, a count or one look, act once (an act waits for its target to be wired, tests/wired.ts) and wait for what it does, and laneHeld or laneWaits (tests/lane-db.mjs) for a lock held while the test acts, and count() or allTextContents() for a glance that may find nothing`);
  assert.deepEqual(found, []);
});

test('no node test gives up on a state after a count of pauses (#4857)', () => {
  assert.ok(nodeTestFiles().includes('tests/hermes-apps.test.mjs'));
  assert.deepEqual(treePauses().map(wait => `${wait}: wait for the state with \`until\` (tests/until.mjs), or for the event itself, never for a count of pauses`), []);
});
