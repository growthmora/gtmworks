import { test, expect, chromium, type Page } from '@playwright/test';
import { execFileSync, spawn, type ChildProcess } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { closeSync, mkdirSync, openSync, readFileSync } from 'node:fs';
import { addInstall, choose, drawn, executable, freshComputer, pageAt, picture, programArgs, startProgram } from './program';
import { fakeHermes } from '../../tests/fake-hermes.mjs';
import { closeLaneDb, laneRun } from '../../tests/lane-db.mjs';
import { dbContainerOf, hermesHostOf, lane as laneOfWorker, originOf, seedSnapshotOf, serverLogOf } from '../../tests/lane.mjs';
import { restoreSeed } from '../../tests/seed-restore';
import { seededPassword } from '../../tests/sign-in';

// The Desktop program against two whole test installs, lanes 0 and 1 (tests/lane.mjs), each with its own database, sign-in
// service, web server and gateway. They stand on one host at two ports, where a browser would share their cookies.
const [first, second] = [originOf(0), originOf(1)];
const lanes: (ChildProcess | undefined)[] = [];

/** Starts an install as the browser suite does (playwright.config.ts), from the build that is there; ends when it answers. */
async function up(lane: number) {
  mkdirSync('playwright-report', { recursive: true });
  const log = openSync(serverLogOf(lane), 'a');
  const started = spawn('bash', ['scripts/web.sh', 'production'], {
    detached: true, stdio: ['ignore', log, log],
    env: { ...process.env, LANE: String(lane), GTMWORKS_LANE_GATEWAY: 'true', GTMWORKS_WEB_PREBUILT: 'true', NO_COLOR: '1', KEEP_ALIVE_TIMEOUT: '0' },
  });
  closeSync(log);
  lanes[lane] = started;
  await expect(async () => {
    if (started.exitCode !== null) throw new Error(`install ${lane} did not start; its log: ${serverLogOf(lane)}`);
    expect((await fetch(`${originOf(lane)}/sign-in`)).status).toBe(200);
  }).toPass({ timeout: 90000 });
}
/** Stops an install whole, its gateway included: nothing listens at its address. */
async function stop(lane: number) {
  const running = lanes[lane];
  lanes[lane] = undefined;
  if (!running || running.exitCode !== null) return;
  const ended = once(running, 'exit');
  process.kill(running.pid!, 'SIGTERM');
  await ended;
  await expect.poll(() => fetch(originOf(lane)).then(() => true, () => false), { timeout: 30000 }).toBe(false);
}

test.beforeAll(async () => {
  test.setTimeout(240000);
  // The database helpers reach the lane of the worker's own number: this project runs alone (--project installs).
  if (laneOfWorker) throw new Error('run the installs project by itself');
  restoreSeed(readFileSync(seedSnapshotOf(0), 'utf8'));
  await Promise.all([up(0), up(1)]);
});
test.afterAll(async () => { await Promise.all([stop(0), stop(1)]); await closeLaneDb(); });

async function signIn(page: Page, email: string) {
  await page.getByLabel('Email', { exact: true }).fill(email);
  await page.getByLabel('Password', { exact: true }).fill(seededPassword);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  // Asked of the address, never of the navigation: an install that has just started brings its Docker network with it, Chromium
  // drops the page on its way as the network changes, and the program asks for it again.
  await expect.poll(() => new URL(page.url()).pathname, { timeout: 30000 }).not.toMatch(/^\/sign-in/);
  await page.waitForLoadState();
}
/** Opens Settings › Your account at an install, where its page names the person signed in. */
async function shows(page: Page, origin: string, person: string) {
  await expect(async () => {
    await page.goto(`${origin}/c/pq-learning/settings?section=account`);
    await expect(page.locator('.sov .panel-row__t bdi').first()).toHaveText(person);
  }).toPass({ timeout: 40000 });
}
/**
 * Settings › Your account draws from the Device app, which the program chose as it added the install, until the person turns it
 * off here. With it goes the worker that keeps its files: Chromium starts a worker paused under Playwright, which at a restart of
 * the program lets go of one before it runs, and the page then waits for it for good. The test below starts the program as a person does.
 */
