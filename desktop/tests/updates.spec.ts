import { test, expect } from '@playwright/test';
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { addInstall, choose, folder, freshComputer, pageAt, picture, programArgs, standIn, startProgram, type StandIn } from './program';

// The program takes a newer one (#5798), served by a stand-in for GitHub's releases. On Linux the program is a copy of this
// folder and its installer a script that puts the newer version in that copy; on Windows, where GTMWORKS_DESKTOP_NEXT names a
// folder holding a newer release, both are the real ones, built by the workflow.
const next = process.env.GTMWORKS_DESKTOP_NEXT, onWindows = process.platform === 'win32';
const now = (JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8')) as { version: string }).version;
const newer = next ? (JSON.parse(readFileSync(join(next, 'gtmworks-desktop.json'), 'utf8')) as { version: string }).version : '0.1.1';
const setup = `gtmworks-setup-${newer}.exe`;
const installs: StandIn[] = [];
test.afterEach(async () => { for (const one of installs.splice(0)) await one.stop().catch(() => {}); });

/** A computer with the program installed, and what starts it. */
function installed() {
  const computer = freshComputer();
  if (onWindows) {
    execFileSync(join(folder, `dist/gtmworks-setup-${now}.exe`), ['/S']);
    const at = join(process.env.LOCALAPPDATA!, 'Programs/gtmworks-desktop');
    // An installer at work takes the old file away before it puts the new one there, and holds it as it does.
    const packed = () => { try { return readFileSync(join(at, 'resources/app.asar'), 'latin1'); } catch { return ''; } };
    return { computer, program: join(at, 'gtmworks.exe'), args: programArgs(computer, null), ran: () => [] as string[], version: () => /"version":\s*"([\d.]+)"/.exec(packed())?.[1] };
  }
  const root = join(computer, 'installed'), own = join(root, 'desktop');
  for (const path of ['desktop/src', 'desktop/package.json', 'app/tokens.css', 'lib/repository.json']) cpSync(join(folder, '..', path), join(root, path), { recursive: true });
  return { computer, program: String(createRequire(import.meta.url)('../node_modules/electron')), args: programArgs(computer, own),
    ran: () => existsSync(join(own, 'ran')) ? readFileSync(join(own, 'ran'), 'utf8').trim().split('\n') : [],
    version: () => (JSON.parse(readFileSync(join(own, 'package.json'), 'utf8')) as { version: string }).version };
}
type Installed = ReturnType<typeof installed>;
const working = (at: Installed) => `#!/bin/sh\ncd "${join(at.computer, 'installed/desktop')}" && echo "$*" >> ran && sed -i 's/"version": "${now}"/"version": "${newer}"/' package.json\n`;

/** GitHub's releases: the newest carries no program, the one before it does. `said` changes what its file says. */
async function releases(bytes: Buffer | string, said: Record<string, unknown> = {}) {
  const fetched = { listed: 0, setups: 0 };
  const about = JSON.stringify({ version: newer, file: setup, size: Buffer.byteLength(bytes), sha512: createHash('sha512').update(bytes).digest('hex'), tree: 'a'.repeat(40), ...said });
  const made: StandIn = await standIn({
    '/releases': (_request, response) => { fetched.listed++; const asset = (name: string) => ({ name, browser_download_url: `${made.origin}/files/${name}` });
      response.end(JSON.stringify([{ tag_name: 'v99.0.0', draft: false, prerelease: false, assets: [asset('install.sh')] }, { tag_name: `v${newer}`, draft: false, prerelease: false, assets: [asset('gtmworks-desktop.json'), asset(setup)] }])); },
    '/files/gtmworks-desktop.json': (_request, response) => { response.end(about); },
    [`/files/${setup}`]: (_request, response) => { fetched.setups++; response.end(bytes); },
  });
  installs.push(made);
  return Object.assign(fetched, { origin: made.origin });
}
const start = ({ computer, program, args }: Installed, updates: string) => startProgram(computer, { program, args, updates });
/** A start that ends by itself, as the installer takes the program's place. */
async function startsAndLeaves({ program, args }: Installed, updates: string) {
  const [code] = await once(spawn(program, args, { stdio: 'ignore', env: { ...process.env, GTMWORKS_DESKTOP_UPDATES: updates } }), 'exit') as [number | null];
  expect(code).toBe(0);
}
const ready = `gtmworks ${newer} is ready. It goes in the next time you start the program.`, taken = `This program is now gtmworks ${newer}.`;

test('a newer program is fetched behind the window, offered in a line, and taken at the next start', async () => {
  test.skip(onWindows && !next, 'the workflow builds the newer release');
  test.setTimeout(240_000);
  const at = installed(), from = await releases(next ? readFileSync(join(next, setup)) : working(at));
  let program = await start(at, from.origin);
  const install = await standIn(); installs.push(install);
  await addInstall(program, install.origin);
  const page = await pageAt(program.app, install.origin);
  await expect(program.frame.getByText(ready)).toBeVisible({ timeout: 60_000 });
  // The line stands above the install, which keeps the rest of the window.
  await expect.poll(async () => await program.frame.evaluate(() => innerHeight) - await page.evaluate(() => innerHeight)).toBe(40);
  await picture(program.app, 'update-ready');
  await choose(program.app, 'Installs', 'About gtmworks');
  await expect(program.frame.locator('dd').first()).toHaveText(now);
  await expect(program.frame.getByText(`gtmworks ${newer} is ready.`, { exact: true })).toBeVisible();
  await picture(program.app, 'about');
  await program.frame.getByRole('button', { name: 'Later' }).click();
  await expect(program.frame.getByText(ready)).toBeHidden();
  expect(at.ran()).toEqual([]);
  await program.app.close();

  await startsAndLeaves(at, from.origin);
  await expect.poll(at.version, { timeout: 120_000 }).toBe(newer);
  // The real installer starts the program again, in the computer's own folder: the test goes on with its own.
  if (onWindows) await expect.poll(() => spawnSync('taskkill', ['/IM', 'gtmworks.exe', '/F']).status, { timeout: 60_000 }).toBe(0);
  else expect(at.ran()).toEqual(['--updated /S --force-run']);

  program = await start(at, from.origin);
  await expect(program.frame.getByText(taken)).toBeVisible();
  await pageAt(program.app, install.origin);
  await picture(program.app, 'update-taken');
  await choose(program.app, 'Installs', 'About gtmworks');
  await expect(program.frame.locator('dd').first()).toHaveText(newer);
  await program.frame.getByRole('status').getByRole('button', { name: 'Close' }).click();
  await expect(program.frame.getByText(taken)).toBeHidden();
  expect(from.setups).toBe(1);
  await program.app.close();
  // Said once.
  program = await start(at, from.origin);
  await expect.poll(() => from.listed).toBe(3);
  await expect(program.frame.getByText(taken)).toBeHidden();
  await program.app.close();
});

test('Restart now puts it in at once, after the pages close', async () => {
  test.skip(onWindows, 'the one above runs the real installer');
  const at = installed(), from = await releases(working(at)), program = await start(at, from.origin);
  const ended = once(program.app.process(), 'exit');
  await program.frame.getByRole('button', { name: 'Restart now' }).click();
  await ended;
  await expect.poll(at.version).toBe(newer);
});

test('a file whose checksum is wrong is refused, whenever it went wrong, and the program goes on', async () => {
  test.skip(onWindows, 'the stand-in installer is a script');
  for (const said of [{ sha512: 'b'.repeat(128) }, { size: 5 }]) {
    const at = installed(), from = await releases(working(at), said), program = await start(at, from.origin);
    await expect.poll(() => from.setups).toBe(1);
    const install = await standIn(); installs.push(install);
    await addInstall(program, install.origin); await pageAt(program.app, install.origin);
    await choose(program.app, 'Installs', 'About gtmworks');
    await expect(program.frame.getByText('The download wasn’t the released file, so it was thrown away.')).toBeVisible();
    expect(existsSync(join(at.computer, 'update'))).toBe(false);
    await program.app.close();
    expect([at.ran(), at.version()]).toEqual([[], now]);
  }
  // Changed on the disk after it was fetched: it is not run either, and the whole one is fetched again.
  const at = installed(), from = await releases(working(at));
  let program = await start(at, from.origin);
  await expect(program.frame.getByText(ready)).toBeVisible();
  await program.app.close();
  writeFileSync(join(at.computer, 'update', setup), '#!/bin/sh\nexit 0\n');
  program = await start(at, from.origin);
  await expect(program.frame.getByText(ready)).toBeVisible();
  expect([from.setups, at.ran(), at.version()]).toEqual([2, [], now]);
  await program.app.close();
});

test('an installer that did not put it in is said and never run again by itself', async () => {
  test.skip(onWindows, 'the stand-in installer is a script');
  const at = installed(), from = await releases('#!/bin/sh\nexit 1\n'), record = join(at.computer, 'update.json');
  let program = await start(at, from.origin);
  await expect(program.frame.getByText(ready)).toBeVisible();
  await program.app.close();
  await startsAndLeaves(at, from.origin);
  // Opened again at once: the installer may still be at work, so nothing is fetched over it or run again.
  program = await start(at, from.origin);
  await choose(program.app, 'Installs', 'About gtmworks');
  await program.frame.getByRole('button', { name: 'Look for an update' }).click();
  await program.app.close();
  expect([from.listed, from.setups]).toEqual([1, 1]);
  // Ten minutes later.
  writeFileSync(record, JSON.stringify({ ...JSON.parse(readFileSync(record, 'utf8')) as object, tried: Date.now() - 600_000 }));
  program = await start(at, from.origin);
  const line = program.frame.getByText(`gtmworks ${newer} couldn’t be put in, so the program is as it was.`);
  await expect(line).toBeVisible();
  await expect.poll(() => from.listed).toBe(2);
  await expect(line).toBeVisible();
  expect(from.setups).toBe(1);
  // The person may want it again.
  await program.frame.getByRole('button', { name: 'Try again' }).click();
  await expect(program.frame.getByText(ready)).toBeVisible();
  expect(from.setups).toBe(2);
  await program.app.close();
});
