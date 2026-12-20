// Captures a named screen of the approved design reference and the same built screen at one width, in English and
// dark (ADR 0070), and writes them side by side (#285). Usage and flags: design/COMPARE.md.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { chromium } from '@playwright/test';
import { defaultSignIn, outputPaths, parseArgs, referenceProblems, referenceRoot, screens, startStaticServer } from './design-compare-lib.mjs';

import { measure, differences } from './design-landmarks.mjs';

async function capture(page, options, side) {
  await page.evaluate(() => document.fonts.ready);
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  const image = await page.screenshot({ animations: 'disabled', caret: 'hide' });
  return { image, landmarks: await measure(page, options.screen, side), url: page.url() };
}

// The password sign-in of tests/sign-in.ts, with the local seed's password unless GTMWORKS_SIGN_IN_PASSWORD names another.
async function signIn(page, options) {
  await page.goto(`${options.builtUrl}/sign-in`);
  await page.getByLabel('Email', { exact: true }).fill(options.signIn);
  await page.getByLabel('Password', { exact: true }).fill(process.env.GTMWORKS_SIGN_IN_PASSWORD || 'local-seed-password');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  try { await page.waitForURL(url => !url.pathname.startsWith('/sign-in'), { timeout: 30000 }); }
  catch { throw new Error(`Could not sign in as ${options.signIn} with a password.`); }

}

async function compose(browser, options, shots) {
  const caption = side => `${side} · ${options.width}px`;
  const column = (side, png) => `<figure><figcaption>${caption(side)}</figcaption><img src="data:image/png;base64,${png.toString('base64')}"></figure>`;
  const html = `<!doctype html><html lang="en" dir="ltr"><style>
    body { margin: 0; background: #e5e5e5; font: 600 20px/1 system-ui, sans-serif; color: #171717; }
    main { display: flex; gap: 16px; padding: 16px; align-items: flex-start; width: max-content; }
    figure { margin: 0; background: #fff; }
    figcaption { padding: 12px 16px; border-bottom: 1px solid #d4d4d4; }
    img { display: block; width: ${options.width}px; }
  </style><main>${column('reference', shots.reference)}${shots.built ? column('built', shots.built) : ''}</main></html>`;
  const page = await browser.newPage({ viewport: { width: (shots.built ? 2 : 1) * options.width + (shots.built ? 48 : 32), height: options.height } });
  try {
    await page.setContent(html);
    await page.evaluate(() => Promise.all(Array.from(document.images, image => image.decode())));
    return await page.screenshot({ fullPage: true });
  } finally {
    await page.close();
  }
}

async function main() {
  const args = process.argv.slice(2);
  const positional = args.length === 1 && !args[0].startsWith('-');
  const names = positional && args[0] === 'all' ? Object.keys(screens) : [args[0]];
  const runs = positional ? names.flatMap(name => [1440, 390].map(width =>
    parseArgs(['--screen', name, '--width', String(width), '--sign-in', defaultSignIn]))) : [parseArgs(args)];
  const problems = referenceProblems(referenceRoot);
  if (problems.length) throw new Error('design-reference-layout/ is not the approved copy:\n' + problems.join('\n'));
  const server = await startStaticServer(referenceRoot);
  const browser = await chromium.launch();
  try {
    let storageState;
    for (const options of runs) {
      options.height = options.width === 390 ? 844 : 900;
      const paths = outputPaths(options);
      const context = await browser.newContext({
        viewport: { width: options.width, height: options.height }, storageState,
        colorScheme: 'dark', reducedMotion: 'reduce',
      });
      try {
        const screen = screens[options.screen];
        const page = await context.newPage();
        await page.goto('http://127.0.0.1:' + server.address().port + '/app/index.html' + screen.hash);
        await page.locator('#screens .scr').first().waitFor({ state: 'attached' });
        // The review strip belongs outside the product viewport.
        await page.addStyleTag({ content: '.proto { bottom: 0 !important } #screens { display: none }' });
        const reference = await capture(page, options, 0);
        const shots = { reference: reference.image };
        mkdirSync(dirname(paths.sideBySide), { recursive: true });
        writeFileSync(paths.reference, shots.reference);
        if (!options.referenceOnly) {
          if (options.signIn && !storageState) {
            await signIn(page, options);
            storageState = await context.storageState();
          }
          const response = await page.goto(options.builtUrl + options.builtPath);
          if (!response.ok()) throw new Error('Built route returned ' + response.status() + ': ' + options.builtPath);
          await page.locator('[data-workspace]').waitFor();
          const boardMarker = { card: '.card-window', 'boards-home': '#hm-main', plan: '#canvas', dock: '#canvas', search: '#canvas' }[options.screen];
          if (boardMarker) await page.frameLocator('main.plan-board-frame iframe').locator(boardMarker).waitFor();
          if (options.screen === 'dock') await page.locator('.top-lead:visible, .m-lead:visible').click();
          if (options.screen === 'search') await page.locator('.top-search:visible, .m-top-end [aria-haspopup=dialog]:visible').click();
          if (options.screen === 'search') await page.locator('.pal').waitFor();
          if (options.screen === 'dock') await page.locator('.lead-dock').waitFor();
          const built = await capture(page, options, 1);
          const changes = differences(reference.landmarks, built.landmarks);
          const report = { screen: options.screen, width: options.width, height: options.height,
            pass: changes.length === 0, reference: reference.landmarks, built: built.landmarks, changes };
          writeFileSync(paths.sideBySide.replace(/\.png$/i, '.json'), JSON.stringify(report, null, 2));
          console.log(options.screen, options.width, report.pass ? 'PASS' : 'DIFF', changes.length, paths.sideBySide);
          shots.built = built.image;
          writeFileSync(paths.built, shots.built);
        }
        writeFileSync(paths.sideBySide, await compose(browser, options, shots));
      } finally { await context.close(); }
    }
  } finally {
    await browser.close();
    await new Promise(resolve => server.close(resolve));
  }
}
main().catch(error => { console.error(error.message); process.exitCode = error.exitCode ?? 1; });
