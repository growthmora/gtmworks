// @ts-check
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { app, BaseWindow, BrowserWindow, ipcMain, Menu, nativeImage, nativeTheme, Notification, screen, session, WebContentsView } from 'electron';
import { contractKnown, deviceAppCookie, deviceAppCookieBefore, markOf, nameOf, originOf } from './address.mjs';
import { askInstall } from './ask-install.mjs';
import { askWaiting } from './ask-waiting.mjs';
import { guardPage, guardSession, pageRules } from './guard.mjs';
import { openStore } from './store.mjs';
import { canvas, tokens } from './tokens.mjs';
import { openUpdates } from './updates.mjs';
import { countOf, heard as heardOf, linesOf } from './waiting.mjs';
import { say, words } from './words.mjs';

// The Desktop program (ADR 0115, #5782): each install is a view of its own with a storage of its own, over one page of the
// program's (src/frame/) that draws the strip and what the program itself says. No gtmworks screen is kept here.

const stripWidth = 48, lineHeight = 40, hungMs = 5_000, askEveryMs = 60_000, toldOneByOne = 3;
// Chromium's own numbers (net/base/net_error_list.h): a page left for another, and a network that changed under one.
const aborted = -3, networkChanged = -21;
const store = openStore(join(app.getPath('userData'), 'installs.json'));
const { state } = store;
/** @typedef {import('./store.mjs').Install} Install */
/** `windows` are those its pages opened. @type {Map<string, { view: WebContentsView, windows: Set<BrowserWindow>, down: { address: string, why: string, trying: boolean } | null }>} */
const open = new Map();
/** What each install last said of itself and of what waits there. @type {Map<string, { release?: string, contract?: number, waits?: import('./waiting.mjs').Held, asking?: boolean, again?: boolean }>} */
const told = new Map();
/** Kept until they are gone: one that nothing holds loses its press. @type {Set<Notification>} */
const notices = new Set();
const updates = openUpdates({ changed: () => { if (window) draw(); } });
/** What the program's page says in place of the install shown. @type {{ kind: 'add' | 'waiting' | 'about' } | { kind: 'rename' | 'remove', id: string } | null} */
let page = null;
/** @type {BaseWindow} */ let window;
/** @type {WebContentsView} */ let frame;

const byId = (/** @type {string | null} */ id) => state.installs.find(install => install.id === id) ?? null;
const current = () => byId(state.current);
/** Whether an install speaks a contract this program is too old for (#5798). */
const tooNew = (/** @type {string} */ id) => (told.get(id)?.contract ?? 0) > contractKnown;
const shown = () => { const entry = page || tooNew(state.current ?? '') ? null : open.get(state.current ?? ''); return entry && !entry.down ? entry.view.webContents : null; };

/** The line above an install: a newer program to take, or what became of the last one. */
const lineSaid = () => { const { kind, version } = updates.state; return kind === 'ready' && later !== version || kind === 'taken' || kind === 'failed' ? { kind, version } : null; };
/** The version whose line the person put off until the next start. @type {string | undefined} */
let later;

/** How an install stands, for its mark and the list: what the person must know before they trust its count. */
const troubleOf = (/** @type {string} */ id) => { const state = told.get(id)?.waits?.state; return tooNew(id) ? 'tooOld' : state !== 'read' ? state ?? null : partOf(id).length ? 'unread' : null; };
/** The Companies of an install that could be read only in part. */
const partOf = (/** @type {string} */ id) => (told.get(id)?.waits?.companies ?? []).filter(({ count }) => count === null);
const waitingPage = () => ({
  kind: 'waiting', asked: state.installs.every(({ id }) => told.get(id)?.waits || tooNew(id)),
  notes: state.installs.flatMap(({ id, name }) => {
    const trouble = troubleOf(id);
    return trouble ? [{ id, name: trouble === 'unread' ? `${name} · ${partOf(id).map(one => one.name).join(', ')}` : name, trouble }] : [];
  }),
  lines: linesOf(state.installs.map(({ id }) => [id, told.get(id)?.waits])).map(({ key, install, company, who, what, since, stale }) => ({ key, name: byId(install)?.name, company, who, what, since, stale })),
});
const aboutPage = () => ({ kind: 'about', version: app.isPackaged || updates.on ? updates.version : null, on: updates.on, update: updates.state,
  installs: state.installs.map(({ id, name }) => ({ id, name, release: told.get(id)?.release ?? null })) });

