import { compareNames } from '../folded.mjs';
import { readOrder } from './read-order.js';
import { api, colourOf, el, locale, notice, say, t, tn } from './shared.js';
import { followClock, today } from './follow-clock.js';
import { chip, datesBadge, dueState } from './front-parts.js';
import { hold, reading, region } from './settled.js';
import { initials } from './faces.js';
import { openInNewTabs } from './card-tab.js';

// Company views (#1389, spec #1365 story 74): a table or a calendar of the open Plan cards across the boards a person
// picks, among the Company's boards they read (store/company-views.mjs), read from the API and drawn here. The boards
// picked and the view are saved for them alone, so the page opens on them again. The table has a row per card, with
// its board, list, labels, members and due date, sorted by any of its columns up or down; the calendar shows a month or
// a week, Previous, Next and Today, each card on its due day with its board. A card's name opens it on its board.
const body = document.getElementById('company-views-body');
/** What the API last answered, the column the table is sorted by and which way, and the calendar's month or week. */
let read = null, sort = { by: 'due', down: false }, calendar = { mode: 'month', around: new Date() }, saving = Promise.resolve(), filterOpen = false;
/** How many choices were made, and the boards and view last saved, which a failed save goes back to. */
let choices = 0, confirmed = null;
const cardHref = id => `c/${id}`, boardHref = id => `b/${id}`;
const failed = () => body.replaceChildren(el('p', { class: 'error', role: 'alert', text: t('loadFailed') }));
// A card's name is a link to it here, so a press asking for a new tab opens gtmworks's address, not this page's own (#5418).
openInNewTabs(target => /^c\/(.+)$/.exec(target.closest?.('a')?.getAttribute('href') ?? '')?.[1]);

// The views are busy while their cards are read, first or after a choice (#2890).
region('company-views', () => body);
const start = () => reading('company-views', async () => {
  try { const taken = await readOrder().take(() => api('GET', 'company-views')); read = taken.answer; } catch { failed(); return; }
  confirmed = { picked: read.picked, view: read.view, due: read.due, completed: read.completed };
  // Opened as one view from a board's Views menu (`?view=table` or `calendar`, #3702): that view is shown and kept.
  const asked = new URLSearchParams(location.search).get('view');
  if ((asked === 'table' || asked === 'calendar') && asked !== read.view) { choose({ view: asked }); return; }
  drawViews();
});
/** The boards picked or the view changed: shown at once, then saved and the cards read again. */
function choose(change) {
  Object.assign(read, change);
  drawViews();
  const asked = { boards: read.picked, view: read.view, due: read.due, completed: read.completed }, mine = ++choices, done = hold('company-views');
  saving = saving.then(() => api('PUT', 'company-views', asked)).then(got => {
    if (got) confirmed = { picked: got.picked, view: got.view, due: got.due, completed: got.completed };
    // Only the latest choice's answer is drawn.
    if (got && mine === choices) { read = got; drawViews(); say(tn(got.cards.length, 'companyViewsSaved', String(got.cards.length))); }
  }, () => {
    // The latest choice failed: the page goes back to what was last saved. An older one that failed is let go.
    if (mine !== choices) return;
    Object.assign(read, confirmed);
    drawViews();
    notice(t('saveFailed'));
  }).finally(done);
}

