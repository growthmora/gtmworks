// Screenshots and a short animation of the real app (#3922), made again in one command from the demo team on a local
// `npm run cloud:up` app: `npm run docs:screenshots`. The demo seed (`scripts/demo-seed.mjs`) is run first (it is
// idempotent), then Chromium signs in as the demo Owner, answers first run's one question if the Company is still waiting
// for it, and takes each screen at its exact size into docs/images/ under the budgets in ./docs-screenshots-lib.mjs.
// The pictures show only demo data (`@example.com` people, Copperleaf Coffee) and the app's normal dark look: no cursor,
// toast, console overlay, dev badge or key.
import { existsSync, mkdirSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { chromium } from 'playwright';
import { expect } from '@playwright/test';
import sharp from 'sharp';
import { seedDemo } from './demo-seed.mjs';
import { assertLocalTarget } from './first-run-db.mjs';
import { animationFile, animationSize, encodeAnimation, encodeWebp, limits, stills } from './docs-screenshots-lib.mjs';

const origin = 'http://127.0.0.1:3000';
const outDir = resolve('docs/images');
const demoOwner = { email: 'maya.chen@example.com', password: 'local-seed-password' };
const animationCardName = 'Launch email subject line';
const sleep = ms => new Promise(done => setTimeout(done, ms));

function assert(condition, message) { if (!condition) throw new Error(message); }

async function dismissDialogs(page) {
  const whatsNew = page.getByRole('dialog', { name: 'What’s new' });
  if (await whatsNew.waitFor({ state: 'visible', timeout: 1200 }).then(() => true, () => false)) {
    const got = whatsNew.getByRole('button', { name: 'Got it' });
    if (await got.isVisible().catch(() => false)) await got.click();
  }
}

async function waitWired(page, timeout = 90000) {
  const until = Date.now() + timeout;
  for (;;) {
    try {
      await page.waitForLoadState('domcontentloaded', { timeout: 10000 });
      await page.waitForFunction(() => document.documentElement.dataset.wired === 'true', null,
        { timeout: Math.max(1000, Math.min(30000, until - Date.now())) });
      return;
    } catch (error) {
      if (Date.now() >= until) throw error;
      await sleep(500);
    }
  }
}

async function answerFirstRun(page) {
  const dialog = page.locator('.fr[role="dialog"]');
  if (!(await dialog.getByRole('heading', { name: 'Will you work alone or with a team?' }).waitFor({ state: 'visible', timeout: 1500 }).then(() => true, () => false))) return;
  const open = dialog.getByRole('button', { name: 'Skip' });
  await expect(async () => {
    await dialog.getByRole('radio', { name: 'With a team' }).check();
    await dialog.getByRole('button', { name: 'Continue' }).click();
    await expect(dialog.getByRole('heading', { name: 'Who’s on your team?' })).toBeVisible();
    await expect(open).toBeEnabled();
    await open.click();
  }).toPass({ timeout: 60000 });
  await page.waitForURL(url => url.pathname.endsWith('/chat') || url.pathname.includes('/conversations/'), { timeout: 60000 });
  await waitWired(page);
}

async function waitNoToast(page, timeout = 10000) {
  try {
    await expect(page.locator('.toast-host .toast')).toHaveCount(0, { timeout });
  } catch {
    throw new Error('A toast remained on the page instead of leaving before the capture.');
  }
}

async function signIn(page) {
  await page.goto(`${origin}/sign-in`, { waitUntil: 'domcontentloaded', timeout: 120000 });
  for (let attempt = 1; ; attempt++) {
    await page.getByLabel('Email', { exact: true }).fill(demoOwner.email);
    await page.getByLabel('Password', { exact: true }).fill(demoOwner.password);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
    const outcome = async () => !new URL(page.url()).pathname.startsWith('/sign-in')
      ? 'signed in'
      : await page.getByText('Wrong email or password.').isVisible()
        ? 'wrong'
        : await page.getByText('Too many sign-in attempts. Try again later.').isVisible()
          ? 'limited'
          : 'waiting';
    await expect.poll(outcome, { timeout: 90000 }).not.toBe('waiting');
    const result = await outcome();
    if (result === 'signed in') break;
    if (result === 'wrong') throw new Error(`Sign-in refused for ${demoOwner.email}: wrong email or password`);
    if (attempt >= 10) throw new Error(`Sign-in for ${demoOwner.email} is still rate limited`);
    await sleep(3000);
    await page.reload({ waitUntil: 'domcontentloaded' });
  }
  await waitWired(page);
  await dismissDialogs(page);
  await answerFirstRun(page);
  await dismissDialogs(page);
  await waitNoToast(page, 12000);
}

async function gotoWired(page, path) {
  for (let attempt = 1; attempt <= 4; attempt++) {
    try {
      const response = await page.goto(`${origin}${path}`, { waitUntil: 'domcontentloaded', timeout: 120000 });
      if (!response || response.status() >= 500) throw new Error(`${path} answered ${response?.status()}`);
      if (new URL(page.url()).pathname.startsWith('/sign-in')) throw new Error(`${path} went to sign-in`);
      await page.waitForFunction(() => document.documentElement.dataset.wired === 'true', null, { timeout: 60000 });
      return;
    } catch (error) {
      if (attempt === 4) throw error;
      await sleep(800);
    }
  }
}

async function settle(page) {
  await dismissDialogs(page);
  await waitNoToast(page);
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done))));
}

