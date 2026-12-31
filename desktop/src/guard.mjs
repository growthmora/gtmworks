// @ts-check
import { join } from 'node:path';
import { app, BrowserWindow, clipboard, dialog, Menu, shell } from 'electron';
import { canvas } from './tokens.mjs';
import { say } from './words.mjs';

// What a page of an install may do in the program: what it may in a browser tab, and nothing of the computer's.

/** How every page is opened: sandboxed, apart from the program, with no Node.js and nothing of the program's put in it. */
export const pageRules = { sandbox: true, contextIsolation: true, nodeIntegration: false, webviewTag: false, spellcheck: true, plugins: true };

const originIn = (/** @type {string} */ address) => { try { return new URL(address).origin; } catch { return null; } };
/** Hands an address of another site to the person's browser: a web page, an email or a phone number, never a program's own. */
const outside = (/** @type {string} */ address) => {
  let scheme;
  try { scheme = new URL(address).protocol; } catch { return; }
  if (['https:', 'http:', 'mailto:', 'tel:'].includes(scheme)) void shell.openExternal(address);
};

// Asked of the person, each by its Electron name; the rest is allowed as a browser allows it with no question, or refused.
/** @type {Record<string, 'microphone' | 'notifications'>} */
const asked = { media: 'microphone', notifications: 'notifications' };
const silent = ['clipboard-sanitized-write', 'fullscreen'];
/** What a page asks for in the person's words; undefined for a camera or anything else the program never gives. */
const wants = (/** @type {string} */ permission, /** @type {string[]} */ kinds) => permission === 'media' && !(kinds.length && kinds.every(kind => kind === 'audio')) ? undefined : asked[permission];

/**
 * The rules of an install's own storage: who may use the microphone and show notifications, and where a file goes.
 * @param {import('electron').Session} session @param {import('./store.mjs').Install} install
 * @param {{ window: () => import('electron').BaseWindow, changed: () => void }} program
 */
export function guardSession(session, install, { window, changed }) {
  const own = (/** @type {string} */ address) => originIn(address) === install.origin;
  session.setPermissionCheckHandler((_contents, permission, origin, details) => {
    if (silent.includes(permission)) return true;
    const wanted = wants(permission, [details.mediaType ?? 'unknown']);
    return Boolean(wanted && own(origin) && install.allowed[wanted]);
  });
  /** @type {Map<string, Promise<boolean>>} a question open now, so two askers get the one answer */
  const asking = new Map();
  const ask = (/** @type {'microphone' | 'notifications'} */ wanted) => {
    const question = dialog.showMessageBox(window(), {
      type: 'question', message: say(`ask.${wanted}`, install.name), detail: say('askDetail', install.origin),
      buttons: [say('allow'), say('refuse')], defaultId: 0, cancelId: 1, noLink: true,
    }).then(({ response }) => { install.allowed[wanted] = response === 0; changed(); return response === 0; }).finally(() => asking.delete(wanted));
    asking.set(wanted, question);
    return question;
  };
  session.setPermissionRequestHandler((_contents, permission, answer, details) => {
    if (silent.includes(permission)) return answer(true);
    const wanted = wants(permission, 'mediaTypes' in details && details.mediaTypes || []);
    if (!wanted || !own(details.requestingUrl)) return answer(false);
    if (wanted in install.allowed) return answer(install.allowed[wanted]);
    void (asking.get(wanted) ?? ask(wanted)).then(answer);
  });
  session.on('will-download', (_event, item, contents) => {
    // The person says where, starting in Downloads; a window that was opened for the file alone has nothing to show.
    item.setSaveDialogOptions({ defaultPath: join(app.getPath('downloads'), item.getFilename()) });
    const opened = BrowserWindow.fromWebContents(contents);
    if (opened && !contents.getURL().startsWith(install.origin)) opened.destroy();
    item.once('done', (_done, state) => { if (state === 'interrupted') dialog.showErrorBox(install.name, say('downloadFailed', item.getFilename())); });
  });
}

/**
 * The rules of one page of an install, the view's or a window's it opened: another site is the browser's to open.
 * @param {import('electron').WebContents} contents @param {import('./store.mjs').Install} install
 * @param {{ window: () => import('electron').BaseWindow, zoom: (contents: import('electron').WebContents, by: 1 | -1) => void, opened: (window: BrowserWindow) => void }} program
 */