/** Puts everything where it belongs after any change: the views, the program's page and the menu. */
function draw() {
  if (window.isDestroyed()) return;
  const { width, height } = window.getContentBounds();
  const strip = state.installs.length > 1 ? stripWidth : 0, line = lineSaid(), top = line ? lineHeight : 0;
  frame.setBounds({ x: 0, y: 0, width, height });
  for (const { id } of state.installs) {
    const entry = open.get(id);
    if (!entry) continue;
    entry.view.setBounds({ x: strip, y: top, width: Math.max(0, width - strip), height: Math.max(0, height - top) });
    entry.view.setVisible(id === state.current && !page && !entry.down && !tooNew(id));
  }
  const install = current(), down = install && open.get(install.id)?.down;
  const about = byId(page && 'id' in page ? page.id : null);
  frame.webContents.send('state', {
    words, current: page?.kind === 'waiting' ? null : state.current, line, listed: page?.kind === 'waiting',
    total: state.installs.reduce((sum, { id }) => sum + countOf(told.get(id)?.waits), 0),
    strip: strip ? state.installs.map(({ id, name }) => ({ id, name, mark: markOf(name), count: countOf(told.get(id)?.waits), trouble: troubleOf(id) })) : [],
    page: page?.kind === 'about' ? aboutPage()
      : !install || page?.kind === 'add' ? { kind: 'add', first: !install }
      : page?.kind === 'waiting' ? waitingPage()
      : about ? { kind: page?.kind, id: about.id, name: about.name }
        : tooNew(install.id) ? { kind: 'tooOld', id: install.id, name: install.name, on: updates.on, update: updates.state }
        : down ? { kind: 'down', id: install.id, name: install.name, address: new URL(install.origin).host, why: down.why, trying: down.trying } : null,
  });
  window.setTitle(install ? `${install.name} - gtmworks` : 'gtmworks');
  Menu.setApplicationMenu(menu());
  // Keys go to what is seen.
  if (window.isFocused()) (shown() ?? frame.webContents).focus();
}
const changed = () => { store.save(); draw(); };
const showPage = (/** @type {typeof page} */ to) => { page = to; window.focus(); draw(); };

function go(/** @type {string} */ id) {
  if (!byId(id)) return;
  state.current = id; page = null; window.focus(); changed();
}

/** Opens a thing that waits, where it stands in its install; a page with words not saved asks first, as for any other address. */
function openThing(/** @type {string} */ key) {
  const line = linesOf(state.installs.map(({ id }) => [id, told.get(id)?.waits])).find(one => one.key === key), install = byId(line?.install ?? null);
  if (!line || !install) return;
  const entry = open.get(install.id), address = install.origin + line.address;
  go(install.id);
  if (entry?.down) { entry.down.address = address; tryAgain(install.id); } else void entry?.view.webContents.loadURL(address).catch(() => { /* said by did-fail-load */ });
}

/** Tells the computer of things that began to wait, never more than who asks and where. @param {Install} install @param {import('./waiting.mjs').Line[]} lines */
function notify(install, lines) {
  const one = (/** @type {string} */ title, /** @type {string} */ body, /** @type {() => void} */ press) => {
    const notice = new Notification({ title, body });
    notices.add(notice);
    for (const gone of /** @type {const} */ (['close', 'failed'])) notice.on(/** @type {'close'} */ (gone), () => notices.delete(notice));
    notice.on('click', () => { notices.delete(notice); if (window.isMinimized()) window.restore(); window.show(); press(); });
    notice.show();
  };
  if (lines.length > toldOneByOne) one(say('tellMany', String(lines.length)), install.name, () => showPage({ kind: 'waiting' }));
  else for (const { who, company, key } of lines) one(who ? say('tellOne', who) : say('tellSome'), `${install.name} · ${company}`, () => openThing(key));
}

