import { qrModules, qrPath } from '../qr.mjs';
// What every area of the Plan board's page uses (#1366, #1368, #1701): the words (English, ADR 0070), the Add-on's
// API, elements, positions between two neighbours, and what a refusal says.
const words = JSON.parse(document.getElementById('words')?.textContent || '{}');
export const t = (name, ...values) => (words[name] ?? name).replace(/\{(\d+)\}/g, (_, index) => values[Number(index)] ?? '');
/** A sentence with a count in it, which has its own words for one under its name and "One": never "1 cards". */
export const tn = (count, name, ...values) => t(Number(count) === 1 ? `${name}One` : name, ...values);
export const canChange = document.body.dataset.canChange === 'true';
// A visitor to a public board reads it alone: no Share, whose routes are not a visitor's (lib/plan-board-gate.mjs).
export const visitor = document.getElementById('board')?.dataset.visitor === 'true';
/** The locale dates and times are written in: English, the interface's one language (ADR 0070). */
export const locale = 'en';
/** Inside gtmworks's Work page (#3702): its frame is named `gw-plan` (app/c/[slug]/plan/[[...path]]/plan-frame.tsx). */
export const inWork = window.name === 'gw-plan';
// A label's colour, and its name for a screen reader when the label has none.
export const colours = JSON.parse(document.getElementById('colours')?.textContent || '[]');
/** A label with no colour (#3704): drawn as an outline in the page's own ink. */
const noColour = Object.freeze({ name: 'none', hue: 'none', shade: '', value: 'transparent', ink: 'var(--pb-text-1)' });
export const colourOf = name => name === 'none' ? noColour : colours.find(colour => colour.name === name) ?? colours[0];
const hueWords = { green: t('hueGreen'), yellow: t('hueYellow'), orange: t('hueOrange'), red: t('hueRed'), purple: t('huePurple'),
  blue: t('hueBlue'), sky: t('hueSky'), lime: t('hueLime'), pink: t('huePink'), black: t('hueBlack') };
export const colourWords = name => { const colour = colourOf(name); const hue = hueWords[colour.hue];
  if (colour === noColour) return t('labelNoColour');
  return colour.shade === 'subtle' ? t('shadeSubtle', hue) : colour.shade === 'bold' ? t('shadeBold', hue) : hue; };
// Where a list or a Plan card stands, as the Add-on's store puts it (store/positions.mjs): the first at 2^47, one at the end 16384 on.
const origin = 2 ** 47, step = 16384;
/**
 * The nearest `selector` at or above what an event or the focus names, or null. Asked of the element itself, never with
 * `instanceof`: one the page around this one was handed first is of that page's window, and no Element of this one's (#5266).
 */
export const within = (target, selector) => target?.closest?.(selector) ?? null;
/** Whether the focus is where text is typed, so a key writes there and is no shortcut. */
export const typing = target => Boolean(within(target, 'input, textarea, select, [contenteditable]'));
/** A box or a menu of the page: a popover, a dialog, a menu, or a form written in place. It keeps every key pressed in it. */
export const boxes = '.popover, .composer, .item-composer, .comment-editor, .description-editor, .picker[role="group"], [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]';
/**
 * Whether a shortcut is pressed on an ordinary button (#5455), where the keyboard stays after a box closes: no box or menu
 * stands between the button and `home` (the open card's window, or nothing on the board). Enter and Space are the button's.
 */
export const fromButton = (event, home = null) => event.key !== 'Enter' && event.key !== ' ' && Boolean(within(event.target, 'button'))
  && within(event.target, boxes) === home;
const status = document.getElementById('status');
let shown = 0;
/** What just happened, for a screen reader: the screen itself shows it. Said empty, it leaves a notice on show to its time. */
export const say = text => { if (!status || (!text && shown)) return; hide(); status.textContent = text; };
const hide = () => { clearTimeout(shown); shown = 0; status.classList.remove('is-shown'); };
/**
 * What the screen would not show by itself: a refusal, a failure, a link copied, a card sent to another board. Said as
 * say() says it, and seen for a few seconds as the app's own notices are. Never for what the board already shows.
 */
