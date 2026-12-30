import { otherBoards } from './other-boards.js';
import { between, canvas, el, moveOf, notice, placedAmong, t } from './shared.js';
import { actsOffered, askCardFromImage } from './acts.js';
import { boardId, currentList, load, moving, refresh, write } from './board.js';
import { saved } from './changes.js';
import { closeTemplateMenu, draw, warnPast } from './lists.js';
import { openCard } from './card.js';
import { held } from './state.js';
import { editRule, sortKeyFields, sortListRule } from './automation.js';
import { isAdmin } from './who.js';
import { closed, readArchived } from './board-menu.js';
import { forgetPicked, namedIn, offerNames } from './card-words.js';
import { titled } from '../titled.mjs';
import { pastedLines } from '../pasted-words.mjs';

// A list's menu (#1380, #1701), the card composer, adding a list, and archiving one.
// Which panel of the open list menu shows (#1380): its acts, or one act's own panel.
// The list's own sort rule being asked for (#1392): every day or every Monday, and the field and direction picked.
Object.assign(held, { panel: 'menu', ruleSort: null, colourOpen: false, listAutoOpen: true });
const listColours = ['green', 'amber', 'red', 'violet', 'blue', 'sky', 'teal', 'rose', 'indigo', 'slate'];
const colourWord = colour => t(`colour${colour[0].toUpperCase()}${colour.slice(1)}`);
/** Closes the menu and puts the focus back on its button. */
const closeMenu = list => { held.menu = null; held.menuAt = null; held.panel = 'menu'; draw(`[data-list="${list.id}"] .list-menu-button`); };
/** Closes the open menu, a list's own or its card templates', without drawing the board, as a press outside it does. */
export function closeOpenMenu() {
  closeTemplateMenu();
  if (!held.menu) return;
  held.menu = null; held.panel = 'menu';
  canvas.querySelector('.list-menu')?.remove();
  for (const button of canvas.querySelectorAll('.list-menu-button')) button.setAttribute('aria-expanded', 'false');
}
/**
 * The panel open with a form of its own (a copy's name, a move's place, a card limit): the board is drawn again under it by
 * anyone's change or this page's own save, and a form built anew then forgot what was typed or chosen in it, so Move sent
 * the place the list already had (#4455). `again` takes what the board now holds into it.
 * @type {{list:string,panel:string,box:HTMLElement,again?:()=>void}|null}
 */
let form = null;
/** The open menu's own element when it holds a form, to stay as the board is drawn again; null when the menu is drawn anew. */
export function keptMenu(list) {
  if (form?.list !== list.id || form.panel !== held.panel || form.box.parentNode !== canvas) { form = null; return null; }
  form.again?.();
  return form.box;
}
/** Another panel of the menu, its first control focused. */
const openPanel = (list, name) => { form = null; held.panel = name; draw('.list-menu input, .list-menu select, .list-menu textarea, .list-menu .panel-body button'); };

