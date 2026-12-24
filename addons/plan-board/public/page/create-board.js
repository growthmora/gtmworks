import { api, cutShort, el, failedWith, madeOf, notice, say, t } from './shared.js';
import { photoLibrary } from './photo-library.js';

// The one Create board form (#4547): Trello's popover (#2360), drawn by the server (../../create-board.mjs). The boards home
// has it in its page; a board, and every other page with a Create menu, asks for it the first time it is opened there and
// keeps it, so the page behind stays as it was and what was typed is there when the form is opened again. It always makes
// the board through the API: a refusal is said inside the form, over what was typed, and the board made is opened.

/** Whether this person makes boards, as the server says (pages.mjs makesBoards): only then is Create board offered. */
export const makesBoards = document.body.dataset.makesBoards === 'true';
/** The form, once it is on the page, and the button it was opened from, which takes the focus back. */
let pop = null, opener = null, asking = false;
/** The boards home's tile, which the form opens beside; from anywhere else it is in the middle of the page. */
const besideTile = () => opener?.classList.contains('btile-create') === true;
/** A button that is the form's own (the boards home's two): it says whether the form is open, and a second press closes it. */
const owns = button => button?.getAttribute('aria-controls') === 'create-board';

function place() {
  if (!pop || pop.hidden) return;
  const { width, height } = pop.getBoundingClientRect();
  const across = left => Math.max(8, Math.min(left, window.innerWidth - width - 8));
  const tile = besideTile() ? opener.getBoundingClientRect() : null;
  pop.style.left = `${Math.round(across(tile ? tile.right + 8 : (window.innerWidth - width) / 2))}px`;
  pop.style.top = `${Math.round(tile ? Math.max(8, Math.min(tile.top, window.innerHeight - height - 8)) : Math.min(64, window.innerHeight / 10))}px`;
}
/** The form put away with what was typed in it. @param {boolean} [focus] whether the keyboard goes back to its button */
function close(focus = true) {
  if (!pop || pop.hidden) return;
  pop.hidden = true;
  if (owns(opener)) opener.setAttribute('aria-expanded', 'false');
  if (focus && opener?.isConnected) opener.focus();
}
/** The form opened from a button, its name ready to be typed. @param {HTMLElement} from */
export async function openCreateBoard(from) {
  if (!pop) {
    if (asking) return;
    asking = true;
    try {
      const answer = await fetch(new URL('create-board', document.baseURI), { credentials: 'same-origin' });
      if (!answer.ok) throw new Error(String(answer.status));
      const drawn = document.createElement('template');
      drawn.innerHTML = await answer.text();
      document.body.append(drawn.content);
      wire(document.getElementById('create-board'));
    } catch { notice(t('loadFailed')); return; }
    finally { asking = false; }
  }
  opener = from;
  pop.hidden = false;
  pop.dataset.from = besideTile() ? 'tile' : 'head';
  if (owns(opener)) opener.setAttribute('aria-expanded', 'true');
  place();
  document.getElementById('create-board-name')?.focus();
  photosShown?.();
}
/** The boards home's own buttons: a press opens the form, the next puts it away. @param {HTMLElement} from */
export const toggleCreateBoard = from => { if (pop && !pop.hidden) close(); else openCreateBoard(from); };

