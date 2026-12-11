import { api, colourOf, el, locale, say, t } from './shared.js';
import { chip, datesBadge } from './front-parts.js';

// Company views (#1389, spec #1365 story 74): a table or a calendar of the open Plan cards across the boards a person
// picks, among the Company's boards they read (store/company-views.mjs), read from the API and drawn here. The boards
// picked and the view are saved for them alone, so the page opens on them again. The table has a row per card, with
// its board, list, labels, members and due date, sorted by any of its columns up or down; the calendar shows a month or
// a week, Previous, Next and Today, each card on its due day with its board. A card's name opens it on its board.
const body = document.getElementById('company-views-body');
/** What the API last answered, the column the table is sorted by and which way, and the calendar's month or week. */
let read = null, sort = { by: 'due', down: false }, calendar = { mode: 'month', around: new Date() }, saving = Promise.resolve();
/** How many choices were made, and the boards and view last saved, which a failed save goes back to. */
let choices = 0, confirmed = null;
const cardHref = id => `c/${id}`, boardHref = id => `b/${id}`;
const collator = new Intl.Collator(locale, { numeric: true, sensitivity: 'base' });
const failed = () => body.replaceChildren(el('p', { class: 'error', role: 'alert', text: t('loadFailed') }));

async function start() {
  try { read = await api('GET', 'company-views'); } catch { failed(); return; }
  confirmed = { picked: read.picked, view: read.view };
  drawViews();
}
/** The boards picked or the view changed: shown at once, then saved and the cards read again. */
function choose(change) {
  Object.assign(read, change);
  drawViews();
  const asked = { boards: read.picked, view: read.view }, mine = ++choices;
  saving = saving.then(() => api('PUT', 'company-views', asked)).then(got => {
    if (got) confirmed = { picked: got.picked, view: got.view };
    // Only the latest choice's answer is drawn.
    if (got && mine === choices) { read = got; drawViews(); say(t('companyViewsSaved', String(got.cards.length))); }
  }, () => {
    // The latest choice failed: the page goes back to what was last saved. An older one that failed is let go.
    if (mine !== choices) return;
    Object.assign(read, confirmed);
    drawViews();
    say(t('saveFailed'));
  });
}

/** The boards to pick, each a box, with All and None. */
function drawPicker() {
  const picked = new Set(read.picked);
  return el('fieldset', { class: 'company-boards', id: 'company-boards' },
    el('legend', { text: t('companyViewsBoards', String(picked.size), String(read.boards.length)) }),
    read.boards.length ? el('ul', { class: 'company-board-list' }, read.boards.map(board => el('li', {}, el('label', {},
      el('input', { type: 'checkbox', id: `pick-${board.id}`, value: board.id, checked: picked.has(board.id),
        // A board picked that the list does not offer stays picked.
        onchange: event => choose({ picked: event.target.checked ? [...read.picked.filter(id => id !== board.id), board.id] : read.picked.filter(id => id !== board.id) }) }),
      el('bdi', { text: board.name }))))) : el('p', { class: 'empty', text: t('companyViewsNoBoards') }),
    read.boards.length ? el('div', { class: 'row' },
      el('button', { type: 'button', id: 'pick-all', text: t('companyViewsAll'), onclick: () => choose({ picked: read.boards.slice(0, 100).map(board => board.id) }) }),
      el('button', { type: 'button', id: 'pick-none', text: t('companyViewsNone'), onclick: () => choose({ picked: [] }) })) : null);
}
/** The switch between the table and the calendar. */
const drawSwitch = () => el('div', { class: 'view-switch', id: 'company-view-switch', role: 'group', 'aria-label': t('views') },
  ['table', 'calendar'].map(view => el('button', { type: 'button', class: 'view-button', id: `view-${view}`, 'data-view': view, 'aria-pressed': String(read.view === view),
    text: t(view === 'table' ? 'viewTable' : 'viewCalendar'), onclick: () => { if (read.view !== view) choose({ view }); } })));

