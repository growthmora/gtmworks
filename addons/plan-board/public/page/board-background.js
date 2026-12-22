import { boardPage, canChange, el, notice, photoCredit, say, t } from './shared.js';
import { boardId, write } from './board.js';
import { fileAddress } from './lists.js';
import { imageTypes } from './description.js';
import { held } from './state.js';
import { backgroundGradients, groundWords } from './activity-words.js';
import { closed, drawBoardMenu, heads, morePanels, showPanel } from './board-menu.js';
import { photoLibrary } from './photo-library.js';

/** When this area starts: its panel is in the board menu before the menu is first drawn (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels' };

// A board's background (#1382, spec #1365 story 19): drawn behind the board from its read, and changed from the board
// menu's Background panel by its Members and Admins: a colour or a gradient, an image they upload, or a photo of the
// install's photo library, which is offered only once the install owner set its key (the gate says so, data-photos).
// A photo is always shown with whom it is by and the library, linked, as the library's terms ask.
export const backgroundColours = ['green', 'amber', 'red', 'violet', 'blue', 'sky', 'teal', 'rose', 'indigo', 'slate'];
const photosOffered = boardPage.dataset.photos === 'true';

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
/** Which part of the Background panel is shown: its tiles, the colours, or the photos. */
let part = 'menu';
/** The board menu's Background panel, drawn again when what it shows changes. @param {HTMLElement} body */
function drawBackgroundPanel(body) {
  body.classList.add('board-background');
  if (part === 'colours') drawColours(body);
  else if (part === 'photos') drawPhotos(body);
  else drawBackgroundHome(body);
}
/** The panel's own part: the reference's Photos and Colours tiles, then a custom image. */
function drawBackgroundHome(body) {
  const ground = held.board.background;
  const current = ground && 'photo' in ground ? photoCredit(ground.photo, { id: 'current-credit' }) : null;
  body.append(...[
    current,
    el('div', { class: 'bg-tiles' },
      photosOffered ? el('button', { type: 'button', class: 'bg-tile', id: 'background-photos', onclick: () => { part = 'photos'; photos.open(); drawBoardMenu(); document.getElementById('photo-search')?.focus(); } },
        el('span', { class: 'pic photo', 'aria-hidden': 'true' }), el('span', { text: t('photos') })) : null,
      el('button', { type: 'button', class: 'bg-tile', id: 'background-colours', onclick: () => { part = 'colours'; drawBoardMenu(); document.getElementById('ground-green')?.focus(); } },
        el('span', { class: 'pic colours', 'aria-hidden': 'true' }, el('span'), el('span')), el('span', { text: t('backgroundColours') }))),
    el('div', { class: 'menu-sep', role: 'separator' }),
    el('p', { class: 'field-name', text: t('backgroundUpload') }),
    canChange ? el('span', { class: 'picker' }, backgroundFile(), el('button', { type: 'button', class: 'wide', id: 'upload-background', text: t('uploadBackground'),
      onclick: () => document.getElementById('background-file')?.click() })) : null,
    canChange && ground ? el('button', { type: 'button', class: 'wide', id: 'remove-background', text: t('removeBackground'),
      onclick: () => { setGround('DELETE').then(made => { if (made) say(t('backgroundRemoved')); }); } }) : null,
  ].filter(Boolean));
}
/** The image chosen for the board's background, sent as the file itself. */
function backgroundFile() {
  const input = el('input', { type: 'file', class: 'visually-hidden', id: 'background-file', tabindex: '-1', 'aria-hidden': 'true', accept: imageTypes.join(',') });
  input.addEventListener('change', () => {
    const [file] = input.files;
    input.value = '';
    if (!file) return;
    if (!imageTypes.includes(file.type)) { notice(t('notImage')); return; }
    say(t('backgroundUploading'));
    setGround('POST', file, { 'X-Plan-Board-Upload': encodeURIComponent(file.name) }).then(made => { if (made) say(t('backgroundUploaded')); });
  });
  return input;
}
/** The reference's Colours panel: its colours and its gradients, one swatch each. */
function drawColours(body) {
  const ground = held.board.background;
  const chosen = name => Boolean(ground && 'colour' in ground && ground.colour === name);
  const swatch = name => el('button', { type: 'button', role: 'radio', class: 'swatch ground', id: `ground-${name}`, 'data-ground': name, 'aria-checked': String(chosen(name)),
    'aria-label': groundWords(name), title: groundWords(name), disabled: !canChange, onclick: () => { setGround('PUT', { colour: name }); document.getElementById(`ground-${name}`)?.focus(); } });
  body.append(el('p', { class: 'field-name', text: t('backgroundColours') }),
    el('div', { class: 'colours grounds', role: 'radiogroup', 'aria-label': t('backgroundColours') }, backgroundColours.map(swatch)),
    el('p', { class: 'field-name', text: t('backgroundGradients') }),
    el('div', { class: 'colours grounds', role: 'radiogroup', 'aria-label': t('backgroundGradients') }, backgroundGradients.map(swatch)));
}
/** The reference's Photos panel: the library's search and the photos it finds, each with its attribution. */
function drawPhotos(body) {
  if (!photosOffered) { body.append(el('p', { class: 'empty', text: t('photosFailed') })); return; }
  body.append(...photos.draw());
}
/** The panel opened: its tiles, not a part left behind. */
function openBackground() { part = 'menu'; }

/** Drawn again while it is open: it follows the board's background, keeping a photo search being typed. */
function redrawPanel() { if (held.menuPanel === 'background') drawBoardMenu(); }

/** The library's photos, chosen as the board's background (#1382): the gate reads the photo from the library first. */
const photos = photoLibrary({
  id: 'photo',
  redraw: () => redrawPanel(),
  chosen: () => { const ground = held.board.background; return ground && 'photo' in ground ? ground.photo.id : null; },
  choose: photo => { setGround('PUT', undefined, { 'X-Plan-Board-Photo': photo.id }).then(made => { if (made) say(t('photoChosen', photo.by)); }); },
});

/** The board's background drawn with its head, and the Background panel added to the board menu. */
export function start() {
  heads.push(() => { drawBackground(); redrawPanel(); });
  morePanels.push({
    name: 'background', title: 'boardBackground', draw: drawBackgroundPanel, open: openBackground,
    titleOf: () => part === 'colours' ? 'backgroundColours' : part === 'photos' ? 'photos' : 'boardBackground',
    back: () => { if (part !== 'menu') { part = 'menu'; drawBoardMenu(); } else showPanel('menu'); },
    item: () => canChange && !closed ? el('button', { type: 'button', id: 'menu-background', text: t('boardBackground'), onclick: () => showPanel('background') }) : null,
  });
}