async function turnsDeviceAppOff(page: Page) {
  const device = page.getByRole('switch', { name: 'Device app' });
  await expect(device).toHaveAttribute('aria-checked', 'true');
  await device.click();
  await expect(device).toHaveAttribute('aria-checked', 'false');
  await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).filter(({ scope }) => new URL(scope).pathname === '/').length)).toBe(0);
}

test('two installs keep two people apart, through a restart and one of them stopping', async () => {
  const computer = freshComputer();
  let program = await startProgram(computer);
  await addInstall(program, first);
  let one = await pageAt(program.app, first);
  await signIn(one, 'omar@example.com');
  await shows(one, first, 'Omar');
  await turnsDeviceAppOff(one);
  await one.goto(`${first}/c/pq-learning/home`);
  await picture(program.app, 'one-install');
  await choose(program.app, 'Installs', 'Add an install…');
  await addInstall(program, second);
  let two = await pageAt(program.app, second);
  await signIn(two, 'viewer@example.com');
  await shows(two, second, 'Vera');
  await turnsDeviceAppOff(two);

  // Named on this computer, and a third beside them for a while: this lane again, at another name of this computer.
  const rename = async (name: string) => { await choose(program.app, 'Installs', 'Rename…'); await program.frame.getByLabel('Name').fill(name); await program.frame.getByRole('button', { name: 'Rename' }).click(); };
  await rename('Harbour Foods');
  await choose(program.app, 'Installs', 'Add an install…');
  const third = first.replace('127.0.0.1', 'localhost');
  await addInstall(program, third);
  await expect.poll(() => drawn(program.app, third)).toBe(true);
  await rename('Lumen');
  await choose(program.app, 'Installs', '127.0.0.1:3000');
  await rename('North Studio');
  await one.goto(`${first}/c/pq-learning/home`);
  await expect.poll(() => drawn(program.app, first)).toBe(true);
  await expect(program.frame.getByRole('navigation', { name: 'Installs' }).getByRole('button')).toHaveText(['NS', 'HF', 'LU', '+']);
  await picture(program.app, 'three-installs');
  await choose(program.app, 'Installs', 'Lumen');
  await choose(program.app, 'Installs', 'Remove…');
  await picture(program.app, 'remove');
  await program.frame.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(program.frame.getByRole('navigation', { name: 'Installs' }).getByRole('button')).toHaveText(['NS', 'HF', '+']);

  // Neither reads the other's storage or cookies, and neither has anything of the computer.
  await one.evaluate(() => { localStorage.setItem('mine', 'first'); document.cookie = 'mine=first; path=/; max-age=600'; });
  expect(await two.evaluate(() => [localStorage.getItem('mine'), document.cookie.includes('mine=')])).toEqual([null, false]);
  const cookies = (page: Page) => page.context().cookies(page.url());
  expect((await cookies(two)).map(({ name }) => name)).not.toContain('mine');
  for (const page of [one, two]) expect(await page.evaluate(() => [typeof Reflect.get(window, 'require'), typeof Reflect.get(window, 'process')])).toEqual(['undefined', 'undefined']);

  await program.app.close();
  program = await startProgram(computer);
  one = await pageAt(program.app, first); two = await pageAt(program.app, second);
  await shows(one, first, 'Omar');
  await shows(two, second, 'Vera');
  // What each turned off stays off.
  for (const page of [one, two]) await expect(page.getByRole('switch', { name: 'Device app' })).toHaveAttribute('aria-checked', 'false');

  await stop(1);
  await choose(program.app, 'View', 'Reload');
  await expect(program.frame.getByRole('heading')).toHaveText('Harbour Foods does not answer');
  await picture(program.app, 'install-stopped');
  await choose(program.app, 'Installs', 'North Studio');
  await expect.poll(() => drawn(program.app, first)).toBe(true);
  await shows(one, first, 'Omar');
  await up(1);
  await choose(program.app, 'Installs', 'Harbour Foods');
  await program.frame.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => drawn(program.app, second)).toBe(true);
  await shows(two, second, 'Vera');
  await program.app.close();
});