/** Asks one install what waits on the person, and its release and contract, and draws what changed. */
async function askOne(/** @type {Install} */ install) {
  const { id, origin } = install, mine = told.get(id) ?? {};
  told.set(id, mine);
  // What is on its way may have been read before this was asked: it is asked once more when that is here.
  if (mine.asking) { mine.again = true; return; }
  Object.assign(mine, { asking: true, again: false });
  const [about, waits] = await Promise.all([askInstall(origin), askWaiting(session.fromPartition(`persist:${id}`), origin)]);
  mine.asking = false;
  // Removed meanwhile.
  if (!byId(id) || window.isDestroyed()) return;
  if ('contract' in about) Object.assign(mine, { release: about.release, contract: about.contract });
  const { held, fresh } = heardOf(mine.waits, waits);
  mine.waits = held;
  if (fresh.length && !install.quiet) notify(install, linesOf([[id, held]]).filter(({ key }) => fresh.includes(key.slice(id.length + 1))));
  draw();
  if (mine.again) void askOne(install);
}
const askAll = () => { for (const install of state.installs) void askOne(install); };
const showWaiting = () => { showPage({ kind: 'waiting' }); askAll(); };

/** Zooms a page a step, or back to its size; Chromium keeps it for the install's address. */
const zoom = (/** @type {import('electron').WebContents} */ contents, /** @type {1 | -1 | 0} */ by) => contents.setZoomLevel(by ? Math.min(5, Math.max(-3, contents.getZoomLevel() + by / 2)) : 0);

/** The installs whose storage has its rules: a session outlives a view that is closed and opened again. */
const guarded = new Set();

/** Opens an install in a view of its own, which goes on while another is shown. */
function openInstall(/** @type {Install} */ install, address = install.origin) {
  const own = session.fromPartition(`persist:${install.id}`);
  if (!guarded.has(install.id)) guardSession(own, install, { window: () => window, changed });
  guarded.add(install.id);
  const view = new WebContentsView({ webPreferences: { ...pageRules, session: own } });
  view.setBackgroundColor(canvas);
  const contents = view.webContents;
  /** @type {NonNullable<ReturnType<typeof open.get>>} */
  const entry = { view, windows: new Set(), down: null };
  open.set(install.id, entry);
  guardPage(contents, install, { window: () => window, zoom, opened: one => { entry.windows.add(one); one.once('closed', () => entry.windows.delete(one)); } });
  const fell = (/** @type {string} */ address, /** @type {string} */ why) => { entry.down = { address, why, trying: false }; draw(); };
  // The computer changed network as the page was on its way: the install said nothing of it, so it is asked once more, as a browser does.
  let changedNetwork = false;
  contents.on('did-fail-load', (_event, code, why, address, isMainFrame) => {
    if (!isMainFrame || code === aborted) return;
    if (code !== networkChanged || changedNetwork) { fell(address, why); return; }
    changedNetwork = true;
    void contents.loadURL(address).catch(() => { /* said by did-fail-load */ });
  });
  contents.on('render-process-gone', (_event, { reason }) => { if (reason !== 'clean-exit') fell(contents.getURL() || install.origin, reason); });
  contents.on('did-navigate', (_event, address, status) => {
    changedNetwork = false;
    // The install's own front door, or one before it, answers these when gtmworks behind it does not.
    if (status >= 502) fell(address, String(status));
    else if (entry.down) { entry.down = null; draw(); }
  });
  window.contentView.addChildView(view);
  void contents.loadURL(address).catch(() => { /* said by did-fail-load */ });
}

