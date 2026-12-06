import { canChange, colourOf, el, locale, rtl, say, t } from './shared.js';
import { idle, write } from './board.js';
import { draw, warnPast } from './lists.js';
import { localDate, openCard, saveCard, zone } from './card.js';
import { saved } from './changes.js';
import { day } from './activity-words.js';
import { held } from './state.js';

// The Calendar view (#1387, spec #1365 story 70): the board's Plan cards on the days they are due and its checklist items
// on theirs, by month or by week, with Previous, Next and Today. A Member drags a card to another day, or presses Alt and
// an arrow on it, and its due date moves there at the same time of day, its start by as much; a card opens from its day,
// and an item opens its card. A Member adds a card on a day: named, put at the end of the list chosen, due that day at
// noon. Days are the person's own, in their time zone, and a week starts on the day their language's region starts it.
/** What the Calendar shows: a month or a week, the day it is shown around, the day whose every card is shown, and the day a card is being added on. */
Object.assign(held, { calendar: { mode: 'month', around: new Date(), expanded: null, adding: null, draft: '', addList: null, focusComposer: false } });
/** How many entries a day of a month shows before "+ n more". */
const shownInMonth = 3;
/** The noon of a day, the time a card added on it is due. */
const noon = 12;

/** The weekday a week starts on (0 Sunday … 6 Saturday), as the person's language's region starts it. */
const firstDay = (() => { try { const info = new Intl.Locale(locale); const week = info.getWeekInfo?.() ?? info.weekInfo; return week?.firstDay ? week.firstDay % 7 : 0; } catch { return 0; } })();
const atMidnight = at => new Date(at.getFullYear(), at.getMonth(), at.getDate());
const addDays = (at, days) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + days);
const weekStart = at => addDays(atMidnight(at), -((at.getDay() - firstDay + 7) % 7));
/** The days the Calendar shows: whole weeks over the month, or the one week. */
function daysShown() {
  const { mode, around } = held.calendar;
  if (mode === 'week') return Array.from({ length: 7 }, (_, index) => addDays(weekStart(around), index));
  const first = new Date(around.getFullYear(), around.getMonth(), 1), last = new Date(around.getFullYear(), around.getMonth() + 1, 0);
  const days = [];
  for (let at = weekStart(first); at <= last || days.length % 7; at = addDays(at, 1)) days.push(at);
  return days;
}
const fullDay = at => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(at);
function titleOf(days) {
  if (held.calendar.mode === 'month') return new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(held.calendar.around);
  const format = new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' });
  return format.formatRange ? format.formatRange(days[0], days[6]) : `${format.format(days[0])} – ${format.format(days[6])}`;
}
/** Shown a step earlier or later: a month or a week; or around today. */
function step(by) {
  const { mode, around } = held.calendar;
  held.calendar.around = by === 0 ? new Date() : mode === 'month' ? new Date(around.getFullYear(), around.getMonth() + by, 1) : addDays(around, 7 * by);
  held.calendar.expanded = null;
  draw();
}

/** What falls on each day shown: the cards due on it, by their time, then the checklist items due on it. */
function entriesByDay() {
  const byDay = new Map();
  const put = (iso, entry) => { const key = localDate(new Date(iso)); if (!byDay.has(key)) byDay.set(key, []); byDay.get(key).push(entry); };
  const cards = held.board.lists.flatMap(list => list.cards.filter(card => !card.mirrorOf));
  for (const card of [...cards].filter(card => card.due).sort((one, other) => Date.parse(one.due) - Date.parse(other.due))) put(card.due, { card });
  for (const card of cards) for (const checklist of card.checklists ?? []) for (const item of checklist.items) if (item.due) put(item.due, { card, item });
  return byDay;
}

/**
 * A card's due date moved to another day at the same time of day, its start by as much; a due date moved is no longer
 * done, as the dates popover's is (store/cards.mjs).
 */
