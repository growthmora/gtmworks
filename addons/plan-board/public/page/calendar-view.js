import { canChange, canvas, colourOf, el, locale, notice, say, t, visitor } from './shared.js';
import { current, idle, write } from './board.js';
import { draw, drawShownView, toggleComplete, warnPast } from './lists.js';
import { showPanel } from './board-menu.js';
import { initials, localDate, openCard, personOf, saveCard, saveDates, zone } from './card.js';
import { saved } from './changes.js';
import { day } from './activity-words.js';
import { shown } from './filter.js';
import { held } from './state.js';
import { carriedCopy, scrollNearEdges, whenHeld } from './touch-drag.js';
import { dayOf, movedDates } from '../timeline.mjs';
import { channelOf, entriesOf } from '../pieces.mjs';
import { channelNamed, channelsSaid } from './content-parts.js';
import { scheduled } from './schedule.js';
import { focusNext, viewBar, viewBarButton, viewClose, viewIcon, viewSelect, viewStep } from './views.js';

// The Calendar view (#1387, spec #1365 story 70; Trello's look from spec #2350): the board's Plan cards the filter shows
// (#1390) on the days they are due and their checklist items on theirs, by month or by week, with the month's picker,
// Previous, Today and Next. A Member drags a card to another day, or presses Alt and an arrow on it, and its due date
// moves there at the same time of day, its start by as many days; a card opens from its day, and an item opens its card. A
// Member adds a card on a day: named, put at the end of the list chosen, due that day at noon. Days are the person's own,
// in their time zone, and a week starts on Sunday, in Arabic as in English. A card on its day shows its labels, name, a
// box marking it complete and its members' faces; an item its tick box, its text, its card's name and its member. A day of
// a month with more than three shows three, and Show all. The screen is Trello's: its white panel, its 49 px bar, its
// 206 px days and the Add under the day's pointer.
// Cards said to be one piece's channels and due at the same minute (#5556, ../pieces.mjs) are one entry, which names each
// channel, opens each card and is moved whole or not at all; the schedule list's cards with no due date stand in a strip over
// the days.
/** What the Calendar shows: a month or a week, the day it is shown around, the day whose every card is shown, the day a card is being added on, and the month picker open. */
Object.assign(held, { calendar: { mode: 'month', around: new Date(), expanded: null, adding: null, draft: '', addList: null, focusComposer: false, picking: null, scrollTop: null } });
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
const monthYear = at => new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(at);
const monthShort = at => new Intl.DateTimeFormat(locale, { month: 'short' }).format(at);
const weekdayShort = new Intl.DateTimeFormat(locale, { weekday: 'short' });
/** The day the bar's month is read from: the month itself, or the Wednesday of the week shown. */
const aroundOf = () => held.calendar.mode === 'month' ? held.calendar.around : addDays(weekStart(held.calendar.around), 3);
/** Shown a step earlier or later: a month or a week; or around today. */
function step(by) {
  const { mode, around } = held.calendar;
  held.calendar.around = by === 0 ? new Date() : mode === 'month' ? new Date(around.getFullYear(), around.getMonth() + by, 1) : addDays(around, 7 * by);
  held.calendar.expanded = null;
  held.calendar.picking = null;
  held.calendar.scrollTop = null;
  draw();
}
/** The month picked in the picker: the month shown, its first day the day the Calendar is shown around. */
function pickMonth(year, month) {
  held.calendar.around = year === held.calendar.around.getFullYear() && month === held.calendar.around.getMonth() ? held.calendar.around : new Date(year, month, 1);
  held.calendar.expanded = null;
  held.calendar.picking = null;
  held.calendar.scrollTop = null;
  draw();
}

/** What falls on each day shown: the cards the filter shows that are due on it, by their time, then their checklist items. */
function entriesByDay() {
  const byDay = new Map();
  const put = (iso, entry) => { const key = localDate(new Date(iso)); if (!byDay.has(key)) byDay.set(key, []); byDay.get(key).push(entry); };
  // A card the board's filter hides is not drawn here, and neither is a checklist item of one (#1390). An entry of several
  // cards (#5556) is drawn whole while it shows one of them, since it moves whole.
  const every = held.board.lists.flatMap(list => list.cards.filter(card => !card.mirrorOf)), cards = every.filter(card => shown(card));
  for (const joined of entriesOf(every.filter(card => card.due).sort((one, other) => Date.parse(one.due) - Date.parse(other.due)))) if (joined.some(card => shown(card))) put(joined[0].due, { cards: joined });
  for (const card of cards) for (const checklist of card.checklists ?? []) for (const item of checklist.items) if (item.due) put(item.due, { card, item });
  return byDay;
}

