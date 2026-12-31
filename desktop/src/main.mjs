// @ts-check
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { app, BaseWindow, ipcMain, Menu, nativeTheme, screen, session, WebContentsView } from 'electron';
import { readFileSync } from 'node:fs';
import { deviceAppCookie, markOf, nameOf, originOf } from './address.mjs';
import { askInstall } from './ask-install.mjs';
import { guardPage, guardSession, pageRules } from './guard.mjs';
import { openStore } from './store.mjs';
import { say, words } from './words.mjs';

// The Desktop program (ADR 0115, #5782): each install is a view of its own with a storage of its own, over one page of the
// program's (src/frame/) that draws the strip and what the program itself says. No gtmworks screen is kept here.

const stripWidth = 48, canvas = '#121212';
const store = openStore(join(app.getPath('userData'), 'installs.json'));
const { state } = store;
/** @typedef {import('./store.mjs').Install} Install */
/** @type {Map<string, { view: WebContentsView, down: { address: string, why: string, trying: boolean } | null }>} */
const open = new Map();
/** What the program's page says in place of the install shown. @type {{ kind: 'add' } | { kind: 'rename' | 'remove', id: string } | null} */
let page = null;
/** @type {BaseWindow} */ let window;
/** @type {WebContentsView} */ let frame;

const current = () => state.installs.find(install => install.id === state.current) ?? null;
const shown = () => { const install = current(); return install && !page ? open.get(install.id)?.view.webContents ?? null : null; };

/** Puts everything where it belongs after any change: the views, the program's page and the menu. */
function draw() {
  if (window.isDestroyed()) return;
  const { width, height } = window.getContentBounds();
  const strip = state.installs.length > 1 ? stripWidth : 0;
  frame.setBounds({ x: 0, y: 0, width, height });
  for (const { id } of state.installs) {
    const entry = open.get(id);
    if (!entry) continue;
    entry.view.setBounds({ x: strip, y: 0, width: Math.max(0, width - strip), height });
    entry.view.setVisible(id === state.current && !page && !entry.down);
  }
  const install = current(), down = install && open.get(install.id)?.down;
  const named = page && 'id' in page ? page.id : null;
  const about = state.installs.find(({ id }) => id === named);
  frame.webContents.send('state', {
    words, current: state.current,
    strip: strip ? state.installs.map(({ id, name }) => ({ id, name, mark: markOf(name) })) : [],
    page: !install || page?.kind === 'add' ? { kind: 'add', first: !install }
      : about ? { kind: page?.kind, id: about.id, name: about.name }
        : down ? { kind: 'down', id: install.id, name: install.name, address: new URL(install.origin).host, why: down.why, trying: down.trying } : null,
  });
  window.setTitle(install ? `${install.name} - gtmworks` : 'gtmworks');
  Menu.setApplicationMenu(menu());
  // Keys go to what is seen.
  if (window.isFocused()) (shown() ?? frame.webContents).focus();
}
const changed = () => { store.save(); draw(); };
const turn = (/** @type {typeof page} */ to) => { page = to; draw(); };

function go(/** @type {string} */ id) {
  if (!state.installs.some(install => install.id === id)) return;
  state.current = id; page = null; changed();
}

/** Zooms a page a step, or back to its size; Chromium keeps it for the install's address. */
const zoom = (/** @type {import('electron').WebContents} */ contents, /** @type {1 | -1 | 0} */ by) => contents.setZoomLevel(by ? Math.min(5, Math.max(-3, contents.getZoomLevel() + by / 2)) : 0);

/** Opens an install in a view of its own, which goes on while another is shown. */
function openInstall(/** @type {Install} */ install) {
  const own = session.fromPartition(`persist:${install.id}`);
  guardSession(own, install, { window: () => window, changed });
  const view = new WebContentsView({ webPreferences: { ...pageRules, session: own } });
  view.setBackgroundColor(canvas);
  const contents = view.webContents;
  /** @type {NonNullable<ReturnType<typeof open.get>>} */
  const entry = { view, down: null };
  open.set(install.id, entry);
  guardPage(contents, install, { window: () => window, zoom });
  const fell = (/** @type {string} */ address, /** @type {string} */ why) => { entry.down = { address, why, trying: false }; draw(); };
  contents.on('did-fail-load', (_event, code, why, address, isMainFrame) => { if (isMainFrame && code !== -3) fell(address, why); });
  contents.on('render-process-gone', (_event, { reason }) => { if (reason !== 'clean-exit') fell(contents.getURL() || install.origin, reason); });
  contents.on('did-navigate', (_event, address, status) => {
    // The install's own front door, or one before it, answers these when gtmworks behind it does not.
    if (status >= 502) fell(address, String(status));
    else if (entry.down) { entry.down = null; draw(); }
  });
  window.contentView.addChildView(view);
  void contents.loadURL(install.origin).catch(() => { /* said by did-fail-load */ });
}