export function drawMenu(list) {
  const onkeydown = event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); closeMenu(list); } };
  if (held.panel === 'menu') {
    const item = (text, onclick, extra = {}) => el('button', { type: 'button', role: 'menuitem', class: 'mi', text, onclick, ...extra });
    const check = (text, on, onclick) => el('button', { type: 'button', role: 'menuitemcheckbox', 'aria-checked': on ? 'true' : 'false', class: 'mi check', text, onclick });
    const swatch = colour => el('button', { type: 'button', role: 'menuitemradio', class: 'swatch', 'data-colour': colour ?? 'none', 'aria-checked': list.colour === colour ? 'true' : 'false',
      'aria-label': colour ? colourWord(colour) : t('noColour'), title: colour ? colourWord(colour) : t('noColour'), onclick: () => { held.menu = null; setList(list, 'colour', colour); } });
    // A section of the menu that unfolds (#2352): Trello draws "Change list color" and "Automation" that way.
    const section = (text, open, extra, onclick) => el('button', { type: 'button', class: `section-head ${extra}`, 'aria-expanded': String(open), onclick },
      el('span', { text }), el('span', { class: 'chev', 'aria-hidden': 'true', text: '▴' }));
    const rule = held.listAutoOpen ? [
      item(t('ruleWhenAddedHere'), () => listRule(list)),
      item(t('ruleSortDaily'), () => { held.ruleSort = { every: 'day', by: 'due', order: 'asc' }; openPanel(list, 'ruleSort'); }),
      item(t('ruleSortMonday'), () => { held.ruleSort = { every: 'week', by: 'due', order: 'asc' }; openPanel(list, 'ruleSort'); }),
      item(t('ruleCreate'), () => { closeMenu(list); editRule(); })] : [];
    return el('div', { class: 'list-menu pop', role: 'menu', 'aria-label': t('listActions', list.name), tabindex: '-1', onkeydown },
      el('div', { class: 'pop-head' }, el('span', { 'aria-hidden': 'true' }), el('h2', { text: t('listMenuTitle') }),
        el('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '×', onclick: () => closeMenu(list) })),
      el('div', { class: 'pop-body' },
        item(t('menuAddCard'), () => { held.menu = null; openComposer(list.id, null); }),
        item(t('copyList'), () => openPanel(list, 'copy')),
        item(t('moveList'), () => openPanel(list, 'move')),
        item(t('moveAllCards'), () => openPanel(list, 'moveCards')),
        item(t('sortBy'), () => openPanel(list, 'sort')),
        item(list.pinned ? t('unpinList') : t('pinList'), () => { held.menu = null; setList(list, 'pinned', !list.pinned); }),
        check(t('watchList'), list.watching, () => { held.menu = null; setList(list, 'watching', !list.watching); }),
        item(t('collapseList'), () => { held.menu = null; setList(list, 'collapsed', true); }),
        // A board with List Limits off offers no card limit (#2449).
        held.board.features?.listLimits && item(t('setCardLimit'), () => openPanel(list, 'limit')),
        el('hr', { role: 'separator', class: 'sep' }),
        section(t('listColour'), held.colourOpen, 'colour-head', () => { held.colourOpen = !held.colourOpen; draw('.list-menu .colour-head'); }),
        held.colourOpen && el('div', { role: 'group', class: 'swatches', 'aria-label': t('listColour') }, swatch(null), listColours.map(swatch)),
        // The list's own automations (#1392, spec #1365 story 29), rules of the board its Admins make: "when a card is
        // added" opens the rule editor with this list's rule ready; the two sorts ask only how, and save; "make a rule"
        // opens the editor empty.
        isAdmin && !closed && [
          el('hr', { role: 'separator', class: 'sep' }),
          section(t('listAutomation'), held.listAutoOpen, 'auto-head', () => { held.listAutoOpen = !held.listAutoOpen; draw('.list-menu .auto-head'); }),
          ...rule],
        el('hr', { role: 'separator', class: 'sep' }),
        item(t('archiveList'), () => archiveList(list, true)),
        item(t('archiveAllCards'), () => openPanel(list, 'archiveAll')),
        item(t('archiveCompleteCards'), () => openPanel(list, 'archiveComplete'))));
  }
  const titles = { copy: 'copyList', move: 'moveList', moveCards: 'moveAllCards', sort: 'sortBy', limit: 'setCardLimit', archiveAll: 'archiveAllCards', archiveComplete: 'archiveCompleteCards',
    ruleSort: held.ruleSort?.every === 'day' ? 'ruleSortDaily' : 'ruleSortMonday' };
  const title = t(titles[held.panel]).replace(/…$/, '');
  const body = el('div', { class: 'pop-body panel-body' });
  const box = el('div', { class: 'list-menu pop panel', role: 'dialog', 'aria-label': title, tabindex: '-1', onkeydown },
    el('div', { class: 'pop-head' },
      el('button', { type: 'button', class: 'back', 'aria-label': t('back'), text: '‹', onclick: () => openPanel(list, 'menu') }),
      el('h2', { text: title }),
      el('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '×', onclick: () => closeMenu(list) })),
    body);
  if (held.panel === 'copy') {
    const name = el('textarea', { id: 'copy-name', rows: '2', maxlength: '512', dir: 'auto' });
    name.value = list.name;
    const go = () => { const named = name.value.trim(); if (!named) return name.focus(); held.menu = null; copyList(currentList(list), named); };
    name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); go(); } });
    body.append(el('label', { for: 'copy-name', text: t('listName') }), name, el('button', { type: 'button', class: 'primary', text: t('copyListButton'), onclick: go }));
    queueMicrotask(() => name.select());
    form = { list: list.id, panel: 'copy', box };
  } else if (held.panel === 'move') {
    const { parts, again } = drawMovePanel(list);
    body.append(...parts);
    form = { list: list.id, panel: 'move', box, again };
  } else if (held.panel === 'moveCards') {
    const others = held.board.lists.filter(one => one !== list);
    body.append(others.length
      ? el('div', { role: 'group', class: 'choices', 'aria-label': t('moveAllCardsTo') }, others.map(one => el('button', { type: 'button', class: 'mi', dir: 'auto', text: one.name, onclick: () => { held.menu = null; moveAllCards(list, one); } })))
      : el('p', { class: 'empty', text: t('noOtherList') }));
  } else if (held.panel === 'sort') {
    body.append(el('div', { role: 'group', class: 'choices', 'aria-label': title },
      [['newest', 'sortNewest'], ['oldest', 'sortOldest'], ['name', 'sortName'], ['due', 'sortDue']].map(([by, word]) => el('button', { type: 'button', class: 'mi', text: t(word), onclick: () => { held.menu = null; sortCards(list, by); } }))));
  } else if (held.panel === 'ruleSort') {
    const asked = held.ruleSort;
    body.append(...sortKeyFields('rule-sort-', asked, id => draw(`#${id}`)),
      el('button', { type: 'button', class: 'primary', id: 'rule-sort-save', text: t('ruleSortSave'), onclick: () => sortListRule(list, asked, () => closeMenu(list)) }));
  } else if (held.panel === 'limit') {
    const limit = el('input', { type: 'number', id: 'card-limit', min: '1', max: '5000', step: '1', inputmode: 'numeric', value: list.cardLimit ?? '', 'aria-describedby': 'card-limit-hint' });
    const go = () => {
      const value = Number(limit.value);
      if (!Number.isInteger(value) || value < 1 || value > 5000) { limit.setCustomValidity(t('cardLimitHint')); limit.reportValidity(); return; }
      held.menu = null; setList(currentList(list), 'cardLimit', value);
    };
    form = { list: list.id, panel: 'limit', box };
    limit.addEventListener('input', () => limit.setCustomValidity(''));
    limit.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); go(); } });
    body.append(el('label', { for: 'card-limit', text: t('cardLimit') }), limit, el('p', { class: 'hint-line', id: 'card-limit-hint', text: t('cardLimitHint') }),
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('save'), onclick: go }),
        list.cardLimit != null && el('button', { type: 'button', text: t('removeLimit'), onclick: () => { held.menu = null; setList(currentList(list), 'cardLimit', null); } })));
  } else {
    const which = held.panel === 'archiveAll' ? 'all' : 'complete';
    body.append(el('p', { text: t(which === 'all' ? 'archiveAllSure' : 'archiveCompleteSure') }),
      el('button', { type: 'button', class: 'danger', text: t('archiveCardsButton'), onclick: () => { held.menu = null; archiveCards(list, which); } }));
  }
  return box;
}