/**
 * An entry's cards moved to another day at the same time of day, each start by as many days; a due date moved is no longer
 * done, as the dates popover's is (store/cards.mjs). `seen` is each card's dates when the move began, so one made for an
 * occurrence a completion has moved on from — during a drag, or before it — changes nothing (#1881).
 */
function moveDue(cards, key, seen) {
  cards = cards.map(current);
  const [year, month, date] = key.split('-').map(Number);
  // By whole days of the person's calendar, as a Timeline's bar moves (../timeline.mjs): a start moved by the hours between
  // the two due dates would land on the day before once a change of the clocks lies between them (#4173).
  const days = dayOf(new Date(year, month - 1, date)) - dayOf(seen[0].due);
  if (!days || cards.some(card => card.id.startsWith('pending-'))) return;
  const moved = seen.map(dates => movedDates(dates, 'bar', days)), before = cards.map(({ start, due, complete }) => ({ start, due, complete }));
  cards.forEach((card, at) => Object.assign(card, moved[at], { complete: false }));
  // The Calendar follows the entry to its new day, so the keyboard stays on it there.
  if (!daysShown().some(at => localDate(at) === key)) held.calendar.around = new Date(moved[0].due);
  if (held.calendar.mode === 'month') held.calendar.expanded = key;
  draw();
  const dates = cards.map((card, at) => ({ ...moved[at], repeat: card.repeat, reminder: card.reminder, zone }));
  if (cards.length > 1) { moveTogether(cards, dates, seen, before); return; }
  // Said only when the store kept the move: a stale one answers the card's next occurrence instead (#1881).
  saveDates(cards[0], dates[0], seen[0].due)
    .then(made => { if (made?.due === dates[0].due) say(t('dueMovedTo', cards[0].name, day(new Date(made.due)))); });
}
/** The cards of one piece saved on their new dates in one write (#5556), every one or none: refused, each is back on its old date, and the person is told. */
function moveTogether(cards, dates, seen, before) {
  write('PUT', () => `cards/${cards[0].id}/piece/dates`, () => ({ cards: cards.map((card, at) => ({ card: card.id, dates: dates[at], due: seen[at].due })) }), {
    usable: answer => Array.isArray(answer.cards),
    answered: error => {
      cards.forEach((card, at) => Object.assign(current(card), before[at]));
      draw();
      // One never answered may have been saved: the board read next says which, and the write says what happened.
      if (!error.lost) notice(t('pieceNotMoved'));
      return !error.lost;
    } }).then(made => {
    if (!made) return;
    for (const { id, start, due, complete, repeat, reminder } of made.cards) { const card = cards.map(current).find(one => one.id === id); if (card) Object.assign(card, { start, due, complete, repeat, reminder }); }
    if (!held.dragging) draw();
    say(t('dueMovedTo', cards.map(channelOf).join(', '), day(new Date(made.cards[0].due))));
  });
}
/** Each card's dates as they are shown now. */
const datesOf = cards => cards.map(({ start, due }) => ({ start, due }));
/** An entry carried by the pointer to another day, and its cards' due dates moved to the day it is let go on. */
// A finger picks it up when held still on it a moment (touch-drag.js, #1397).
function dragEntry(event, cards, chip) {
  if (event.button !== 0) return;
  // The dates the cards showed when the person picked them up: an answer that moves a card on before or during the drag
  // is not what they carry, and the store refuses a move made for the occurrence they saw (#1881).
  const seen = datesOf(cards);
  whenHeld(event, touch => carryToDay(event, cards, chip, touch, seen));
}
/** The entry the Calendar shows now for these cards, found by their ids (ADR 0064): the same cards, in whatever order. */
function chipOf(cards) {
  const inOrder = ids => ids.sort().join(' '), wanted = inOrder(cards.map(card => card.id));
  return [...canvas.querySelectorAll('.cal-card')].find(one => inOrder((one.dataset.cards ?? one.dataset.cardId).split(' ')) === wanted);
}
function carryToDay(event, cards, chip, touch, seen) {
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
      if (!touch && Math.hypot(moved.clientX - startX, moved.clientY - startY) < 5) return;
      // The board was drawn again since the press: the entry shown now is carried, and with none the press drags nothing (#5771).
      if (!chip.isConnected) chip = chipOf(cards);
      if (!chip) { stopFollowing(); return; }
      ghost = carriedCopy(chip);
      chip.classList.add('is-drag-src');
      document.body.classList.add('dragging');
      held.dragging = true;
      // Near the screen's top or bottom the view, or the page holding it, scrolls to a day off the screen, for a finger and
      // a mouse alike (#3702).
      stopScrolling = scrollNearEdges(() => [{ element: chip.closest('.calendar-view')?.querySelector('.calendar-scroll'), axis: 'y' }, { element: document.scrollingElement, axis: 'y' }], () => at, aim);
    }
    at = { x: moved.clientX, y: moved.clientY };
    ghost.style.transform = `translate(${at.x}px, ${at.y}px)`;
    aim();
  };
  const stopFollowing = () => {
    window.removeEventListener('pointermove', follow);
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
  };
  const end = ended => {
    if (ended.pointerId !== event.pointerId) return;
    stopFollowing();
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
    if (over.dataset.day === localDate(new Date(seen[0].due))) draw(); else moveDue(cards, over.dataset.day, seen);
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
  if (held.calendar.focusComposer) {
    held.calendar.focusComposer = false; queueMicrotask(() => name.focus());
    // The whole of it is seen: a day at the foot of the view showed its field alone, its Add card below the fold.
    requestAnimationFrame(() => name.form?.scrollIntoView({ block: 'nearest' }));
  }
  return el('form', { class: 'day-composer', onsubmit: event => { event.preventDefault(); add(); } }, name, lists,
    el('div', { class: 'row' }, el('button', { type: 'submit', class: 'primary', 'data-key': `add-button-${key}`, text: t('addCardButton') }),
      el('button', { type: 'button', class: 'day-composer-close', 'aria-label': t('cancel'), title: t('cancel'), onclick: close }, viewIcon('close'))));
}