/** The boards to pick, each a box, with All and None, in Trello's filter popover (#2360). */
function drawPicker() {
  const picked = new Set(read.picked);
  return el('div', { class: 'wv-filter-body' },
    el('fieldset', { class: 'company-boards', id: 'company-boards' },
      el('legend', { text: t('companyViewsBoards', String(picked.size), String(read.boards.length)) }),
      read.boards.length ? el('ul', { class: 'company-board-list' }, read.boards.map(board => el('li', {}, el('label', { class: 'check' },
        el('input', { type: 'checkbox', id: `pick-${board.id}`, value: board.id, checked: picked.has(board.id),
          // A board picked that the list does not offer stays picked.
          onchange: event => choose({ picked: event.target.checked ? [...read.picked.filter(id => id !== board.id), board.id] : read.picked.filter(id => id !== board.id) }) }),
        el('span', { class: 'wv-board-swatch' }), el('bdi', { text: board.name }))))) : el('p', { class: 'empty', text: t('companyViewsNoBoards') }),
      read.boards.length ? el('div', { class: 'row' },
        el('button', { type: 'button', id: 'pick-all', text: t('companyViewsAll'), onclick: () => choose({ picked: read.boards.slice(0, 100).map(board => board.id) }) }),
        el('button', { type: 'button', id: 'pick-none', text: t('companyViewsNone'), onclick: () => choose({ picked: [] }) })) : null));
}
/** A line icon of our own (#2360), at Trello's 16 px, as the boards home's. */
function lineIcon(/** @type {string} */ drawing) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 20 20'); svg.setAttribute('width', '16'); svg.setAttribute('height', '16'); svg.setAttribute('aria-hidden', 'true'); svg.setAttribute('focusable', 'false');
  svg.innerHTML = drawing;
  return svg;
}
const filterIcon = () => lineIcon('<path d="M3 5h14M5.5 10h9M8 15h4" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" fill="none"/>');
const chevronIcon = (/** @type {string} */ direction) => lineIcon(`<path d="${direction === 'next' ? 'm8 5.5 4.5 4.5L8 14.5' : 'm12 5.5-4.5 4.5L12 14.5'}" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" fill="none"/>`);
/** The head of the view: its name, Table and Calendar, the filter and the way back (#2360). */
function drawHead() {
  const filter = el('button', { type: 'button', class: 'wv-filter', id: 'company-views-filter', 'aria-haspopup': 'dialog', 'aria-expanded': String(filterOpen),
    'aria-label': t('filter'), title: t('filter'), onclick: () => { filterOpen = !filterOpen; drawViews(); document.getElementById('company-views-filter')?.focus(); } },
    filterIcon());
  const close = el('a', { class: 'wv-close', href: './', 'aria-label': t('close'), title: t('close'), text: '×' });
  const switchView = el('div', { class: 'view-switch', id: 'company-view-switch', role: 'group', 'aria-label': t('views') },
    ['table', 'calendar'].map(view => el('button', { type: 'button', class: 'view-button btn-line', id: `view-${view}`, 'data-view': view, 'aria-pressed': String(read.view === view),
      text: t(view === 'table' ? 'viewTable' : 'viewCalendar'), onclick: () => { if (read.view !== view) choose({ view }); } })));
  return el('div', { class: 'wv-head' },
    el('h1', { class: 'wv-title', id: 'company-views-title', tabindex: '-1', text: t(read.view === 'calendar' ? 'viewCalendar' : 'viewTable') }),
    el('div', { class: 'wv-tools' }, switchView, filter, close));
}
/** The filter put away, by its × or Escape, and the keyboard back on its button. */
function closeFilter() { filterOpen = false; drawViews(); document.getElementById('company-views-filter')?.focus(); }
/** Trello's filter popover: the boards whose cards the table and calendar show. */
function drawFilterPanel() {
  return el('section', { class: 'wv-filter-panel', id: 'company-views-filter-panel', role: 'dialog', 'aria-label': t('filter') },
    el('header', { class: 'pop-h' }, el('h2', { text: t('filter') }),
      el('button', { type: 'button', class: 'ibtn', id: 'company-views-filter-close', 'aria-label': t('close'), text: '×', onclick: closeFilter })),
    drawPicker(), drawDueFilter());
}
/** The Due and Show completed filters (#2458), as the reference draws them under the boards: kept with the boards picked. */
function drawDueFilter() {
  const dues = [['any', 'companyDueAny'], ['overdue', 'companyDueOverdue'], ['week', 'companyDueWeek'], ['none', 'companyDueNone']];
  return el('div', { class: 'wv-filter-body' },
    el('fieldset', { class: 'company-due', id: 'company-due' }, el('legend', { text: t('companyDueTitle') }),
      dues.map(([due, word]) => el('label', { class: 'check' }, el('input', { type: 'radio', name: 'company-due', id: `due-${due}`, value: due, checked: (read.due ?? 'any') === due,
        onchange: () => choose({ due }) }), el('span', { text: t(word) })))),
    el('label', { class: 'check company-completed' }, el('input', { type: 'checkbox', id: 'company-completed', checked: read.completed !== false,
      onchange: event => choose({ completed: event.target.checked }) }), el('span', { text: t('companyShowCompleted') })));
}