/**
 * Puts the open list menu where Trello draws it (#2352): a 304 px popover whose start edge is the list's "⋯" and whose
 * top is 8 px below it, kept 4 px inside the window and moved up when it would run past the window's foot; opened by a
 * right-click, its start corner at the pointer instead.
 */
export function placeMenu() {
  const box = canvas.querySelector('.list-menu');
  if (!box || !held.menu) return;
  const button = canvas.querySelector(`[data-list="${held.menu}"] .list-menu-button`);
  if (!button) return;
  const width = box.getBoundingClientRect().width, at = button.getBoundingClientRect();
  // Opened by a right-click on the list's head (right-click.js, #2536): its start corner at the pointer.
  const pointer = held.menuAt;
  const left = Math.min(Math.max(4, pointer ? pointer.x : at.left), innerWidth - width - 4);
  let top = pointer ? pointer.y : at.bottom + 8;
  const height = box.getBoundingClientRect().height;
  if (top + height > innerHeight - 4) top = Math.max(4, innerHeight - 4 - height);
  box.style.left = `${left}px`;
  box.style.top = `${top}px`;
}
addEventListener('resize', () => { if (held.menu) placeMenu(); });
addEventListener('scroll', () => { if (held.menu) placeMenu(); }, true);

/** A list's "when a card is added" (#1392): the rule editor opened with its rule ready, the menu closed. */
function listRule(list) {
  held.menu = null; held.panel = 'menu';
  draw();
  editRule({ name: t('ruleWhenAddedNamed', list.name).slice(0, 100), trigger: { kind: 'card', event: 'added', list: list.id, by: 'anyone' }, actions: [{ do: 'complete', on: true }] });
}