function moveDue(card, key) {
  const due = new Date(card.due), [year, month, date] = key.split('-').map(Number);
  const moved = new Date(due);
  moved.setFullYear(year, month - 1, date);
  const by = moved.getTime() - due.getTime();
  if (!by || card.id.startsWith('pending-')) return;
  card.due = moved.toISOString();
  if (card.start) card.start = new Date(Date.parse(card.start) + by).toISOString();
  card.complete = false;
  draw();
  saveCard(card, '', 'PATCH', { dates: { start: card.start, due: card.due, repeat: card.repeat, reminder: card.reminder, zone } });
  say(t('dueMovedTo', card.name, day(card.due)));
}
/** A card carried by the pointer to another day, and its due date moved to the day it is let go on. */
function dragCard(event, card, chip) {
  if (event.button !== 0 || event.pointerType === 'touch') return;
  const startX = event.clientX, startY = event.clientY;
  let ghost = null, over = null;
  const follow = moved => {
    if (!ghost) {
      if (Math.hypot(moved.clientX - startX, moved.clientY - startY) < 5 || !chip.isConnected) return;
      const box = chip.getBoundingClientRect();
      ghost = chip.cloneNode(true);
      ghost.removeAttribute('data-key');
      ghost.classList.add('ghost');
      ghost.style.width = `${box.width}px`;
      document.body.append(ghost);
      chip.classList.add('is-drag-src');
      document.body.classList.add('dragging');
      held.dragging = true;
    }
    ghost.style.transform = `translate(${moved.clientX}px, ${moved.clientY}px)`;
    over?.classList.remove('drop-here');
    over = document.elementsFromPoint(moved.clientX, moved.clientY).find(one => one.matches?.('[data-day]')) ?? null;
    over?.classList.add('drop-here');
  };
  const end = ended => {
    window.removeEventListener('pointermove', follow);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    if (!ghost) return;
    ghost.remove();
    over?.classList.remove('drop-here');
    document.body.classList.remove('dragging');
    held.dragging = false;
    // Others' changes held while it was dragged, once the move is on its way.
    queueMicrotask(idle);
    held.dragged = true;
    setTimeout(() => { held.dragged = false; });
    if (ended.type === 'pointercancel' || !over) { draw(); return; }
    if (over.dataset.day === localDate(new Date(card.due))) draw(); else moveDue(card, over.dataset.day);
  };
  window.addEventListener('pointermove', follow);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

/** A card added on a day, from its composer: at the end of the list chosen, due that day at noon. */
function addOnDay(key, name) {
  const list = held.board.lists.find(one => one.id === held.calendar.addList) ?? held.board.lists[0];
  if (!list) return;
  const [year, month, date] = key.split('-').map(Number);
  const due = new Date(year, month - 1, date, noon).toISOString();
  const card = { id: `pending-${++held.pending}`, list: list.id, name, start: null, due, complete: false, repeat: null, reminder: null, description: '', members: [], labels: [],
    checklists: [], attachments: [], cover: null, stickers: [], number: null, template: false, mirrorOf: null, voters: [], fields: {}, comments: 0 };
  list.cards.push(card);
  warnPast(list);
  held.calendar.draft = '';
  draw();
  write('POST', () => `lists/${list.id}/cards`, { name, at: 'end', due }).then(made => { if (made) saved(card, made, 'card'); });
}
function drawComposer(key) {
  const name = el('input', { type: 'text', class: 'day-name', 'data-key': `add-name-${key}`, dir: 'auto', maxlength: '16384', 'aria-label': t('cardName'), value: held.calendar.draft,
    oninput: event => { held.calendar.draft = event.target.value; } });
  const lists = el('select', { 'data-key': `add-list-${key}`, 'aria-label': t('list'), onchange: event => { held.calendar.addList = event.target.value; } },
    held.board.lists.map(list => el('option', { value: list.id, dir: 'auto', selected: list.id === held.calendar.addList, text: list.name })));
  const close = () => { held.calendar.adding = null; held.calendar.draft = ''; draw(); };
  const add = () => {
    const typed = name.value.replace(/\s*[\r\n]+\s*/g, ' ').trim();
    if (!typed) { name.focus(); return; }
    addOnDay(key, typed);
  };
  name.addEventListener('keydown', event => {
    if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); add(); }
    else if (event.key === 'Escape') { event.preventDefault(); close(); }
  });
  // Opened by its day's button, the composer takes the keyboard; drawn again for anyone's change, it keeps it where it is.
  if (held.calendar.focusComposer) { held.calendar.focusComposer = false; queueMicrotask(() => name.focus()); }
  return el('form', { class: 'day-composer', onsubmit: event => { event.preventDefault(); add(); } }, name, lists,
    el('div', { class: 'row' }, el('button', { type: 'submit', class: 'primary', 'data-key': `add-button-${key}`, text: t('addCardButton') }),
      el('button', { type: 'button', class: 'close', 'aria-label': t('cancel'), text: '×', onclick: close })));
}