/** Chosen once, as an install is added: the switch in Settings is the person's from then on. */
const chooseDeviceApp = (/** @type {Install} */ install) => session.fromPartition(`persist:${install.id}`).cookies.set({ url: install.origin, ...deviceAppCookie, path: '/', sameSite: 'lax', secure: install.origin.startsWith('https:'), expirationDate: Date.now() / 1000 + 400 * 86400 });
/** An install added under the cookie's old name is given the one installs read. The old one goes with it, so this too is done once. */
async function renameCookie(/** @type {Install} */ install) {
  const { cookies } = session.fromPartition(`persist:${install.id}`);
  try {
    if (!(await cookies.get({ url: install.origin, name: deviceAppCookieBefore })).length) return;
    await chooseDeviceApp(install);
    await cookies.remove(install.origin, deviceAppCookieBefore);
  } catch { /* the install still opens, and the next start tries again */ }
}

/** Adds an install by the address typed; answers what is wrong with it, with the address it is about. */
async function add(/** @type {string} */ typed) {
  const at = originOf(typed);
  if ('problem' in at) return { problem: at.problem, address: typed.trim() };
  const had = (/** @type {string} */ origin) => state.installs.find(install => install.origin === origin);
  const before = had(at.origin);
  if (before) { go(before.id); return {}; }
  const asked = page;
  const said = await askInstall(at.origin);
  // Cancelled, or gone elsewhere, while the address was asked.
  if (page !== asked) return {};
  if ('problem' in said) return { problem: said.problem, address: new URL(at.origin).host };
  const there = had(said.origin);
  if (there) { go(there.id); return {}; }
  const install = { id: randomUUID(), origin: said.origin, name: said.name, allowed: {} };
  await chooseDeviceApp(install);
  state.installs.push(install);
  told.set(install.id, { release: said.release, contract: said.contract });
  openInstall(install);
  go(install.id);
  void askOne(install);
  return {};
}

async function remove(/** @type {string} */ id) {
  const at = state.installs.findIndex(install => install.id === id);
  if (at < 0) return;
  const entry = open.get(id);
  state.installs.splice(at, 1); open.delete(id); told.delete(id);
  if (state.current === id) state.current = (state.installs[at] ?? state.installs[at - 1])?.id ?? null;
  page = null; changed();
  if (entry) {
    // Cleared once every page of it is gone, so none writes anything back.
    const pages = [entry.view.webContents, ...[...entry.windows].map(one => one.webContents)];
    const gone = Promise.all(pages.map(contents => new Promise(resolve => contents.once('destroyed', () => resolve(true)))));
    window.contentView.removeChildView(entry.view);
    for (const contents of pages) contents.close();
    await gone;
  }
  const own = session.fromPartition(`persist:${id}`);
  await Promise.all([own.clearStorageData(), own.clearCache(), own.clearAuthCache()]);
}

function move(/** @type {string} */ id, /** @type {number} */ to) {
  const from = state.installs.findIndex(install => install.id === id);
  if (from < 0 || !state.installs[to]) return;
  state.installs.splice(to, 0, ...state.installs.splice(from, 1)); changed();
}

function tryAgain(/** @type {string} */ id) {
  const entry = open.get(id);
  if (!entry?.down || entry.down.trying) return;
  entry.down.trying = true; draw();
  void entry.view.webContents.loadURL(entry.down.address).catch(() => { /* said by did-fail-load */ });
}

/** What can be done with one install: in the Installs menu for the one shown, on its mark for any. @param {Install} install @returns {import('electron').MenuItemConstructorOptions[]} */
function acts(install) {
  const at = state.installs.indexOf(install);
  return [
    { label: say('menuRename'), click: () => showPage({ kind: 'rename', id: install.id }) },
    { label: say('menuUp'), enabled: at > 0, click: () => move(install.id, at - 1) },
    { label: say('menuDown'), enabled: at < state.installs.length - 1, click: () => move(install.id, at + 1) },
    ...(/** @type {const} */ (['microphone', 'notifications'])).map(one => ({
      label: say(`menu.${one}`), type: /** @type {const} */ ('checkbox'), checked: install.allowed[one] === true,
      click: () => { install.allowed[one] = !install.allowed[one]; changed(); },
    })),
    { label: say('menuTell'), type: 'checkbox', checked: !install.quiet, click: () => { install.quiet = !install.quiet; changed(); } },
    { label: say('menuRemove'), click: () => showPage({ kind: 'remove', id: install.id }) },
  ];
}

