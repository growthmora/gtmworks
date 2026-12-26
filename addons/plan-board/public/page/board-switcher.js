import { readOrder } from './read-order.js';
import { api, el, failedWith, notice, t } from './shared.js';
import { boardId, write } from './board.js';
import { held } from './state.js';
import { visibilityWord } from './activity-words.js';
import { icon } from './plan-icons.js';
import { makesBoards, openCreateBoard } from './create-board.js';
import { drawHead } from './board-menu.js';
import { holds } from '../folded.mjs';
import { named } from '../meant.mjs';

/** The board's star beside its name and the Switch boards popover (#2359), split from the board menu (#2354): the menu draws its Star row with `toggleStar`. */

// The star beside its name, and the Boards switcher: the person's boards.
export const starButton = el('button', { type: 'button', class: 'star-button', id: 'star-button', 'aria-pressed': 'false', onclick: () => toggleStar() });
// Trello's Switch boards (#2359): its search, its starred boards, its Recent boards (the boards the person viewed lately,
// as Home reads them) and Your Workspaces (#2598: a Workspace is a Company in gtmworks, so the person's Company and its
// boards), each with its background, its name and its own star, and the ways to all the boards and to a new one, which opens
// the Create board form over the board (#4547). The board's name opens it (board-name.js), and B. Every
// board listed is one the person may see: the store reads them so (store/boards.mjs, store/home.mjs recent).
export const switcher = el('div', { class: 'switcher', id: 'switcher', role: 'dialog', 'aria-label': t('switchBoards'), hidden: true });
/** The boards the switcher draws (null while they are read, false when they could not be) and what had the focus as it opened. */
let switcherBoards = null, switcherOpener = null;
const nameButton = () => document.getElementById('switcher-button');
/** The boards the person viewed lately, and their Company's name, read with the boards (#2598). */
let switcherRecent = [], switcherCompany = '';
// The stars' saves, which the switcher waits for: a star is drawn at the press, and a boards read made before its save is
// answered lists it last, unstarred (#2056, #2177).
let starSave = Promise.resolve();
/**
 * A board's star saved. This board's own is a write of the board as any other (board.js `write`), so a read of the board
 * asked before the press never takes it back (#4455); another board's is no part of this board, and its save goes on its own.
 * It writes no activity (`changes: 0`). @returns {Promise<unknown>} null when it was refused, which is said
 */
function saveStar(id, starred) {
  const path = `boards/${id}/star`, before = starSave;
  const save = id === boardId ? write('PUT', path, { starred }, { changes: 0 })
    : before.then(() => api('PUT', path, { starred })).catch(error => { notice(failedWith(error)); return null; });
  starSave = Promise.all([before, save]).then(() => {});
  return save;
}
export async function toggleStar() {
  if (!held.board) return;
  const starred = !held.board.you.starred;
  held.board.you.starred = starred;
  drawHead();
  // The board may have been read again and let go while the save was on its way, and a later press is a newer choice.
  if (!await saveStar(boardId, starred) && held.board?.you.starred === starred) { held.board.you.starred = !starred; drawHead(); }
}
/**
 * The switcher opened, or closed when it is open. Its search has the focus at once, so what is typed while the boards are
 * read is a search and no shortcut of the board's. @param {HTMLElement|null} [from] what the focus goes back to
 */