/** A person's face, by the initials of their name. */
const face = id => { const person = personOf(id); return el('span', { class: 'face small', role: 'img', title: person.name, 'aria-label': person.name, 'data-initials': initials(person.name) }); };
/** A tick's label, which on a phone is a finger's 44 px around its 16 px box (views.css); on a computer it is not drawn. */
const tickOf = box => el('label', { class: 'cal-hit' }, box);
/** A checklist item on its day, which is ticked and opens its card. */
function drawItem({ card, item }) {
  const ticks = canChange && !card.id.startsWith('pending-') && !item.id.startsWith('pending-');
  return el('li', { class: `cal-item${item.checked ? ' done' : ''}`, 'data-card-id': card.id },
    tickOf(el('input', { type: 'checkbox', class: 'cal-tick', 'data-key': `tick-${item.id}`, checked: item.checked, disabled: !ticks, 'aria-label': item.name,
      onchange: event => { item.checked = event.target.checked; saveCard(card, () => `items/${item.id}`, 'PATCH', { checked: item.checked }, { front: true }); } })),
    el('button', { type: 'button', class: 'cal-open', 'data-key': `item-${item.id}`, dir: 'auto', 'aria-label': t('itemOfCard', item.name, card.name), onclick: () => openCard(card.id) },
      el('span', { class: 'cal-item-name', text: item.name }), el('span', { class: 'cal-of', text: card.name })),
    item.member ? face(item.member) : null);
}
/**
 * An entry of a day: a checklist item, or a card, which opens, is marked complete and a Member moves. The cards of one
 * piece due at the same minute (#5556) are one entry: a row for each, called by its channel, and any moves them all.
 */
