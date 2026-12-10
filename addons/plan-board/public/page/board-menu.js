import { api, boardPage, canChange, canvas, drawerBoard, el, failedWith, rtl, say, t } from './shared.js';
import { boardId, refresh, write } from './board.js';
import { draw } from './lists.js';
import { archiveList, closeOpenMenu } from './list-menu.js';
import { colourBlindSwitch, initials, openCard, personOf } from './card.js';
import { chip } from './front-parts.js';
import { labelForm } from './labels.js';
import { askButton, changeVisibility, people, readPeople, refusal, tools } from './sharing.js';
import { isAdmin, me, role, visiting } from './who.js';
import { drawActivity, readActivity } from './activity.js';
import { held } from './state.js';
import { labelText, settingWords, visibilityWord } from './activity-words.js';
import { icon } from './plan-icons.js';

/** When this area starts: once every panel of the board menu is in it, the menu is first drawn (../../areas.mjs pageAreas). */
export const starts = { when: 'menu' };

// The board menu (#1381, #1701): the board's title, star and switcher, the menu's panels (about, visibility, settings,
// labels, archived items, copy, close, delete), and the closed banner. Its Background (board-background.js) and Print and
// export (board-export.js) panels are areas of their own (#1382), added to morePanels like the others.
export const closed = boardPage.dataset.closed === 'true';
const makesBoards = !visiting && companyRoleOf() !== 'viewer';
/**
 * The menu's panels of other areas (#1382, #1383): background, print and export, templates, collections and the calendar link each add one, as
 * { name, title, item() (its menu button, or null), draw(body), open() (read what it shows) }, and a drawing of
 * their own beside the board's head (`heads`).
 */