/** Adds an install by the address typed; answers what is wrong with it, with the address it is about. */
async function add(/** @type {string} */ typed) {
  const at = originOf(typed);
  if ('problem' in at) return { problem: at.problem, address: typed.trim() };
  const had = (/** @type {string} */ origin) => state.installs.find(install => install.origin === origin);
  const before = had(at.origin);
  if (before) { go(before.id); return {}; }
  const said = await askInstall(at.origin);
  if ('problem' in said) return { problem: said.problem, address: new URL(at.origin).host };
  const there = had(said.origin);
  if (there) { go(there.id); return {}; }
  const install = { id: randomUUID(), origin: said.origin, name: said.name, allowed: {} };
  // Chosen once, at the start: the switch in Settings is the person's from then on.
  await session.fromPartition(`persist:${install.id}`).cookies.set({ url: install.origin, ...deviceAppCookie, path: '/', sameSite: 'lax', secure: install.origin.startsWith('https:'), expirationDate: Date.now() / 1000 + 400 * 86400 });
  state.installs.push(install);
  openInstall(install);
  go(install.id);
  return {};
}

async function remove(/** @type {string} */ id) {
  const at = state.installs.findIndex(install => install.id === id);
  if (at < 0) return;
  const view = open.get(id)?.view;
  state.installs.splice(at, 1); open.delete(id);
  if (state.current === id) state.current = (state.installs[at] ?? state.installs[at - 1])?.id ?? null;
  page = null; changed();
  if (view) { window.contentView.removeChildView(view); view.webContents.close(); }
  const own = session.fromPartition(`persist:${id}`);
  await Promise.all([own.clearStorageData(), own.clearCache(), own.clearAuthCache()]);
}

function move(/** @type {string} */ id, /** @type {number} */ to) {
  const from = state.installs.findIndex(install => install.id === id);
  if (from < 0 || !state.installs[to]) return;
  state.installs.splice(to, 0, ...state.installs.splice(from, 1)); changed();
}

/** What can be done with one install: in the Installs menu for the one shown, on its mark for any. @param {Install} install @returns {import('electron').MenuItemConstructorOptions[]} */
function acts(install) {
  const at = state.installs.indexOf(install);
  return [
    { label: say('menuRename'), click: () => turn({ kind: 'rename', id: install.id }) },
    { label: say('menuUp'), enabled: at > 0, click: () => move(install.id, at - 1) },
    { label: say('menuDown'), enabled: at < state.installs.length - 1, click: () => move(install.id, at + 1) },
    ...(/** @type {const} */ (['microphone', 'notifications'])).map(one => ({
      label: say(one === 'microphone' ? 'menuMicrophone' : 'menuNotifications'), type: /** @type {const} */ ('checkbox'), checked: install.allowed[one] === true,
      click: () => { install.allowed[one] = !install.allowed[one]; changed(); },
    })),
    { label: say('menuRemove'), click: () => turn({ kind: 'remove', id: install.id }) },
  ];
}