test('two installs the Device app draws both open as the program starts again', async () => {
  const computer = freshComputer(), program = await startProgram(computer);
  for (const [origin, email] of [[first, 'omar@example.com'], [second, 'viewer@example.com']] as const) {
    if (origin !== first) await choose(program.app, 'Installs', 'Add an install…');
    await addInstall(program, origin);
    const page = await pageAt(program.app, origin);
    await signIn(page, email);
    await expect.poll(() => page.evaluate(async () => (await navigator.serviceWorker.getRegistration('/'))?.active?.state)).toBe('activated');
  }
  await program.app.close();
  // Started with no debugger on its pages, which holds a worker back (turnsDeviceAppOff): what is open is read from Chromium's list.
  const started = spawn(executable(), [...programArgs(computer), '--remote-debugging-port=0'], { stdio: ['ignore', 'ignore', 'pipe'] });
  const ended = once(started, 'exit');
  let said = '';
  started.stderr.on('data', words => { said += words; });
  try {
    await expect(async () => {
      const at = /DevTools listening on ws:\/\/([^/]+)/.exec(said)?.[1];
      const open = await (await fetch(`http://${at}/json/list`)).json() as { type: string, url: string, title: string }[];
      for (const origin of [first, second]) {
        expect(open.filter(({ type, url }) => type === 'page' && url.startsWith(`${origin}/c/`)).map(({ title }) => title)).toEqual([expect.stringContaining('gtmworks')]);
        expect(open.some(({ type, url }) => type === 'service_worker' && url === `${origin}/device/worker`)).toBe(true);
      }
    }).toPass({ timeout: 30000 });
  } finally { started.kill(); await ended; }
});

