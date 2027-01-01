import { test, expect } from '@playwright/test';
import { execFileSync, spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, readFileSync } from 'node:fs';
import { createServer } from 'node:https';
import type { AddressInfo } from 'node:net';
import { join } from 'node:path';
import { addInstall, choose, drawn, executable, freshComputer, pageAt, picture, programArgs, standIn, startProgram, type Program, type StandIn } from './program';

// The program on its own, against stand-ins that answer the contract; two whole installs are installs.spec.ts's.
let program: Program, computer: string;
const installs: StandIn[] = [];
const install = async (...given: Parameters<typeof standIn>) => { const made = await standIn(...given); installs.push(made); return made; };
const added = async (at: StandIn) => { if (installs.indexOf(at) > 0 && !await program.frame.getByLabel('Address').isVisible()) await choose(program.app, 'Installs', 'Add an install…'); await addInstall(program, at.origin); return pageAt(program.app, at.origin); };
/** The first install's storage, by the name the program keeps it under, and what cookies it holds. */
const firstId = () => (JSON.parse(readFileSync(join(computer, 'installs.json'), 'utf8')) as { installs: { id: string }[] }).installs[0]!.id;
const cookiesOf = (app: Program['app'], id: string) => app.evaluate(async ({ session }, id) => (await session.fromPartition(`persist:${id}`).cookies.get({})).map(({ name, value }) => `${name}=${value}`).sort(), id);

test.beforeEach(async () => { computer = freshComputer(); program = await startProgram(computer); });
test.afterEach(async () => { await program.app.close(); for (const one of installs.splice(0)) await one.stop().catch(() => {}); });

test('an address that is no install says what is wrong with it, in words of its own', async () => {
  const { app, frame } = program;
  const problem = frame.getByRole('alert');
  const refused = async (address: string, words: RegExp, name?: string) => {
    await addInstall(program, address);
    await expect(problem).toHaveText(words);
    if (name) await picture(app, name);
    expect(app.windows()).toHaveLength(1);
  };
  await refused('two words', /^Type the address/);
  await refused('ftp://gtmworks.example.com', /^Type the address/);
  await refused('http://gtmworks.example.com', /is not HTTPS/, 'address-http');
  const other = await install({ '/api/device/v1/install': '<p>A shop</p>' });
  await refused(other.origin, /^127\.0\.0\.1:\d+ did not answer as a gtmworks/, 'address-wrong');
  const none = await install({ '/api/device/v1/install': (_request, response) => { response.statusCode = 404; response.end(); } });
  await refused(none.origin, /did not answer as a gtmworks/);
  const less = await install({ '/api/device/v1/install': (_request, response) => { response.end('{"name":"x"}'); } });
  await refused(less.origin, /did not answer as a gtmworks/);
  const away = await install({ '/api/device/v1/install': (_request, response) => { response.writeHead(302, { location: 'http://gtmworks.example.com/' }); response.end(); } });
  await refused(away.origin, /is not HTTPS/);
  const gone = await install(); await gone.stop();
  await refused(gone.origin, /does not answer/, 'address-silent');
  const down = await install({ '/api/device/v1/install': (_request, response) => { response.statusCode = 502; response.end(); } });
  await refused(down.origin, /does not answer/);
});

test('an HTTPS address whose certificate the computer does not trust says so', async () => {
  test.skip(process.platform === 'win32', 'openssl writes the certificate');
  const [key, cert] = [join(computer, 'key.pem'), join(computer, 'cert.pem')];
  execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '2', '-subj', '/CN=localhost', '-keyout', key, '-out', cert], { stdio: 'ignore' });
  const server = createServer({ key: readFileSync(key), cert: readFileSync(cert) }, (_request, response) => response.end('{}'));
  await new Promise<void>(up => server.listen(0, '127.0.0.1', up));
  try {
    await addInstall(program, `localhost:${(server.address() as AddressInfo).port}`);
    await expect(program.frame.getByRole('alert')).toHaveText(/does not answer/); // a bare localhost is asked over HTTP
    await addInstall(program, `https://127.0.0.1:${(server.address() as AddressInfo).port}/c/a-company/chats`);
    await expect(program.frame.getByRole('alert')).toHaveText(/a certificate this computer does not trust/);
  } finally { server.close(); }
});

