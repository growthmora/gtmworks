import { api, boardPage, canChange, canvas, cutShort, editRefusal, el, failedWith, inWork, madeOf, say, t } from './shared.js';
import { boardId, refresh, write } from './board.js';
import { draw } from './lists.js';
import { archiveList, closeOpenMenu } from './list-menu.js';
import { colourBlindSwitch, faceColour, initials, openCard, personOf } from './card.js';
import { withPhoto } from './faces.js';
import { icon } from './plan-icons.js';
import { openFaceCard } from './face-card.js';
import { chip } from './front-parts.js';
import { labelForm } from './labels.js';
import { askButton, changeVisibility, people, readPeople, refusal, showShare, tools } from './sharing.js';
import { isAdmin, me, role, visiting } from './who.js';
import { drawActivity, readActivity } from './activity.js';
import { held } from './state.js';
import { labelText, settingWords, visibilityWord } from './activity-words.js';
import { closeSwitcher, starButton, switcher, switcherButton, toggleStar } from './board-switcher.js';

/** When this area starts: once every panel of the board menu is in it, the menu is first drawn (../../areas.mjs pageAreas). */
export const starts = { when: 'menu' };

// The board menu's own icons (#2354): a few strokes on a 24 by 24 grid, drawn in the row's colour, the back arrow
// mirrored with the direction. gtmworks's own, never Trello's artwork.
const menuIcons = {
  share: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-3.5 3-5.5 7-5.5s7 2 7 5.5M19 6v6M16 9h6',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5h.01',
  private: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20c0-3 3-4.5 7-4.5s7 1.5 7 4.5M17 11a3 3 0 1 0 0-6M18 20c0-2-.4-3.5-1.5-4.5',
  public: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9M12 3C9.5 5.5 8.5 8.5 8.5 12s1 6.5 3.5 9',
  print: 'M7 8V3h10v5M7 17H5V9h14v8h-2M7 13h10v8H7z',
  star: 'm12 3 2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 3 1.1-6.2L3 9.7l6.2-.9z',
  gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1',
  field: 'M4 6V4h16v2M12 4v16M8 20h8',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  tag: 'M3 12V4h8l10 10-8 8zM7 8h.01',
  template: 'M9 9h11v11H9zM4 15V4h11',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  rows: 'M4 7h16M4 12h16M4 17h16',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4v5l3 3',
  archive: 'M4 4h16v4H4zM6 8v12h12V8M10 12h4',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  copy: 'M9 9h11v11H9zM4 15V4h11',
  mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  check: 'M4 12.5 9.5 18 20 6',
  back: 'M15 18l-6-6 6-6',
  close: 'M6 6l12 12M18 6 6 18',
  sticker: 'M4 4h16v10l-6 6H4zM14 20v-6h6M9 10h.01M15 10h.01M9 14c1 1 3 1 4 0',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
};
/** An icon drawn as an SVG element, hidden from screen readers: the row's words say what it does. @param {string} name */
const svgIcon = (name, className = 'menu-icon') => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: '16', height: '16', 'aria-hidden': 'true', focusable: 'false', fill: 'none', stroke: 'currentColor',
    'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: className })) svg.setAttribute(key, value);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', menuIcons[name] ?? menuIcons.info);
  svg.append(path);
  return svg;
};
/** A board menu row's icon, by its name, for a panel of another area that draws its own row (features.js's count, #2449). */
export const menuGraphic = name => svgIcon(name);
const visibilityIcon = () => ({ private: 'private', company: 'people', public: 'public' })[held.visibility] ?? 'people';
/** One row of the board menu, its icon, its words and what sits at its end. */
const menuRow = (id, graphic, label, { sub = null, end = null, hint = null, attrs = {}, onclick } = {}) => {
  const row = el('button', { type: 'button', class: 'menu-item', id, ...attrs, onclick }, graphic,
    el('span', { class: 'menu-label' }, label, sub ? el('span', { class: 'menu-sub', text: sub }) : null));
  if (hint) row.append(menuHint(hint));
  if (end) row.append(el('span', { class: 'menu-end' }, end));
  return row;
};
/** What a row's panel holds, said at the row's end in one line (design-reference-layout, board-menus.js hint). */
const menuHint = text => el('span', { class: 'menu-hint', dir: 'auto', text });
/** A switch row's end: the switch it is, on or off (design-reference-layout's `.switch`). */
const menuSwitch = () => el('span', { class: 'menu-switch', 'aria-hidden': 'true' });

