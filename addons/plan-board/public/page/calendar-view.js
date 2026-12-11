import { canChange, canvas, colourOf, el, locale, rtl, say, t } from './shared.js';
import { idle, write } from './board.js';
import { draw, drawShownView, toggleComplete, warnPast } from './lists.js';
import { initials, localDate, openCard, personOf, saveCard, saveDates, zone } from './card.js';
import { saved } from './changes.js';
import { day } from './activity-words.js';
import { shown } from './filter.js';
import { held } from './state.js';
import { scrollNearEdges, whenHeld } from './touch-drag.js';

// The Calendar view (#1387, spec #1365 story 70): the board's Plan cards the filter shows (#1390) on the days they are
// due and their checklist items on theirs, by month or by week, with Previous, Next and Today. A Member drags a card to
// another day, or presses Alt and an arrow on it, and its due date moves there at the same time of day, its start by as
// much; a card opens from its day,
// and an item opens its card. A Member adds a card on a day: named, put at the end of the list chosen, due that day at
// noon. Days are the person's own, in their time zone, and a week starts on Sunday, in Arabic as in English. A card on its
// day shows its labels, name, a box marking it complete and its members' faces; an item its tick box, its text, its card's
// name and its member. A day of a month with more than three shows three, and Show all.
/** What the Calendar shows: a month or a week, the day it is shown around, the day whose every card is shown, and the day a card is being added on. */
Object.assign(held, { calendar: { mode: 'month', around: new Date(), expanded: null, adding: null, draft: '', addList: null, focusComposer: false } });
/** How many entries a day of a month shows before "+ n more". */
const shownInMonth = 3;
/** The noon of a day, the time a card added on it is due. */
const noon = 12;

/** The weekday a week starts on: Sunday, as the reading records it and as the Egyptian week starts. */
const firstDay = 0;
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

/** What falls on each day shown: the cards the filter shows that are due on it, by their time, then their checklist items. */
function entriesByDay() {
  const byDay = new Map();
  const put = (iso, entry) => { const key = localDate(new Date(iso)); if (!byDay.has(key)) byDay.set(key, []); byDay.get(key).push(entry); };
  // A card the board's filter hides is not drawn here, and neither is a checklist item of one (#1390).
  const cards = held.board.lists.flatMap(list => list.cards.filter(card => !card.mirrorOf && shown(card)));
  for (const card of [...cards].filter(card => card.due).sort((one, other) => Date.parse(one.due) - Date.parse(other.due))) put(card.due, { card });
  for (const card of cards) for (const checklist of card.checklists ?? []) for (const item of checklist.items) if (item.due) put(item.due, { card, item });
  return byDay;
}

/**
 * A card's due date moved to another day at the same time of day, its start by as much; a due date moved is no longer
 * done, as the dates popover's is (store/cards.mjs). `seen` is the card's dates when the move began, so one made for an
 * occurrence a completion has moved on from — during a drag, or before it — changes nothing (#1881).
 */