test('one install has no strip; with more, a press or Ctrl and its number goes to one while the others go on', async () => {
  const { app, frame } = program;
  const strip = frame.getByRole('navigation', { name: 'Installs' });
  const page = { '/': '<title>an install</title><h1>An install</h1><script>n=0;setInterval(()=>n++,50)</script>' };
  const [first, second, third] = [await install(page), await install(page), await install(page)];
  const one = await added(first);
  await expect.poll(() => drawn(app, first.origin)).toBe(true);
  await expect(strip).toBeHidden();
  expect(await one.evaluate(() => innerWidth)).toBe(await frame.evaluate(() => innerWidth));
  const two = await added(second);
  await expect(strip.getByRole('button')).toHaveCount(3); // two installs and Add
  await expect.poll(() => two.evaluate(() => innerWidth)).toBe(await frame.evaluate(() => innerWidth) - 48);
  // The one left goes on, and its page is the one that was open.
  await expect.poll(() => drawn(app, first.origin)).toBe(false);
  const counted = await one.evaluate('n') as number;
  await expect.poll(() => one.evaluate('n')).toBeGreaterThan(counted);
  await strip.getByRole('button').first().click();
  await expect.poll(() => drawn(app, first.origin)).toBe(true);
  expect(await one.evaluate('n')).toBeGreaterThan(counted);
  // The same address again is the install there already.
  await added(third); await choose(app, 'Installs', 'Add an install…'); await addInstall(program, `${second.origin}/c/a-company/chats`);
  await expect.poll(() => drawn(app, second.origin)).toBe(true);
  await expect(strip.getByRole('button')).toHaveCount(4);

  // Renamed here alone, moved, and found in that order at the next start.
  await choose(app, 'Installs', 'Rename…');
  await frame.getByLabel('Name').fill('Second place'); await frame.getByRole('button', { name: 'Rename' }).click();
  await expect(strip.getByRole('button', { name: 'Second place' })).toHaveText('SP');
  await choose(app, 'Installs', 'Move up');
  await expect(strip.getByRole('button').first()).toHaveAccessibleName('Second place');
  await strip.getByRole('button').first().dragTo(strip.getByRole('button').nth(2));
  await expect(strip.getByRole('button').nth(2)).toHaveAccessibleName('Second place');
  await app.close();
  program = await startProgram(computer);
  const again = program.frame.getByRole('navigation', { name: 'Installs' });
  await expect(again.getByRole('button').nth(2)).toHaveAccessibleName('Second place');
  await expect(again.locator('[aria-current]')).toHaveAccessibleName('Second place');
});

test('Ctrl and a number goes to an install, and a second start brings the open window forward', async () => {
  const { app, frame } = program;
  const [first, second] = [await install(), await install()];
  await added(first); await added(second);
  // The keys are the menu's own, which no test key reaches: each install's entry carries its number and does what it says.
  const keys = await app.evaluate(({ Menu }) => Menu.getApplicationMenu()!.items[0]!.submenu!.items.filter(item => item.type === 'radio').map(item => [item.label, item.accelerator]));
  expect(keys).toEqual([[new URL(first.origin).host, 'CommandOrControl+1'], [new URL(second.origin).host, 'CommandOrControl+2']]);
  await choose(app, 'Installs', keys[0]![0]!);
  await expect.poll(() => drawn(app, first.origin)).toBe(true);
  expect(await frame.getByRole('button', { name: new URL(first.origin).host }).getAttribute('aria-current')).toBe('true');

  await app.evaluate(({ app: running, BaseWindow }) => {
    BaseWindow.getAllWindows()[0]!.hide();
    const kept = Object.assign(globalThis, { told: 0 });
    running.on('second-instance', () => { kept.told++; });
  });
  const other = spawn(executable(), programArgs(computer), { stdio: 'ignore' });
  const [code] = await once(other, 'exit') as [number | null];
  await expect.poll(async () => ({ code, ...await app.evaluate(({ BaseWindow }) => ({ told: (globalThis as unknown as { told: number }).told, visible: BaseWindow.getAllWindows().map(window => window.isVisible()) })) }))
    .toEqual({ code: 0, told: 1, visible: [true] });
});

