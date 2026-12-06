import { api, boardPage, canChange, el, say, t } from './shared.js';
import { boardId, write } from './board.js';
import { fileAddress } from './lists.js';
import { imageTypes } from './description.js';
import { held } from './state.js';
import { closed, drawBoardMenu, heads, morePanels, showPanel } from './board-menu.js';

// A board's background (#1382, spec #1365 story 19): drawn behind the board from its read, and changed from the board
// menu's Background panel by its Members and Admins: a colour or a gradient, an image they upload, or a photo of the
// install's photo library, which is offered only once the install owner set its key (the gate says so, data-photos).
// A photo is always shown with whom it is by and the library, linked, as the library's terms ask.
export const backgroundColours = ['green', 'amber', 'red', 'violet', 'blue', 'sky', 'teal', 'rose', 'indigo', 'slate'];
export const backgroundGradients = ['dawn', 'ocean', 'meadow', 'dusk'];
const photosOffered = boardPage.dataset.photos === 'true';
const capital = name => `${name[0].toUpperCase()}${name.slice(1)}`;
/** A colour's or a gradient's name, in the person's words. */
export const groundWords = name => t(backgroundGradients.includes(name) ? `gradient${capital(name)}` : `colour${capital(name)}`);

// The search of the photo library: what was asked, the photos found, whether more follow, and whether it is under way.
const photos = { query: '', typed: '', found: [], page: 0, more: false, busy: false, failed: false, turn: 0 };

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
const outLink = (href, text) => el('a', { href, target: '_blank', rel: 'noopener noreferrer', text });
/** A photo's attribution: "Photo by <its photographer> on <the library>", each linked. */
export function photoCredit(photo, attributes = {}) {
  const library = (() => { try { const url = new URL(photo.link); return `${url.origin}/?${url.searchParams}`; } catch { return photo.link; } })();
  return el('p', { class: 'photo-credit', ...attributes }, ...sentence(t('photoBy', '{0}', '{1}'), [el('bdi', {}, outLink(photo.byLink, photo.by)), outLink(library, t('photoLibraryName'))]));
}

const credit = el('div', { class: 'board-credit', id: 'board-credit', hidden: true });
/** The board's background drawn behind it, from its read; a photo's attribution at its foot. */
export function drawBackground() {
  const ground = held.board?.background ?? null;
  const body = document.body;
  body.dataset.ground = ground === null ? 'none' : 'colour' in ground ? 'colour' : 'image';
  if (ground && 'colour' in ground) body.dataset.groundColour = ground.colour; else delete body.dataset.groundColour;
  const image = ground && 'image' in ground ? fileAddress(ground.image) : ground && 'photo' in ground ? ground.photo.image : null;
  if (image) body.style.setProperty('--board-image', `url("${new URL(image, document.baseURI).href.replace(/["\\]/g, '\\$&')}")`);
  else body.style.removeProperty('--board-image');
  credit.hidden = !(ground && 'photo' in ground);
  credit.replaceChildren(...(ground && 'photo' in ground ? [photoCredit(ground.photo)] : []));
  if (!credit.isConnected) boardPage.append(credit);
}

/** The background set as asked, drawn at once, then saved; what the store answers is what stays. */
function setGround(method, body, headers) {
  const before = held.board.background;
  if (body?.colour) { held.board.background = { colour: body.colour }; drawBackground(); }
  return write(method, `boards/${boardId}/background`, body, { headers }).then(made => {
    if (made) held.board.background = made.background;
    else held.board.background = before;
    drawBackground();
    redrawPanel();
    return made;
  });
}
const searchPhotos = async (more = false) => {
  const turn = ++photos.turn;
  photos.busy = true; photos.failed = false;
  if (!more) { photos.found = []; photos.page = 0; }
  redrawPanel();
  try {
    const read = await api('GET', `photos?q=${encodeURIComponent(photos.query)}&page=${photos.page + 1}`);
    if (turn !== photos.turn) return;
    photos.found = [...photos.found, ...read.photos.filter(one => !photos.found.some(known => known.id === one.id))];
    photos.page += 1; photos.more = read.more;
  } catch { if (turn === photos.turn) photos.failed = true; }
  finally { if (turn === photos.turn) { photos.busy = false; redrawPanel(); } }
};