// The board menu (#1381, #1701): the board's title, star and switcher, the menu's panels (about, visibility, settings,
// labels, archived items, copy, close, delete), and the closed banner. Its Background (board-background.js) and Print and
// export (board-export.js) panels are areas of their own (#1382), added to morePanels like the others.
export const closed = boardPage.dataset.closed === 'true';
const makesBoards = !visiting && companyRoleOf() !== 'viewer';
/**
 * The menu's panels of other areas (#1382, #1383): background, print and export, templates, collections and the calendar link each add one, as
 * { name, title, width (its popover's, when not 354), titleOf() (a nested state's title), back (the panel or step Back
 *   goes to), item() (its menu button, or null), draw(body), open() (read what it shows) }, and a drawing of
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
  // A face opens its person's card (#3702, face-card.js); how many more opens About this board, where they all are.
  facepile.replaceChildren(...shown.map(person => withPhoto(el('button', { type: 'button', class: 'face', title: person.name, 'aria-label': person.name, 'aria-haspopup': 'dialog', 'aria-expanded': 'false', text: initials(person.name),
    onclick: event => openFaceCard(person.id, event.currentTarget) }), person)), ...more > 0 ? [el('button', { type: 'button', class: 'face-more', 'aria-label': t('moreMembers', more), text: `+${more}`, onclick: () => openBoardMenu('about') })] : []);
  facepile.hidden = !members.length;
}
// The watching eye beside the board's name while the person watches the board (#3702, TRELLO-GAPS a/board).
const watchEye = el('span', { class: 'watch-eye', id: 'watch-eye', role: 'img', 'aria-label': t('watchingBoard'), title: t('watchingBoard'), hidden: true }, icon('eye'));
// What a person who may not change the board does next (#3702, CRITIQUE Fix 7): beside Join board on a computer, under
// the head on a phone, for anyone the board is read-only for.
const nextStep = el('p', { class: 'next-step', id: 'next-step', hidden: true });
const drawer = el('aside', { class: 'board-menu', id: 'board-menu', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'board-menu-title', hidden: true });
const closedBanner = el('div', { class: 'closed-banner', id: 'closed-banner', role: 'status', hidden: true });

/** What is drawn from the board's read beside its lists: its name, star, join button, closed banner and open drawer. */
export function drawHead() {
  if (!held.board) return;
  drawBoardTitle();
  drawFacepile();
  watchEye.hidden = !held.board.you?.watching;
  nextStep.hidden = canChange;
  if (!canChange) { nextStep.textContent = editRefusal(); if (!nextStep.isConnected) tools.after(nextStep); }
  starButton.setAttribute('aria-pressed', String(Boolean(held.board.you?.starred)));
  starButton.setAttribute('aria-label', t(held.board.you?.starred ? 'unstarBoard' : 'starBoard'));
  starButton.title = t(held.board.you?.starred ? 'unstarBoard' : 'starBoard');
  starButton.textContent = held.board.you?.starred ? '★' : '☆';
  // A Member of the Company acting as a Member by Company editing joins with one press; they need not ask.
  if (!visiting && !me.member && role === 'member' && !closed) { askButton.remove(); if (!joinButton.isConnected) tools.insertBefore(joinButton, menuButton); }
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
  (drawer.querySelector('.panel-body input, .panel-body textarea, .panel-body .menu-item, .panel-body button') || document.getElementById('board-menu-back'))?.focus();
}
/** The menu stands under the ⋯ that opened it, its end at the button's end, inside the window (design-reference-layout's
 * board menu, `align: 'end'`); on a phone it is the window's width (work-menus.css). */
