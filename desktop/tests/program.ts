import { createServer, type RequestListener, type Server } from 'node:http';
import { createRequire } from 'node:module';
import type { AddressInfo } from 'node:net';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { _electron, expect, type ElectronApplication, type Page } from '@playwright/test';

export const folder = join(import.meta.dirname, '..');
/** A folder for one program's own files, as a computer of its own. */
export const freshComputer = () => mkdtempSync(join(tmpdir(), 'gtmworks-desktop-'));

/** The packaged program when GTMWORKS_DESKTOP_PROGRAM names it, else the folder's own source. */
const packaged = process.env.GTMWORKS_DESKTOP_PROGRAM && resolve(process.env.GTMWORKS_DESKTOP_PROGRAM);
export const executable = () => packaged ?? String(createRequire(import.meta.url)('../node_modules/electron'));
/** Chromium's own sandbox cannot start as root, where a container runs its tests; anyone else runs with it. */
const asRoot = process.platform === 'linux' && process.getuid?.() === 0 ? ['--no-sandbox'] : [];
export const programArgs = (computer: string, from = packaged ? null : folder) => [...asRoot, ...(from ? [from] : []), `--user-data-dir=${computer}`, '--lang=en-US', '--use-fake-device-for-media-stream', ...(process.env.GTMWORKS_DESKTOP_PICTURES ? ['--force-device-scale-factor=2'] : [])];

export type Program = { app: ElectronApplication, frame: Page, outside: () => Promise<string[]>, answers: (response: number) => Promise<void>, asked: () => Promise<string[]>, told: () => Promise<string[]>, press: (notice: string) => Promise<void>, badge: () => Promise<number> };
/**
 * Starts the program. What it hands to the system's browser is kept instead of opened, its questions are answered, and what it
 * tells the computer is kept. `given` starts another copy of it, or where it looks for a newer one.
 */
export async function startProgram(computer: string, given: { program?: string, args?: string[], updates?: string } = {}): Promise<Program> {
  const app = await _electron.launch({ executablePath: given.program ?? executable(), cwd: folder, args: given.args ?? programArgs(computer), chromiumSandbox: !asRoot.length,
    env: { ...process.env as Record<string, string>, GTMWORKS_DESKTOP_UPDATES: given.updates ?? '' } });
  await app.evaluate(({ app: running, shell, dialog, Notification }) => {
    const kept = Object.assign(globalThis, { outside: [] as string[], asked: [] as string[], response: 0, told: [] as Electron.Notification[], badge: 0 });
    Notification.prototype.show = function (this: Electron.Notification) { kept.told.push(this); };
    running.setBadgeCount = count => { kept.badge = count ?? 0; return true; };
    shell.openExternal = async address => { kept.outside.push(address); };
    const answer = (...given: unknown[]) => { const said = given.at(-1) as { message: string }; kept.asked.push(said.message); return kept.response; };
    dialog.showMessageBox = (async (...given: unknown[]) => ({ response: answer(...given), checkboxChecked: false })) as typeof dialog.showMessageBox;
    dialog.showMessageBoxSync = ((...given: unknown[]) => answer(...given)) as typeof dialog.showMessageBoxSync;
  });
  const frame = await pageAt(app, 'file:');
  return {
    app, frame,
    outside: () => app.evaluate(() => (globalThis as unknown as { outside: string[] }).outside),
    asked: () => app.evaluate(() => (globalThis as unknown as { asked: string[] }).asked),
    told: () => app.evaluate(() => (globalThis as unknown as { told: Electron.Notification[] }).told.map(({ title, body }) => `${title} | ${body}`)),
    press: notice => app.evaluate((_, named) => { (globalThis as unknown as { told: Electron.Notification[] }).told.find(({ title, body }) => `${title} | ${body}` === named)!.emit('click'); }, notice),
    badge: () => app.evaluate(() => (globalThis as unknown as { badge: number }).badge),
    answers: response => app.evaluate((_, given) => { (globalThis as unknown as { response: number }).response = given; }, response),
  };
}