function menu() {
  const install = current();
  // On the page the person is at: a window an install opened, or the install shown.
  const at = (/** @type {BaseWindow | undefined} */ focused) => focused instanceof BrowserWindow ? focused.webContents : shown();
  const on = (/** @type {(contents: import('electron').WebContents) => void} */ act) => (/** @type {unknown} */ _item, /** @type {BaseWindow | undefined} */ focused) => { const contents = at(focused); if (contents) act(contents); };
  return Menu.buildFromTemplate([
    { label: say('menuInstalls'), submenu: [
      ...state.installs.map((one, n) => ({ label: one.name.replaceAll('&', '&&'), type: /** @type {const} */ ('radio'), checked: one === install, ...(n < 9 ? { accelerator: `CommandOrControl+${n + 1}` } : {}), click: () => go(one.id) })),
      { type: 'separator' }, ...(install ? [{ label: say('menuWaiting'), click: showWaiting }] : []), { label: say('menuAdd'), click: () => showPage({ kind: 'add' }) },
      ...(install ? [{ type: /** @type {const} */ ('separator') }, ...acts(install)] : []),
      { type: 'separator' }, { label: say('menuAbout'), click: () => { showPage({ kind: 'about' }); askAll(); } }, { label: say('menuQuit'), role: 'quit' },
    ] },
    { label: say('menuEdit'), submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'selectAll' }] },
    { label: say('menuView'), submenu: [
      { label: say('menuBack'), accelerator: 'Alt+Left', click: on(contents => contents.navigationHistory.goBack()) },
      { label: say('menuForward'), accelerator: 'Alt+Right', click: on(contents => contents.navigationHistory.goForward()) },
      { label: say('menuReload'), accelerator: 'CommandOrControl+R', click: (_item, focused) => { const contents = at(focused); if (contents) contents.reload(); else if (install && !page) tryAgain(install.id); } },
      { type: 'separator' },
      { label: say('menuZoomIn'), accelerator: 'CommandOrControl+=', click: on(contents => zoom(contents, 1)) },
      { label: say('menuZoomIn'), accelerator: 'CommandOrControl+Plus', visible: false, acceleratorWorksWhenHidden: true, click: on(contents => zoom(contents, 1)) },
      { label: say('menuZoomOut'), accelerator: 'CommandOrControl+-', click: on(contents => zoom(contents, -1)) },
      { label: say('menuZoomReset'), accelerator: 'CommandOrControl+0', click: on(contents => zoom(contents, 0)) },
      { role: 'togglefullscreen' }, { type: 'separator' },
      { label: say('menuPrint'), accelerator: 'CommandOrControl+P', click: on(contents => contents.print()) },
    ] },
  ]);
}

/** What the program's own page asks for. Nothing else is heard: an install's page has no way to ask. @type {Record<string, (about: any) => unknown>} */
const heard = {
  add: ({ address }) => add(String(address)),
  adding: () => showPage({ kind: 'add' }),
  cancel: () => showPage(null),
  go: ({ id }) => go(id),
  menu: ({ id }) => { const install = byId(id); if (install) Menu.buildFromTemplate(acts(install)).popup({ window }); },
  move: ({ id, to }) => move(id, Number(to)),
  rename: ({ id, name }) => { const install = byId(id); if (install) install.name = nameOf(String(name)) || install.name; page = null; changed(); },
  remove: ({ id }) => remove(id),
  tryAgain: ({ id }) => tryAgain(id),
  waiting: showWaiting,
  open: ({ key }) => openThing(String(key)),
  look: () => updates.look(true),
  take: () => { taking = true; window.close(); },
  later: () => { if (updates.state.kind === 'ready') later = updates.state.version; updates.read(); draw(); },
  // The sum as a picture, which Windows draws on the program's icon; elsewhere the system draws the number itself.
  badge: ({ total, picture }) => {
    app.setBadgeCount(Number(total));
    if (process.platform === 'win32') window.setOverlayIcon(total ? nativeImage.createFromDataURL(String(picture)) : null, total ? say('waitingMany', String(total)) : '');
  },
};