/** One change to what is set on a list, on the page at once and then saved. */
export function setList(list, field, value) {
  const before = list[field];
  list[field] = value;
  // A list pinned or unpinned goes to its place among the pinned ones or the others, as the board reads them.
  if (field === 'pinned') arrange(list);
  draw(`[data-list="${list.id}"] .list-menu-button, [data-list="${list.id}"] .expand`);
  // Put back on the list the board holds by the time a refusal comes (#3082).
  write('PATCH', () => `lists/${list.id}`, { [field]: value }).then(changed => { if (!changed) currentList(list)[field] = before; });
}
/** Puts a list where its group (pinned or not) and its saved position place it. */
function arrange(list) {
  held.board.lists.splice(held.board.lists.indexOf(list), 1);
  const index = held.board.lists.findIndex(one => list.pinned ? !one.pinned || (one.position != null && one.position > list.position) : !one.pinned && one.position != null && one.position > list.position);
  held.board.lists.splice(index === -1 ? held.board.lists.length : index, 0, list);
}

/** The list's place among the lists of its group (pinned or not): this board's, or another's it may move to. */
function drawMovePanel(list) {
  const boardSelect = el('select', { id: 'move-board' }, el('option', { value: held.board.id, text: t('currentBoard', held.board.name) }));
  const positionSelect = el('select', { id: 'move-position' });
  let target = { id: held.board.id, lists: held.board.lists };
  /** The place the person chose, kept while the positions are filled again on the same board. */
  let chosenAt = null;
  positionSelect.addEventListener('change', () => { chosenAt = Number(positionSelect.value); });
  const fillPositions = () => {
    const now = currentList(list), group = target.lists.filter(one => one.pinned === now.pinned);
    const here = target.id === held.board.id ? group.indexOf(now) : -1;
    const count = here === -1 ? group.length + 1 : group.length;
    const at = chosenAt !== null && chosenAt < count ? chosenAt : here === -1 ? count - 1 : here;
    const said = Array.from({ length: count }, (_, index) => index === here ? t('currentPosition', String(index + 1)) : String(index + 1));
    // The same places leave the select as it is, open under a finger or not.
    if (positionSelect.children.length === count && [...positionSelect.children].every((option, index) => option.textContent === said[index])) return;
    positionSelect.replaceChildren(...said.map((text, index) => el('option', { value: String(index), selected: index === at, text })));
  };
  fillPositions();
  /** This board's lists as they are now, once the board is drawn again under the open panel. */
  const again = () => { if (target?.id !== held.board.id) return; target.lists = held.board.lists; fillPositions(); };
  // The Company's other boards the person may change lists on (a Member or Admin of it), read when the panel opens;
  // another board's lists when it is chosen. A board they only read or observe would refuse the move (#1642).
  const readBoard = otherBoards(boardSelect);
  // Until the chosen board's lists are read, there is nothing to move to: Move waits for them.
  boardSelect.addEventListener('change', async () => {
    const chosen = boardSelect.value;
    target = null; chosenAt = null;
    move.disabled = true;
    positionSelect.replaceChildren();
    if (chosen === held.board.id) target = { id: held.board.id, lists: held.board.lists };
    else {
      try { const read = await readBoard(chosen); if (!read || boardSelect.value !== chosen) return; target = read; }
      catch { if (boardSelect.value === chosen) notice(t('loadFailed')); return; }
    }
    if (target?.id !== boardSelect.value) return;
    fillPositions();
    move.disabled = false;
  });
  const go = () => {
    if (target?.id !== boardSelect.value) return;
    const index = Number(positionSelect.value);
    held.menu = null;
    if (target.id === held.board.id) placeListAt(currentList(list), index);
    else moveListAway(currentList(list), target, index);
  };
  const move = el('button', { type: 'button', class: 'primary', text: t('moveListButton'), onclick: go });
  return { again, parts: [el('label', { for: 'move-board', text: t('boardLabel') }), boardSelect, el('label', { for: 'move-position', text: t('positionLabel') }), positionSelect, move] };
}