/** Each column of the table: its word, what it shows, and how it sorts up; a card with no due date is last either way. */
const columns = {
  card: ['columnCard', card => el('a', { class: 'my-card-name', href: cardHref(card.id), dir: 'auto', text: card.name }), (one, other) => compareNames(one.name, other.name)],
  list: ['list', card => el('bdi', { text: card.list.name }), (one, other) => compareNames(one.list.name, other.list.name)],
  board: ['columnBoard', card => el('a', { href: boardHref(card.board.id) }, el('bdi', { text: card.board.name })), (one, other) => compareNames(one.board.name, other.board.name)],
  labels: ['labels', card => card.labels.length ? el('ul', { class: 'front-labels named', 'aria-label': t('labels') }, card.labels.map(label => el('li', {}, chip(label)))) : null, null],
  members: ['members', card => card.members.length ? el('ul', { class: 'faces row-faces', 'aria-label': t('members') }, card.members.map(person => el('li', {},
    el('span', { class: 'face', role: 'img', title: person.name, 'aria-label': person.name, text: initials(person.name) })))) : null, null],
  due: ['dueDate', card => card.due ? datesBadge({ start: card.start, due: card.due, complete: card.complete }) : null, (one, other) => Date.parse(one.due) - Date.parse(other.due)],
};
function sorted(cards) {
  const compare = columns[sort.by][2];
  return [...cards].sort((one, other) => {
    if (sort.by === 'due' && !one.due !== !other.due) return one.due ? -1 : 1;
    const by = compare(one, other);
    return sort.down ? -by : by;
  });
}
function drawTable() {
  if (!read.cards.length) return el('p', { class: 'table-empty', id: 'company-empty', text: t(read.picked.length ? 'companyViewsNoCards' : 'companyViewsPick') });
  const head = el('tr', {}, Object.entries(columns).map(([name, [word, , compare]]) => el('th', { scope: 'col', 'aria-sort': sort.by === name ? (sort.down ? 'descending' : 'ascending') : undefined },
    compare ? el('button', { type: 'button', class: 'sort-button', 'data-sort': name, 'aria-label': t('sortByColumn', t(word)),
      onclick: () => { sort = { by: name, down: sort.by === name && !sort.down }; drawViews(); document.querySelector(`[data-sort="${name}"]`)?.focus(); } },
    t(word), sort.by === name ? (sort.down ? ' ↓' : ' ↑') : '') : t(word))));
  return el('div', { class: 'table-scroll' }, el('table', { class: 'wt company-table', id: 'company-table' },
    el('caption', { class: 'visually-hidden', text: t('companyViewsTable') }), el('thead', {}, head),
    el('tbody', {}, sorted(read.cards).map(card => el('tr', { 'data-card': card.id, class: card.complete ? 'complete' : undefined },
      Object.entries(columns).map(([name, [, cell]]) => name === 'card' ? el('th', { scope: 'row' }, cell(card)) : el('td', {}, cell(card))))))));
}