test('a page has nothing of the computer: no Node.js, no door to the program, and only what a browser gives', async () => {
  const at = await install();
  const page = await added(at);
  expect(await page.evaluate(() => ['require', 'process', 'module', 'Buffer', 'program'].map(name => typeof Reflect.get(window, name)))).toEqual(Array(5).fill('undefined'));
  const rules = await program.app.evaluate(({ webContents }, origin) => {
    const contents = webContents.getAllWebContents().find(one => one.getURL().startsWith(origin))! as Electron.WebContents & { getLastWebPreferences(): Electron.WebPreferences };
    const { sandbox, contextIsolation, nodeIntegration, webSecurity, preload } = contents.getLastWebPreferences();
    return { sandbox, contextIsolation, nodeIntegration, webSecurity, preload };
  }, at.origin);
  expect(rules).toEqual({ sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true, preload: undefined });
  await page.evaluate(() => { location.href = 'file:///etc/hosts'; });
  await page.evaluate(() => { window.open('file:///etc/hosts'); window.open('ms-settings:'); });
  expect(new URL(page.url()).origin).toBe(at.origin);
  expect(await program.outside()).toEqual([]);
});

test('another site and an App\'s sign-in go to the browser, and no window of theirs is opened here', async () => {
  const { app, outside } = program;
  const at = await install({
    '/': `<title>links</title><a id="new" href="https://elsewhere.example/a" target="_blank">a</a><a id="here" href="https://elsewhere.example/b">b</a><a id="sent" href="/sent">c</a>
      <a id="sent-new" href="/sent" target="_blank" rel="noopener">d</a><a id="mail" href="mailto:help@example.com">e</a><a id="own" href="/own" target="_blank" rel="noopener">f</a>`,
    '/sent': (_request, response) => { response.writeHead(302, { location: 'https://elsewhere.example/sent' }); response.end(); },
    '/own': '<h1>A page of its own</h1>',
  });
  const page = await added(at);
  let sent: string[] = [];
  const goes = async (act: () => Promise<unknown>, address: string) => { await act(); sent = [...sent, address]; await expect.poll(outside).toEqual(sent); expect(page.url()).toBe(`${at.origin}/`); await expect.poll(() => app.windows().length).toBe(2); };
  // Pressed in the page: Playwright's own click waits for the navigation the program refuses.
  const press = (id: string) => page.evaluate(at => document.getElementById(at)!.click(), id);
  await goes(() => press('new'), 'https://elsewhere.example/a');
  await goes(() => press('here'), 'https://elsewhere.example/b');
  await goes(() => press('sent'), 'https://elsewhere.example/sent');
  await goes(() => press('sent-new'), 'https://elsewhere.example/sent');
  await goes(() => press('mail'), 'mailto:help@example.com');
  // As app/app-sign-in.ts does it: the window at the press, its address once the server gave it.
  await goes(() => page.evaluate(async () => {
    const opened = window.open('about:blank', '_blank')!;
    await fetch('/own'); opened.opener = null; opened.location.href = 'https://vendor.example/authorize?state=1';
  }), 'https://vendor.example/authorize?state=1');
  // One it closes while it is still blank opens nothing.
  await page.evaluate(() => { window.open('about:blank', '_blank')!.close(); });
  await expect.poll(() => app.windows().length).toBe(2);
  // Its own page in a new window is a window of the program.
  await press('own');
  await expect((await pageAt(app, `${at.origin}/own`)).getByRole('heading')).toHaveText('A page of its own');
  expect(await outside()).toEqual(sent);
});