/** A list moved on its board to a place among the lists of its group (pinned or not), saved between its new neighbours. */
export function placeListAt(list, index, focus = `[data-list="${list.id}"] .list-menu-button`) {
  if (held.board.lists.filter(one => one.pinned === list.pinned).indexOf(list) === index) return draw(focus);
  const group = held.board.lists.filter(one => one !== list && one.pinned === list.pinned);
  const before = group[index - 1], after = group[index];
  held.board.lists.splice(held.board.lists.indexOf(list), 1);
  held.board.lists.splice(after ? held.board.lists.indexOf(after) : before ? held.board.lists.indexOf(before) + 1 : list.pinned ? 0 : held.board.lists.filter(one => one.pinned).length, 0, list);
  draw(focus);
  moving.set(list, (moving.get(list) ?? 0) + 1);
  // The position is worked out when the write's turn comes, from the nearest neighbour saved on each side by then; a
  // move the store refuses puts the list back where its saved position places it (#1908).
  const placed = placedAmong(held.board.lists.filter(one => one.pinned === list.pinned), index);
  const owns = moveOf(list);
  write('PATCH', () => `lists/${list.id}`, () => ({ position: placed() }))
    .then(made => {
      // The list the board holds by the time the answer comes (#3082).
      const now = currentList(list);
      if (made) now.position = made.position; else if (owns() && held.board.lists.includes(now)) { arrange(now); draw(focus); }
    })
    .finally(() => { if (moving.get(list) === 1) moving.delete(list); else moving.set(list, moving.get(list) - 1); });
}
/** A list moved to another board of the Company, with its cards, at a place among that board's lists. */
function moveListAway(list, target, index) {
  const group = target.lists.filter(one => one.pinned === list.pinned);
  const position = between(group[index - 1]?.position, group[index]?.position);
  held.board.lists.splice(held.board.lists.indexOf(list), 1);
  if (held.composer?.list === list.id) held.composer = null;
  draw();
  write('PATCH', () => `lists/${list.id}`, { board: target.id, position });
}
/** A copy of a list, by the name given, right after it, with its cards; it is on the page once saved. */
function copyList(list, name) {
  draw(`[data-list="${list.id}"] .list-menu-button`);
  write('POST', () => `lists/${list.id}/copy`, { name, board: boardId }).then(made => {
    if (!made) return;
    const copy = { ...made };
    delete copy.spreadOut;
    // After its list among the lists that are not pinned: right after it, or where its position puts it.
    const index = list.pinned ? held.board.lists.findIndex(one => !one.pinned && one.position != null && one.position > copy.position) : held.board.lists.indexOf(currentList(list)) + 1;
    held.board.lists.splice(index === -1 ? held.board.lists.length : index, 0, copy);
    draw();
  });
}
/** Every card of a list to the end of another list of the board, in the order they were in. */
function moveAllCards(list, target) {
  const cards = list.cards.splice(0);
  for (const card of cards) card.list = target.id;
  target.cards.push(...cards);
  draw(`[data-list="${target.id}"] .list-menu-button`);
  warnPast(target);
  write('POST', () => `lists/${list.id}/move-cards`, () => ({ list: target.id, board: boardId })).then(made => {
    if (!made) return;
    // Each card moved is a change of its own that comes back on the socket; a move of none writes none, and write
    // counted one (#1816).
    held.ownOnItsWay += made.cards.length - 1;
    inSavedOrder(currentList(target), made.cards);
  });
}
/**
 * The cards a write answered with, given their saved positions and put in that order among the places they hold on
 * the page; a card added or moved there meanwhile keeps its own place. A card moved out of the list meanwhile is left
 * where it went: its later move, not this answer, says where it is.
 */