/** The weekday a week starts on: Sunday, as the board's Calendar view's (calendar-view.js). */
const addDays = (at, days) => new Date(at.getFullYear(), at.getMonth(), at.getDate() + days);
const weekStart = at => addDays(new Date(at.getFullYear(), at.getMonth(), at.getDate()), -at.getDay());
const pad = number => String(number).padStart(2, '0');
const dayKey = at => `${at.getFullYear()}-${pad(at.getMonth() + 1)}-${pad(at.getDate())}`;
const fullDay = at => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(at);
function daysShown() {
  const { mode, around } = calendar;
  if (mode === 'week') return Array.from({ length: 7 }, (_, index) => addDays(weekStart(around), index));
  const first = new Date(around.getFullYear(), around.getMonth(), 1), last = new Date(around.getFullYear(), around.getMonth() + 1, 0), days = [];
  for (let at = weekStart(first); at <= last || days.length % 7; at = addDays(at, 1)) days.push(at);
  return days;
}
function step(by) {
  const { mode, around } = calendar;
  calendar.around = by === 0 ? new Date() : mode === 'month' ? new Date(around.getFullYear(), around.getMonth() + by, 1) : addDays(around, 7 * by);
  drawViews();
}
function drawCalendar() {
  const days = daysShown(), today = dayKey(new Date()), month = calendar.around.getMonth(), byDay = new Map();
  for (const card of read.cards.filter(one => one.due)) { const key = dayKey(new Date(card.due)); if (!byDay.has(key)) byDay.set(key, []); byDay.get(key).push(card); }
  const weekday = new Intl.DateTimeFormat(locale, { weekday: 'short' });
  const title = calendar.mode === 'month' ? new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(calendar.around)
    : (format => format.formatRange ? format.formatRange(days[0], days[6]) : `${format.format(days[0])} – ${format.format(days[6])}`)(new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }));
  const entry = card => el('li', { class: `cal-card${card.complete ? ' done' : ''}` },
    card.labels.length ? el('span', { class: 'cal-labels', 'aria-hidden': 'true' }, card.labels.map(label => el('span', { class: 'cal-label', style: `--label: ${colourOf(label.colour).value}` }))) : null,
    el('a', { class: 'cal-open', href: cardHref(card.id), dir: 'auto', 'aria-label': t('companyViewsCardOn', card.name, card.board.name) },
      el('span', { class: 'cal-name', text: card.name }), el('span', { class: 'cal-of', text: card.list.name })));
  return el('section', { class: `wv-cal ${calendar.mode}`, 'aria-labelledby': 'company-calendar-title' },
    el('div', { class: 'wv-bar' },
      el('h2', { id: 'company-calendar-title', class: 'wv-month', 'aria-live': 'polite', text: title }),
      el('button', { type: 'button', class: 'btn-line sq', id: 'calendar-previous', 'aria-label': t(calendar.mode === 'month' ? 'previousMonth' : 'previousWeek'), onclick: () => step(-1) }, chevronIcon('prev')),
      el('button', { type: 'button', class: 'btn-line', id: 'calendar-today', text: t('today'), onclick: () => step(0) }),
      el('button', { type: 'button', class: 'btn-line sq', id: 'calendar-next', 'aria-label': t(calendar.mode === 'month' ? 'nextMonth' : 'nextWeek'), onclick: () => step(1) }, chevronIcon('next')),
      el('span', { class: 'vsep' }),
      el('div', { class: 'calendar-modes', role: 'group', 'aria-label': t('calendarShows') }, ['month', 'week'].map(mode => el('button', { type: 'button', class: 'btn-line', id: `calendar-${mode}`,
        'aria-pressed': String(calendar.mode === mode), text: t(mode === 'month' ? 'calendarMonth' : 'calendarWeek'), onclick: () => { calendar.mode = mode; drawViews(); } })))),
    !byDay.size ? el('div', { class: 'calendar-empty', role: 'status' }, el('p', { class: 'calendar-empty-title', text: t(read.picked.length ? 'calendarEmpty' : 'companyViewsPick') })) : null,
    calendar.mode === 'month' ? el('div', { class: 'cal-weekdays', 'aria-hidden': 'true' }, days.slice(0, 7).map(at => el('span', { text: weekday.format(at) }))) : null,
    el('div', { class: `cal ${calendar.mode}`, role: 'grid', 'aria-label': t('viewCalendar') }, days.map(at => {
      const key = dayKey(at), cards = byDay.get(key) ?? [], weekend = at.getDay() === 0 || at.getDay() === 6;
      return el('div', { class: `day${key === today ? ' today' : ''}${weekend ? ' weekend' : ''}${calendar.mode === 'month' && at.getMonth() !== month ? ' out' : ''}`, 'data-day': key, role: 'gridcell', 'aria-label': fullDay(at) },
        el('div', { class: 'dh' }, calendar.mode === 'week' ? el('span', { text: weekday.format(at) }) : null,
          el('b', { 'aria-current': key === today ? 'date' : undefined, text: new Intl.DateTimeFormat(locale, { day: 'numeric' }).format(at) })),
        cards.length ? el('ul', { class: 'day-entries' }, cards.map(entry)) : null);
    })));
}

function drawViews() {
  // The keyboard stays on the control it was on as the page is drawn again.
  const focused = document.activeElement?.id;
  // A part not drawn is left out: replaceChildren writes a null as the word "null" (#3704).
  body.replaceChildren(...[drawHead(),
    filterOpen ? drawFilterPanel() : null,
    read.more ? el('p', { class: 'note', id: 'company-more', role: 'status', text: t('companyViewsMore', String(read.cards.length)) }) : null,
    read.view === 'table' && read.cards.length ? el('p', { class: 'wv-count', id: 'company-count', text: tn(read.cards.length, 'companyViewsCount', String(read.cards.length)) }) : null,
    read.view === 'calendar' ? drawCalendar() : drawTable()].filter(Boolean));
  if (focused) document.getElementById(focused)?.focus();
}

if (body) {
  start();
  // Escape closes the filter, wherever the keyboard is on the page (#5456). Heard on the window, after every listener of
  // the document's: what is open over the filter (the shortcuts list, a menu) takes the press first and says it did.
  addEventListener('keydown', event => {
    if (event.key !== 'Escape' || event.defaultPrevented || !filterOpen) return;
    event.preventDefault();
    closeFilter();
  });
  // A due date that goes by, and today on the calendar, while the page is open (#4191).
  followClock(() => [today(), ...(read?.cards ?? []).map(dueState)].join(), () => { if (!read) return false; drawViews(); });
}