function drawEntry(entry) {
  if (entry.item) return drawItem(entry);
  const { cards } = entry, joined = cards.length > 1;
  const labels = held.board.labels.filter(label => cards.some(card => card.labels?.includes(label.id))), members = [...new Set(cards.flatMap(card => card.members ?? []))];
  const row = (card, faces) => el('span', { class: 'cal-card-row' },
    canChange && tickOf(el('input', { type: 'checkbox', class: 'cal-complete', 'data-key': `complete-${card.id}`, checked: card.complete, disabled: card.id.startsWith('pending-'),
      'aria-label': t('markComplete', card.name), onchange: () => toggleComplete(card) })),
    el('button', { type: 'button', class: 'cal-open', 'data-key': `card-${card.id}`, dir: 'auto', 'aria-label': joined ? `${card.channels?.length ? channelsSaid(card.channels) : channelOf(card)}: ${t('openCard', card.name)}` : t('openCard', card.name), text: joined ? (card.channels?.length ? null : channelOf(card)) : card.name,
      onclick: () => { if (!held.dragged) openCard(card.id); },
      onkeydown: event => {
        if (!canChange || !event.altKey || !['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) return;
        event.preventDefault();
        const seen = datesOf(cards);
        moveDue(cards, localDate(addDays(new Date(seen[0].due), { ArrowUp: -7, ArrowDown: 7, ArrowLeft: -1, ArrowRight: 1 }[event.key])), seen);
      } }, joined && card.channels?.length ? card.channels.map(channelNamed) : null), faces);
  const faces = members.length ? el('span', { class: 'faces cal-faces', role: 'group', 'aria-label': t('members') }, members.map(face)) : null;
  // The piece is called by its first card's name where its channels are known; where they are not, each row has its card's name.
  const drawn = el('li', { class: `cal-card${joined ? ' cal-piece' : ''}${cards.every(card => card.complete) ? ' done' : ''}`, 'data-card-id': cards[0].id, 'data-cards': joined ? cards.map(card => card.id).join(' ') : undefined,
    'aria-label': joined ? t('pieceEntry', String(cards.length)) : undefined, title: canChange ? t('dayMoveHint') : undefined },
    labels.length ? el('span', { class: 'cal-labels', 'aria-hidden': 'true' }, labels.map(label => el('span', { class: 'cal-label', style: `--label: ${colourOf(label.colour).value}` }))) : null,
    joined && cards.some(card => card.channels?.length) ? el('span', { class: 'cal-piece-name', dir: 'auto', text: cards[0].name }) : null,
    cards.map((card, at) => row(card, at === cards.length - 1 ? faces : null)));
  if (canChange) drawn.addEventListener('pointerdown', event => { if (!event.target.closest('input, .cal-hit')) dragEntry(event, cards, drawn); });
  return drawn;
}

/** The schedule list's cards with no due date the filter shows, in a strip over the days (#5556); none without one. */
function drawUndated() {
  const cards = scheduled().undated.filter(card => shown(card));
  return cards.length ? el('section', { class: 'calendar-undated', 'aria-labelledby': 'calendar-undated' }, el('h3', { id: 'calendar-undated', text: t('focusUndated') }),
    el('ul', {}, cards.map(card => el('li', {}, el('button', { type: 'button', 'data-key': `undated-${card.id}`, dir: 'auto', title: card.name, 'aria-label': t('openCard', card.name), text: card.name, onclick: () => openCard(card.id) }))))) : null;
}

/** The month picker, as Trello draws it: the year between arrows, then its twelve months. */
function drawMonthPicker() {
  const picking = held.calendar.picking, year = picking.year;
  const current = aroundOf();
  const months = Array.from({ length: 12 }, (_, month) => el('button', { type: 'button', 'data-month': String(month),
    'aria-pressed': String(year === current.getFullYear() && month === current.getMonth()), 'data-key': year === current.getFullYear() && month === current.getMonth() ? 'month-current' : undefined,
    text: monthShort(new Date(year, month, 1)), onclick: () => pickMonth(year, month) }));
  return el('div', { class: 'month-picker', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'month-picker-title',
    onkeydown: event => { if (event.key !== 'Escape') return; event.preventDefault(); held.calendar.picking = null; draw(); } },
    el('p', { class: 'month-picker-title', id: 'month-picker-title', text: t('pickMonth') }),
    el('div', { class: 'month-picker-year' },
      el('button', { type: 'button', class: 'view-button-ob sq', 'aria-label': t('previousMonth'), title: t('previousMonth'), onclick: () => { picking.year--; draw(); } }, viewIcon('chevronLeft')),
      el('span', { text: String(year) }),
      el('button', { type: 'button', class: 'view-button-ob sq', 'aria-label': t('nextMonth'), title: t('nextMonth'), onclick: () => { picking.year++; draw(); } }, viewIcon('chevronRight'))),
    el('div', { class: 'month-picker-grid' }, months));
}

/** Where days not scrolled yet stand (#5200): on their first week, or on today's where that one is not whole on the screen. */
function todaysWeek(scroll) {
  const day = scroll.querySelector('.today:not(.other-month)')?.getBoundingClientRect(), box = scroll.getBoundingClientRect();
  return day && day.bottom > box.bottom ? day.top - box.top : 0;
}
/** The board as a calendar. */
export function drawCalendar() {
  const days = daysShown(), byDay = entriesByDay(), calendar = held.calendar;
  const today = localDate(new Date()), month = calendar.around.getMonth();
  const adds = canChange && held.board.lists.length > 0;
  const cells = days.map((at, at_index) => {
    const key = localDate(at), entries = byDay.get(key) ?? [];
    const all = calendar.mode === 'week' || calendar.expanded === key || entries.length <= shownInMonth;
    const drawn = all ? entries : entries.slice(0, shownInMonth);
    // The weekday is written over a month's first week, and over each day of a week.
    const head = calendar.mode === 'week' || at_index < 7;
    const dayNumber = at.getDate() === 1 ? `${at.getDate()} ${monthShort(at)}` : String(at.getDate());
    return el('li', { class: `cal-cell${key === today ? ' today' : ''}${calendar.mode === 'month' && at.getMonth() !== month ? ' other-month' : ''}`, 'data-day': key, 'aria-label': fullDay(at) },
      el('div', { class: 'cal-head' }, head ? el('span', { class: 'cal-dow', text: weekdayShort.format(at) }) : null,
        el('span', { class: 'cal-number', 'aria-current': key === today ? 'date' : undefined, text: dayNumber })),
      entries.length ? el('ul', { class: 'day-entries' }, drawn.map(drawEntry)) : null,
      !all ? el('button', { type: 'button', class: 'day-more', 'data-key': `more-${key}`, text: t('showAllOnDay', String(entries.length)), onclick: () => { calendar.expanded = key; draw(); } })
        : calendar.expanded === key && calendar.mode === 'month' && entries.length > shownInMonth ? el('button', { type: 'button', class: 'day-more', 'data-key': `more-${key}`, text: t('fewerOnDay'), onclick: () => { calendar.expanded = null; draw(); } }) : null,
      adds && el('button', { type: 'button', class: 'day-add', 'data-key': `add-${key}`, 'aria-label': t('addOnDay', fullDay(at)), title: t('addOnDay', fullDay(at)),
        onclick: () => { calendar.adding = key; calendar.draft = ''; calendar.focusComposer = true; draw(); } }, viewIcon('plus'), el('span', { text: t('viewAdd') })),
      calendar.adding === key && adds ? drawComposer(key) : null);
  });
  const around = aroundOf();
  const root = el('section', { class: `calendar-view ${calendar.mode}`, 'aria-labelledby': 'calendar-title' },
    viewBar(
      el('button', { type: 'button', class: 'view-bar-title big', 'data-key': 'calendar-month', 'aria-haspopup': 'true', 'aria-expanded': String(Boolean(calendar.picking)), 'aria-label': t('pickMonth'),
        onclick: () => { calendar.picking = calendar.picking ? null : { year: around.getFullYear() }; if (calendar.picking) focusNext('month-current'); draw(); } }, el('span', { id: 'calendar-title', 'aria-live': 'polite', text: monthYear(around) }), viewIcon('chevronDown')),
      viewStep(t(calendar.mode === 'month' ? 'previousMonth' : 'previousWeek'), 'chevronLeft', () => step(-1)),
      viewBarButton(t('today'), () => step(0)),
      viewStep(t(calendar.mode === 'month' ? 'nextMonth' : 'nextWeek'), 'chevronRight', () => step(1)),
      el('span', { class: 'sep', 'aria-hidden': 'true' }),
      viewSelect(t('calendarShows'), calendar.mode, [['month', t('calendarMonth')], ['week', t('calendarWeek')]], mode => { calendar.mode = mode; calendar.expanded = null; calendar.scrollTop = null; draw(); }),
      el('span', { class: 'grow' }),
      !visitor && held.board.features?.calendarSync ? viewBarButton(t('calendarLink'), () => showPanel('calendar')) : null,
      viewClose()),
    calendar.picking ? drawMonthPicker() : null,
    canChange && !held.board.lists.length ? el('p', { class: 'note view-note', text: t('addListFirst') }) : null,
    drawUndated(),
    // Nothing on the board has a date: the Calendar says so above its empty days.
    !byDay.size ? el('div', { class: 'calendar-empty', role: 'status' }, el('p', { class: 'calendar-empty-title', text: t('calendarEmpty') })) : null,
    el('div', { class: 'calendar-scroll', onscroll: event => { calendar.scrollTop = event.target.scrollTop; } },
      el('ol', { class: 'calendar-days' }, cells)));
  queueMicrotask(() => { const scroll = root.querySelector('.calendar-scroll'); if (scroll) scroll.scrollTop = calendar.scrollTop ??= todaysWeek(scroll); });
  return root;
}