function inSavedOrder(list, answered) {
  const at = new Map(answered.map(one => [one.id, one.position]));
  const slots = list.cards.flatMap((card, index) => at.has(card.id) ? [index] : []);
  for (const index of slots) list.cards[index].position = at.get(list.cards[index].id);
  const sorted = slots.map(index => list.cards[index]).sort((a, b) => a.position - b.position);
  slots.forEach((index, n) => { list.cards[index] = sorted[n]; });
  draw();
}
/** A list's cards sorted by the store, then put on the page in its order. */
function sortCards(list, by) {
  draw(`[data-list="${list.id}"] .list-menu-button`);
  write('POST', () => `lists/${list.id}/sort`, { by, board: boardId }).then(made => {
    // A sort that changes no card's place writes no change, so none comes back on the socket (#1808).
    if (made && !made.cards.length) held.ownOnItsWay--;
    if (made?.cards.length) inSavedOrder(currentList(list), made.cards);
  });
}
/** A list's cards archived: all of them, or the complete ones. */
function archiveCards(list, which) {
  const gone = card => which === 'all' || card.complete;
  const taken = list.cards.filter(gone);
  // Among the board's archived cards (#1379), to be opened from Archived items.
  held.board.archivedCards.unshift(...taken.map(card => Object.assign(card, { archivedAt: new Date().toISOString() })));
  list.cards.splice(0, list.cards.length, ...list.cards.filter(card => !gone(card)));
  draw(`[data-list="${list.id}"] .list-menu-button`);
  write('POST', () => `lists/${list.id}/archive-cards`, { which, board: boardId }).then(made => {
    if (!made) return;
    // Each card archived is a change of its own that comes back on the socket; write counted one (#1808).
    held.ownOnItsWay += made.cards.length - 1;
    const archived = new Set(made.cards);
    // A card the store did not archive (it moved away in another tab first) cannot be put back on the page safely: it
    // may be on another board now, so the board is read again (#1818).
    if (taken.some(card => !archived.has(card.id))) refresh();
    // Archived items open meanwhile is read again, its cards archived offered for restore at once (#1818).
    if (held.menuOpen && held.menuPanel === 'archived') readArchived();
    const now = currentList(list);
    if (now.cards.some(card => archived.has(card.id))) { now.cards.splice(0, now.cards.length, ...now.cards.filter(card => !archived.has(card.id))); draw(); }
  });
}

export function openComposer(listId, after) {
  held.composer = { list: listId, after };
  held.templateMenu = null;
  held.draft = '';
  held.addingList = false;
  forgetPicked();
  draw('.composer textarea');
}
// What was last pasted in the composer: words still as they were pasted are an answer, and any others someone's own (#5197).
let pastedWords = '';
export function drawComposer(list) {
  const text = el('textarea', { rows: '2', maxlength: '16384', dir: 'auto', 'data-pasted': 'lines', 'aria-label': t('cardName'), placeholder: t('enterCardName') });
  text.value = held.draft;
  text.addEventListener('input', () => { held.draft = text.value; });
  text.addEventListener('paste', event => { pastedWords = pastedLines(event.clipboardData).trim(); });
  // The people and labels its title names are on it from the start (#5153, card-words.js).
  const names = offerNames(text);
  // The card is on the board at once, where the API will put it, and the composer stays open below it for the next.
  // Shift+Enter adds the card and opens it once it is saved (#1391).
  const add = ({ open = false } = {}) => {
    // An answer pasted here is a card with its first line for a title and the rest for a description (#5164).
    const { name: typed, description } = titled(text.value, text.value.trim() === pastedWords);
    if (!typed) return text.focus();
    // A title of nothing but such words is the card's title as typed.
    const said = namedIn(typed), { name, people, labels } = said.name ? said : { name: typed, people: [], labels: [] };
    const at = held.composer.after;
    const index = at === 'end' ? list.cards.length : at === null ? 0 : list.cards.findIndex(card => card.id === at) + 1;
    // A card has the whole shape of one the board reads (#1372), so it opens and is joined before a reload.
    const card = { id: `pending-${++held.pending}`, list: list.id, name, start: null, due: null, complete: false, repeat: null, reminder: null, description, members: people, labels,
      checklists: [], attachments: [], cover: null, stickers: [], number: null, template: false, mirrorOf: null, voters: [] };
    list.cards.splice(index, 0, card);
    warnPast(list);
    // Between the nearest neighbours saved by the time its write's turn comes: a card added just before it, or one whose
    // add was refused, has none and anchors nothing (#2279).
    const placed = placedAmong(list.cards, index);
    if (at !== 'end') held.composer.after = card.id;
    held.draft = '';
    // Shift+Enter closes the composer at once, so nothing typed while the card is saved is lost when it opens.
    if (open) { held.composer = null; draw(); } else draw('.composer textarea');
    const on = { ...people.length && { members: people }, ...labels.length && { labels }, ...description && { description } };
    write('POST', () => `lists/${list.id}/cards`, () => ({ name, ...on, ...at === 'end' ? { at: 'end' } : at === null ? { at: 'top' } : { position: placed() } }))
      .then(made => { if (made) { saved(card, made, 'card'); if (open) openCard(made.id); } });
  };
  const close = () => { held.composer = null; held.draft = ''; draw(`[data-list="${list.id}"] .add-card`); };
  text.addEventListener('keydown', event => {
    if (names.key(event)) return;
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); add({ open: event.shiftKey }); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
  });
  // A card made from an image by the main Agent (#1385), from the composer as the REA reading places it.
  const fromImage = actsOffered && !list.id.startsWith('pending-')
    ? el('button', { type: 'button', class: 'from-image', title: t('actCardImageHint'), text: t('actCardFromImage'), onclick: () => askCardFromImage(list) }) : null;
  // A press beside the title leaves the focus in it, so the list under it stands until the press has landed.
  return el(held.composer.after === 'end' ? 'div' : 'li', { class: 'composer', onmousedown: event => { if (event.target !== text) event.preventDefault(); } }, text, names.list,
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('addCardButton'), onclick: () => add() }),
      el('button', { type: 'button', class: 'close', 'aria-label': t('cancelNewCard'), text: '×', onclick: close })), fromImage);
}