export const notice = text => { if (!status) return; hide(); status.textContent = text; if (!text) return; status.classList.add('is-shown'); shown = setTimeout(hide, 6000); };
/** Whether the person turned the board's single-key shortcuts off in their settings (#1841). */
export const shortcutsOn = () => document.body.dataset.shortcuts !== 'off';
/** The person's shortcuts choice shown wherever it is read (#1841): the body's flag and each box of it. */
export const showShortcuts = value => { document.body.dataset.shortcuts = value ? 'on' : 'off'; for (const box of document.querySelectorAll('[data-setting="shortcuts"]')) box.checked = value; };
/**
 * Opens or closes the shortcuts dialog (#2362), the one place that does it for the keyboard, its button on Settings and
 * the top bar's menus (#2353): the blanket goes with it, and the keyboard goes back where it was when it closes.
 */
let shortcutsKept = null;
export const toggleShortcuts = open => {
  const dialog = document.getElementById('shortcuts');
  if (!dialog || dialog.hidden === !open) return;
  const blanket = document.getElementById('shortcut-blanket');
  if (open) shortcutsKept = document.activeElement;
  dialog.hidden = !open;
  if (blanket) blanket.hidden = !open;
  if (open) document.getElementById('shortcuts-close')?.focus();
  else if (shortcutsKept?.isConnected) shortcutsKept.focus();
};
// A person's own settings (#1372, #1841), written one after another in the order they were chosen, so a slow save of
// one never lands after a newer choice of another. @returns {Promise<boolean>} whether it was saved
let settingsWrites = Promise.resolve();
export function saveSettings(body) {
  const saved = settingsWrites.then(() => api('PUT', 'me/settings', settingsOf(body))).then(() => { say(t('settingSaved')); return true; }, error => { notice(settingsRefused(error)); return false; });
  settingsWrites = saved;
  return saved;
}
/**
 * A settings write names the person this page was drawn for (#3462), so a tab left open after someone else signed in on
 * the browser is refused (409) instead of saving its choice as theirs. @param {object} body
 */
