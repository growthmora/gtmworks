// The measured design compare (#3792): every screen of spec #3698 on the approved prototype `design-reference-layout/`
// and on the built app, at 1440 × 900 and 390 × 844, in English and dark (ADR 0070). Each screen's landmarks and named
// elements are measured on both sides and judged (scripts/design-compare-lib.mjs); the side-by-side images, the verdict
// (report.json) and the job summary (summary.md) are written to the output folder, and the run fails when a measure
// differs with no line in the allow file. Usage and flags: design/COMPARE.md.
//   node scripts/design-compare.mjs [--screen a,b] [--size desktop|phone] [--fixture] [--built-url URL] [--sign-in EMAIL] [--out DIR] [--reference-only]
//   node scripts/design-compare.mjs plan [--all] < changed-files   prints `design-compare-run=<true|false>` and `design-screens=<the screens the change touches>`
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import {
  allowProblems, askedFor, boardFixture, builtPathOf, judge, measureInPage, outputPaths, parseArgs, referencePage,
  referenceProblems, referenceRoot, screens, screensFor, sizes, startStaticServer, summary, verdict,
} from './design-compare-lib.mjs';

/** @typedef {import('./design-compare-lib.mjs').BoardFixture} BoardFixture */

async function settle(page) {
  await page.waitForLoadState('networkidle', { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(600);
}

async function runStep(page, step) {
  const [[action, value]] = Object.entries(step);
  if (action === 'press') return page.keyboard.press(value);
  const target = page.locator(value).first();
  if (action === 'waitFor') return target.waitFor({ state: 'visible', timeout: 20000 });
  if (action === 'click') return target.click({ timeout: 20000 });
  throw new Error(`Unknown step ${action}`);
}

// The prototype's own screen strip and "View as" strip are tools of the prototype, not product (its README): hidden,
// and the app given the whole window, as the product has it.
const withoutStrip = ':root { --screens-h: 0px !important; } #screens { display: none !important; }';

async function captureReference(browser, port, screen, size) {
  const context = await browser.newContext({ viewport: sizes[size], colorScheme: 'dark', reducedMotion: 'reduce' });
  try {
    const page = await context.newPage();
    await page.addInitScript(css => { document.addEventListener('DOMContentLoaded', () => { const style = document.createElement('style'); style.textContent = css; document.head.append(style); }); }, withoutStrip);
    await page.goto(`http://127.0.0.1:${port}/${referencePage}${screens[screen].reference}`);
    await settle(page);
    const measured = await page.evaluate(measureInPage, askedFor(screen, size, 'reference'));
    return { measured, png: await page.screenshot({ animations: 'disabled', caret: 'hide' }) };
  } finally {
    await context.close();
  }
}

// The password sign-in of tests/sign-in.ts, with the local seed's password unless GTMWORKS_SIGN_IN_PASSWORD names another.
async function signedIn(browser, options, size) {
  const context = await browser.newContext({ viewport: sizes[size], colorScheme: 'dark', reducedMotion: 'reduce' });
  const page = await context.newPage();
  await page.goto(`${options.builtUrl}/sign-in`);
  await page.getByLabel('Email', { exact: true }).fill(options.signIn);
  await page.getByLabel('Password', { exact: true }).fill(process.env.GTMWORKS_SIGN_IN_PASSWORD || 'local-seed-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  try { await page.waitForURL(url => !url.pathname.startsWith('/sign-in'), { timeout: 60000 }); }
  catch { throw new Error(`Could not sign in as ${options.signIn} with a password.`); }
  return { context, page };
}

/** Makes the compare's board through the Plan board's own API as the signed-in Owner (`--fixture`). @returns {Promise<BoardFixture>} */
async function makeBoard(page, options) {
  const api = `${options.builtUrl}/c/rs-learning/plan/addon/api`;
  const call = async (path, body) => {
    const answer = await page.request.post(`${api}/${path}`, { data: body });
    if (!answer.ok()) throw new Error(`The compare's board could not be made: POST ${path} answered ${answer.status()} ${await answer.text()}`);
    return answer.json();
  };
  const board = await call('boards', { name: boardFixture.name });
  let card = '';
  for (const [name, cards] of boardFixture.lists) {
    const list = await call(`boards/${board.id}/lists`, { name });
    for (const title of cards) {
      const made = await call(`lists/${list.id}/cards`, { name: title, at: 'end' });
      if (title === boardFixture.open) card = made.id;
    }
  }
  return { board: board.id, card };
}

async function captureBuilt(page, options, screen, size, fixture) {
  await page.goto(`${options.builtUrl}${builtPathOf(screens[screen], fixture)}`);
  await settle(page);
  let stepError = '';
  try {
    for (const step of screens[screen].builtSteps ?? []) await runStep(page, step);
  } catch (error) {
    stepError = `not opened: ${String(error.message).split('\n')[0]}`;
  }
  if (screens[screen].builtSteps) await settle(page);
  const measured = { ...await page.evaluate(measureInPage, askedFor(screen, size, 'built')), stepError };
  return { measured, png: await page.screenshot({ animations: 'disabled', caret: 'hide' }) };
}

async function compose(browser, size, shots) {
  const { width } = sizes[size];
  const column = (side, png) => `<figure><figcaption>${side} · ${width} × ${sizes[size].height}</figcaption><img src="data:image/png;base64,${png.toString('base64')}"></figure>`;
  const html = `<!doctype html><html lang="en" dir="ltr"><style>
    body { margin: 0; background: #e5e5e5; font: 600 20px/1 system-ui, sans-serif; color: #171717; }
    main { display: flex; gap: 16px; padding: 16px; align-items: flex-start; width: max-content; }
    figure { margin: 0; background: #fff; }
    figcaption { padding: 12px 16px; border-bottom: 1px solid #d4d4d4; }
    img { display: block; width: ${width}px; }
  </style><main>${column('prototype', shots.reference)}${shots.built ? column('built', shots.built) : ''}</main></html>`;
  const page = await browser.newPage({ viewport: { width: (shots.built ? 2 : 1) * width + 48, height: 600 } });
  try {
    await page.setContent(html);
    await page.evaluate(() => Promise.all(Array.from(document.images, image => image.decode())));
    return await page.screenshot({ fullPage: true });
  } finally {
    await page.close();
  }
}

// `plan`: the screens a change touches, from its files on stdin (NUL- or line-separated); `plan --all`: every screen, for
// a pull request whose change CI could not read.
function plan() {
  const touched = process.argv[3] === '--all' ? Object.keys(screens) : screensFor(readFileSync(0, 'utf8').split(/[\0\n]/).filter(Boolean));
  console.log(`design-compare-run=${touched.length > 0}\ndesign-screens=${touched.join(',')}`);
}

async function main() {
  let options;
  try {
    options = parseArgs(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exit(error.exitCode ?? 1);
  }
  // The reference is the approved copy, byte for byte, or nothing is compared with it.
  const problems = referenceProblems(referenceRoot);
  if (problems.length) {
    console.error(`design-reference-layout/ is not the approved copy (design/COMPARE.md):\n${problems.join('\n')}`);
    process.exit(1);
  }
  const allow = JSON.parse(readFileSync(options.allow, 'utf8'));
  const wrong = allowProblems(allow);
  if (wrong.length) {
    console.error(`${options.allow} is not a valid allow file:\n${wrong.join('\n')}`);
    process.exit(1);
  }
  mkdirSync(options.out, { recursive: true });
  // Loaded here, so `plan` runs where only Node is (CI's first job installs no dependencies).
  const { chromium } = await import('@playwright/test');
  const server = await startStaticServer(referenceRoot);
  const browser = await chromium.launch();
  /** @type {{ screen: string, size: string, lines: import('./design-compare-lib.mjs').Line[] }[]} */
  const results = [];
  try {
    const { port } = server.address();
    /** @type {BoardFixture | null} */ let fixture = null;
    for (const size of options.sizes) {
      const built = options.referenceOnly ? null : await signedIn(browser, options, size);
      try {
        if (built && options.fixture && !fixture) fixture = await makeBoard(built.page, options);
        for (const screen of options.screens) {
          const paths = outputPaths(options.out, screen, size);
          const reference = await captureReference(browser, port, screen, size);
          writeFileSync(paths.reference, reference.png);
          let shot = null;
          if (built) {
            shot = await captureBuilt(built.page, options, screen, size, fixture).catch(error => ({ error }));
            if (shot.error) {
              console.error(`${screen} ${size}: the built page could not be measured: ${shot.error.message}`);
              shot = { measured: { landmarks: {}, styles: {} }, png: await built.page.screenshot().catch(() => null) };
            }
            if (shot.png) writeFileSync(paths.built, shot.png);
            results.push({ screen, size, lines: judge(reference.measured, shot.measured) });
          }
          writeFileSync(paths.sideBySide, await compose(browser, size, { reference: reference.png, built: shot?.png }));
          console.log(paths.sideBySide);
        }
      } finally {
        await built?.context.close();
      }
    }
  } finally {
    await browser.close();
    await new Promise(done => server.close(done));
  }
  if (options.referenceOnly) return;
  const judged = verdict(results, allow);
  const text = summary(results, judged, process.env.DESIGN_COMPARE_ARTIFACT);
  writeFileSync(`${options.out}/summary.md`, `${text}\n`);
  writeFileSync(`${options.out}/report.json`, `${JSON.stringify({ results, ...judged }, null, 1)}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
  for (const line of judged.failing) console.error(`differs: ${screens[line.screen].name}, ${line.size}: ${line.measure}: prototype ${line.reference}, built ${line.built}`);
  for (const entry of judged.fixed) console.error(`fixed: the allow file's line for ${entry.screen} (#${entry.ticket}) matches nothing now; remove it with the fix`);
  console.log(judged.passes ? `Every screen matches the prototype${judged.allowed.length ? `, but for ${judged.allowed.length} measures the allow file names` : ''}.` : `The built screens differ from the prototype: ${options.out}/summary.md`);
  process.exit(judged.passes ? 0 : 1);
}

if (process.argv[2] === 'plan') plan();
else await main();
