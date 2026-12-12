import { api, el, failedWith, rtl, say, t } from './shared.js';
import { boardId } from './board.js';
import { held } from './state.js';
import { visibilityWord } from './activity-words.js';
import { icon } from './plan-icons.js';
import { drawHead } from './board-menu.js';

/** The board's star beside its name and the Switch boards popover (#2359), split from the board menu (#2354): the menu draws its Star row with `toggleStar`. */

// The star beside its name, and the Boards switcher: the person's boards, their starred ones first.
export const starButton = el('button', { type: 'button', class: 'star-button', id: 'star-button', 'aria-pressed': 'false', onclick: () => toggleStar() });
export const switcherButton = el('button', { type: 'button', class: 'switcher-button', id: 'switcher-button', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-controls': 'switcher',
  'aria-label': t('boardsSwitcher'), title: t('boardsSwitcher'), text: '▦',
  onclick: () => toggleSwitcher() });
// Trello's Switch boards (#2359): its search, its starred boards, its Recent boards (the boards the person viewed lately,
// as Home reads them) and Your Workspaces (#2598: a Workspace is a Company in gtmworks, so the person's Company and its
// boards), each with its background, its name and its own star, and the ways to all the boards and to a new one. Every
// board listed is one the person may see: the store reads them so (store/boards.mjs, store/home.mjs recent).
export const switcher = el('div', { class: 'switcher', id: 'switcher', role: 'dialog', 'aria-label': t('switchBoards'), hidden: true });
/** The boards the switcher draws, the word typed in it, and the control that opened it. */
let switcherBoards = [], switcherQuery = '', switcherOpener = null;
/** The boards the person viewed lately, and their Company's name, read with the boards (#2598). */
let switcherRecent = [], switcherCompany = '';
// The star's own save, which the switcher waits for: the star is drawn at the press, and a boards read made before its
// save is answered lists it last, unstarred (#2056, #2177).
let starSave = Promise.resolve();
export async function toggleStar() {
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
    const [boards, recent] = await Promise.all([api('GET', 'boards'), api('GET', 'me/recent-boards').catch(() => ({ company: '', boards: [] }))]);
    switcherBoards = boards;
    switcherRecent = recent.boards.map(one => one.id);
    switcherCompany = recent.company;
    drawSwitcher();
    positionSwitcher(fromBar);
    switcher.querySelector('.switch-search input')?.focus();
  } catch { switcher.replaceChildren(el('p', { class: 'empty', text: t('loadFailed') })); positionSwitcher(fromBar); }
}
/** Closes the switcher, its button saying so; Escape puts the keyboard back on the control that opened it. */
export function closeSwitcher({ focus = false } = {}) {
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
  const starred = found.filter(one => one.starred);
  // Recent boards in the order they were viewed, each of them a board the list read now holds (so its star is current).
  const recent = switcherRecent.map(id => found.find(one => one.id === id)).filter(Boolean);
  // Your Workspaces: the Company's boards, its templates and no one's Drawer.
  const workspace = found.filter(one => !one.drawer);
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
  if (recent.length) body.push(...section(t('switchRecent'), recent));
  if (workspace.length) {
    const name = switcherCompany || t('workspaceWord');
    body.push(el('div', { class: 'sec-h', text: t('yourWorkspaces') }),
      el('div', { class: 'switch-ws' }, el('span', { class: 'switch-ws-tile', 'aria-hidden': 'true', text: [...name][0]?.toLocaleUpperCase() ?? '' }), el('span', { dir: 'auto', text: name })),
      ...workspace.map(row));
  }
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