export const morePanels = [], heads = [];
function companyRoleOf() { return document.body.dataset.role; }
Object.assign(held, { menuOpen: false, menuPanel: 'menu', menuSaid: '' });
// The Labels panel (#1646): what its search holds, and the label being made or edited ({id, name, colour}, id null
// for a new one), or null while the board's labels are listed.
export let labelSearch = '', labelEditing = null;
Object.assign(held, { activityTab: 'all', activity: null, activityMore: false, activityTurn: 0 });
let archive = null, archiveTab = 'cards', archiveQuery = '', archiveTurn = 0, archiveSearch = 0, confirmDelete = null;
const chosen = { cards: new Set(), lists: new Set() };
// The board's name, renamed in place by its Members and Admins.
const title = document.getElementById('board-name');
let renamingBoard = false;
function drawBoardTitle() {
  if (renamingBoard) return;
  // A person's Drawer (#1394) is named in their own words, and is not renamed.
  if (held.board?.drawer) { title.replaceChildren(el('bdi', { text: t('drawer') })); return; }
  const name = held.board?.name ?? title.textContent;
  if (!canChange) { title.replaceChildren(el('bdi', { text: name })); return; }
  title.replaceChildren(el('button', { type: 'button', class: 'board-name-button', 'aria-label': t('renameBoard', name), onclick: () => {
    renamingBoard = true;
    const input = el('input', { type: 'text', class: 'board-name-input', dir: 'auto', maxlength: '200', value: name, 'aria-label': t('boardName') });
    let done = false;
    const finish = keep => {
      if (done) return;
      done = true;
      renamingBoard = false;
      const named = input.value.replace(/\s+/g, ' ').trim();
      if (keep && named && named !== held.board.name) {
        const before = held.board.name;
        held.board.name = named;
        document.title = named;
        write('PATCH', `boards/${boardId}`, { name: named }).then(made => { if (!made) { held.board.name = before; document.title = before; drawBoardTitle(); } });
      }
      drawBoardTitle();
      title.querySelector('button')?.focus();
    };
    input.addEventListener('keydown', event => {
      if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); finish(true); }
      else if (event.key === 'Escape') { event.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    title.replaceChildren(input);
    input.focus();
    input.select();
  } }, el('bdi', { text: name })));
}

// The star beside its name, and the Boards switcher: the person's boards, their starred ones first.
const starButton = el('button', { type: 'button', class: 'star-button', id: 'star-button', 'aria-pressed': 'false', onclick: () => toggleStar() });
const switcherButton = el('button', { type: 'button', class: 'switcher-button', id: 'switcher-button', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': 'switcher',
  'aria-label': t('boardsSwitcher'), title: t('boardsSwitcher'), text: '▦',
  onclick: () => toggleSwitcher() });
// Trello's Switch boards (#2359): its search, its starred boards and the rest, each with its background, its name and its
// own star, and the ways to all the boards and to a new one.
const switcher = el('div', { class: 'switcher', id: 'switcher', role: 'dialog', 'aria-label': t('switchBoards'), hidden: true });
/** The boards the switcher draws, the word typed in it, and the control that opened it. */
let switcherBoards = [], switcherQuery = '', switcherOpener = null;
// The star's own save, which the switcher waits for: the star is drawn at the press, and a boards read made before its
// save is answered lists it last, unstarred (#2056, #2177).
let starSave = Promise.resolve();
async function toggleStar() {
  if (!held.board) return;
  const starred = !held.board.you.starred;
  held.board.you.starred = starred;
  drawHead();
  starSave = starSave.then(() => api('PUT', `boards/${boardId}/star`, { starred }))
    .catch(error => {
      // The board may have been read again and let go while the save was on its way: the rollback is the head's alone.
      if (held.board?.you) { held.board.you.starred = !starred; drawHead(); }
      say(failedWith(error));
    });
  await starSave;
}
async function toggleSwitcher() {
  const open = switcher.hidden;
  if (!open) { closeSwitcher(); return; }
  const fromBar = switcherButton.dataset.openFrom === 'bar';
  switcherOpener = fromBar ? document.querySelector('.split-switch') : switcherButton;
  switcher.hidden = false;
  switcherButton.setAttribute('aria-expanded', 'true');
  switcher.replaceChildren(el('p', { class: 'empty', text: '…' }));
  positionSwitcher(fromBar);
  try {
    await starSave;
    switcherBoards = await api('GET', 'boards');
    drawSwitcher();
    positionSwitcher(fromBar);
    switcher.querySelector('.switch-search input')?.focus();
  } catch { switcher.replaceChildren(el('p', { class: 'empty', text: t('loadFailed') })); positionSwitcher(fromBar); }
}
/** Closes the switcher, its button saying so; Escape puts the keyboard back on the control that opened it. */
function closeSwitcher({ focus = false } = {}) {
  switcher.hidden = true;
  switcherButton.setAttribute('aria-expanded', 'false');
  if (focus) (switcherOpener?.isConnected ? switcherOpener : switcherButton).focus();
}
/**
 * The switcher's body: its search, its starred boards, then the rest, each a row with its background, its name and its
 * visibility (or that it is the board open), and its star. The word typed keeps the list to the boards it names.
 */
function drawSwitcher() {
  const asked = switcherQuery.trim().toLocaleLowerCase();
  const found = switcherBoards.filter(one => !asked || one.name.toLocaleLowerCase().includes(asked));
  const starred = found.filter(one => one.starred), rest = found.filter(one => !one.starred);
  const row = one => el('div', { class: 'switch-row' },
    el('a', { href: `b/${one.id}`, class: 'switch-board', 'aria-current': one.id === boardId ? 'page' : undefined,
      'aria-label': t(one.starred ? 'openStarredBoard' : 'openBoard', one.name) },
    thumbOf(one), el('span', { class: 'switch-stack' },
      el('span', { class: 'switch-name', dir: 'auto', text: one.name }),
      el('span', { class: `switch-sub${one.id === boardId ? ' current' : ''}`, text: one.id === boardId ? t('switchCurrent') : visibilityWord(one.visibility) }))),
    el('button', { type: 'button', class: `switch-star${one.starred ? ' on' : ''}`, 'data-board': one.id, 'aria-pressed': String(one.starred),
      'aria-label': t(one.starred ? 'unstarBoard' : 'starBoard'), title: t(one.starred ? 'unstarBoard' : 'starBoard'),
      onclick: () => toggleSwitcherStar(one) }, icon(one.starred ? 'starFill' : 'star')));
  const section = (title, boards) => [el('div', { class: 'sec-h', text: title }), ...boards.map(row)];
  const body = [];
  if (!found.length) body.push(el('p', { class: 'empty', text: t('noMatches') }));
  if (starred.length) body.push(...section(t('starredBoards'), starred));
  if (rest.length) body.push(...section(t('boardsSwitcher'), rest));
  switcher.replaceChildren(
    el('div', { class: 'switch-head' }, el('h2', { text: t('switchBoards') }), el('button', { type: 'button', class: 'switch-close', 'aria-label': t('close'), onclick: () => closeSwitcher({ focus: true }) }, icon('close'))),
    el('div', { class: 'switch-search' }, el('label', { class: 'visually-hidden', for: 'switch-q', text: t('switchSearch') }),
      el('input', { id: 'switch-q', type: 'search', dir: 'auto', autocomplete: 'off', placeholder: t('switchSearch'), value: switcherQuery,
        oninput: event => { switcherQuery = event.target.value; drawSwitcher(); switcher.querySelector('.switch-search input')?.focus(); } })),
    el('div', { class: 'switch-body' }, body),
    el('div', { class: 'switch-foot' },
      el('a', { href: './', class: 'switch-link' }, icon('boards'), t('allBoards')),
      el('a', { href: './', class: 'switch-link' }, icon('plus'), t('makeBoard'))));
}
/** A board's background as a small tile: its colour, its image, its photo, or the board's own blue. */
function thumbOf(board) {
  const ground = board.background ?? null;
  const image = ground && 'image' in ground ? `api/files/${ground.image}` : ground && 'photo' in ground ? ground.photo.thumb : null;
  const look = ground && 'colour' in ground ? { 'data-ground': ground.colour }
    : image ? { 'data-ground': 'image', style: `--board-image: url("${image.replace(/["\\]/g, '\\$&')}")` } : { 'data-ground': 'blue' };
  return el('span', { class: 'switch-thumb', 'aria-hidden': 'true', ...look });
}
/** A star in the switcher, kept for the person: the row and the board's head say so at once, then the save runs in the
 * order the stars were pressed, and the boards are read again in their order. */
async function toggleSwitcherStar(board) {
  const was = board.starred, starred = !was;
  const current = board.id === boardId && held.board ? board : null;
  const before = current ? held.board.you.starred : null;
  board.starred = starred;
  if (current) { held.board.you.starred = starred; drawHead(); }
  drawSwitcher();
  const save = starSave.then(() => api('PUT', `boards/${board.id}/star`, { starred }));
  starSave = save.catch(() => {});
  try { await save; }
  catch (error) {
    // A later press of the same star is a newer choice and stays; this one puts both copies back when it is still last.
    if (board.starred === starred) {
      board.starred = was;
      if (current) { held.board.you.starred = before; drawHead(); }
      drawSwitcher();
    }
    say(failedWith(error));
    return;
  }
  try { switcherBoards = await api('GET', 'boards'); } catch { /* the boards shown stay */ }
  drawSwitcher();
  switcher.querySelector(`.switch-star[data-board="${board.id}"]`)?.focus();
}
/** The switcher above the bar that opened it, or under the board's head, with room for its own height there. */
function positionSwitcher(fromBar) {
  const anchor = fromBar ? document.querySelector('.split-switch') : switcherButton;
  if (!anchor) return;
  const at = anchor.getBoundingClientRect();
  switcher.style.insetBlockStart = switcher.style.insetBlockEnd = '';
  switcher.style.left = `${Math.max(8, Math.min(window.innerWidth - switcher.offsetWidth - 8, rtl ? at.right - switcher.offsetWidth : at.left))}px`;
  const room = fromBar ? at.top - 16 : window.innerHeight - at.bottom - 12;
  switcher.style.maxHeight = `${Math.max(120, room)}px`;
  if (fromBar) switcher.style.insetBlockEnd = `${Math.max(8, window.innerHeight - at.top + 8)}px`;
  else switcher.style.insetBlockStart = `${at.bottom + 4}px`;
}

// A board whose Company editing is on is joined unasked by a Member of the Company who reads it.
const joinButton = el('button', { type: 'button', class: 'join-button primary', id: 'join-button', text: t('joinBoard'), onclick: async () => {
  joinButton.disabled = true;
  try { await api('POST', `boards/${boardId}/join`); location.reload(); }
  catch (error) { joinButton.disabled = false; say(refusal(error)); }
} });

const menuButton = el('button', { type: 'button', class: 'board-menu-button', id: 'board-menu-button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-controls': 'board-menu', 'aria-label': t('boardMenu'), text: '⋯',
  onclick: () => { if (held.menuOpen) closeBoardMenu(); else openBoardMenu('menu'); } });
// The board's members at the head's end (#2351), as Trello draws its facepile: up to five faces, then how many more.
const facepile = el('span', { class: 'facepile', id: 'board-members', role: 'group', 'aria-label': t('boardMembers') });
function drawFacepile() {
  const members = (held.board?.members ?? []).map(personOf);
  const shown = members.length > 5 ? members.slice(0, 4) : members;
  const more = members.length - shown.length;
  facepile.replaceChildren(...shown.map(person => el('button', { type: 'button', class: 'face', title: person.name, 'aria-label': person.name, text: initials(person.name),
    onclick: () => openBoardMenu('about') })), more > 0 ? el('button', { type: 'button', class: 'face-more', 'aria-label': t('moreMembers', more), text: `+${more}`, onclick: () => openBoardMenu('about') }) : null);
  facepile.hidden = !members.length;
}
const drawer = el('aside', { class: 'board-menu', id: 'board-menu', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'board-menu-title', hidden: true });
const closedBanner = el('div', { class: 'closed-banner', id: 'closed-banner', role: 'status', hidden: true });

/** What is drawn from the board's read beside its lists: its name, star, join button, closed banner and open drawer. */
export function drawHead() {
  if (!held.board) return;
  drawBoardTitle();
  drawFacepile();
  starButton.setAttribute('aria-pressed', String(Boolean(held.board.you?.starred)));
  starButton.setAttribute('aria-label', t(held.board.you?.starred ? 'unstarBoard' : 'starBoard'));
  starButton.title = t(held.board.you?.starred ? 'unstarBoard' : 'starBoard');
  starButton.textContent = held.board.you?.starred ? '★' : '☆';
  // A Member of the Company acting as a Member by Company editing joins with one press; they need not ask. A Drawer
  // (#1810) is its owner's alone: nobody joins it.
  if (!visiting && !drawerBoard && !me.member && role === 'member' && !closed) { askButton.remove(); if (!joinButton.isConnected) tools.insertBefore(joinButton, menuButton); }
  canvas.dataset.covers = held.board.settings?.covers === false ? 'off' : 'on';
  canvas.dataset.aging = held.board.settings?.cardAging ?? 'off';
  closedBanner.hidden = !closed;
  if (closed) closedBanner.replaceChildren(el('p', { text: t('boardClosedSaid') }), isAdmin ? el('div', { class: 'row' },
    el('button', { type: 'button', class: 'primary', id: 'reopen-board', text: t('reopenBoard'), onclick: () => reopen() }),
    el('button', { type: 'button', class: 'danger', id: 'delete-board', text: t('deleteBoard'), onclick: () => openBoardMenu('delete') })) : null);
  // The Labels panel follows the board's labels, but a label being made or edited is not drawn again under the
  // person's hands.
  for (const drawn of heads) drawn();
  // A panel of another area whose feature was turned off meanwhile is offered no more (#1386): the menu shows again, even
  // over a field being edited, since nothing of it can be saved now.
  const more = held.menuOpen ? morePanels.find(one => one.name === held.menuPanel) : null;
  if (more?.item && !more.item()) { held.menuPanel = 'menu'; held.menuSaid = ''; drawBoardMenu(); return; }
  // A panel of another area that follows the board says so (`live`): the board features panel, and Custom Fields' list (#1386).
  if (held.menuOpen && (['menu', 'about', 'settings', 'archived'].includes(held.menuPanel) || (held.menuPanel === 'labels' && !labelEditing)
    || morePanels.find(one => one.name === held.menuPanel)?.live?.())) drawBoardMenu();
}

function openBoardMenu(panelName) {
  closeOpenMenu();
  held.menuOpen = true; held.menuPanel = panelName; held.menuSaid = ''; confirmDelete = null; labelSearch = ''; labelEditing = null;
  menuButton.setAttribute('aria-expanded', 'true');
  drawer.hidden = false;
  if (panelName === 'activity') readActivity();
  if (panelName === 'archived') readArchived();
  if (panelName === 'about' && !people) readPeople();
  morePanels.find(one => one.name === panelName)?.open?.();
  drawBoardMenu();
  // A panel still loading its contents has none to focus: its Back button is, so Escape still reaches the drawer.
  (drawer.querySelector('.panel-body input, .panel-body textarea, .board-menu-items button, .panel-body button') || document.getElementById('board-menu-back'))?.focus();
}
export function closeBoardMenu() { held.menuOpen = false; drawer.hidden = true; menuButton.setAttribute('aria-expanded', 'false'); menuButton.focus(); }
export const showPanel = name => { openBoardMenu(name); };

export function drawBoardMenu() {
  if (!held.menuOpen || !held.board) return;
  const active = document.activeElement && drawer.contains(document.activeElement) ? document.activeElement : null;
  const focused = active?.id || null;
  // A field being typed in keeps where its caret was when the panel is drawn again by a change from elsewhere.
  const caret = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
  const titles = { menu: 'boardMenu', about: 'aboutBoard', visibility: 'visibility', settings: 'boardSettings', labels: 'labels', activity: 'activityTitle', archived: 'archivedItems', copy: 'copyBoard', close: 'closeBoard', delete: 'deleteBoard' };
  if (held.menuPanel === 'labels' && labelEditing) titles.labels = labelEditing.id ? 'editLabelTitle' : 'createLabelTitle';
  const more = morePanels.find(one => one.name === held.menuPanel);
  if (more) titles[more.name] = more.title;
  const head = el('div', { class: 'panel-head' },
    held.menuPanel !== 'menu' ? el('button', { type: 'button', class: 'back', id: 'board-menu-back', text: `${rtl ? '›' : '‹'} ${t('back')}`,
      onclick: () => { if (held.menuPanel === 'labels' && labelEditing) labelsList(); else showPanel('menu'); } }) : null,
    el('h2', { id: 'board-menu-title', tabindex: '-1', text: t(titles[held.menuPanel]).replace(/…$/, '') }),
    el('button', { type: 'button', class: 'close', 'aria-label': t('close'), text: '×', onclick: closeBoardMenu }));
  const body = el('div', { class: 'panel-body' });
  (more?.draw ?? { menu: drawMenuItems, about: drawAbout, visibility: drawVisibilityPanel, settings: drawSettings, labels: drawLabels, activity: drawActivity, archived: drawArchive, copy: drawCopy, close: drawClose, delete: drawDelete }[held.menuPanel])(body);
  if (held.menuSaid) body.append(el('p', { class: 'share-said', role: 'status', text: held.menuSaid }));
  drawer.replaceChildren(head, body);
  if (focused) { const again = document.getElementById(focused); again?.focus(); if (caret && again && typeof again.setSelectionRange === 'function') again.setSelectionRange(...caret); }
}

function drawMenuItems(body) {
  const item = (id, text, onclick, extra = {}) => el('button', { type: 'button', id, text, onclick, ...extra });
  const check = (id, text, on, onclick) => el('button', { type: 'button', id, class: 'check', role: 'switch', 'aria-checked': String(on), text, onclick });
  body.append(el('div', { class: 'board-menu-items' },
    item('menu-about', t('aboutBoard'), () => showPanel('about')),
    // A Drawer (#1810) is its owner's alone and always private: it offers no visibility.
    !drawerBoard ? item('menu-visibility', t('visibilityIs', visibilityWord(held.visibility)), () => showPanel('visibility')) : null,
    item('menu-settings', t('boardSettings'), () => showPanel('settings')),
    item('menu-labels', t('labels'), () => showPanel('labels')),
    item('menu-activity', t('activityTitle'), () => showPanel('activity')),
    item('menu-archived', t('archivedItems'), () => showPanel('archived')),
    // The items of other areas in the order their place gives, stable for those without one (#2361: Custom Fields,
    // Automation, Power-Ups).
    ...[...morePanels].sort((one, other) => (one.place ?? 0) - (other.place ?? 0)).map(one => one.item()),
    el('hr', { role: 'separator' }),
    check('menu-watch', t('watchBoard'), Boolean(held.board.you?.watching), () => toggleWatch()),
    check('menu-star', t('starBoard'), Boolean(held.board.you?.starred), () => toggleStar()),
    makesBoards ? item('menu-copy', t('copyBoard'), () => showPanel('copy')) : null,
    isAdmin && !closed ? item('menu-close', t('closeBoard'), () => showPanel('close')) : null,
    isAdmin && closed ? item('menu-reopen', t('reopenBoard'), () => reopen()) : null));
}
// Labels (#1646): the board's labels with their colours and names, searched; its Members and Admins make, edit and
// delete them here as on an open card (labelForm), each change an activity entry that reaches everyone on the board.
/** Back from a label being made or edited to the board's labels, the focus on the label's own edit button. */
function labelsList() {
  const was = labelEditing?.id;
  labelEditing = null;
  drawBoardMenu();
  (was && document.getElementById(`edit-label-${was}`) || document.getElementById('board-labels-search'))?.focus();
}
function drawLabels(body) {
  body.classList.add('board-labels');
  if (labelEditing && canChange) {
    body.append(...labelForm(labelEditing, { redraw: drawBoardMenu, root: () => drawer, back: labelsList }));
    return;
  }
  const search = el('input', { type: 'search', id: 'board-labels-search', value: labelSearch, placeholder: t('searchLabels'), 'aria-label': t('searchLabels'), dir: 'auto' });
  search.addEventListener('input', () => { labelSearch = search.value; drawBoardMenu(); });
  const wanted = labelSearch.trim().toLocaleLowerCase();
  const shown = held.board.labels.filter(label => labelText(label).toLocaleLowerCase().includes(wanted));
  const edit = label => { labelEditing = { id: label.id, name: label.name, colour: label.colour }; drawBoardMenu(); drawer.querySelector('.panel-body input')?.focus(); };
  body.append(...[search,
    shown.length ? el('ul', { class: 'picks labels' }, shown.map(label => el('li', {}, chip(label),
      canChange && !label.id.startsWith('pending-') ? el('button', { type: 'button', class: 'edit', id: `edit-label-${label.id}`, 'aria-label': t('editLabel', labelText(label)), text: '✎', onclick: () => edit(label) }) : null)))
      : el('p', { class: 'empty', text: held.board.labels.length ? t('noMatches') : t('noLabels') }),
    canChange ? el('button', { type: 'button', class: 'wide', id: 'create-label', text: t('createLabel'), onclick: () => {
      labelEditing = { id: null, name: labelSearch.trim(), colour: 'green' }; drawBoardMenu(); drawer.querySelector('.panel-body input')?.focus(); } }) : null,
    colourBlindSwitch()].filter(Boolean));
}
async function toggleWatch() {
  const watching = !held.board.you.watching;
  held.board.you.watching = watching;
  drawBoardMenu();
  try { await api('PUT', `boards/${boardId}/watch`, { watching }); }
  catch (error) { held.board.you.watching = !watching; held.menuSaid = failedWith(error); drawBoardMenu(); }
}

// About this board: who made it and when, its Admins, and its description, which its Members and Admins change.
function drawAbout(body) {
  const admins = people ? people.members.filter(one => one.role === 'admin') : null;
  const when = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium' }).format(new Date(held.board.madeAt));
  body.append(el('p', { class: 'about-made', text: t('madeBy', held.board.madeBy?.name ?? '…', when) }),
    el('h3', { text: t('boardAdmins') }),
    admins ? el('ul', { class: 'people about-admins' }, admins.map(one => el('li', {}, el('bdi', { text: one.name })))) : el('p', { class: 'empty', text: '…' }),
    el('h3', { text: t('description') }));
  if (!canChange) { body.append(el('p', { class: 'description', dir: 'auto', text: held.board.description || t('noDescription') })); return; }
  const text = el('textarea', { id: 'board-description', rows: '6', maxlength: '16384', dir: 'auto', 'aria-label': t('description'), placeholder: t('boardDescriptionPlaceholder') });
  // What is typed and not yet saved stays while the panel is drawn again; a description changed elsewhere shows
  // only in a box not being edited.
  const typed = document.getElementById('board-description');
  const edited = typed && typed.value !== typed.dataset.from;
  text.dataset.from = edited ? typed.dataset.from : held.board.description ?? '';
  text.value = edited ? typed.value : held.board.description ?? '';
  body.append(text, el('button', { type: 'button', class: 'primary', id: 'save-description', text: t('save'), onclick: async () => {
    const sent = text.value, description = sent.trim();
    const before = held.board.description;
    held.board.description = description;
    const made = await write('PATCH', `boards/${boardId}`, { description });
    held.menuSaid = made ? t('descriptionSaved') : t('saveFailed');
    // The box there now, which a redraw while this was saved may have put in this one's place, counts what was sent as
    // saved: anything typed after it still shows as not saved.
    const field = document.getElementById('board-description');
    if (!made) held.board.description = before; else if (field) field.dataset.from = sent;
    drawBoardMenu();
  } }));
}
function drawVisibilityPanel(body) {
  if (!isAdmin || closed) { body.append(el('p', { text: visibilityWord(held.visibility) }), el('p', { class: 'note', text: t(`visibility${held.visibility[0].toUpperCase()}${held.visibility.slice(1)}Said`) })); return; }
  body.append(el('div', { role: 'radiogroup', class: 'choices', 'aria-label': t('visibility') }, ['private', 'company', 'public'].map(one => el('button', { type: 'button', role: 'radio', id: `menu-visibility-${one}`,
    'aria-checked': String(one === held.visibility), disabled: held.savingVisibility, onclick: async () => { await changeVisibility(one); drawBoardMenu(); } },
  el('strong', { text: visibilityWord(one) }), el('span', { text: t(`visibility${one[0].toUpperCase()}${one.slice(1)}Said`) })))));
}

// Settings: everyone who reads the board sees them; its Admins change them, each saved as it is chosen.
function drawSettings(body) {
  const settings = held.board.settings;
  const changes = isAdmin && !closed;
  const save = async (name, value) => {
    const before = settings[name];
    // A Card aging style chosen is counted, so a feature write's answer on its way never puts back an older one (features.js).
    if (name === 'cardAging') held.agingChoices = (held.agingChoices ?? 0) + 1;
    settings[name] = value;
    draw();
    const made = await write('PATCH', `boards/${boardId}`, { [name]: value });
    if (!made) { settings[name] = before; draw(); }
    else if (name === 'companyEditing' || name === 'addingMembers') held.menuSaid = t('settingSaved');
    drawBoardMenu();
  };
  const choices = (name, values = Object.keys(settingWords[name][1])) => el('fieldset', { class: 'setting', id: `setting-${name}` }, el('legend', { text: t(settingWords[name][0]) }),
    values.map(value => el('label', {}, el('input', { type: 'radio', name: `setting-${name}`, value, checked: settings[name] === value, disabled: !changes,
      onchange: () => save(name, value) }), el('span', { text: t(settingWords[name][1][value]) }))));
  const toggle = (name, said) => el('label', { class: 'setting toggle' }, el('input', { type: 'checkbox', id: `setting-${name}`, checked: settings[name], disabled: !changes,
    onchange: event => save(name, event.target.checked) }), el('span', {}, el('strong', { text: t(settingWords[name][0]) }), el('span', { class: 'note', text: t(said) })));
  if (!changes) body.append(el('p', { class: 'note', text: t(closed ? 'boardClosedSaid' : 'settingsAdminsOnly') }));
  body.append(el('h3', { text: t('permissions') }), choices('commenting'), choices('addingMembers'), toggle('companyEditing', 'companyEditingSaid'),
    el('h3', { text: t('cardFronts') }), toggle('showComplete', 'showCompleteSaid'), toggle('covers', 'coversSaid'), toggle('cardCounts', 'cardCountsSaid'),
    // Card aging's style, while the board has the feature on (#1386): turned on and off in the board features panel.
    held.board.features?.cardAging && choices('cardAging', ['fade', 'wear']));
}

// Activity: All, or its Comments alone; newest first, fifty at a time.
export async function readArchived() {
  const turn = ++archiveTurn, asked = archiveQuery;
  try {
    const read = await api('GET', `boards/${boardId}/archived${asked.trim() ? `?q=${encodeURIComponent(asked)}` : ''}`);
    // An answer to a search the person has changed meanwhile is not taken for the one they search now (#1690).
    if (turn !== archiveTurn || asked !== archiveQuery) return;
    archive = read;
    // What was chosen and is no longer there is no longer chosen.
    for (const id of chosen.cards) if (!read.cards.some(one => one.id === id)) chosen.cards.delete(id);
    for (const id of chosen.lists) if (!held.board?.archivedLists.some(one => one.id === id)) chosen.lists.delete(id);
  } catch { if (turn === archiveTurn && asked === archiveQuery) held.menuSaid = t('loadFailed'); }
  if (held.menuPanel === 'archived') drawBoardMenu();
}
async function archiveAct(act, cards, lists) {
  held.menuSaid = ''; confirmDelete = null;
  // A list archived while its making was on its way is chosen by its object: its id is the store's by the time this is sent.
  const chosenLists = lists.map(id => held.board.archivedLists.find(one => one.id === id) ?? { id });
  const made = await write('POST', `boards/${boardId}/archived`, () => ({ act, ...(cards.length ? { cards } : {}), ...(chosenLists.length ? { lists: chosenLists.map(one => one.id) } : {}) }));
  if (made) {
    for (const id of [...made.cards, ...made.lists]) { chosen.cards.delete(id); chosen.lists.delete(id); }
    held.menuSaid = made.waiting.length ? t('restoreListFirst') : t(act === 'delete' ? 'deletedCount' : 'restoredCount', made.cards.length + made.lists.length);
    // What came back to the board is read with it.
    if (act === 'restore') refresh();
  } else held.menuSaid = t('saveFailed');
  await readArchived();
}
function drawArchive(body) {
  const search = el('input', { type: 'search', id: 'archive-search', dir: 'auto', value: archiveQuery, placeholder: t('searchArchive'), 'aria-label': t('searchArchive') });
  search.addEventListener('input', () => {
    if (search.value === archiveQuery) return;
    // Results, choices and a confirmation belong to the search that asked for them alone (#1690): another search takes
    // none of them, and the results it shows are none until its own arrive.
    archiveQuery = search.value; archive = null; chosen.cards.clear(); chosen.lists.clear(); confirmDelete = null;
    clearTimeout(archiveSearch); archiveSearch = setTimeout(readArchived, 200);
    drawBoardMenu();
  });
  body.append(search, el('div', { class: 'tabs', role: 'tablist', 'aria-label': t('archivedItems') }, ['cards', 'lists'].map(one => el('button', { type: 'button', role: 'tab', id: `archive-${one}`,
    'aria-selected': String(archiveTab === one), 'aria-controls': 'archive-list', text: t(one === 'cards' ? 'archivedCards' : 'archivedLists'),
    onclick: () => { archiveTab = one; confirmDelete = null; drawBoardMenu(); document.getElementById(`archive-${one}`)?.focus(); } }))));
  // The lists are the page's own archived lists, an archive still on its way included, so one is restored at once;
  // the cards, which the page does not hold, are the archive's read.
  const said = archiveQuery.replace(/\s+/g, ' ').trim().toLowerCase();
  const items = archiveTab === 'lists' ? held.board.archivedLists.filter(list => !said || list.name.toLowerCase().includes(said)) : archive?.cards ?? null;
  const picked = chosen[archiveTab];
  const panel = el('div', { id: 'archive-list', role: 'tabpanel', 'aria-labelledby': `archive-${archiveTab}` });
  if (!items) panel.append(el('p', { class: 'empty', text: '…' }));
  else if (!items.length) panel.append(el('p', { class: 'empty', text: t(archiveQuery.trim() ? 'noArchivedMatch' : archiveTab === 'cards' ? 'noArchivedCards' : 'noArchivedLists') }));
  else {
    if (canChange) {
      const all = el('input', { type: 'checkbox', id: 'archive-all', checked: items.every(one => picked.has(one.id)),
        onchange: event => { for (const one of items) { if (event.target.checked) picked.add(one.id); else picked.delete(one.id); } drawBoardMenu(); } });
      const ids = [...picked];
      const bulk = el('div', { class: 'row bulk' }, el('label', {}, all, el('span', { text: t('selectAll') })),
        ids.length ? el('span', { class: 'note', text: t('chosenCount', ids.length) }) : null,
        ids.length ? el('button', { type: 'button', id: 'restore-chosen', text: t('restoreChosen'), onclick: () => archiveAct('restore', archiveTab === 'cards' ? ids : [], archiveTab === 'lists' ? ids : []) }) : null,
        ids.length && archiveTab === 'cards' ? el('button', { type: 'button', class: 'danger', id: 'delete-chosen', text: t('deleteChosen'), onclick: () => { confirmDelete = ids; drawBoardMenu(); } }) : null);
      panel.append(bulk);
    }
    if (confirmDelete) panel.append(el('div', { class: 'confirm', role: 'alertdialog', 'aria-labelledby': 'confirm-delete-said' },
      el('p', { id: 'confirm-delete-said', text: t('deleteCardsSure', confirmDelete.length) }),
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'danger', id: 'confirm-delete', text: t('deleteForGood'), onclick: () => archiveAct('delete', confirmDelete, []) }),
        el('button', { type: 'button', id: 'cancel-delete', text: t('cancel'), onclick: () => { confirmDelete = null; drawBoardMenu(); } }))));
    panel.append(el('ul', { class: 'archive-items' }, items.map(one => {
      // A mirror is named by the card it shows, as the person may see it (#1379); a card of an open list opens, saying it
      // is archived, to be sent back or deleted from it.
      const called = one.mirrorOf ? (one.mirror?.hidden ? t('mirrorHidden') : one.mirror?.name ?? '') : one.name;
      const opens = archiveTab === 'cards' && held.board.archivedCards.some(card => card.id === one.id);
      const name = el('span', { class: 'item-name' }, opens ? el('button', { type: 'button', class: 'link', dir: 'auto', text: called, 'aria-label': t('openCard', called), onclick: () => openCard(one.id) }) : el('bdi', { text: called }),
        archiveTab === 'cards' ? el('span', { class: 'note', text: t(one.listArchived ? 'inArchivedList' : 'inListNamed', one.listName) }) : null);
      const row = el('li', { 'data-archived': one.id }, canChange ? el('input', { type: 'checkbox', 'aria-label': t('chooseItem', called), checked: picked.has(one.id),
        onchange: event => { if (event.target.checked) picked.add(one.id); else picked.delete(one.id); drawBoardMenu(); } }) : null, name);
      if (canChange) {
        row.append(el('button', { type: 'button', 'aria-label': t(archiveTab === 'cards' ? 'restoreCard' : 'restoreList', called), text: t('restore'),
          onclick: () => { if (archiveTab === 'lists') { chosen.lists.delete(one.id); archiveList(one, false).then(readArchived); drawBoardMenu(); } else archiveAct('restore', [one.id], []); } }));
        if (archiveTab === 'cards') row.append(el('button', { type: 'button', class: 'danger', 'aria-label': t('deleteCard', called), text: t('delete'), onclick: () => { confirmDelete = [one.id]; drawBoardMenu(); } }));
      }
      return row;
    })));
  }
  body.append(panel);
}