test('the microphone and notifications are asked for once, in the install\'s name, for its own address alone', async () => {
  const { app, asked, answers } = program;
  const other = await install({ '/frame': '<p>another site</p>' });
  const at = await install({ '/': `<iframe src="${other.origin}/frame" allow="microphone *"></iframe>` });
  const page = await added(at), name = new URL(at.origin).host;
  const mic = (where: { evaluate: Program['frame']['evaluate'] }, wanted: MediaStreamConstraints = { audio: true }) => where.evaluate(asks => navigator.mediaDevices.getUserMedia(asks).then(() => 'given', error => (error as Error).name), wanted);
  const refused = 'NotAllowedError';
  await expect.poll(() => page.frames().map(frame => frame.url())).toContain(`${other.origin}/frame`);
  expect(await mic(page.frames()[1]!)).toBe(refused);
  expect(await mic(page, { audio: true, video: true })).toBe(refused);
  expect(await page.evaluate(() => new Promise(done => navigator.geolocation.getCurrentPosition(() => done('given'), error => done(error.code))))).toBe(1);
  expect(await asked()).toEqual([]);
  await answers(1);
  expect(await mic(page)).toBe(refused);
  expect(await mic(page)).toBe(refused);
  expect(await asked()).toEqual([`${name} wants to use the microphone`]);
  await choose(app, 'Installs', 'Allow the microphone');
  expect(await mic(page)).toBe('given');
  expect(await mic(page.frames()[1]!)).toBe(refused);
  await answers(0);
  // Electron knows given and refused alone, so a page reads "denied" until the person was asked.
  expect(await page.evaluate(() => Notification.permission)).toBe('denied');
  expect(await page.evaluate(() => Notification.requestPermission())).toBe('granted');
  expect(await page.evaluate(() => Notification.permission)).toBe('granted');
  expect(await asked()).toEqual([`${name} wants to use the microphone`, `${name} wants to show notifications`]);
});

test('an install that stops says so in its own view, and Try again opens the page it was at', async () => {
  const { app, frame } = program;
  const page = { '/': '<h1>Home</h1>', '/chats': '<h1>Chats</h1>' };
  const [first, second] = [await install(page), await install(page)];
  await added(first);
  const two = await added(second);
  await two.goto(`${second.origin}/chats`);
  await second.stop();
  await choose(app, 'View', 'Reload');
  await expect(frame.getByRole('heading')).toHaveText(`${new URL(second.origin).host} does not answer`);
  expect(await drawn(app, second.origin)).toBe(false);
  // The keys go to what is seen: the button, not the page that is not. The display is shared with the other tests' programs, and the
  // window of one may have come in front of this one, which a person would press to have back.
  await expect.poll(() => app.evaluate(({ BaseWindow, webContents }) => {
    const window = BaseWindow.getAllWindows()[0]!;
    if (!window.isFocused()) window.focus();
    return webContents.getFocusedWebContents()?.getURL().startsWith('file:');
  })).toBe(true);
  await expect(frame.getByRole('button', { name: 'Try again' })).toBeFocused();
  await frame.getByRole('button', { name: 'Try again' }).click();
  await expect(frame.getByRole('button', { name: 'Try again' })).toBeEnabled();
  await choose(app, 'Installs', new URL(first.origin).host);
  await expect.poll(() => drawn(app, first.origin)).toBe(true);
  await choose(app, 'Installs', new URL(second.origin).host);
  await second.start();
  await frame.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => drawn(app, `${second.origin}/chats`)).toBe(true);
  // Its front door answering that gtmworks behind it does not is the same to a person.
  let up = false;
  const third = await install({ '/': (_request, response) => { response.statusCode = up ? 200 : 502; response.end(up ? 'up' : 'Bad gateway'); } });
  await choose(app, 'Installs', 'Add an install…'); await addInstall(program, third.origin);
  await expect(frame.getByText('could not be opened (502)')).toBeVisible();
  up = true;
  await frame.getByRole('button', { name: 'Try again' }).click();
  await expect.poll(() => drawn(app, third.origin)).toBe(true);
});

test('a page the network changed under is asked for once more, before the install is said not to answer', async () => {
  const { app, frame } = program;
  let read = 0;
  const at = await install({ '/': (_request, response) => { read++; response.setHeader('content-type', 'text/html'); response.end('<h1>Home</h1>'); } });
  await added(at);
  await expect.poll(() => read).toBe(1);
  // What Chromium says as a computer moves from one network to another.
  const moved = () => app.evaluate(({ webContents }, origin) => { webContents.getAllWebContents().find(one => one.getURL().startsWith(origin))!.emit('did-fail-load', {}, -21, 'ERR_NETWORK_CHANGED', `${origin}/`, true); }, at.origin);
  await moved();
  await expect.poll(() => read).toBe(2);
  // Once the page is there: a change while it is still on its way is the same one.
  await expect.poll(() => app.evaluate(({ webContents }, origin) => webContents.getAllWebContents().find(one => one.getURL().startsWith(origin))!.isLoading(), at.origin)).toBe(false);
  expect(await drawn(app, at.origin)).toBe(true);
  await at.stop();
  await moved();
  await expect(frame.getByText('could not be opened (ERR_CONNECTION_REFUSED)')).toBeVisible();
});