function routes(demo) {
  const base = `/c/${demo.company.slug}`;
  return {
    teamChat: `${base}/team/${demo.agents.lead.id}`,
    plan: `${base}/plan/b/${demo.planBoard.id}`,
    kanban: `${base}/work/kanban`,
    agent: `${base}/agents/${demo.agents.copywriter.id}`,
    numbers: `${base}/numbers`,
  };
}

async function openView(page, view, demo, paths) {
  if (view === 'team-chat') {
    await gotoWired(page, paths.teamChat);
    await page.locator('.team-chat .msg').first().waitFor({ timeout: 60000 });
    await page.locator('.team-chat .transcript').evaluate(element => { element.scrollTop = element.scrollHeight; }).catch(() => {});
  } else if (view === 'plan-board') {
    await gotoWired(page, paths.plan);
    const frame = page.frameLocator('iframe[name="gw-plan"]');
    await frame.locator('html[data-wired="true"]').waitFor({ timeout: 60000 });
    await frame.locator('#canvas .list .card').first().waitFor({ timeout: 60000 });
  } else if (view === 'kanban-card') {
    await gotoWired(page, paths.kanban);
    await expect(page.locator('#board-cols')).toHaveAttribute('aria-busy', 'false', { timeout: 60000 });
    const title = page.locator('#board-cols .col[data-column="running"] .kcard__title').filter({ hasText: 'Draft the autumn roast launch plan' });
    await title.waitFor({ state: 'visible', timeout: 60000 });
    await title.click();
    await page.waitForURL(url => url.searchParams.has('card'), { timeout: 30000 });
    const window = page.locator('dialog.cw[open]');
    await window.waitFor({ state: 'visible', timeout: 60000 });
    await window.locator('.cw-title').waitFor({ timeout: 60000 });
    await window.locator('.cw-tabs').waitFor({ timeout: 60000 });
    await window.locator('.cw-desc-sec').waitFor({ timeout: 60000 });
    await window.locator('.cw-list .lg-row').first().waitFor({ timeout: 60000 }).catch(() => {});
  } else if (view === 'agent') {
    await gotoWired(page, paths.agent);
    await page.locator('.ag-hero__name').waitFor({ timeout: 60000 });
    await expect(page.locator('#agp')).toHaveAttribute('aria-busy', 'false', { timeout: 60000 });
  } else if (view === 'numbers') {
    await gotoWired(page, paths.numbers);
    await page.getByRole('heading', { level: 1, name: 'Numbers' }).waitFor({ timeout: 60000 });
    await page.waitForFunction(() => {
      const finished = document.querySelector('.numbers-page [data-figure="finished"] dd')?.textContent?.trim();
      const runs = document.querySelector('.numbers-page [data-figure="runs"] dd')?.textContent?.trim();
      const feed = document.querySelector('.numbers-page section[aria-labelledby="h-feed"]');
      if (!finished || !runs || !feed) return false;
      if (feed.querySelector('.wait-empty[role="status"]')) return false;
      return Boolean(feed.querySelector('.feed li'));
    }, null, { timeout: 60000 });
  } else {
    throw new Error(`Unknown docs screenshot view "${view}".`);
  }
}

async function boardContents(page, slug, boardId) {
  const response = await page.request.get(`${origin}/c/${slug}/plan/addon/api/boards/${boardId}`);
  if (!response.ok()) throw new Error(`Reading the Plan board answered ${response.status()}`);
  return response.json();
}