function moveDue(card, key, seen) {
  const due = new Date(seen.due), [year, month, date] = key.split('-').map(Number);
  const moved = new Date(due);
  moved.setFullYear(year, month - 1, date);
  const by = moved.getTime() - due.getTime();
  if (!by || card.id.startsWith('pending-')) return;
  const start = seen.start ? new Date(Date.parse(seen.start) + by).toISOString() : null;
  card.start = start;
  card.due = moved.toISOString();
  // The Calendar follows the card to its new day, so the keyboard stays on it there.
  if (!daysShown().some(at => localDate(at) === key)) held.calendar.around = moved;
  if (held.calendar.mode === 'month') held.calendar.expanded = key;
  card.complete = false;
  draw();
  // Said only when the store kept the move: a stale one answers the card's next occurrence instead (#1881).
  saveDates(card, { start, due: card.due, repeat: card.repeat, reminder: card.reminder, zone }, seen.due)
    .then(made => { if (made?.due === moved.toISOString()) say(t('dueMovedTo', card.name, day(moved))); });
}
/** A card carried by the pointer to another day, and its due date moved to the day it is let go on. */
// A finger picks it up when held still on it a moment (touch-drag.js, #1397).
function dragCard(event, card, chip) {
  if (event.button !== 0) return;
  // The dates the card showed when the person picked it up: an answer that moves the card on before or during the drag
  // is not what they carry, and the store refuses a move made for the occurrence they saw (#1881).
  const seen = { start: card.start, due: card.due };
  whenHeld(event, touch => carryToDay(event, card, chip, touch, seen));
}
function carryToDay(event, card, chip, touch, seen) {
  const startX = event.clientX, startY = event.clientY;
  let ghost = null, over = null, at = { x: startX, y: startY }, stopScrolling = () => {};
  // The day under the pointer is the one it would be let go on, shown so.
  const aim = () => {
    over?.classList.remove('drop-day');
    over = document.elementsFromPoint(at.x, at.y).find(one => one.matches?.('[data-day]')) ?? null;
    over?.classList.add('drop-day');
  };
  const follow = moved => {
    if (moved.pointerId !== event.pointerId) return;
    if (!ghost) {
      if ((!touch && Math.hypot(moved.clientX - startX, moved.clientY - startY) < 5) || !chip.isConnected) return;
      const box = chip.getBoundingClientRect();
      ghost = chip.cloneNode(true);
      ghost.removeAttribute('data-key');
      ghost.classList.add('ghost');
      ghost.style.width = `${box.width}px`;
      document.body.append(ghost);
      chip.classList.add('is-drag-src');
      document.body.classList.add('dragging');
      held.dragging = true;
      // A finger cannot scroll while it carries, so near the screen's top or bottom the view, or the page holding it, scrolls
      // to a day off the screen.
      if (touch) stopScrolling = scrollNearEdges(() => [{ element: canvas, axis: 'y' }, { element: document.scrollingElement, axis: 'y' }], () => at, aim);
    }
    at = { x: moved.clientX, y: moved.clientY };
    ghost.style.transform = `translate(${at.x}px, ${at.y}px)`;
    aim();
  };
  const end = ended => {
    if (ended.pointerId !== event.pointerId) return;
    window.removeEventListener('pointermove', follow);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    if (!ghost) return;
    stopScrolling();
    ghost.remove();
    over?.classList.remove('drop-day');
    document.body.classList.remove('dragging');
    held.dragging = false;
    // Others' changes held while it was dragged, once the move is on its way.
    queueMicrotask(idle);
    held.dragged = true;
    setTimeout(() => { held.dragged = false; });
    if (ended.type === 'pointercancel' || !over) { draw(); return; }
    if (over.dataset.day === localDate(new Date(seen.due))) draw(); else moveDue(card, over.dataset.day, seen);
  };
  window.addEventListener('pointermove', follow);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  if (touch) follow(event);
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
  // Saved, it is drawn again with its id while the Calendar is shown: its box marking it complete is offered, the
  // keyboard staying in the composer. A drag under way draws it once it ends; another view keeps what is in hand there.
  write('POST', () => `lists/${list.id}/cards`, { name, at: 'end', due }).then(made => {
    if (made) { saved(card, made, 'card'); if (canvas.dataset.view === 'calendar' && !held.dragging) drawShownView(); }
  });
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

/** A person's face, by the initials of their name. */
const face = id => { const person = personOf(id); return el('li', {}, el('span', { class: 'face small', role: 'img', title: person.name, 'aria-label': person.name, 'data-initials': initials(person.name) })); };
/**
 * An entry of a day: a card, which opens, is marked complete and a Member moves, or a checklist item, which is ticked
 * and opens its card.
 */
function drawEntry({ card, item }) {
  if (item) {
    const ticks = canChange && !card.id.startsWith('pending-') && !item.id.startsWith('pending-');
    return el('li', { class: `cal-item${item.checked ? ' done' : ''}` },
      el('input', { type: 'checkbox', class: 'cal-tick', 'data-key': `tick-${item.id}`, checked: item.checked, disabled: !ticks, 'aria-label': item.name,
        onchange: event => { item.checked = event.target.checked; saveCard(card, () => `items/${item.id}`, 'PATCH', { checked: item.checked }, { front: true }); } }),
      el('button', { type: 'button', class: 'cal-open', 'data-key': `item-${item.id}`, dir: 'auto', 'aria-label': t('itemOfCard', item.name, card.name), onclick: () => openCard(card.id) },
        el('span', { class: 'cal-item-name', text: item.name }), el('span', { class: 'cal-of', text: card.name })),
      item.member ? el('ul', { class: 'faces cal-faces' }, face(item.member)) : null);
  }
  const labels = held.board.labels.filter(label => card.labels?.includes(label.id));
  const entry = el('li', { class: `cal-card${card.complete ? ' done' : ''}`, 'data-card-id': card.id, title: canChange ? t('dayMoveHint') : undefined },
    labels.length ? el('span', { class: 'cal-labels', 'aria-hidden': 'true' }, labels.map(label => el('span', { class: 'cal-label', style: `--label: ${colourOf(label.colour).value}` }))) : null,
    el('span', { class: 'cal-card-row' },
      canChange && el('input', { type: 'checkbox', class: 'cal-complete', 'data-key': `complete-${card.id}`, checked: card.complete, disabled: card.id.startsWith('pending-'),
        'aria-label': t('markComplete', card.name), onchange: () => toggleComplete(card) }),
      el('button', { type: 'button', class: 'cal-open', 'data-key': `card-${card.id}`, dir: 'auto', 'aria-label': t('openCard', card.name), text: card.name,
        onclick: () => { if (!held.dragged) openCard(card.id); },
        onkeydown: event => {
          if (!canChange || !event.altKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
          event.preventDefault();
          const days = { ArrowUp: -7, ArrowDown: 7, ArrowLeft: rtl ? 1 : -1, ArrowRight: rtl ? -1 : 1 }[event.key];
          const seen = { start: card.start, due: card.due };
          moveDue(card, localDate(addDays(new Date(seen.due), days)), seen);
        } })),
    card.members?.length ? el('ul', { class: 'faces cal-faces', 'aria-label': t('members') }, card.members.map(face)) : null);
  if (canChange) entry.addEventListener('pointerdown', event => { if (!event.target.closest('input')) dragCard(event, card, entry); });
  return entry;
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
    const shown = all ? entries : entries.slice(0, shownInMonth);
    return el('li', { class: `day${key === today ? ' today' : ''}${calendar.mode === 'month' && at.getMonth() !== month ? ' other-month' : ''}`, 'data-day': key, 'aria-label': fullDay(at) },
      el('div', { class: 'day-head' },
        el('span', { class: 'day-number', 'aria-current': key === today ? 'date' : undefined, text: new Intl.DateTimeFormat(locale, { day: 'numeric' }).format(at) }),
        adds && el('button', { type: 'button', class: 'day-add', 'data-key': `add-${key}`, 'aria-label': t('addOnDay', fullDay(at)), title: t('addOnDay', fullDay(at)), text: '+',
          onclick: () => { calendar.adding = key; calendar.draft = ''; calendar.focusComposer = true; draw(); } })),
      entries.length ? el('ul', { class: 'day-entries' }, shown.map(drawEntry)) : null,
      !all ? el('button', { type: 'button', class: 'day-more', 'data-key': `more-${key}`, text: t('showAllOnDay', String(entries.length)), onclick: () => { calendar.expanded = key; draw(); } })
        : calendar.expanded === key && calendar.mode === 'month' ? el('button', { type: 'button', class: 'day-more', 'data-key': `more-${key}`, text: t('fewerOnDay'), onclick: () => { calendar.expanded = null; draw(); } }) : null,
      calendar.adding === key && adds ? drawComposer(key) : null);
  });
  return el('section', { class: `calendar-view ${calendar.mode}`, 'aria-labelledby': 'calendar-title' },
    el('div', { class: 'calendar-head' },
      el('div', { class: 'row' },
        el('button', { type: 'button', 'data-key': 'previous', text: t(calendar.mode === 'month' ? 'previousMonth' : 'previousWeek'), onclick: () => step(-1) }),
        el('button', { type: 'button', 'data-key': 'today', text: t('plannerToday'), onclick: () => step(0) }),
        el('button', { type: 'button', 'data-key': 'next', text: t(calendar.mode === 'month' ? 'nextMonth' : 'nextWeek'), onclick: () => step(1) })),
      el('h2', { id: 'calendar-title', 'aria-live': 'polite', text: titleOf(days) }),
      el('div', { class: 'row calendar-modes', role: 'group', 'aria-label': t('calendarShows') }, modes)),
    canChange && !held.board.lists.length ? el('p', { class: 'note', text: t('addListFirst') }) : null,
    // Nothing on the board has a date: the Calendar says so above its empty days.
    !byDay.size ? el('div', { class: 'calendar-empty', role: 'status' }, el('p', { class: 'calendar-empty-title', text: t('calendarEmpty') }), el('p', { class: 'note', text: t('calendarEmptySaid') })) : null,
    el('ol', { class: 'weekdays', 'aria-hidden': 'true' }, days.slice(0, 7).map(at => el('li', { text: weekday.format(at) }))),
    el('ol', { class: 'calendar-days' }, cells));
}