function menu() {
  const install = current();
  const on = (/** @type {(contents: import('electron').WebContents) => void} */ act) => () => { const contents = shown(); if (contents) act(contents); };
  return Menu.buildFromTemplate([
    { label: say('menuInstalls'), submenu: [
      ...state.installs.map((one, n) => ({ label: one.name.replaceAll('&', '&&'), type: /** @type {const} */ ('radio'), checked: one === install, ...(n < 9 ? { accelerator: `CommandOrControl+${n + 1}` } : {}), click: () => go(one.id) })),
      { type: 'separator' }, { label: say('menuAdd'), click: () => turn({ kind: 'add' }) },
      ...(install ? [{ type: /** @type {const} */ ('separator') }, ...acts(install)] : []),
      { type: 'separator' }, { label: say('menuQuit'), role: 'quit' },
    ] },
    { label: say('menuEdit'), submenu: [{ role: 'undo' }, { role: 'redo' }, { type: 'separator' }, { role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { role: 'pasteAndMatchStyle' }, { role: 'selectAll' }] },
    { label: say('menuView'), submenu: [
      { label: say('menuBack'), accelerator: 'Alt+Left', click: on(contents => contents.navigationHistory.goBack()) },
      { label: say('menuForward'), accelerator: 'Alt+Right', click: on(contents => contents.navigationHistory.goForward()) },
      { label: say('menuReload'), accelerator: 'CommandOrControl+R', click: on(contents => contents.reload()) },
      { type: 'separator' },
      { label: say('menuZoomIn'), accelerator: 'CommandOrControl+=', click: on(contents => zoom(contents, 1)) },
      { label: say('menuZoomIn'), accelerator: 'CommandOrControl+Plus', visible: false, acceleratorWorksWhenHidden: true, click: on(contents => zoom(contents, 1)) },
      { label: say('menuZoomOut'), accelerator: 'CommandOrControl+-', click: on(contents => zoom(contents, -1)) },
      { label: say('menuZoomReset'), accelerator: 'CommandOrControl+0', click: on(contents => zoom(contents, 0)) },
      { role: 'togglefullscreen' }, { type: 'separator' },
      { label: say('menuPrint'), accelerator: 'CommandOrControl+P', click: on(contents => contents.print()) },
      { label: say('menuTools'), accelerator: 'CommandOrControl+Shift+I', click: on(contents => contents.openDevTools({ mode: 'detach' })) },
    ] },
  ]);
}

/** What the program's own page asks for. Nothing else is heard: an install's page has no way to ask. @type {Record<string, (about: any) => unknown>} */
const heard = {
  add: ({ address }) => add(String(address)),
  adding: () => turn({ kind: 'add' }),
  cancel: () => turn(null),
  go: ({ id }) => go(id),
  menu: ({ id }) => { const install = state.installs.find(one => one.id === id); if (install) Menu.buildFromTemplate(acts(install)).popup({ window }); },
  move: ({ id, to }) => move(id, Number(to)),
  rename: ({ id, name }) => { const install = state.installs.find(one => one.id === id); if (install) install.name = nameOf(String(name)) || install.name; page = null; changed(); },
  remove: ({ id }) => remove(id),
  tryAgain: ({ id }) => {
    const entry = open.get(id);
    if (!entry?.down) return;
    entry.down.trying = true; draw();
    void entry.view.webContents.loadURL(entry.down.address).catch(() => { /* said by did-fail-load */ });
  },
};

/** Closes every page as a browser closes its tabs: each keeps what it is writing, or asks first; one that stays keeps the window. */
async function closeAll() {
  for (const install of state.installs) {
    const contents = open.get(install.id)?.view.webContents;
    if (!contents || contents.isDestroyed()) continue;
    const gone = new Promise(resolve => {
      contents.once('destroyed', () => resolve(true));
      contents.once('will-prevent-unload', event => { if (!event.defaultPrevented) resolve(false); });
    });
    contents.close({ waitForBeforeUnload: true });
    if (!await gone) return false;
    open.delete(install.id);
  }
  return true;
}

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
  // gtmworks's own values (app/tokens.css), the file itself beside the program, never a copy that could drift.
  const tokens = readFileSync(app.isPackaged ? join(process.resourcesPath, 'tokens.css') : join(import.meta.dirname, '../../app/tokens.css'), 'utf8');
  frame.webContents.on('dom-ready', () => { void frame.webContents.insertCSS(tokens).then(draw); });
  window.contentView.addChildView(frame);
  ipcMain.handle('ask', (event, act, about) => event.sender === frame.webContents && Object.hasOwn(heard, act) ? heard[act](about ?? {}) : undefined);
  window.on('resize', draw);
  window.on('focus', () => (shown() ?? frame.webContents).focus());
  window.on('app-command', (_event, command) => {
    if (command === 'browser-backward') shown()?.navigationHistory.goBack();
    if (command === 'browser-forward') shown()?.navigationHistory.goForward();
  });
  let closing = false;
  window.on('close', event => {
    if (closing) return;
    event.preventDefault();
    state.window = { ...window.getNormalBounds(), maximized: window.isMaximized() };
    store.save();
    void closeAll().then(done => {
      if (done) { closing = true; window.close(); app.quit(); return; }
      for (const install of state.installs) if (!open.has(install.id)) openInstall(install);
      draw();
    });
  });
  void frame.webContents.loadFile(join(import.meta.dirname, 'frame/index.html'));
  for (const install of state.installs) openInstall(install);
  draw();
}

app.setAppUserModelId('works.gtmworks.desktop');
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { if (window.isMinimized()) window.restore(); window.show(); window.focus(); });
  app.on('window-all-closed', () => app.quit());
  void app.whenReady().then(start);
}