test('an install is removed after a question, and nothing of it is left on the computer', async () => {
  const { app, frame } = program;
  const at = await install();
  const page = await added(at);
  await page.evaluate(() => { localStorage.setItem('draft', 'words'); document.cookie = 'sign-in=me; max-age=999'; });
  const id = firstId(), cookies = () => cookiesOf(app, id);
  expect(await cookies()).toEqual(['gw-device-app=on', 'sign-in=me']);
  await choose(app, 'Installs', 'Remove…');
  await frame.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => drawn(app, at.origin)).toBe(true);
  await choose(app, 'Installs', 'Remove…');
  await frame.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(frame.getByLabel('Address')).toBeVisible();
  await expect.poll(cookies).toEqual([]);
  const again = await added(at);
  expect(await again.evaluate(() => [localStorage.length, document.cookie])).toEqual([0, 'gw-device-app=on']);
});

test('an install added before the cookie had the install\'s name for it opens with the Device app, once: turned off, it stays off', async () => {
  const sent: (string | undefined)[] = [];
  const at = await install({ '/': (request, response) => { sent.push(request.headers.cookie); response.end('home'); } });
  await added(at);
  const id = firstId(), again = async () => { await program.app.close(); sent.length = 0; program = await startProgram(computer); await pageAt(program.app, at.origin); await expect.poll(() => sent.length).toBe(1); };
  await program.app.evaluate(async ({ session }, [id, url]) => {
    const { cookies } = session.fromPartition(`persist:${id}`);
    await cookies.remove(url!, 'gw-device-app');
    await cookies.set({ url: url!, name: 'gtmworks-door', value: 'device', path: '/', sameSite: 'lax', expirationDate: Date.now() / 1000 + 999 });
    await cookies.flushStore();
  }, [id, at.origin]);
  await again();
  expect(sent).toEqual(['gw-device-app=on']);
  expect(await cookiesOf(program.app, id)).toEqual(['gw-device-app=on']);
  // As the switch in Settings turns it off.
  await (await pageAt(program.app, at.origin)).evaluate(() => { document.cookie = 'gw-device-app=; path=/; max-age=0; samesite=lax'; });
  await program.app.evaluate(({ session }, id) => session.fromPartition(`persist:${id}`).cookies.flushStore(), id);
  await again();
  expect(sent).toEqual([undefined]);
});