export function guardPage(contents, install, { window, zoom, opened: added }) {
  const own = (/** @type {string} */ address) => originIn(address) === install.origin;
  contents.on('will-attach-webview', event => event.preventDefault());
  contents.setWindowOpenHandler(({ url }) => {
    // An App's sign-in opens a blank window at the press and sends it on once it has the address (app/app-sign-in.ts): the
    // window waits unseen, and the address it is sent to goes to the browser below.
    const blank = url === '' || url === 'about:blank';
    if (!blank && !own(url)) { outside(url); return { action: 'deny' }; }
    return { action: 'allow', overrideBrowserWindowOptions: { show: false, width: 1100, height: 800, autoHideMenuBar: true, backgroundColor: canvas, webPreferences: pageRules } };
  });
  contents.on('did-create-window', opened => {
    guardPage(opened.webContents, install, { window: () => opened, zoom, opened: added });
    added(opened);
    const leave = (/** @type {Electron.Event} */ event, /** @type {string} */ address) => { if (!own(address)) { event.preventDefault(); setImmediate(() => { if (!opened.isDestroyed()) opened.destroy(); }); } };
    opened.webContents.on('will-navigate', event => leave(event, event.url));
    opened.webContents.on('will-redirect', event => { if (event.isMainFrame) leave(event, event.url); });
    opened.webContents.on('did-navigate', (_event, address) => { if (own(address)) opened.show(); });
  });
  const stays = (/** @type {Electron.Event} */ event, /** @type {string} */ address) => { if (!own(address)) { event.preventDefault(); outside(address); } };
  contents.on('will-navigate', event => stays(event, event.url));
  contents.on('will-redirect', event => { if (event.isMainFrame) stays(event, event.url); });
  // A page that holds words not saved yet asks, as in a browser; Electron would stay without a word.
  contents.on('will-prevent-unload', event => {
    const left = dialog.showMessageBoxSync(window(), { type: 'question', message: say('leaveTitle'), detail: say('leaveSays', install.name), buttons: [say('leave'), say('stay')], defaultId: 1, cancelId: 1, noLink: true });
    if (left === 0) event.preventDefault();
  });
  contents.on('zoom-changed', (_event, way) => zoom(contents, way === 'in' ? 1 : -1));
  contents.on('context-menu', (_event, at) => {
    const items = textMenu(contents, at);
    if (items.length) Menu.buildFromTemplate(items).popup({ window: window() });
  });
}

/**
 * What a right click offers where the page has no menu of its own: spelling, the clipboard, a link and a picture.
 * @param {import('electron').WebContents} contents @param {import('electron').ContextMenuParams} at
 * @returns {import('electron').MenuItemConstructorOptions[]}
 */
function textMenu(contents, at) {
  /** @type {import('electron').MenuItemConstructorOptions[][]} */
  const groups = [
    at.misspelledWord ? [
      ...at.dictionarySuggestions.map(word => ({ label: word, click: () => contents.replaceMisspelling(word) })),
      { label: say('spellingAdd'), click: () => { contents.session.addWordToSpellCheckerDictionary(at.misspelledWord); } },
    ] : [],
    /^(https?|mailto|tel):/.test(at.linkURL) ? [
      { label: say('linkOpen'), click: () => outside(at.linkURL) },
      { label: say('linkCopy'), click: () => clipboard.writeText(at.linkURL) },
    ] : [],
    at.mediaType === 'image' && at.hasImageContents ? [
      { label: say('imageCopy'), click: () => contents.copyImageAt(at.x, at.y) },
      { label: say('imageSave'), click: () => contents.downloadURL(at.srcURL) },
    ] : [],
    at.isEditable ? [
      { role: 'undo', enabled: at.editFlags.canUndo }, { role: 'redo', enabled: at.editFlags.canRedo }, { type: 'separator' },
      { role: 'cut', enabled: at.editFlags.canCut }, { role: 'copy', enabled: at.editFlags.canCopy }, { role: 'paste', enabled: at.editFlags.canPaste }, { role: 'selectAll' },
    ] : at.selectionText.trim() ? [{ role: 'copy' }] : [],
  ];
  return groups.filter(group => group.length).flatMap((group, n) => n ? [{ type: 'separator' }, ...group] : group);
}