/** The program's page whose address starts so: an install's view by its origin, the program's own by `file:`. */
export async function pageAt(app: ElectronApplication, start: string) {
  const found = () => app.windows().find(page => page.url().startsWith(start));
  await expect.poll(() => Boolean(found()), { message: `a page at ${start}`, timeout: 30000 }).toBe(true);
  return found()!;
}
/** Whether the view of an install is the one drawn. */
export const drawn = (app: ElectronApplication, origin: string) => app.evaluate(({ BaseWindow }, at) => {
  type View = Electron.View & { webContents?: Electron.WebContents };
  const views = BaseWindow.getAllWindows().flatMap(window => window.contentView.children as View[]);
  return views.some(view => view.webContents?.getURL().startsWith(at) && view.getVisible());
}, origin);

export async function addInstall({ frame }: Program, address: string) {
  await frame.getByLabel('Address').fill(address);
  await frame.getByRole('button', { name: 'Add', exact: true }).click();
}

/** Presses an entry of the program's menu, as a person does. */
export const choose = (app: ElectronApplication, menu: string, label: string) => app.evaluate(({ Menu }, [top, named]) => {
  const item = Menu.getApplicationMenu()?.items.find(one => one.label.replace('&', '') === top)?.submenu?.items.find(one => one.label === named);
  if (!item) throw new Error(`no ${named} in ${top}`);
  item.click();
}, [menu, label]);

/** A picture of the whole window as it is drawn, saved when GTMWORKS_DESKTOP_PICTURES names a folder for it. */
export async function picture(app: ElectronApplication, name: string) {
  const kept = process.env.GTMWORKS_DESKTOP_PICTURES;
  if (!kept) return;
  const taken = await app.evaluate(async ({ BaseWindow, desktopCapturer, screen }) => {
    const window = BaseWindow.getAllWindows()[0]!;
    window.focus();
    // What was asked for last is on the screen a moment after the page says so.
    await new Promise(done => setTimeout(done, 1000));
    const { size, scaleFactor } = screen.getPrimaryDisplay(), scaled = (length: number) => Math.round(length * scaleFactor);
    const [source] = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: { width: scaled(size.width), height: scaled(size.height) } });
    const { x, y, width, height } = window.getBounds();
    return source?.thumbnail.crop({ x: scaled(x), y: scaled(y), width: scaled(width), height: scaled(height) }).toPNG().toString('base64');
  });
  if (!taken) throw new Error('the window could not be pictured');
  const { mkdirSync, writeFileSync } = await import('node:fs');
  mkdirSync(kept, { recursive: true }); writeFileSync(join(kept, `${name}.png`), Buffer.from(taken, 'base64'));
}

export type StandIn = { origin: string, stop: () => Promise<void>, start: () => Promise<void> };
/** A stand-in install: the program's contract, and pages the test writes. */
export async function standIn(pages: Record<string, RequestListener | string> = {}): Promise<StandIn> {
  const answer: RequestListener = (request, response) => {
    const path = new URL(request.url!, 'http://here').pathname, page = pages[path];
    if (typeof page === 'function') return page(request, response);
    if (page === undefined && path === '/api/device/v1/install') { response.setHeader('content-type', 'application/json'); response.end(JSON.stringify({ name: request.headers.host, release: 'source', contract: 1 })); return; }
    response.statusCode = page === undefined && path !== '/' ? 404 : 200;
    response.setHeader('content-type', 'text/html; charset=utf-8');
    response.end(`<!doctype html><title>${path}</title>${page ?? `<h1>${request.headers.host}</h1>`}`);
  };
  let server: Server, port = 0;
  const start = async () => { server = createServer(answer); await new Promise<void>(up => server.listen(port, '127.0.0.1', up)); port = (server.address() as AddressInfo).port; };
  await start();
  return { origin: `http://127.0.0.1:${port}`, start, stop: () => new Promise<void>(down => { server.close(() => down()); server.closeAllConnections(); }) };
}