/** One statement on an install's own database: the lane helpers reach the first alone. */
const sql = (lane: number, text: string) => execFileSync('docker', ['exec', '-i', dbContainerOf(lane), 'psql', '-U', 'supabase_admin', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1', '-1'], { input: text, stdio: ['pipe', 'ignore', 'inherit'] });

test('what waits in two installs is counted on their marks, listed oldest first and opened where it stands, and one that stops is marked', async () => {
  const company = '10000000-0000-0000-0000-000000000001', omar = '20000000-0000-0000-0000-000000000001', viewer = '20000000-0000-0000-0000-000000000004';
  const chats = [randomUUID(), randomUUID()] as const, titles = ['Which offer goes first?', 'Is the article ready?', 'Which photo is ours?'] as const;
  const waits = (person: string, title: string, days: number, chat: string) => `insert into public.waiting_items(company_id,person_id,kind,title,conversation_id,created_at) values ('${company}','${person}','note','${title}','${chat}',now()-interval '${days} days');`;
  const chat = (person: string, id: string) => `insert into public.conversations(id,company_id,person_id,agent_name) values ('${id}','${company}','${person}','Lead');`;
  const clear = (person: string) => `delete from public.waiting_items where person_id='${person}';`;
  sql(0, clear(omar) + chat(omar, chats[0]) + waits(omar, titles[0], 3, chats[0]) + waits(omar, titles[2], 1, chats[0]));
  sql(1, clear(viewer) + chat(viewer, chats[1]) + waits(viewer, titles[1], 2, chats[1]));
  const program = await startProgram(freshComputer()), { app, frame } = program;
  try {
    const mark = (name: string) => frame.getByRole('navigation', { name: 'Installs' }).getByRole('button', { name });
    const all = frame.getByRole('button', { name: 'Waiting on you', exact: true }), lines = frame.locator('.thing');
    const again = () => app.evaluate(({ BaseWindow }) => { BaseWindow.getAllWindows()[0]!.emit('focus'); });
    for (const [origin, name, email] of [[first, 'North Studio', 'omar@example.com'], [second, 'Harbour Foods', 'viewer@example.com']] as const) {
      if (origin === second) await choose(app, 'Installs', 'Add an install…');
      await addInstall(program, origin);
      await signIn(await pageAt(app, origin), email);
      await choose(app, 'Installs', 'Rename…');
      await frame.getByLabel('Name').fill(name);
      await frame.getByRole('button', { name: 'Rename' }).click();
    }
    await again();
    await expect(mark('North Studio')).toHaveAccessibleDescription(/^2 waiting/, { timeout: 30000 });
    await expect(mark('Harbour Foods')).toHaveAccessibleDescription(/^1 waiting/);
    await expect(all).toHaveAccessibleDescription(/^3 waiting/);
    await expect.poll(program.badge).toBe(3);
    await all.click();
    await expect(lines.locator('.thing__what')).toHaveText([...titles]);
    await expect(lines.nth(1).locator('.thing__where')).toContainText('Harbour Foods · PQ Learning');
    await picture(app, 'installs-waiting');

    await stop(1);
    sql(0, waits(omar, 'Which day is the shoot?', 0, chats[0]));
    await again();
    await expect(mark('Harbour Foods')).toHaveAccessibleDescription('1 waiting, not answering', { timeout: 30000 });
    await expect(mark('North Studio')).toHaveAccessibleDescription(/^3 waiting/);
    await expect(lines).toHaveCount(4);
    await expect(lines.filter({ hasText: 'Last known' }).locator('.thing__what')).toHaveText([titles[1]]);
    await picture(app, 'installs-waiting-stopped');

    await lines.first().click();
    await expect.poll(() => drawn(app, `${first}/c/pq-learning/conversations/${chats[0]}`), { timeout: 30000 }).toBe(true);
    await up(1);
    await all.click();
    await expect(mark('Harbour Foods')).toHaveAccessibleDescription(/^1 waiting(?!.*not answering)/, { timeout: 30000 });
    await lines.filter({ hasText: titles[1] }).click();
    await expect.poll(() => drawn(app, `${second}/c/pq-learning/conversations/${chats[1]}`), { timeout: 30000 }).toBe(true);
  } finally {
    await app.close();
    sql(0, clear(omar)); sql(1, clear(viewer));
  }
});

test('an App is signed in to in the person\'s browser, which was never signed in here, and the program says it is connected', async () => {
  const company = '10000000-0000-0000-0000-000000000001', profile = `co-${company.replaceAll('-', '')}`;
  const engine = await fakeHermes({ host: hermesHostOf(0), port: 8642, managementPort: 9119, webhookPort: 8644 });
  engine.settings.profiles.set(profile, { soul: '', provider: 'auto', model: '', key: engine.settings.key, config: {}, credentials: {} });
  await laneRun(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${randomUUID()}','${company}','${randomUUID()}','Lead',true,'${profile}');
    insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;`);
  const program = await startProgram(freshComputer()), browser = await chromium.launch();
  try {
    await addInstall(program, first);
    const page = await pageAt(program.app, first);
    await signIn(page, 'omar@example.com');
    await page.goto(`${first}/c/pq-learning/settings?section=apps&app=canva`);
    await page.getByRole('button', { name: 'Connect', exact: true }).click();
    await expect.poll(program.outside).toHaveLength(1);
    const vendor = new URL((await program.outside())[0]!);
    expect(vendor.hostname).toMatch(/\.example$/);
    await expect.poll(() => program.app.windows().length).toBe(2);
    // The vendor sends the browser back to the install, as vendors do.
    const back = await browser.newPage();
    await back.goto(`${vendor.searchParams.get('redirect_uri')}?code=vendor-code&state=${vendor.searchParams.get('state')}`);
    await signIn(back, 'omar@example.com');
    await expect(back.locator('.sheet__meta .badge')).toHaveText('Connected');
    await expect(page.locator('.sheet__meta .badge')).toHaveText('Connected', { timeout: 30000 });
  } finally { await browser.close(); await program.app.close(); await engine.close(); }
});