async function removeAnimationCard(page, demo) {
  const board = await boardContents(page, demo.company.slug, demo.planBoard.id);
  const open = board.lists.flatMap(list => list.cards).filter(card => card.name === animationCardName);
  const archived = (board.archivedCards ?? []).filter(card => card.name === animationCardName);
  for (const card of open) {
    const archivedAnswer = await page.request.patch(`${origin}/c/${demo.company.slug}/plan/addon/api/cards/${card.id}`, { data: { archived: true } });
    if (!archivedAnswer.ok()) throw new Error(`Archiving the animation card answered ${archivedAnswer.status()}`);
  }
  for (const card of [...open, ...archived]) {
    const deleted = await page.request.delete(`${origin}/c/${demo.company.slug}/plan/addon/api/cards/${card.id}`);
    if (!deleted.ok() && deleted.status() !== 404) throw new Error(`Deleting the animation card answered ${deleted.status()}`);
  }
}

function delaysFrom(times) {
  const result = [];
  for (let index = 0; index < times.length; index++) {
    const next = index + 1 < times.length ? times[index + 1] : times[index] + 120;
    result.push(Math.max(40, Math.min(1000, next - times[index])));
  }
  return result;
}

async function captureAnimation(browser, demo, storage, listId) {
  const context = await browser.newContext({
    viewport: animationSize, storageState: storage, colorScheme: 'dark', locale: 'en-US', timezoneId: 'UTC',
  });
  const page = await context.newPage();
  try {
    await gotoWired(page, routes(demo).teamChat);
    await page.locator('.team-chat .msg').first().waitFor({ timeout: 60000 });
    await page.locator('.team-chat .transcript').evaluate(element => { element.scrollTop = element.scrollHeight; });
    await waitNoToast(page);

    const frames = [];
    const times = [];
    let done = false;
    const recorder = (async () => {
      while (!done) {
        const at = Date.now();
        try {
          frames.push(await page.screenshot({ type: 'png', caret: 'hide' }));
          times.push(at);
        } catch {
          if (done) break;
        }
        await sleep(60);
      }
    })();

    const started = Date.now();
    try {
      await sleep(4500);
      await page.locator('.shell-rail a[data-place="work"]').click();
      // Work opens the board viewed last, or the boards' Home before one was (#4547).
      await page.waitForURL(url => /\/plan(\/b\/[^/]+)?$/.test(url.pathname), { timeout: 30000 });
      const frame = page.frameLocator('iframe[name="gw-plan"]');
      await frame.locator('html[data-wired="true"]').waitFor({ timeout: 60000 });
      if (!new URL(page.url()).pathname.endsWith(`/plan/b/${demo.planBoard.id}`)) await frame.locator(`a.btile-link[href="b/${demo.planBoard.id}"]`).first().click();
      await page.waitForURL(url => url.pathname.endsWith(`/plan/b/${demo.planBoard.id}`), { timeout: 30000 });
      await frame.locator('#canvas .list .card').first().waitFor({ timeout: 60000 });
      await sleep(1200);
      const list = frame.locator(`[data-list="${listId}"]`);
      await list.waitFor({ timeout: 60000 });
      await list.locator('.add-card').click();
      const box = list.locator('.composer textarea');
      await box.waitFor({ timeout: 30000 });
      await box.pressSequentially(animationCardName, { delay: 55 });
      await sleep(450);
      const saved = page.waitForResponse(response => response.request().method() === 'POST'
        && response.url().includes(`/plan/addon/api/lists/${listId}/cards`) && response.ok(), { timeout: 30000 });
      await box.press('Enter');
      await saved;
      await list.locator('.card').filter({ hasText: animationCardName }).waitFor({ timeout: 30000 });
      await sleep(1200);
      await box.press('Escape');
      await list.locator('.composer').waitFor({ state: 'detached', timeout: 10000 }).catch(() => {});
      await sleep(2200);
      const elapsed = Date.now() - started;
      if (elapsed < 12000) await sleep(12000 - elapsed);
    } finally {
      done = true;
      await recorder;
    }

    assert(frames.length > 10, `The animation captured only ${frames.length} frames.`);
    const delays = delaysFrom(times);
    let total = delays.reduce((sum, value) => sum + value, 0);
    const [minimum, maximum] = limits.animationSeconds;
    if (total < minimum * 1000) {
      delays[delays.length - 1] += minimum * 1000 - total;
      total = delays.reduce((sum, value) => sum + value, 0);
    }
    if (total > maximum * 1000) throw new Error(`The animation lasted ${(total / 1000).toFixed(1)} s, over ${maximum} s.`);
    const data = await encodeAnimation(frames, delays);
    writeFileSync(join(outDir, animationFile), data);
    const check = await sharp(data, { animated: true }).metadata();
    const seconds = (check.delay ?? []).reduce((sum, value) => sum + value, 0) / 1000;
    assert(seconds >= minimum, `The encoded animation is ${seconds.toFixed(1)} s, shorter than 10 s.`);
    assert(seconds <= maximum, `The encoded animation is ${seconds.toFixed(1)} s, longer than 20 s.`);
    console.log(`${animationFile}: ${check.width}x${check.pageHeight}, ${check.pages} frames, ${(total / 1000).toFixed(1)} s, ${data.length} bytes`);
  } finally {
    await removeAnimationCard(page, demo).catch(() => {});
    await context.close();
  }
}