test('the window\'s place, the zoom, a download and words not saved are kept as in a browser', async () => {
  const { app, asked, answers } = program;
  const at = await install({
    '/': '<title>work</title><textarea></textarea><a id="file" href="/file" target="_blank" download>file</a><a id="served" href="/file" target="_blank" rel="noopener">served</a><script>addEventListener("beforeunload",event=>{if(document.querySelector("textarea").value)event.preventDefault()});addEventListener("pagehide",()=>localStorage.setItem("left",document.querySelector("textarea").value))</script>',
    '/file': (_request, response) => { response.setHeader('content-disposition', 'attachment; filename="report.txt"'); response.end('figures'); },
  });
  const page = await added(at);
  for (const from of ['#file', '#served']) {
    const saved = join(computer, `saved${from}`);
    await app.evaluate(({ webContents }, [origin, path]) => { webContents.getAllWebContents().find(one => one.getURL().startsWith(origin!))!.session.once('will-download', (_event, item) => item.setSavePath(path!)); }, [at.origin, saved]);
    await page.locator(from).click();
    await expect.poll(() => existsSync(saved) && readFileSync(saved, 'utf8')).toBe('figures');
    await expect.poll(() => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(0);
  }
  const wide = await page.evaluate(() => innerWidth);
  await choose(app, 'View', 'Zoom in');
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThan(wide);
  const zoomed = await page.evaluate(() => innerWidth);
  await app.evaluate(({ BaseWindow }) => { BaseWindow.getAllWindows()[0]!.setBounds({ x: 40, y: 60, width: 900, height: 700 }); });
  await expect.poll(() => page.evaluate(() => innerWidth)).toBeLessThan(zoomed);

  // Words not saved: Stay keeps the page and the window, Leave goes.
  await page.locator('textarea').pressSequentially('half a thought');
  await answers(1);
  await choose(app, 'View', 'Reload');
  await expect.poll(asked).toEqual(['Leave this page?']);
  await expect(page.locator('textarea')).toHaveValue('half a thought');
  await app.evaluate(({ BaseWindow }) => { BaseWindow.getAllWindows()[0]!.close(); });
  await expect.poll(asked).toEqual(['Leave this page?', 'Leave this page?']);
  await expect(page.locator('textarea')).toHaveValue('half a thought');
  await answers(0);
  const ended = once(app.process(), 'exit');
  await app.evaluate(({ BaseWindow }) => { BaseWindow.getAllWindows()[0]!.close(); });
  await ended;

  program = await startProgram(computer);
  const back = await pageAt(program.app, at.origin);
  expect(await back.evaluate(() => localStorage.getItem('left'))).toBe('half a thought');
  expect(await program.app.evaluate(({ BaseWindow }) => BaseWindow.getAllWindows()[0]!.getBounds())).toMatchObject({ width: 900, height: 700 });
  expect(await program.app.evaluate(({ webContents }, origin) => webContents.getAllWebContents().find(one => one.getURL().startsWith(origin))!.getZoomLevel(), at.origin)).toBe(0.5);
});

test('an address cancelled while it is asked is not added', async () => {
  const { app, frame } = program;
  const first = await install();
  await added(first);
  let asked = 0, go = () => {};
  const slow = await install({ '/api/device/v1/install': (_request, response) => { asked++; go = () => response.end(JSON.stringify({ name: 'slow', release: 'source', contract: 1 })); } });
  await choose(app, 'Installs', 'Add an install…'); await addInstall(program, slow.origin);
  await expect.poll(() => asked).toBe(1);
  await frame.getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => drawn(app, first.origin)).toBe(true);
  go();
  // Another is added after it: had the first been kept, there would be three.
  await added(await install());
  await expect(frame.getByRole('navigation', { name: 'Installs' }).getByRole('button')).toHaveCount(3);
});

test('a window an install opened is its own to reload, holds the program open for words not saved, and goes with the install', async () => {
  const { app, answers, asked } = program;
  let read = 0;
  const at = await install({ '/': '<a id="own" href="/own" target="_blank" rel="noopener">own</a>', '/own': (_request, response) => { read++; response.setHeader('content-type', 'text/html'); response.end('<textarea></textarea><script>addEventListener("beforeunload",event=>{if(document.querySelector("textarea").value)event.preventDefault()})</script>'); } });
  const page = await added(at);
  const openOwn = async () => { await page.evaluate(() => document.getElementById('own')!.click()); return pageAt(app, `${at.origin}/own`); };
  const own = await openOwn();
  await expect.poll(() => read).toBe(1);
  await app.evaluate(({ BrowserWindow, Menu }) => {
    const reload = Menu.getApplicationMenu()!.items[2]!.submenu!.items.find(item => item.label === 'Reload')!;
    (reload.click as (event: unknown, window: Electron.BaseWindow) => void)({}, BrowserWindow.getAllWindows()[0]!);
  });
  await expect.poll(() => read).toBe(2);
  await own.locator('textarea').pressSequentially('half a thought');
  await answers(1);
  await app.evaluate(({ BaseWindow, BrowserWindow }) => { BaseWindow.getAllWindows().find(window => !(window instanceof BrowserWindow))!.close(); });
  await expect.poll(asked).toEqual(['Leave this page?']);
  await expect(own.locator('textarea')).toHaveValue('half a thought');
  await expect.poll(() => drawn(app, at.origin)).toBe(true);
  await choose(app, 'Installs', 'Remove…');
  await program.frame.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect.poll(() => app.windows().length).toBe(1);
  await answers(0);
});
