import { api, boardPage, cutShort, el, failedWith, madeOf, t } from './shared.js';
import { boardId, write } from './board.js';
import { closed, drawBoardMenu, heads, morePanels, showPanel } from './board-menu.js';
import { visibilityWord } from './activity-words.js';
import { isAdmin, visiting } from './who.js';
import { held } from './state.js';

/** When this area is read and starts: its panel is in the board menu as it is read, first of those read; its banner goes under the board's head, above the filter's (../../areas.mjs pageAreas). */
export const starts = { when: 'after-menu', after: ['filter'] };

// Board templates (#1383, spec #1365 story 13): a template board says so under its head, with Create board from
// template for a Member of the Company who makes boards; its Admins make a board a template, and turn it back, from
// the board menu. The Company's gallery of templates is on its boards page (../../pages.mjs).
const companyRole = document.body.dataset.role;
const makesBoards = !visiting && companyRole !== 'viewer' && companyRole !== 'guest';
const banner = el('div', { class: 'template-banner', id: 'template-banner', role: 'status', hidden: true });

/** The banner of a template board, drawn with the board's head. */
function drawBanner() {
  const template = Boolean(held.board?.template);
  banner.hidden = !template;
  if (!template) return;
  banner.replaceChildren(el('span', { class: 'badge template', text: t('templateBadge') }), el('p', { text: t('templateBanner') }),
    isAdmin && !closed ? categoryChoice() : null,
    makesBoards ? el('button', { type: 'button', class: 'primary', id: 'create-from-template', text: t('createBoardFromTemplate'), onclick: () => { draft = null; showPanel('fromTemplate'); } }) : null);
}
/** The template's categories (#2458), in the reference's order, as store/templates.mjs keeps them. */
const categories = ['business', 'design', 'education', 'engineering', 'marketing', 'projects', 'remote'];
const categoryWord = category => t(`templateCategory${category[0].toUpperCase()}${category.slice(1)}`);
/** Its Admins file a template under a category, or none: the Company's gallery filters by it (#2458). */
function categoryChoice() {
  const choice = el('select', { id: 'template-category', onchange: async () => {
    const before = held.board.templateCategory ?? null, category = choice.value || null;
    held.board.templateCategory = category;
    const made = await write('PUT', `boards/${boardId}/template-category`, { category });
    if (!made) { held.board.templateCategory = before; drawBanner(); held.menuSaid = t('saveFailed'); }
  } }, el('option', { value: '', text: t('templateNoCategory') }),
  categories.map(one => el('option', { value: one, text: categoryWord(one), selected: held.board.templateCategory === one })));
  return el('label', { class: 'template-category' }, el('span', { text: t('templateCategoryLabel') }), choice);
}
/** A board made a template, or turned back, by one of its Admins. */
async function setTemplate(template) {
  const before = held.board.template;
  held.board.template = template;
  drawBanner();
  const made = await write('PUT', `boards/${boardId}/template`, { template });
  if (!made) { held.board.template = before; drawBanner(); held.menuSaid = t('saveFailed'); }
  drawBoardMenu();
}
// Create board from template: by the name and visibility chosen, with its cards or without them; the new board opens.
// What is chosen is kept while the panel is drawn again (a refusal said), and set afresh each time it is opened.
let draft = null;
let making = false;
function drawFromTemplate(body) {
  body.classList.add('board-template');
  draft ??= { name: held.board.name, visibility: 'company', cards: true };
  const name = el('input', { type: 'text', id: 'from-template-name', dir: 'auto', maxlength: '200', value: draft.name, oninput: () => { draft.name = name.value; } });
  const seen = el('select', { id: 'from-template-visibility', onchange: () => { draft.visibility = seen.value; } },
    ['company', 'private', 'public'].map(one => el('option', { value: one, text: visibilityWord(one), selected: one === draft.visibility })));
  const keep = el('input', { type: 'checkbox', id: 'from-template-cards', checked: draft.cards, onchange: () => { draft.cards = keep.checked; } });
  // One board made per press: a second press, or Enter, while it is being made does nothing.
  const go = async () => {
    const named = name.value.replace(/\s+/g, ' ').trim();
    if (!named) return name.focus();
    if (making) return;
    making = true;
    held.menuSaid = '';
    try {
      let made = await api('POST', `boards/${boardId}/from-template`, { name: named, visibility: seen.value, cards: keep.checked });
      // Saved with its answer cut (#3618): the board is the one its 201 named in its header. Unnamed, it is said made,
      // and making stays on, so a second press makes no second board.
      if (cutShort(made)) made = { id: madeOf(made) };
      if (made.id) { location.href = new URL(`b/${made.id}`, document.baseURI).href; return; }
      held.menuSaid = t('boardMadeUnseen', named); drawBoardMenu();
    } catch (error) { making = false; held.menuSaid = failedWith(error); drawBoardMenu(); }
  };
  name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); go(); } });
  body.append(el('label', { for: 'from-template-name', text: t('boardName') }), name, el('label', { for: 'from-template-visibility', text: t('visibility') }), seen,
    el('label', { class: 'toggle' }, keep, el('span', { text: t('keepCards') })), el('p', { class: 'note', text: t('fromTemplateSaid') }),
    el('button', { type: 'button', class: 'primary', id: 'from-template-button', text: t('copyBoardButton'), onclick: go }));
}

morePanels.push({
  name: 'fromTemplate', title: 'createBoardFromTemplate', draw: drawFromTemplate,
  // Its Admins make it a template, or turn it back; and from a template, a board is made here too.
  item: () => [
    isAdmin && !closed ? el('button', { type: 'button', id: 'menu-template', 'aria-pressed': String(Boolean(held.board.template)),
      text: t(held.board.template ? 'convertToBoard' : 'makeTemplate'), onclick: () => setTemplate(!held.board.template) }) : null,
    held.board.template && makesBoards ? el('button', { type: 'button', id: 'menu-from-template', text: t('createBoardFromTemplate'), onclick: () => { draft = null; showPanel('fromTemplate'); } }) : null],
});
heads.push(drawBanner);

/** What this area sets going once every area of the page is read: the banner under the board's head. */
export function start() { boardPage.querySelector('.board-head').after(banner); }
