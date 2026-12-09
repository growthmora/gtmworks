import { qrModules, qrPath } from '../qr.mjs';
// What every area of the Plan board's page uses (#1366, #1368, #1701): the words in the person's language, the Add-on's
// API, elements, positions between two neighbours, and what a refusal says.
const words = JSON.parse(document.getElementById('words')?.textContent || '{}');
export const t = (name, ...values) => (words[name] ?? name).replace(/\{(\d+)\}/g, (_, index) => values[Number(index)] ?? '');
export const canChange = document.body.dataset.canChange === 'true';
// A visitor to a public board reads it alone: no Share, whose routes are not a visitor's (lib/plan-board-gate.mjs).
export const visitor = document.getElementById('board')?.dataset.visitor === 'true';
// A Drawer's own board (#1810) is its owner's alone: no Share, Join board, role or visibility is drawn there.
export const drawerBoard = document.getElementById('board')?.dataset.drawer === 'true';
export const rtl = document.documentElement.dir === 'rtl';
/** The locale dates and times are written in: Egyptian Arabic, or English. */
export const locale = document.documentElement.lang === 'ar' ? 'ar-EG' : 'en';
// A label's colour, and its name in the person's language for a screen reader when the label has none.
export const colours = JSON.parse(document.getElementById('colours')?.textContent || '[]');
export const colourOf = name => colours.find(colour => colour.name === name) ?? colours[0];
const hueWords = { green: t('hueGreen'), yellow: t('hueYellow'), orange: t('hueOrange'), red: t('hueRed'), purple: t('huePurple'),
  blue: t('hueBlue'), sky: t('hueSky'), lime: t('hueLime'), pink: t('huePink'), black: t('hueBlack') };
export const colourWords = name => { const colour = colourOf(name); const hue = hueWords[colour.hue];
  return colour.shade === 'subtle' ? t('shadeSubtle', hue) : colour.shade === 'bold' ? t('shadeBold', hue) : hue; };
// Where a list or a Plan card stands, as the Add-on's store puts it (store/positions.mjs): the first at 2^47, one at the end 16384 on.
const origin = 2 ** 47, step = 16384;
const status = document.getElementById('status');
export const say = text => { if (status) status.textContent = text; };
// This page's own name, chosen at random as it opens and sent with each write, so it knows its own changes when they
// come back on its socket.
export const pageId = [...crypto.getRandomValues(new Uint8Array(16))].map(byte => byte.toString(16).padStart(2, '0')).join('');

/** How long to wait before trying again, after `tries` tries: at once nearly, then 1 s, 2 s, 4 s… up to 15 s. */
export const later = tries => tries === 0 ? 200 : Math.min(1000 * 2 ** (tries - 1), 15000);

/** The Add-on's API, under the gate's address (the page's base). */
/**
 * One call of the Add-on's API. A write of the board's queue (`own`) names this page, so its change comes back on the
 * socket marked as the page's own and counted as one on its way; any other write's change comes back as anyone's would.
 * A file goes as its own bytes, its type as the request's: an image put in a description (#1373), or a file attached,
 * a cover or a sticker uploaded, its name in the `headers` given (#1375). Anything else goes as JSON.
 */
export async function api(method, path, body, own = false, headers = {}) {
  const file = body instanceof Blob;
  const answer = await fetch(new URL(`api/${path}`, document.baseURI), {
    method, headers: method === 'GET' ? {} : { ...(body ? { 'Content-Type': file ? body.type || 'application/octet-stream' : 'application/json' } : {}), ...(own ? { 'X-Plan-Board-Page': pageId } : {}), ...headers },
    body: file ? body : body ? JSON.stringify(body) : undefined, credentials: 'same-origin',
  });
  const read = await answer.json().catch(() => ({}));
  if (!answer.ok) throw Object.assign(new Error(read.error || String(answer.status)), { status: answer.status, reason: read.error });
  return read;
}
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
const failures = { nameTooLong: 'nameTooLong', nameMissing: 'nameMissing', descriptionTooLong: 'descriptionTooLong', fileTooLarge: 'imageTooLarge', imageOnly: 'imageOnly',
  commentTooLong: 'commentTooLong', commentRefused: 'commentRefused', mentionInvalid: 'mentionInvalid', notYourComment: 'notYourComment', runEnded: 'runEnded',
  linkInvalid: 'linkInvalid', notImage: 'notImage', tooManyStickers: 'tooManyStickers', erasing: 'erasing',
  drawerList: 'drawerOneList', focusInvalid: 'plannerFocusInvalid',
  // The AI acts (#1385).
  noAgent: 'actNoAgent', nothingSuggested: 'actNothingYet', actInvalid: 'actInvalid', notCardImage: 'notCardImage', cardImageTooLarge: 'cardImageTooLarge', promptTooLong: 'promptTooLong',
  // Board features and Custom Fields (#1386).
  featureOff: 'featureOffSaid', tooManyFields: 'tooManyFields', fieldExists: 'fieldExists', tooManyOptions: 'tooManyOptions', valueInvalid: 'fieldValueInvalid', valueTooLong: 'fieldValueTooLong',
  // A card's checklists and a checklist's items, each as many as the reference product holds (#1664).
  tooManyChecklists: 'tooManyChecklists', checklistFull: 'checklistFull',
  nothingToUndo: 'nothingToUndo', nothingToRedo: 'nothingToRedo', nothingToRepeat: 'nothingToRepeat' };
export const failedWith = error => t(failures[error?.reason] ?? 'saveFailed');

// ---------- one board ----------
export const boardPage = document.getElementById('board');
export const canvas = document.getElementById('canvas');

/**
 * A QR code of a link, drawn by the Add-on's own module (qr.mjs): a card's (#1379) or a board's (#1382). Dark on light in
 * either theme, so every camera reads it. Loaded with the page, not when first shown: a page left open across an update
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