async function main() {
  assertLocalTarget(origin);
  mkdirSync(outDir, { recursive: true });
  const demo = await seedDemo();
  const paths = routes(demo);

  const browser = await chromium.launch();
  try {
    const signInContext = await browser.newContext({
      viewport: { width: 1440, height: 900 }, colorScheme: 'dark', locale: 'en-US', timezoneId: 'UTC',
    });
    let storage;
    try {
      const page = await signInContext.newPage();
      await signIn(page);
      storage = await signInContext.storageState();
    } finally {
      await signInContext.close();
    }

    // The dev server compiles each route once; warming them here keeps the captures free of a first-compile reload.
    const warmContext = await browser.newContext({
      viewport: { width: 1440, height: 900 }, storageState: storage, colorScheme: 'dark', locale: 'en-US', timezoneId: 'UTC',
    });
    try {
      const page = await warmContext.newPage();
      for (const view of ['team-chat', 'plan-board', 'kanban-card', 'agent', 'numbers']) {
        await openView(page, view, demo, paths);
        await dismissDialogs(page);
        await sleep(300);
      }
      await removeAnimationCard(page, demo);
    } finally {
      await warmContext.close();
    }

    let animationList;
    const apiContext = await browser.newContext({ storageState: storage, colorScheme: 'dark', locale: 'en-US', timezoneId: 'UTC' });
    try {
      const page = await apiContext.newPage();
      const board = await boardContents(page, demo.company.slug, demo.planBoard.id);
      animationList = board.lists.find(list => list.name === 'Brief & Copy');
    } finally {
      await apiContext.close();
    }
    assert(animationList, 'The Plan board has no "Brief & Copy" list for the animation.');

    for (const width of [1440, 390]) {
      const context = await browser.newContext({
        viewport: { width, height: width === 390 ? 844 : 900 }, storageState: storage, colorScheme: 'dark',
        reducedMotion: 'reduce', locale: 'en-US', timezoneId: 'UTC',
      });
      try {
        const page = await context.newPage();
        for (const shot of stills.filter(entry => entry.width === width)) {
          await openView(page, shot.view, demo, paths);
          await settle(page);
          const raw = await page.screenshot({ type: 'png', animations: 'disabled', caret: 'hide' });
          const data = await encodeWebp(raw);
          assert(data.length <= limits.imageBytes, `${shot.file} is ${data.length} bytes, over 500 KB.`);
          writeFileSync(join(outDir, shot.file), data);
          console.log(`${shot.file}: ${shot.width}x${shot.height}, ${data.length} bytes`);
        }
      } finally {
        await context.close();
      }
    }

    await captureAnimation(browser, demo, storage, animationList.id);

    for (const shot of stills) {
      const path = join(outDir, shot.file);
      assert(existsSync(path), `${shot.file} was not written.`);
      assert(statSync(path).size <= limits.imageBytes, `${shot.file} is over 500 KB.`);
    }
    const animationPath = join(outDir, animationFile);
    assert(existsSync(animationPath), `${animationFile} was not written.`);
    assert(statSync(animationPath).size <= limits.animationBytes, `${animationFile} is over 5 MB.`);
  } finally {
    await browser.close();
  }
}

if (process.argv[1] && resolve(process.argv[1]) === resolve('scripts/docs-screenshots.mjs')) {
  main().catch(error => { console.error(`docs:screenshots failed: ${error?.stack || error}`); process.exitCode = 1; });
}