/** The photo of the library chosen as the background, and its photos shown once the form is open. */
let photo = null, photosShown = null;
const saidOf = () => document.getElementById('create-board-said');
/** Why the board was not made, inside the form; '' takes it away. A refused name has the focus again. @param {string} words */
function refuse(words, name = false) {
  const said = saidOf(), field = document.getElementById('create-board-name');
  said.textContent = words;
  said.hidden = !words;
  if (name) { field.setAttribute('aria-invalid', 'true'); field.setAttribute('aria-describedby', 'create-board-said'); field.focus(); }
  else { field.removeAttribute('aria-invalid'); field.removeAttribute('aria-describedby'); }
}
/** The form as the server drew it, given what its page's script does. @param {HTMLElement|null} drawn */
function wire(drawn) {
  if (!drawn) return;
  pop = drawn;
  const form = /** @type {HTMLFormElement} */ (pop.querySelector('form.make'));
  // The browser's own bubble would say an empty name outside the form, in the browser's words.
  form.noValidate = true;
  document.getElementById('create-board-close')?.addEventListener('click', () => close());
  // A key pressed in the form is the form's: a board's shortcuts and menus behind it hear none. (A press between its
  // fields puts the focus on the form itself, its `tabindex`, never on the page behind.)
  pop.addEventListener('keydown', event => event.stopPropagation());
  // Escape closes the form alone, before anything open behind it hears the key.
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.isComposing || pop.hidden) return;
    event.preventDefault(); event.stopImmediatePropagation(); close();
  }, true);
  document.addEventListener('pointerdown', event => {
    const at = /** @type {Node} */ (event.target);
    if (!pop.hidden && !pop.contains(at) && !(owns(opener) && opener.contains(at))) close(false);
  });
  window.addEventListener('resize', place);
  // The library's photos arrive after it opens (#2458) and make it taller: placed again, its foot stays on the screen.
  new ResizeObserver(place).observe(pop);

  const preview = document.getElementById('create-preview'), grounds = form.querySelectorAll('input[name="background"]');
  for (const ground of grounds) {
    ground.addEventListener('change', () => {
      preview?.style.setProperty('--sw', getComputedStyle(/** @type {HTMLElement} */ (ground.closest('.ground'))).background);
      photo = null;
      redraw?.();
    });
  }
  // A photo of the install's library as the background (#2458): offered only while the library is set, as the gate says.
  let redraw = null;
  if (pop.dataset.photos === 'true') {
    const section = el('div', { class: 'field create-photos', id: 'create-photos' });
    const library = photoLibrary({
      id: 'create-photo', may: true, redraw: () => redraw(), chosen: () => photo?.id ?? null,
      choose: one => {
        photo = one;
        for (const ground of grounds) /** @type {HTMLInputElement} */ (ground).checked = false;
        preview?.style.setProperty('--sw', `center / cover url("${one.thumb}")`);
        say(t('createPhotoChosen', one.by));
        redraw();
      },
    });
    redraw = () => section.replaceChildren(...library.draw());
    form.querySelector('.bg-swatches')?.closest('.field')?.after(section);
    redraw();
    photosShown = () => library.open();
  }
  form.addEventListener('submit', event => {
    // The photo search is a form inside this one.
    if (event.target !== form) return;
    event.preventDefault();
    make(form);
  });
}

// One board per Create: a press while the board and its background are being saved makes no second one.
let making = false;
async function make(form) {
  if (making) return;
  const data = new FormData(form), submit = /** @type {HTMLButtonElement|null} */ (form.querySelector(':scope > button[type="submit"]'));
  const name = String(data.get('name') ?? '').replace(/\s+/g, ' ').trim();
  if (!name) { refuse(t('boardNameNeeded'), true); return; }
  refuse('');
  const template = String(data.get('template') ?? ''), colour = data.get('background');
  // The background of this press: another chosen while the board is being made is not its own.
  const chosen = photo;
  making = true;
  if (submit) submit.disabled = true;
  try {
    let made = template
      ? await api('POST', `boards/${template}/from-template`, { name, visibility: data.get('visibility'), cards: data.get('cards') === '1' })
      : await api('POST', 'boards', { name, visibility: data.get('visibility') });
    // Saved with its answer cut (#3618): the board is the one its 201 named in its header. Unnamed, it is said made
    // and the form stays shut, so a second press makes no second board.
    if (cutShort(made)) made = { id: madeOf(made) };
    if (!made.id) { refuse(t('boardMadeUnseen', name)); return; }
    // The photo is read by the gate from the library; a colour is the board's own change.
    const ground = chosen ? [undefined, false, { 'X-Plan-Board-Photo': chosen.id }] : colour ? [{ colour }] : null;
    if (ground) await api('PUT', `boards/${made.id}/background`, ...ground).catch(() => notice(t('saveFailed')));
    location.href = new URL(`b/${made.id}`, document.baseURI).href;
  } catch (error) {
    refuse(template && error?.reason === 'notFound' ? t('templateGone') : failedWith(error), error?.reason === 'nameMissing');
    making = false;
    if (submit) submit.disabled = false;
  }
}
wire(document.getElementById('create-board'));