// Copy board: a new board of the Company, by the name and visibility chosen, with its cards or without them.
function drawCopy(body) {
  const name = el('input', { type: 'text', id: 'copy-board-name', dir: 'auto', maxlength: '200', value: held.board.name });
  // The copy is first offered to whom this board is seen by: a private board's copy is shared only by a choice.
  const seen = el('select', { id: 'copy-board-visibility' }, ['company', 'private', 'public'].map(one => el('option', { value: one, text: visibilityWord(one), selected: one === held.visibility })));
  // Only a Visibility the person chose is sent; untouched, the store takes the source's audience as it reads it under its
  // lock when the copy is made, so a board made private while this form is open keeps its copy private (#1690).
  let chose = null;
  seen.addEventListener('change', () => { chose = seen.value; });
  const keep = el('input', { type: 'checkbox', id: 'copy-board-cards', checked: true });
  const go = async () => {
    const named = name.value.replace(/\s+/g, ' ').trim();
    if (!named) return name.focus();
    held.menuSaid = '';
    try { const made = await api('POST', `boards/${boardId}/copy`, { name: named, ...(chose ? { visibility: chose } : {}), cards: keep.checked }); location.href = new URL(`b/${made.id}`, document.baseURI).href; }
    catch (error) { held.menuSaid = failedWith(error); drawBoardMenu(); }
  };
  name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); go(); } });
  body.append(el('label', { for: 'copy-board-name', text: t('boardName') }), name, el('label', { for: 'copy-board-visibility', text: t('visibility') }), seen,
    el('label', { class: 'toggle' }, keep, el('span', { text: t('keepCards') })), el('p', { class: 'note', text: t('copyBoardSaid') }),
    el('button', { type: 'button', class: 'primary', id: 'copy-board-button', text: t('copyBoardButton'), onclick: go }));
}
// Close board, with a word of what it does; a closed board is reopened or deleted for good from its banner or here.
function drawClose(body) {
  body.append(el('p', { text: t('closeBoardSaid') }), el('button', { type: 'button', class: 'danger', id: 'close-board-button', text: t('closeBoardButton'), onclick: async () => {
    const made = await write('PATCH', `boards/${boardId}`, { closed: true });
    if (made) location.reload(); else { held.menuSaid = t('saveFailed'); drawBoardMenu(); }
  } }));
}
function drawDelete(body) {
  body.append(el('p', { text: t('deleteBoardSaid') }), el('button', { type: 'button', class: 'danger', id: 'delete-board-button', text: t('deleteBoardButton'), onclick: async () => {
    try { await api('DELETE', `boards/${boardId}`); location.href = new URL('./', document.baseURI).href; }
    catch (error) { held.menuSaid = refusal(error); drawBoardMenu(); }
  } }));
}
async function reopen() {
  try { await api('PATCH', `boards/${boardId}`, { closed: false }); location.reload(); }
  catch (error) { say(refusal(error)); }
}
/** The board was deleted: it is gone from the page, which says so. */
export function gone() { held.board = null; canvas.replaceChildren(el('p', { class: 'empty', text: t('boardMissing') })); closeBoardMenu(); }