/** A list made at the board's end, on the page at once and saved: the board's own composer and the Table's Add menu make one this way. Answers the store's, once the list on the page has its saved id. */
export function addList(name) {
  // The store puts it after every list of the board, and says where.
  const list = { id: `pending-${++held.pending}`, name, archivedAt: null, colour: null, collapsed: false, pinned: false, cardLimit: null, watching: false, cards: [] };
  held.board.lists.push(list);
  return write('POST', `boards/${held.board.id}/lists`, { name }).then(made => { if (made) saved(list, { ...made, cards: list.cards }, 'list'); return made; });
}

export function drawAddList() {
  if (!held.addingList) return el('li', { class: 'add-list' }, el('button', { type: 'button', class: 'add-list-button', text: `+ ${t(held.board.lists.length ? 'addAnotherList' : 'addList')}`,
    onclick: () => { held.addingList = true; held.composer = null; draw('.add-list input'); } }));
  const input = el('input', { type: 'text', maxlength: '512', 'aria-label': t('listName'), placeholder: t('enterListName'), value: held.listDraft });
  input.addEventListener('input', () => { held.listDraft = input.value; });
  const add = () => {
    const name = input.value.trim();
    if (!name) return input.focus();
    held.listDraft = '';
    addList(name);
    draw('.add-list input');
  };
  const close = () => { held.addingList = false; held.listDraft = ''; draw('.add-list-button'); };
  input.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); add(); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
  });
  return el('li', { class: 'add-list composer' }, input,
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: t('addListButton'), onclick: add }),
      el('button', { type: 'button', class: 'close', 'aria-label': t('cancel'), text: '×', onclick: close })));
}

export async function archiveList(list, archived) {
  held.menu = null;
  const from = archived ? held.board.lists : held.board.archivedLists, to = archived ? held.board.archivedLists : held.board.lists;
  from.splice(from.indexOf(list), 1);
  // The same object moves, so a list still being saved gets its id in Archived items too.
  list.archivedAt = archived ? new Date().toISOString() : null;
  if (!archived) list.cards ??= [];
  to.push(list);
  // A restored list goes back where its saved position puts it among the lists whose own place is saved; a list
  // whose move still waits is left out, as its saved position is not yet where the page shows it. Its turn places it
  // again, once every move before it is saved.
  const restore = () => {
    const was = held.board.lists.indexOf(list);
    held.board.lists.splice(was, 1);
    // Among its group: a pinned list before the first list that is not pinned at the latest (#1380).
    const later = one => !moving.has(one) && one.position != null && one.position > list.position;
    const index = held.board.lists.findIndex(one => one !== list && (list.pinned ? !one.pinned || later(one) : !one.pinned && later(one)));
    held.board.lists.splice(index === -1 ? held.board.lists.length : index, 0, list);
    return held.board.lists.indexOf(list) !== was;
  };
  if (!archived) restore();
  draw();
  const changed = await write('PATCH', () => {
    if (!archived && held.board.lists.includes(list) && restore()) draw();
    return `lists/${list.id}`;
  }, { archived });
  // A restored list comes back with its Plan cards, read again once no write waits.
  if (changed && !archived) { if (held.waiting === 0) await load(); else held.stale = true; }
}

// ---------- the open card (#1372) ----------
// A Plan card opens over its board at its own address (c/<card>), so a shared link opens it, and back closes it. In
// it a Member edits the title in place, moves the card by pressing its list's name, adds and removes members (Space
// joins or leaves), picks, searches, makes and edits labels in thirty colours (with a colour-blind mode, which is the
// person's own), and sets a start date, a due date and time, a repeating rule and a reminder. The arrow keys go to the
// previous or next card of its list. Every change goes through the same queue of writes as the board's.