function placeMenu() {
  if (matchMedia('(max-width: 720px)').matches) { drawer.style.insetInlineEnd = ''; drawer.style.insetBlockStart = ''; return; }
  const at = menuButton.isConnected ? menuButton.getBoundingClientRect() : null;
  if (!at || !at.width) return;
  drawer.style.insetBlockStart = `${Math.round(at.bottom + 4)}px`;
  drawer.style.insetInlineEnd = `${Math.max(8, Math.round(innerWidth - at.right))}px`;
}
/** The menu closed: the panel open in it is told (`closed`), as the Stickers panel lets its held sticker go. */
export function closeBoardMenu() {
  const open = morePanels.find(one => one.name === held.menuPanel);
  held.menuOpen = false; drawer.hidden = true; menuButton.setAttribute('aria-expanded', 'false'); menuButton.focus();
  open?.closed?.();
}
export const showPanel = name => { openBoardMenu(name); };
/** Back one step: a nested state of the open panel where it has one, or the menu. */
function goBack() {
  if (held.menuPanel === 'labels' && labelEditing) { labelsList(); return; }
  const entry = morePanels.find(one => one.name === held.menuPanel);
  if (entry?.back) { if (typeof entry.back === 'function') entry.back(); else showPanel(entry.back); return; }
  showPanel('menu');
}

export function drawBoardMenu() {
  if (!held.menuOpen || !held.board) return;
  const active = document.activeElement && drawer.contains(document.activeElement) ? document.activeElement : null;
  const focused = active?.id || null;
  // A field being typed in keeps where its caret was when the panel is drawn again by a change from elsewhere.
  const caret = active && typeof active.selectionStart === 'number' ? [active.selectionStart, active.selectionEnd] : null;
  const titles = { menu: 'boardMenu', about: 'aboutBoard', visibility: 'changeVisibilityTitle', settings: 'boardSettings', labels: 'labels', activity: 'activityTitle', archived: 'archivedItems', copy: 'copyBoard', close: 'closeBoardQ', delete: 'deleteBoard' };
  if (held.menuPanel === 'labels' && labelEditing) titles.labels = labelEditing.id ? 'editLabelTitle' : 'createLabelTitle';
  const more = morePanels.find(one => one.name === held.menuPanel);
  if (more) titles[more.name] = more.titleOf ? more.titleOf() : more.title;
  // Trello's board menu is 354 wide; its Print and export panel is 304 (#2354).
  // On a phone the menu is the window's width less 16 px (work-menus.css).
  drawer.style.width = matchMedia('(max-width: 720px)').matches ? '' : `${(held.menuPanel === 'menu' ? null : more?.width) ?? 354}px`;
  // The menu's head names the board, with the key that opens it (`]`); a panel's names the panel, after Back
  // (design-reference-layout, board-menus.js panelHead). The menu stays the dialog named Menu for a screen reader.
  const onMenu = held.menuPanel === 'menu';
  if (onMenu) { drawer.removeAttribute('aria-labelledby'); drawer.setAttribute('aria-label', t('boardMenu')); }
  else { drawer.removeAttribute('aria-label'); drawer.setAttribute('aria-labelledby', 'board-menu-title'); }
  drawer.dataset.panel = held.menuPanel;
  const head = el('div', { class: 'panel-head' },
    !onMenu ? el('button', { type: 'button', class: 'back', id: 'board-menu-back', 'aria-label': t('back'), title: t('back'),
      onclick: goBack }, svgIcon('back', 'head-icon')) : el('span', { class: 'head-slot', 'aria-hidden': 'true' }),
    el('h2', { id: 'board-menu-title', tabindex: '-1', dir: onMenu ? 'auto' : null, text: onMenu ? held.board.name : t(titles[held.menuPanel]).replace(/…$/, '') }),
    onMenu ? el('kbd', { class: 'menu-key', 'aria-hidden': 'true', text: ']' }) : null,
    el('button', { type: 'button', class: 'close', 'aria-label': t('close'), title: t('close'), onclick: closeBoardMenu }, svgIcon('close', 'head-icon')));
  const body = el('div', { class: 'panel-body' });
  (more?.draw ?? { menu: drawMenuItems, about: drawAbout, visibility: drawVisibilityPanel, settings: drawSettings, labels: drawLabels, activity: drawActivity, archived: drawArchive, copy: drawCopy, close: drawClose, delete: drawDelete }[held.menuPanel])(body);
  if (held.menuSaid) body.append(el('p', { class: 'share-said', role: 'status', text: held.menuSaid }));
  drawer.replaceChildren(head, body);
  placeMenu();
  if (focused) { const again = document.getElementById(focused); again?.focus(); if (caret && again && typeof again.setSelectionRange === 'function') again.setSelectionRange(...caret); }
}