/** The board menu's Background panel, drawn again when what it shows changes. @param {HTMLElement} body */
function drawBackgroundPanel(body) {
  body.classList.add('board-background');
  const ground = held.board.background;
  const chosen = name => Boolean(ground && 'colour' in ground && ground.colour === name);
  const swatch = name => el('button', { type: 'button', role: 'radio', class: 'swatch ground', id: `ground-${name}`, 'data-ground': name, 'aria-checked': String(chosen(name)),
    'aria-label': groundWords(name), title: groundWords(name), disabled: !canChange, onclick: () => { setGround('PUT', { colour: name }); document.getElementById(`ground-${name}`)?.focus(); } });
  const current = ground && 'photo' in ground ? photoCredit(ground.photo, { id: 'current-credit' }) : null;
  body.append(...[
    current,
    canChange && ground ? el('button', { type: 'button', class: 'wide', id: 'remove-background', text: t('removeBackground'),
      onclick: () => { setGround('DELETE').then(made => { if (made) say(t('backgroundRemoved')); }); } }) : null,
    el('p', { class: 'field-name', text: t('backgroundColours') }),
    el('div', { class: 'colours grounds', role: 'radiogroup', 'aria-label': t('backgroundColours') }, backgroundColours.map(swatch)),
    el('p', { class: 'field-name', text: t('backgroundGradients') }),
    el('div', { class: 'colours grounds', role: 'radiogroup', 'aria-label': t('backgroundGradients') }, backgroundGradients.map(swatch))].filter(Boolean));
  if (!canChange) return;
  const input = el('input', { type: 'file', class: 'visually-hidden', id: 'background-file', tabindex: '-1', 'aria-hidden': 'true', accept: imageTypes.join(','),
    onchange: () => {
      const [file] = input.files; input.value = '';
      if (!file) return;
      if (!imageTypes.includes(file.type)) { say(t('notImage')); return; }
      say(t('backgroundUploading'));
      setGround('POST', file, { 'X-Plan-Board-Upload': encodeURIComponent(file.name) }).then(made => { if (made) say(t('backgroundUploaded')); });
    } });
  body.append(el('p', { class: 'field-name', text: t('backgroundUpload') }),
    el('span', { class: 'picker' }, input, el('button', { type: 'button', class: 'wide', id: 'upload-background', text: t('uploadBackground'), onclick: () => input.click() })));
  // The photo library, once the install owner set its key: a search, the photos it finds, each with its attribution.
  if (!photosOffered) return;
  // What is typed and not yet searched stays when the panel is drawn again (a change of the board by someone else); the
  // menu gives the search back its focus and caret (board-menu.js drawBoardMenu).
  const search = el('input', { type: 'search', id: 'photo-search', value: photos.typed, placeholder: t('searchPhotos'), 'aria-label': t('searchPhotos'), dir: 'auto',
    oninput: () => { photos.typed = search.value; } });
  const form = el('form', { class: 'photo-search', role: 'search', onsubmit: event => { event.preventDefault(); photos.query = photos.typed = search.value; searchPhotos(); } },
    search, el('button', { type: 'submit', id: 'photo-search-button', text: t('search') }));
  const grid = el('ul', { class: 'photos', id: 'photos', 'aria-label': t('photos') }, photos.found.map(photo => el('li', { class: 'photo' },
    el('button', { type: 'button', role: 'radio', 'aria-checked': String(Boolean(ground && 'photo' in ground && ground.photo.id === photo.id)), id: `photo-${photo.id}`,
      'aria-label': t('usePhotoBy', photo.by), onclick: () => { setGround('PUT', undefined, { 'X-Plan-Board-Photo': photo.id }).then(made => { if (made) say(t('photoChosen', photo.by)); }); } },
      el('img', { src: photo.thumb, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' })),
    el('p', { class: 'photo-by' }, el('bdi', {}, outLink(photo.byLink, photo.by))))));
  body.append(...[el('p', { class: 'field-name', text: t('photos') }), form,
    photos.busy && !photos.found.length ? el('p', { class: 'empty', text: t('photosSearching') }) : null,
    photos.failed ? el('p', { class: 'empty', role: 'status', text: t('photosFailed') }) : null,
    photos.page && !photos.found.length && !photos.busy && !photos.failed ? el('p', { class: 'empty', text: t('noPhotos') }) : null,
    photos.found.length ? grid : null,
    photos.found.length ? el('p', { class: 'photo-credit', text: t('photosFrom') }) : null,
    photos.more ? el('button', { type: 'button', class: 'wide', id: 'more-photos', disabled: photos.busy, text: t('morePhotos'), onclick: () => searchPhotos(true) }) : null].filter(Boolean));
}
/** The panel opened: the library's newest photos are shown before anything is searched. */
function openBackground() { if (photosOffered && canChange && !photos.page && !photos.busy) searchPhotos(); }

/** Drawn again while it is open: it follows the board's background, keeping a photo search being typed. */
function redrawPanel() { if (held.menuPanel === 'background') drawBoardMenu(); }

/** The board's background drawn with its head, and the Background panel added to the board menu. */
export function start() {
  heads.push(() => { drawBackground(); redrawPanel(); });
  morePanels.push({
    name: 'background', title: 'boardBackground', draw: drawBackgroundPanel, open: openBackground,
    item: () => canChange && !closed ? el('button', { type: 'button', id: 'menu-background', text: t('boardBackground'), onclick: () => showPanel('background') }) : null,
  });
}