/** Each column of the table: its word, what it shows, and how it sorts up; a card with no due date is last either way. */
const columns = {
  card: ['columnCard', card => el('a', { class: 'my-card-name', href: cardHref(card.id), dir: 'auto', text: card.name }), (one, other) => collator.compare(one.name, other.name)],
  board: ['columnBoard', card => el('a', { href: boardHref(card.board.id) }, el('bdi', { text: card.board.name })), (one, other) => collator.compare(one.board.name, other.board.name)],
  list: ['list', card => el('bdi', { text: card.list.name }), (one, other) => collator.compare(one.list.name, other.list.name)],
  labels: ['labels', card => card.labels.length ? el('ul', { class: 'front-labels named', 'aria-label': t('labels') }, card.labels.map(label => el('li', {}, chip(label)))) : null, null],
  members: ['members', card => card.members.length ? el('ul', { class: 'faces row-faces', 'aria-label': t('members') }, card.members.map(person => el('li', {},
    el('span', { class: 'face', role: 'img', title: person.name, 'aria-label': person.name, text: initials(person.name) })))) : null, null],
  due: ['dueDate', card => card.due ? datesBadge({ start: card.start, due: card.due, complete: card.complete }) : null, (one, other) => Date.parse(one.due) - Date.parse(other.due)],
};
const initials = name => [...name.trim().split(/\s+/).slice(0, 2).map(word => [...word][0] ?? '')].join('').toUpperCase() || '?';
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
  return el('div', { class: 'table-scroll' }, el('table', { class: 'board-table company-table', id: 'company-table' },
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
      el('span', { text: card.name }), el('span', { class: 'cal-of', text: card.board.name })));
  return el('section', { class: `calendar-view ${calendar.mode}`, 'aria-labelledby': 'company-calendar-title' },
    el('div', { class: 'calendar-head' },
      el('div', { class: 'row' },
        el('button', { type: 'button', id: 'calendar-previous', text: t(calendar.mode === 'month' ? 'previousMonth' : 'previousWeek'), onclick: () => step(-1) }),
        el('button', { type: 'button', id: 'calendar-today', text: t('plannerToday'), onclick: () => step(0) }),
        el('button', { type: 'button', id: 'calendar-next', text: t(calendar.mode === 'month' ? 'nextMonth' : 'nextWeek'), onclick: () => step(1) })),
      el('h2', { id: 'company-calendar-title', 'aria-live': 'polite', text: title }),
      el('div', { class: 'row calendar-modes', role: 'group', 'aria-label': t('calendarShows') }, ['month', 'week'].map(mode => el('button', { type: 'button', id: `calendar-${mode}`,
        'aria-pressed': String(calendar.mode === mode), text: t(mode === 'month' ? 'calendarMonth' : 'calendarWeek'), onclick: () => { calendar.mode = mode; drawViews(); } })))),
    !byDay.size ? el('div', { class: 'calendar-empty', role: 'status' }, el('p', { class: 'calendar-empty-title', text: t('calendarEmpty') }),
      el('p', { class: 'note', text: t(read.picked.length ? 'companyViewsNoDates' : 'companyViewsPick') })) : null,
    el('ol', { class: 'weekdays', 'aria-hidden': 'true' }, days.slice(0, 7).map(at => el('li', { text: weekday.format(at) }))),
    el('ol', { class: 'calendar-days' }, days.map(at => {
      const key = dayKey(at), cards = byDay.get(key) ?? [];
      return el('li', { class: `day${key === today ? ' today' : ''}${calendar.mode === 'month' && at.getMonth() !== month ? ' other-month' : ''}`, 'data-day': key, 'aria-label': fullDay(at) },
        el('div', { class: 'day-head' }, el('span', { class: 'day-number', 'aria-current': key === today ? 'date' : undefined, text: new Intl.DateTimeFormat(locale, { day: 'numeric' }).format(at) })),
        cards.length ? el('ul', { class: 'day-entries' }, cards.map(entry)) : null);
    })));
}

function drawViews() {
  // The keyboard stays on the control it was on as the page is drawn again.
  const focused = document.activeElement?.id;
  body.replaceChildren(el('div', { class: 'company-views-tools' }, drawPicker(), drawSwitch()),
    read.more ? el('p', { class: 'note', id: 'company-more', role: 'status', text: t('companyViewsMore', String(read.cards.length)) }) : null,
    read.view === 'calendar' ? drawCalendar() : drawTable());
  if (focused) document.getElementById(focused)?.focus();
}

if (body) start();