// The menu's items in Trello's order (#2354): Share; about, visibility, print and export, star; settings, background,
// custom fields; automation, power-ups, labels and a template; activity and archived items; watch, copy,
// email-to-board and close. A panel another area adds (`morePanels`) is dressed as a row here, so each keeps its own
// behaviour and only the look is the menu's. Stickers (#2448) follows Labels, and Report abuse (#2450) ends the menu.
const panelIcons = { export: 'print', fields: 'field', powerUps: 'grid', automation: 'bolt', stickers: 'sticker', fromTemplate: 'template', email: 'mail', calendar: 'calendar', collections: 'rows', report: 'flag' };
const menuPanels = ['background', ...Object.keys(panelIcons)];
function drawMenuItems(body) {
  body.classList.add('menu-list');
  const starred = Boolean(held.board.you?.starred), watching = Boolean(held.board.you?.watching);
  const description = (held.board.description ?? '').replace(/\s+/g, ' ').trim();
  const panelItems = new Map(morePanels.map(one => {
    const made = one.item?.();
    return [one.name, (Array.isArray(made) ? made : [made]).filter(Boolean).map(node => {
      if (!node || node.nodeType !== 1) return node;
      node.classList.add('menu-item');
      if (!node.querySelector('.menu-label')) {
        const label = node.textContent;
        node.replaceChildren(one.name === 'background' ? el('span', { class: 'menu-swatch', 'aria-hidden': 'true' }) : svgIcon(panelIcons[one.name] ?? 'info'),
          el('span', { class: 'menu-label', text: label }));
      }
      return node;
    })];
  }));
  const items = name => panelItems.get(name) ?? [];
  // How many each panel holds, at its row's end, where the board already knows it.
  const hinted = (name, count) => { for (const node of items(name)) if (node?.nodeType === 1 && count && !node.querySelector('.menu-end, .menu-hint')) node.append(menuHint(String(count))); };
  hinted('fields', (held.board.fields ?? []).length);
  const archivedCount = (held.board.archivedCards ?? []).length + (held.board.archivedLists ?? []).length;
  const unlisted = morePanels.filter(one => !menuPanels.includes(one.name)).flatMap(one => items(one.name));
  // The people the Share row ends with, as Trello draws them: up to five faces, then how many more.
  const faces = () => {
    const members = (held.board?.members ?? []).map(personOf);
    const shown = members.length > 5 ? members.slice(0, 5) : members;
    const more = members.length - shown.length;
    const strip = el('span', { class: 'menu-faces', 'aria-hidden': 'true' });
    for (const person of shown) strip.append(el('span', { class: 'menu-face', title: person.name, style: `--face: ${faceColour(person)}`, text: initials(person.name) }));
    if (more > 0) strip.append(el('span', { class: 'menu-face-more', text: `+${more}` }));
    return strip;
  };
  const share = !visiting ? menuRow('menu-share', svgIcon('share'), t('share'), { end: faces(), onclick: () => { closeBoardMenu(); showShare(); } }) : null;
  const star = menuRow('menu-star', svgIcon('star'), t('menuStarred'), { end: menuSwitch(), attrs: { role: 'switch', 'aria-checked': String(starred) }, onclick: () => toggleStar() });
  if (starred) star.classList.add('is-starred');
  const groups = [
    [share],
    [menuRow('menu-about', svgIcon('info'), t('aboutBoard'), { hint: description ? `${description.slice(0, 40)}${description.length > 40 ? '…' : ''}` : t('aboutSub'), onclick: () => showPanel('about') }),
      menuRow('menu-visibility', svgIcon(visibilityIcon()), t('visibility'), { hint: visibilityWord(held.visibility), onclick: () => showPanel('visibility') }),
      ...items('export'), star],
    [menuRow('menu-settings', svgIcon('gear'), t('boardSettings'), { onclick: () => showPanel('settings') }),
      ...items('background'), ...items('fields')],
    [...items('automation'), ...items('powerUps'), menuRow('menu-labels', svgIcon('tag'), t('labels'), { hint: held.board.labels.length ? String(held.board.labels.length) : null, onclick: () => showPanel('labels') }),
      ...items('stickers'), ...items('fromTemplate'), ...items('calendar'), ...items('collections'), ...unlisted],
    [menuRow('menu-activity', svgIcon('clock'), t('activityTitle'), { onclick: () => showPanel('activity') }),
      menuRow('menu-archived', svgIcon('archive'), t('archivedItems'), { hint: archivedCount ? String(archivedCount) : null, onclick: () => showPanel('archived') })],
    [menuRow('menu-watch', svgIcon('eye'), t('watchBoard'), { attrs: { role: 'switch', 'aria-checked': String(watching) }, end: menuSwitch(), onclick: () => toggleWatch() }),
      makesBoards ? menuRow('menu-copy', svgIcon('copy'), t('copyBoard'), { onclick: () => showPanel('copy') }) : null,
      ...items('email'),
      isAdmin && !closed ? menuRow('menu-close', svgIcon('close'), t('closeBoard'), { onclick: () => showPanel('close') }) : null,
      isAdmin && closed ? menuRow('menu-reopen', svgIcon('archive'), t('reopenBoard'), { onclick: () => reopen() }) : null],
    [...items('report')],
  ];
  groups.map(group => group.filter(Boolean)).filter(group => group.length).forEach((group, index) => {
    if (index) body.append(el('div', { class: 'menu-sep', role: 'separator' }));
    body.append(...group);
  });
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
  body.classList.add('about-board');
  const admins = people ? people.members.filter(one => one.role === 'admin') : null;
  const when = new Intl.DateTimeFormat(document.documentElement.lang, { dateStyle: 'medium' }).format(new Date(held.board.madeAt));
  body.append(el('p', { class: 'about-made', text: t('madeBy', held.board.madeBy?.name ?? '…', when) }),
    el('h3', { text: t('boardAdmins') }),
    admins ? el('ul', { class: 'people about-admins' }, admins.map(one => el('li', {}, el('span', { class: 'about-face', 'aria-hidden': 'true', style: `--face: ${faceColour(one)}`, text: initials(one.name) }), el('bdi', { text: one.name })))) : el('p', { class: 'empty', text: '…' }),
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
  body.classList.add('visibility-panel');
  if (!isAdmin || closed) { body.append(el('p', { class: 'note', text: visibilityWord(held.visibility) }), el('p', { class: 'note', text: t(`visibility${held.visibility[0].toUpperCase()}${held.visibility.slice(1)}Said`) })); return; }
  body.append(el('div', { role: 'radiogroup', class: 'choices', 'aria-label': t('visibility') }, ['private', 'company', 'public'].map(one => el('button', { type: 'button', role: 'radio', id: `menu-visibility-${one}`,
    'aria-checked': String(one === held.visibility), disabled: held.savingVisibility, onclick: async () => { await changeVisibility(one); drawBoardMenu(); } },
  el('span', { class: 'choice-icon' }, svgIcon(one === 'private' ? 'private' : one === 'company' ? 'people' : 'public')),
  el('span', { class: 'choice-words' }, el('strong', { text: visibilityWord(one) }), el('span', { text: t(`visibility${one[0].toUpperCase()}${one.slice(1)}Said`) })),
  one === held.visibility ? el('span', { class: 'choice-check' }, svgIcon('check', 'menu-check')) : null))));
}

// Settings: everyone who reads the board sees them; its Admins change them, each saved as it is chosen.
function drawSettings(body) {
  body.classList.add('board-settings');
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
    // Off, it says how to choose one (design-reference-layout), never the bare `false` it once appended.
    held.board.features?.cardAging ? choices('cardAging', ['fade', 'wear']) : el('p', { class: 'note', id: 'setting-aging-off', text: t('agingOffSaid') }));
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
  body.classList.add('board-archive');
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
  body.classList.add('board-copy');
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
    try {
      let made = await api('POST', `boards/${boardId}/copy`, { name: named, ...(chose ? { visibility: chose } : {}), cards: keep.checked });
      // Saved with its answer cut (#3618): the copy is the board its 201 named in its header.
      if (cutShort(made)) made = { id: madeOf(made) };
      if (made.id) { location.href = new URL(`b/${made.id}`, document.baseURI).href; return; }
      held.menuSaid = t('boardMadeUnseen', named); drawBoardMenu();
    } catch (error) { held.menuSaid = failedWith(error); drawBoardMenu(); }
  };
  name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); go(); } });
  body.append(el('label', { for: 'copy-board-name', text: t('boardName') }), name, el('label', { for: 'copy-board-visibility', text: t('visibility') }), seen,
    el('label', { class: 'toggle' }, keep, el('span', { text: t('keepCards') })), el('p', { class: 'note', text: t('copyBoardSaid') }),
    el('button', { type: 'button', class: 'primary', id: 'copy-board-button', text: t('copyBoardButton'), onclick: go }));
}
// Close board, with a word of what it does; a closed board is reopened or deleted for good from its banner or here.
function drawClose(body) {
  body.classList.add('board-close');
  body.append(el('p', { class: 'note', text: t('closeBoardSaid') }), el('button', { type: 'button', class: 'danger', id: 'close-board-button', text: t('closeBoardButton'), onclick: async () => {
    const made = await write('PATCH', `boards/${boardId}`, { closed: true });
    if (made) location.reload(); else { held.menuSaid = t('saveFailed'); drawBoardMenu(); }
  } }));
}
function drawDelete(body) {
  body.classList.add('board-close');
  body.append(el('p', { class: 'note', text: t('deleteBoardSaid') }), el('button', { type: 'button', class: 'danger', id: 'delete-board-button', text: t('deleteBoardButton'), onclick: async () => {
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
    // The board's name, then the switcher of boards (B) as its chevron, the watching eye and the star (#3702,
    // design-reference-layout: the board name opens the switcher).
    title.after(switcherButton, watchEye, starButton);
    tools.prepend(facepile);
    tools.append(menuButton);
    // Inside gtmworks's Work page the board's head is the page's one row (#3702): the Add-on's own top bar is not drawn,
    // and what it holds that gtmworks's frame does not (Create, the bell, the information menu) ends this row.
    if (inWork) boardPage.querySelector('.board-head').append(...['tb-create', 'bell', 'tb-info']
      .map(id => document.getElementById(id)).filter(Boolean).map(found => found.closest('.bell-place') ?? found));
    boardPage.append(drawer);
    // The switcher is the page's own popover, not the board's: it must open also when the board's panel is closed (#2359).
    document.body.append(switcher);
  }
  boardPage.querySelector('.board-head').after(closedBanner);

  // A press outside the drawer or the switcher closes it; Escape too, the drawer's panel first going back to its menu.
  document.addEventListener('pointerdown', event => {
    if (!switcher.hidden && !event.target.closest('.switcher, .switcher-button')) closeSwitcher();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented) return;
    if (!switcher.hidden) { event.preventDefault(); closeSwitcher({ focus: true }); }
    else if (held.menuOpen && drawer.contains(document.activeElement) && document.activeElement?.tagName !== 'SELECT') {
      event.preventDefault();
      if (confirmDelete) { confirmDelete = null; drawBoardMenu(); }
      else if (held.menuPanel === 'labels' && labelEditing) labelsList();
      else if (held.menuPanel !== 'menu') goBack();
      else closeBoardMenu();
    }
  });
  if (closed) say(t('boardClosedSaid'));

  if (!canChange) say(editRefusal());
}