/** The window closes for the newer program to go in. */
let taking = false;

/** Closes one page, which keeps what it is writing or asks first; false when the person stays on it. */
const closed = (/** @type {import('electron').WebContents} */ contents) => new Promise(resolve => {
  // One that no longer answers is closed without being asked.
  const hung = setTimeout(() => contents.close(), hungMs);
  contents.once('destroyed', () => { clearTimeout(hung); resolve(true); });
  contents.once('will-prevent-unload', event => { if (!event.defaultPrevented) { clearTimeout(hung); resolve(false); } });
  contents.close({ waitForBeforeUnload: true });
});
/** Closes every page as a browser closes its tabs; where the person stays on one, the others come back where they were. */
async function closeAll() {
  /** @type {[Install, string][]} */
  const back = [];
  for (const install of state.installs) {
    const entry = open.get(install.id);
    if (!entry) continue;
    const { view: { webContents: contents }, windows, down } = entry, address = down?.address ?? contents.getURL();
    for (const one of windows) if (!one.isDestroyed() && !await closed(one.webContents)) return again(back);
    if (!await closed(contents)) return again(back);
    window.contentView.removeChildView(entry.view); open.delete(install.id);
    back.push([install, address]);
  }
  return true;
}
function again(/** @type {[Install, string][]} */ back) { for (const [install, address] of back) openInstall(install, address || undefined); draw(); return false; }

function start() {
  nativeTheme.themeSource = 'dark';
  const { maximized, x, y, width, height } = state.window;
  const seen = x !== undefined && y !== undefined && screen.getAllDisplays().some(({ workArea: area }) => x < area.x + area.width - 80 && x + width > area.x + 80 && y >= area.y - 8 && y < area.y + area.height - 40);
  window = new BaseWindow({ width, height, ...(seen ? { x, y } : {}), minWidth: 480, minHeight: 400, title: 'gtmworks', backgroundColor: canvas });
  if (maximized) window.maximize();
  frame = new WebContentsView({ webPreferences: { ...pageRules, preload: join(import.meta.dirname, 'frame/preload.js') } });
  frame.setBackgroundColor(canvas);
  frame.webContents.on('will-navigate', event => event.preventDefault());
  frame.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  frame.webContents.on('dom-ready', () => { void frame.webContents.insertCSS(tokens).then(draw); });
  window.contentView.addChildView(frame);
  ipcMain.handle('ask', (event, act, about) => event.sender === frame.webContents && Object.hasOwn(heard, act) ? heard[act](about ?? {}) : undefined);
  window.on('resize', draw);
  window.on('focus', () => { (shown() ?? frame.webContents).focus(); askAll(); });
  window.on('app-command', (_event, command) => {
    if (command === 'browser-backward') shown()?.navigationHistory.goBack();
    if (command === 'browser-forward') shown()?.navigationHistory.goForward();
  });
  let asked = false, closing = false;
  window.on('close', event => {
    if (closing) return;
    event.preventDefault();
    state.window = { ...window.getNormalBounds(), maximized: window.isMaximized() };
    store.save();
    if (asked) return;
    asked = true;
    void closeAll().then(async done => {
      asked = false;
      if (!done) { taking = false; return; }
      closing = true;
      // One that did not start is told by the program itself, opened again.
      if (taking && !await updates.run()) app.relaunch();
      window.close(); app.quit();
    });
  });
  void frame.webContents.loadFile(join(import.meta.dirname, 'frame/index.html'));
  for (const install of state.installs) openInstall(install);
  draw();
  askAll(); void updates.look();
  setInterval(() => { askAll(); updates.daily(); }, askEveryMs);
}

app.setAppUserModelId('works.gtmworks.desktop');
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (!window) return; if (window.isMinimized()) window.restore(); window.show(); window.focus(); });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(async () => { if (await updates.begin()) { app.quit(); return; } await Promise.all(state.installs.map(renameCookie)); start(); });
}