// ---------- the board's live socket ----------
// Opened for this board; once it says hello the board is read, and every change after that comes on it. A socket
// that went silent past its beats is taken as dropped.

/** What this area sets going once every area of the page is read: its listeners and its first drawing. */
export function start() {
  if (!visiting) {
    title.after(starButton);
    tools.prepend(facepile);
    tools.append(switcherButton, menuButton);
    boardPage.append(drawer);
    // The switcher is the page's own popover, not the board's: it must open also when the board's panel is closed (#2359).
    document.body.append(switcher);
  }
  boardPage.querySelector('.board-head').after(closedBanner);

  // A press outside the drawer or the switcher closes it; Escape too, the drawer's panel first going back to its menu.
  document.addEventListener('pointerdown', event => {
    if (!switcher.hidden && !event.target.closest('.switcher, .switcher-button, .split-switch')) closeSwitcher();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!switcher.hidden) { event.preventDefault(); closeSwitcher({ focus: true }); }
    else if (held.menuOpen && drawer.contains(document.activeElement) && document.activeElement?.tagName !== 'SELECT') {
      event.preventDefault();
      if (confirmDelete) { confirmDelete = null; drawBoardMenu(); }
      else if (held.menuPanel === 'labels' && labelEditing) labelsList();
      else if (held.menuPanel !== 'menu') { showPanel('menu'); }
      else closeBoardMenu();
    }
  });
  if (closed) say(t('boardClosedSaid'));

  if (!canChange && !closed) say(t('readOnly'));
}