export const settingsOf = body => ({ ...body, person: document.body.dataset.person });
/** What a refused settings write says: another person signed in since, or the change was not saved. */
export const settingsRefused = error => t(error?.reason === 'settingsOtherPerson' ? 'settingsOtherPerson' : 'saveFailed');
// This page's own name, chosen at random as it opens and sent with each write, so it knows its own changes when they
// come back on its socket.
export const pageId = [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');

/** How long to wait before trying again, after `tries` tries: at once nearly, then 1 s, 2 s, 4 s… up to 15 s. */
export const later = tries => tries === 0 ? 200 : Math.min(1000 * 2 ** (tries - 1), 15000);

/**
 * How long a write of the board's queue may go unanswered before it counts as lost (ms, #3166): generous, as a page sends
 * files of 10 MiB through it, which a slow line carries for minutes. Past it a dead connection is not waited on for ever.
 */
export const writeLimit = 300_000;
/**
 * How long a read given a limit may go unanswered before it counts as failed (ms, #5156): as long as the app's own reads
 * have (lib/within-limit.ts), the minute the install's proxy waits for the server.
 */
export const readLimit = 60_000;
/** A call let go at its limit: a write so lost may have been saved, unlike one the store refused (#3166). */
const lost = cause => Object.assign(new Error(cause?.message ?? 'lost'), { lost: true, cause });
const cutMark = Symbol('cut');
/**
 * Whether `api` answered a write made outside the board's queue whose 2xx came and whose body the network cut (#3618):
 * the write was saved, as the API answers a 2xx only then, and the answer's words are lost. Its caller reads its own
 * state back before drawing, as the board's queue reads the board again after a lost write.
 */
export const cutShort = answer => Boolean(answer?.[cutMark]);
/**
 * What a cut write made, by the id its 201 named in a header before the body (the Add-on's `madeHeader`, app.mjs), or
 * null: never a board guessed by its name, which another write may share (CodeRabbit on #3620).
 */
export const madeOf = answer => answer?.[cutMark]?.made ?? null;
/**
 * The address of a page of the Plan board as gtmworks shows it, for a link that is copied or opened in a new tab (#5446):
 * this page is the Add-on's own, served under it at `addon/`, and opened by itself it is the board alone.
 * @param {string} path from the Plan board's root: `c/<card>`, `b/<board>`
 */
export const addressInApp = path => new URL(path, document.baseURI).href.replace('/plan/addon/', '/plan/');
/** The Add-on's API, under the gate's address (the page's base). */
/**
 * gtmworks's own page around this one (plan-frame.tsx), or null: a write is asked through it (#4226), so one on its way
 * as the person goes to another page of gtmworks's is still saved, where one asked by this page ends with it.
 */
export const frame = (() => { try { const at = window.parent; return at && at !== window && at.location.origin === location.origin ? at : null; } catch { return null; } })();
/**
 * A call of the API as `fetch` takes it: its address and what is sent. It says an open page asks, so the gate tells it a
 * session that ended or could not be checked as that, not as the missing page (lib/plan-board-gate.mjs `openPage`). The
 * board's own read says nothing: it is the one the page's head asks for beside its scripts, and must match it (#4313).
 */
export function requestOf(method, path, body, own, headers) {
  const file = body instanceof Blob;
  const asks = method === 'GET' && /^boards\/[^/?]+$/.test(path) ? {} : { 'X-Plan-Board-Open': '1' };
  return [new URL(`api/${path}`, document.baseURI).href, {
    method, headers: method === 'GET' ? asks : { ...asks, ...(body ? { 'Content-Type': file ? body.type || 'application/octet-stream' : 'application/json' } : {}), ...(own ? { 'X-Plan-Board-Page': pageId } : {}), ...headers },
    body: file ? body : body ? JSON.stringify(body) : undefined, credentials: 'same-origin',
  }];
}
/**
 * One call of the Add-on's API. A write of the board's queue (`own`) names this page, so its change comes back on the
 * socket marked as the page's own and counted as one on its way; any other write's change comes back as anyone's would.
 * A file goes as its own bytes, its type as the request's: an image put in a description (#1373), or a file attached,
 * a cover or a sticker uploaded, its name in the `headers` given (#1375). Anything else goes as JSON.
 * A write of the queue the API does not answer within `writeLimit` is let go and counts as lost (#3166): a proxy may hold
 * a connection open for ever, and every write queued behind this one would wait as long (board.js's `write`, ADR 0064).
 * A write made for the person alone, a settings save or an import, is not cut: its answer may be the only copy of what it
 * made, and no write waits behind it.
 * A read is let go only at the `limit` its caller gives (`readLimit`, #5156); one so let go, or whose body was cut, fails.
 */
export async function api(method, path, body, own = false, headers = {}, limit = method !== 'GET' && own ? writeLimit : 0) {
  // A write sent and not yet answered (#3074): a page drawn by another Add-on waits for it before it reloads (upgraded.js).
  const writes = method !== 'GET';
  // The board's queue, one write after another (ADR 0064): one the API never answers must not hold the rest for ever.
  const stop = limit ? new AbortController() : null;
  const timer = stop && setTimeout(() => stop.abort(), limit);
  if (writes) { writesOut++; toldOfWrites(); }
  try {
    const [url, init] = requestOf(method, path, body, own, headers);
    const asked = (writes && frame ? frame : globalThis).fetch(url, { ...init, signal: stop?.signal });
    if (writes && own) sent = asked;
    const answer = await asked;
    const read = await answer.json().catch(error => {
      // A read refused is refused by its status, however its body ends: a board no longer the person's is never kept as unknown (#5166).
      if (!writes && !answer.ok) return {};
      // Headers answered and the body cut short, by the limit or by the network (#3613, a 201 whose JSON never ended): a
      // write of the board's queue so answered is lost all the same, as it may have been saved, and its queue reads the
      // board again; a read given a limit fails (#5156). A body read whole that is empty or no JSON is read as nothing, as before; so is a cut one of a write
      // made outside the queue, whose caller has no read-back of its own (CodeRabbit on #3616: visibility, sharing).
      if (stop?.signal.aborted || (stop && !(error instanceof SyntaxError))) throw lost(error);
      // Outside the queue it is marked cut (#3618): a 2xx was sent once the store had saved it, so its caller reads back
      // what it made before drawing it, never an answer with nothing in it.
      return writes && answer.ok && !(error instanceof SyntaxError) ? { [cutMark]: { made: answer.headers?.get('X-Plan-Board-Made') || null } } : {};
    });
    if (!answer.ok) throw Object.assign(new Error(read.error || String(answer.status)), { status: answer.status, reason: read.error, answered: read });
    return read;
  } catch (error) {
    // A write the limit let go may still have been saved, so its caller reads the board again, as after a refusal; a read failed.
    if (stop?.signal.aborted && !error?.lost && !error?.status) throw lost(error);
    throw error;
  } finally { clearTimeout(timer); if (writes) { writesOut--; toldOfWrites(); } }
}
let writesOut = 0;
/** The queue's write sent last, answered or not: what is handed over as the page is left waits for it (leaving.js). */
let sent = null;
export const lastSent = () => sent;
/** Whether a write the page sent is not answered yet. */
export const writing = () => writesOut > 0;
let toldOfWrites = () => {};
/** Work run each time a write is sent or answered (leaving.js). @param {() => void} work */
export const onWrites = work => { toldOfWrites = work; };
/** An element with its attributes and children; text is always set as text. */
export function el(tag, attributes = {}, ...children) {
  const made = document.createElement(tag);
  for (const [name, value] of Object.entries(attributes)) {
    if (value === undefined || value === null || value === false) continue;
    if (name === 'text') made.textContent = value;
    else if (name.startsWith('on')) made.addEventListener(name.slice(2), value);
    else made.setAttribute(name, value === true ? '' : value);
  }
  for (const child of children.flat()) if (child) made.append(child);
  return made;
}
/**
 * What a copied card's link is for a place that takes one with its words, a message box, a comment or a mail: the card's name,
 * its address under it (#5454). The words alone stay the address. @param {string} name @param {string} link
 */
export const namedLink = (name, link) => el('a', { href: link, text: name.trim() || link }).outerHTML;
/** Puts a card's link on the clipboard, under its name; a browser that keeps no HTML there keeps the address. @param {string} name @param {string} link */
export async function copyLink(name, link) {
  const as = (type, words) => new Blob([words], { type });
  try { await navigator.clipboard.write([new ClipboardItem({ 'text/plain': as('text/plain', link), 'text/html': as('text/html', namedLink(name, link)) })]); }
  catch { await navigator.clipboard.writeText(link); }
}
/**
 * Puts the keyboard in a field that opens with words in it: a name is chosen whole, so the new one is typed over it, and
 * a longer text is gone on with at its end.
 * @param {any} field an input, a textarea or a button, or nothing
 */
export function writeIn(field) {
  field?.focus();
  if (field?.type === 'text') field.select();
  else if (field?.type === 'textarea') field.setSelectionRange(field.value.length, field.value.length);
}
/**
 * A sentence of the catalogue with its {0}, {1}… put in as elements (a link), each kept apart from the words around it.
 * @param {string} said @param {Node[]} parts
 */
function sentence(said, parts) {
  return said.split(/(\{\d+\})/).filter(Boolean).map(piece => {
    const at = /^\{(\d+)\}$/.exec(piece);
    return at ? parts[Number(at[1])] : document.createTextNode(piece);
  });
}
/** A link that opens elsewhere, out of the page. @param {string} href @param {string} text */
export const outLink = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
/** A photo's attribution: "Photo by <its photographer> on <the library>", each linked. */
export function photoCredit(photo, attributes = {}) {
  const library = (() => { try { const url = new URL(photo.link); return `${url.origin}/?${url.searchParams}`; } catch { return photo.link; } })();
  return el('p', { class: 'photo-credit', ...attributes }, ...sentence(t('photoBy', '{0}', '{1}'), [el('bdi', {}, outLink(photo.byLink, photo.by)), outLink(library, t('photoLibraryName'))]));
}
/** The position between two neighbours' positions (either may be missing). */
export const between = (before, after) => before !== undefined && after !== undefined ? (before + after) / 2
  : before !== undefined ? before + step : after !== undefined ? after / 2 : origin;
/** The newest move of each item on the page, so a refused one does not put the item back over a newer one (#1908). */
const newestMove = new WeakMap();
/**
 * What a refused move put back out of the list the page showed it in, with the position it still holds: that is the
 * position it was saved at in the list it went back to, not one in the list it was put out of. The mark stops applying
 * once the card is saved at another position (#2279).
 */
const putOut = new WeakMap();
const isPutOut = (item, list) => { const out = putOut.get(item); return out?.list === list && out.position === item.position; };
/**
 * The nearest saved neighbour on each side of the place `index` of `among`, found when a write's turn comes: the greatest
 * saved position before it and the least after it. Its neighbours are the ones it was put between, so a later move does
 * not change where this one goes. One still being added, or whose add was refused, has no saved position and anchors
 * nothing; one whose own move was refused and put back out of `live` (the list `among` stands for, `among` itself unless
 * a stand-in is in it) has the saved position of another place and anchors nothing either. One moved away on the page
 * whose move is still to be answered is saved where it was, so it keeps anchoring. With none saved on a side the place
 * keeps its start or end (#1903, #1908, #2279). The one at `index` is not a neighbour: where nothing stands there yet (a
 * copy still to be made), a stand-in does, or `index` is `among.length`.
 */
export const neighboursAmong = (among, index, live = among) => {
  const before = among.slice(0, index), after = among.slice(index + 1);
  return () => {
    const nearest = (side, greatest) => side.reduce((at, one) => one.position === undefined || isPutOut(one, live) ? at
      : at === undefined || (greatest ? one.position > at : one.position < at) ? one.position : at, undefined);
    return { before: nearest(before, true), after: nearest(after, false) };
  };
};
/** The position of the one at `index` of `among`, worked out when its write's turn comes, between its saved neighbours (#1908). */
export const placedAmong = (among, index) => {
  const near = neighboursAmong(among, index);
  return () => { const { before, after } = near(); return between(before, after); };
};
/**
 * Marks `item` as moving now: the returned test says whether a refused write is still the item's newest move, so one
 * refused after a newer move of the same item puts nothing back over it (#1908).
 */
export const moveOf = item => {
  const token = {};
  newestMove.set(item, token);
  return () => newestMove.get(item) === token;
};
/**
 * Puts `item` back among `from` at its saved position when the store refuses its move, out of `to` where the page showed
 * it: the page's order is the saved one again, so a move made after it anchors on neighbours whose saved positions stand
 * next to each other (#1908).
 */
export const putBack = (item, from, to) => {
  const now = to.indexOf(item);
  // Not in the place the page showed it: archived, deleted or moved again since, so there is nothing to put back (#2279).
  if (now === -1) return;
  to.splice(now, 1);
  if (to !== from) putOut.set(item, { list: to, position: item.position });
  const at = item.position === undefined ? -1 : from.findIndex(one => one.position !== undefined && one.position > item.position);
  from.splice(at === -1 ? from.length : at, 0, item);
};
const failures = { nameTooLong: 'nameTooLong', nameMissing: 'nameMissing', descriptionTooLong: 'descriptionTooLong', fileTooLarge: 'imageTooLarge', imageOnly: 'imageOnly',
  // A card's description saved, or an image put on it, after the card moved to another board (#1674).
  cardMoved: 'descriptionCardMoved',
  commentTooLong: 'commentTooLong', commentRefused: 'commentRefused', mentionInvalid: 'mentionInvalid', notYourComment: 'notYourComment', runEnded: 'runEnded',
  linkInvalid: 'linkInvalid', notImage: 'notImage', tooManyStickers: 'tooManyStickers', erasing: 'erasing',
  // The AI acts (#1385).
  noAgent: 'actNoAgent', companyAiOff: 'actCompanyAiOff', nothingSuggested: 'actNothingYet', actInvalid: 'actInvalid', notCardImage: 'notCardImage', cardImageTooLarge: 'cardImageTooLarge', promptTooLong: 'promptTooLong',
  // Board features and Custom Fields (#1386).
  featureOff: 'featureOffSaid', tooManyFields: 'tooManyFields', fieldExists: 'fieldExists', tooManyOptions: 'tooManyOptions', valueInvalid: 'fieldValueInvalid', valueTooLong: 'fieldValueTooLong',
  // A card's checklists and a checklist's items, each as many as the reference product holds (#1664).
  tooManyChecklists: 'tooManyChecklists', checklistFull: 'checklistFull',
  // Create board with AI (#2451).
  promptMissing: 'promptMissing', planMissing: 'planMissing', tooManyLists: 'tooManyLists', tooManyCards: 'tooManyCards',
  // Voting's settings and Report abuse (#2449, #2450).
  voteRefused: 'voteRefused', reportReasonInvalid: 'reportReasonInvalid',
  nothingToUndo: 'nothingToUndo', nothingToRedo: 'nothingToRedo', nothingToRepeat: 'nothingToRepeat',
  // The session ended while the page was open: nothing of it goes, and it is saved once they sign in again.
  signedOut: 'signedOutHere' };
/**
 * What a person who may not change the board does next, from one place (#3702, design-reference-layout GW.editRefusal,
 * CRITIQUE Fix 7 and 10): a closed board is reopened by an Admin; a Company Viewer reads; a Member of the Company whom
 * Company editing lets in joins; anyone else on it is made a member by an Admin from Share. `doing` is 'change' or
 * 'comment'. The server keeps its own rules (app.mjs, store/access.mjs): this only says them.
 * @param {'change'|'comment'} [doing]
 */
export function editRefusal(doing = 'change') {
  const board = document.getElementById('board')?.dataset ?? {};
  const comment = doing === 'comment';
  if (board.closed === 'true') return t('boardClosedSaid');
  if (board.visitor === 'true') return t('nextVisitor');
  if (document.body.dataset.role === 'viewer') return t(comment ? 'nextViewerComment' : 'nextViewer');
  if (board.role === 'member' && board.member !== 'true') return t(comment ? 'nextJoinComment' : 'nextJoin');
  return t(comment ? 'nextAskComment' : 'nextAsk');
}
const refusedWithNext = new Set(['readOnly', 'commentRefused', 'notAMember']);
export const failedWith = error => (refusedWithNext.has(error?.reason) ? editRefusal(error.reason === 'commentRefused' ? 'comment' : 'change') : t(failures[error?.reason] ?? 'saveFailed'));

/**
 * Calls `leave` when the person leaves a field with a list under it. A redraw that puts the same field back in the card
 * takes its focus and gives it back in the same task, which is not the person leaving it: the list they are choosing from
 * stays, scrolled to the line chosen as it was, and the card is not scrolled (#5482).
 * @param {HTMLElement} field @param {HTMLElement} list @param {()=>void} leave
 */
export function onLeaving(field, list, leave) {
  field.addEventListener('blur', () => queueMicrotask(() => {
    if (document.activeElement !== field || !document.hasFocus()) { leave(); return; }
    const chosen = list.querySelector('[aria-selected="true"]')?.getBoundingClientRect(), box = list.getBoundingClientRect();
    if (chosen) list.scrollTop += Math.max(0, chosen.bottom - box.bottom) + Math.min(0, chosen.top - box.top);
  }));
}

/** Brings a box's list of suggestions into view, and the one chosen in it: over a phone's keyboard it opened out of sight. @param {HTMLElement} list @param {number} chosen */
export const showOptions = (list, chosen) => { list.scrollIntoView({ block: 'nearest' }); list.children[chosen]?.scrollIntoView({ block: 'nearest' }); };

// ---------- a page's side menu ----------
/** On a phone a side menu is a strip that scrolls sideways: the page the person is on is brought into it. */
export const showHere = menu => menu.querySelector('[aria-current="page"], [aria-current="true"]')?.scrollIntoView({ block: 'nearest', inline: 'center' });
for (const menu of document.querySelectorAll('.hm-nav, .st-nav')) showHere(menu);

// ---------- one board ----------
export const boardPage = document.getElementById('board');
export const canvas = document.getElementById('canvas');

/**
 * A QR code of a link, drawn by the Add-on's own module (qr.mjs): a card's (#1379) or a board's (#1382). Dark on light on
 * the dark page, so every camera reads it. Loaded with the page, not when first shown: a page left open across an update
 * would ask for it under a name the Add-on no longer serves (#1887).
 */
export function qrCode(link, label = 'qrCode') {
  const qr = el('div', { class: 'qr', role: 'img', 'aria-label': t(label) });
  const modules = qrModules(link), size = modules.length + 8, ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  svg.setAttribute('viewBox', `0 0 ${size} ${size}`);
  svg.setAttribute('aria-hidden', 'true');
  const ground = document.createElementNS(ns, 'rect');
  ground.setAttribute('width', String(size)); ground.setAttribute('height', String(size)); ground.setAttribute('class', 'qr-ground');
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', qrPath(modules)); path.setAttribute('class', 'qr-dark');
  svg.append(ground, path);
  qr.replaceChildren(svg);
  return qr;
}