const boardReads = readOrder();
export async function toggleSwitcher(from = nameButton()) {
  if (!switcher.hidden) { closeSwitcher({ focus: true }); return; }
  switcherOpener = from;
  switcher.hidden = false;
  nameButton()?.setAttribute('aria-expanded', 'true');
  switcherBoards = null;
  drawSwitcher();
  positionSwitcher();
  search.focus();
  try {
    await starSave;
    const taken = await boardReads.take(() => Promise.all([api('GET', 'boards'), api('GET', 'me/recent-boards').catch(() => ({ company: '', boards: [] }))]));
    if (!taken) return;
    const [boards, recent] = taken.answer;
    // An answer cut on its way holds no list: said as one that could not be read.
    if (!Array.isArray(boards)) throw new Error('no boards');
    switcherBoards = boards;
    switcherRecent = recent.boards.map(one => one.id);
    switcherCompany = recent.company;
  } catch { switcherBoards = false; }
  drawBoards();
  positionSwitcher();
}
/** Closes the switcher, its button saying so; Escape puts the keyboard back on what opened it. */
export function closeSwitcher({ focus = false } = {}) {
  switcher.hidden = true;
  nameButton()?.setAttribute('aria-expanded', 'false');
  if (focus) (switcherOpener?.isConnected ? switcherOpener : nameButton())?.focus();
}
// The search keeps its place while the boards under it are drawn again. Down goes from it to the first board and on
// through them, Up back, and Enter opens the first board a search found.
const search = el('input', { id: 'switch-q', type: 'search', dir: 'auto', autocomplete: 'off', placeholder: t('switchSearch'), oninput: () => drawBoards() });
const list = el('div', { class: 'switch-body' });
const boardLinks = () => [...list.querySelectorAll('.switch-board')];
switcher.addEventListener('keydown', event => {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
  if (event.key === 'Enter' && event.target === search) { event.preventDefault(); if (search.value.trim()) boardLinks()[0]?.click(); return; }
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
  const stops = [search, ...boardLinks()], at = stops.indexOf(event.target.closest('.switch-row')?.querySelector('.switch-board') ?? event.target);
  if (at < 0) return;
  event.preventDefault();
  stops[Math.max(0, Math.min(stops.length - 1, at + (event.key === 'ArrowDown' ? 1 : -1)))].focus();
});
/** The switcher as it opens: its head, its empty search, the boards, and the ways to all of them and to a new one. */
function drawSwitcher() {
  search.value = '';
  drawBoards();
  switcher.replaceChildren(
    el('div', { class: 'switch-head' }, el('h2', { text: t('switchBoards') }), el('button', { type: 'button', class: 'switch-close', 'aria-label': t('close'), onclick: () => closeSwitcher({ focus: true }) }, icon('close'))),
    el('div', { class: 'switch-search' }, el('label', { class: 'visually-hidden', for: 'switch-q', text: t('switchSearch') }), search),
    list,
    el('div', { class: 'switch-foot' },
      el('a', { href: './', class: 'switch-link' }, icon('boards'), t('allBoards')),
      makesBoards ? el('button', { type: 'button', class: 'switch-link', id: 'switch-create-board', 'aria-haspopup': 'dialog', onclick: () => { closeSwitcher({ focus: true }); openCreateBoard(nameButton()); } }, icon('plus'), t('createBoard')) : null));
}
/**
 * The switcher's boards: the starred ones, the recent ones, then the Company's, each a row with its background, its name and
 * its visibility (or that it is the board open), and its star. The word typed keeps the list to the boards it names.
 * Drawn again under a person who is on one of its rows, it leaves them on that board's row and part, counted from the end,
 * where a new star moves nothing. It never takes the focus from anywhere else: a star's save lands while its person types.
 */
function drawBoards() {
  const part = ['.switch-star', '.switch-board'].find(one => list.contains(document.activeElement) && document.activeElement.matches(one));
  const board = part && document.activeElement.closest('.switch-row').dataset.row;
  const rows = () => [...list.querySelectorAll(`.switch-row[data-row="${board}"]`)].reverse();
  const place = part ? rows().indexOf(document.activeElement.closest('.switch-row')) : -1;
  drawRows();
  if (part) (rows()[place] ?? rows()[0])?.querySelector(part).focus({ preventScroll: true });
}
function drawRows() {
  if (!switcherBoards) { list.replaceChildren(el('p', { class: 'empty', text: switcherBoards === false ? t('loadFailed') : '…' })); return; }
  const found = named(switcherBoards, search.value, (one, words) => holds(one.name, words));
  const starred = found.filter(one => one.starred);
  // Recent boards in the order they were viewed, each of them a board the list read now holds (so its star is current).
  const recent = switcherRecent.map(id => found.find(one => one.id === id)).filter(Boolean);
  const row = one => el('div', { class: 'switch-row', 'data-row': one.id },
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
  if (found.length) {
    const name = switcherCompany || t('workspaceWord');
    body.push(el('div', { class: 'sec-h', text: t('yourWorkspaces') }),
      el('div', { class: 'switch-ws' }, el('span', { class: 'switch-ws-tile', 'aria-hidden': 'true', text: [...name][0]?.toLocaleUpperCase() ?? '' }), el('span', { dir: 'auto', text: name })),
      ...found.map(row));
  }
  list.replaceChildren(...body);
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
  drawBoards();
  if (!await saveStar(board.id, starred)) {
    // A later press of the same star is a newer choice and stays; this one puts both copies back when it is still last.
    if (board.starred === starred) {
      board.starred = was;
      if (current && held.board) { held.board.you.starred = before; drawHead(); }
      drawBoards();
    }
    return;
  }
  // A list asked before the star was saved, by the switcher as it opened, never takes the star back.
  boardReads.fence();
  try { const taken = await boardReads.take(() => api('GET', 'boards')); if (taken) switcherBoards = taken.answer; } catch { /* the boards shown stay */ }
  drawBoards();
}
/** The switcher under the board's name, with room for its own height there. */
function positionSwitcher() {
  const at = (nameButton() ?? document.querySelector('.board-head')).getBoundingClientRect();
  switcher.style.insetBlockStart = switcher.style.insetBlockEnd = '';
  switcher.style.left = `${Math.max(8, Math.min(window.innerWidth - switcher.offsetWidth - 8, at.left))}px`;
  const room = window.innerHeight - at.bottom - 12;
  switcher.style.maxHeight = `${Math.max(120, room)}px`;
  switcher.style.insetBlockStart = `${at.bottom + 4}px`;
}