/** An entry of a day: a card, which opens and a Member moves, or a checklist item, which opens its card. */
function drawEntry({ card, item }) {
  if (item) {
    return el('li', {}, el('button', { type: 'button', class: `cal-item${item.checked ? ' done' : ''}`, 'data-key': `item-${item.id}`, dir: 'auto',
      'aria-label': t('itemOfCard', item.name, card.name), title: t('itemOfCard', item.name, card.name), onclick: () => openCard(card.id) },
    el('span', { 'aria-hidden': 'true', text: item.checked ? '☑ ' : '☐ ' }), item.name));
  }
  const labels = held.board.labels.filter(label => card.labels?.includes(label.id));
  const chip = el('button', { type: 'button', class: `cal-card${card.complete ? ' done' : ''}`, 'data-key': `card-${card.id}`, 'data-card-id': card.id, dir: 'auto',
    'aria-label': t('openCard', card.name), title: canChange ? t('dayMoveHint') : undefined,
    onclick: () => { if (!held.dragged) openCard(card.id); },
    onkeydown: event => {
      if (!canChange || !event.altKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
      event.preventDefault();
      const days = { ArrowUp: -7, ArrowDown: 7, ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1 }[event.key];
      moveDue(card, localDate(addDays(new Date(card.due), days)));
    } },
  labels.length ? el('span', { class: 'cal-labels', 'aria-hidden': 'true' }, labels.map(label => el('span', { class: 'cal-label', style: `--label: ${colourOf(label.colour).value}` }))) : null,
  el('span', { text: card.name }));
  if (canChange) chip.addEventListener('pointerdown', event => dragCard(event, card, chip));
  return el('li', {}, chip);
}

/** The board as a calendar. */
export function drawCalendar() {
  const days = daysShown(), byDay = entriesByDay(), calendar = held.calendar;
  const today = localDate(new Date()), month = calendar.around.getMonth();
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const modes = ['month', 'week'].map(mode => el('button', { type: 'button', 'data-key': `mode-${mode}`, 'aria-pressed': String(calendar.mode === mode),
    text: t(mode === 'month' ? 'calendarMonth' : 'calendarWeek'), onclick: () => { calendar.mode = mode; calendar.expanded = null; draw(); } }));
  const adds = canChange && held.board.lists.length > 0;
  const cells = days.map(at => {
    const key = localDate(at), entries = byDay.get(key) ?? [];
    const all = calendar.mode === 'week' || calendar.expanded === key || entries.length <= shownInMonth;
    const shown = all ? entries : entries.slice(0, shownInMonth - 1);
    return el('li', { class: `day${key === today ? ' today' : ''}${calendar.mode === 'month' && at.getMonth() !== month ? ' other-month' : ''}`, 'data-day': key, 'aria-label': fullDay(at) },
      el('div', { class: 'day-head' },
        el('span', { class: 'day-number', 'aria-current': key === today ? 'date' : undefined, text: new Intl.DateTimeFormat(locale, { day: 'numeric' }).format(at) }),
        adds && el('button', { type: 'button', class: 'day-add', 'data-key': `add-${key}`, 'aria-label': t('addOnDay', fullDay(at)), title: t('addOnDay', fullDay(at)), text: '+',
          onclick: () => { calendar.adding = key; calendar.draft = ''; calendar.focusComposer = true; draw(); } })),
      entries.length ? el('ul', { class: 'day-entries' }, shown.map(drawEntry)) : null,
      !all ? el('button', { type: 'button', class: 'day-more', 'data-key': `more-${key}`, text: t('moreOnDay', String(entries.length - shown.length)), onclick: () => { calendar.expanded = key; draw(); } })
        : calendar.expanded === key && calendar.mode === 'month' ? el('button', { type: 'button', class: 'day-more', 'data-key': `more-${key}`, text: t('fewerOnDay'), onclick: () => { calendar.expanded = null; draw(); } }) : null,
      calendar.adding === key && adds ? drawComposer(key) : null);
  });
  return el('section', { class: `calendar-view ${calendar.mode}`, 'aria-labelledby': 'calendar-title' },
    el('div', { class: 'calendar-head' },
      el('div', { class: 'row' },
        el('button', { type: 'button', 'data-key': 'previous', text: t('previous'), onclick: () => step(-1) }),
        el('button', { type: 'button', 'data-key': 'today', text: t('plannerToday'), onclick: () => step(0) }),
        el('button', { type: 'button', 'data-key': 'next', text: t('next'), onclick: () => step(1) })),
      el('h2', { id: 'calendar-title', 'aria-live': 'polite', text: titleOf(days) }),
      el('div', { class: 'row calendar-modes', role: 'group', 'aria-label': t('calendarShows') }, modes)),
    canChange && !held.board.lists.length ? el('p', { class: 'note', text: t('addListFirst') }) : null,
    el('ol', { class: 'weekdays', 'aria-hidden': 'true' }, days.slice(0, 7).map(at => el('li', { text: weekday.format(at) }))),
    el('ol', { class: 'calendar-days' }, cells));
}
