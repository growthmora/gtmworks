import { api, el, failedWith, locale, say, t } from './shared.js';
import { icon } from './plan-icons.js';

// The Planner (#1394, spec #1365 story 84; #2359 draws it as Trello's Planner): the person's own day, a panel of the split
// screen (split.js). One day of their own time zone at a time, the day before and after a press away, today's at another,
// or a day picked from the month button. In Trello's List shape the day's dated work is a card per thing, with its board
// and list and its due time; in its Day shape the same work sits by the hour, and today's time is a line across it. The
// day holds the Plan cards they are a member of (and their Drawer's) and the checklist items given to them due that day,
// each with its time and its board, and their focus time. Plan my day lays a half hour of focus time for each thing due
// that has none, from 09:00 or, today, from the next quarter hour; a block of focus time is added for one of the day's
// things or under a title of its own, and taken off. Every block is theirs alone (store/planner.mjs). Trello's parts with
// no feature behind them here — a connected calendar, its banner, settings and multi-day list — are #2446, not drawn.

let panel = null;
/** The day shown, as its local midnight, and the Planner as last read for it. */
let day = midnight(new Date());
let held = null;
/** Trello's two shapes of the day: a list of its work, or its hours. */
let view = 'list';
const time = at => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(at));
const localDate = at => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
const monthShort = at => new Intl.DateTimeFormat(locale, { month: 'short' }).format(at);
const monthLong = at => new Intl.DateTimeFormat(locale, { month: 'long' }).format(at);
const weekday = (at, length) => new Intl.DateTimeFormat(locale, { weekday: length }).format(at);
const monthDay = at => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'long', ...(at.getFullYear() !== new Date().getFullYear() && { year: 'numeric' }) }).format(at);

function midnight(at) { const made = new Date(at); made.setHours(0, 0, 0, 0); return made; }
/** The midnight after a day's, by the calendar, so a day the clocks change on is as long as it is. */
const nextDay = at => { const made = new Date(at); made.setDate(made.getDate() + 1); return midnight(made); };
const previousDay = at => { const made = new Date(at); made.setDate(made.getDate() - 1); return midnight(made); };
const stretch = () => `from=${encodeURIComponent(day.toISOString())}&to=${encodeURIComponent(nextDay(day).toISOString())}`;
/** The day's time at hours and minutes (`HH:MM`), on the day shown. */
const at = clock => { const [hours, minutes] = clock.split(':').map(Number); const made = new Date(day); made.setHours(hours, minutes, 0, 0); return made; };
const isToday = () => day.getTime() === midnight(new Date()).getTime();

/** The Planner of the day shown, read again and drawn. */
export async function readPlanner() {
  const asked = day.getTime();
  try {
    const read = await api('GET', `me/planner?${stretch()}`);
    if (asked !== day.getTime()) return;
    held = read;
    draw();
  } catch (error) {
    if (asked !== day.getTime()) return;
    panel.querySelector('.planner-days').replaceChildren(el('p', { class: 'planner-empty', text: t('loadFailed') }));
    say(failedWith(error));
  }
}
/** Another day shown: what was drawn for the day before goes at once, so nothing of it is pressed under the new day's name. */
const show = to => {
  day = to; held = null;
  closeMenus();
  drawHeader();
  panel.querySelector('.planner-days').replaceChildren(el('p', { class: 'planner-empty', text: '…' }));
  readPlanner();
};

/** The head's month and day navigation, and the view it shows. */
function drawHeader() {
  panel.querySelector('.planner-month span').textContent = monthShort(day);
  monthButton.setAttribute('aria-label', `${t('plannerPickDay')}: ${monthLong(day)}`);
  picker.querySelector('input').value = localDate(day);
  viewButton.replaceChildren(icon(view === 'list' ? 'listCheck' : 'clock'), icon('chevDown'));
  viewButton.setAttribute('aria-label', t('plannerView'));
}

/** The things due that day, cards and items, in the order they are due. */
const dueThings = () => [...held.cards.map(card => ({ ...card, kind: 'card', done: card.complete, card: card.id })),
  ...held.items.map(item => ({ ...item, kind: 'item', done: item.checked }))].sort((a, b) => a.due.localeCompare(b.due));
/** What a thing due is about, in Trello's one line: its board and its list, or the Drawer alone. */
const whereOf = thing => thing.drawer ? t('drawer') : t('plannerInList', thing.boardName, thing.listName);
/** A thing's due time in its state: done, overdue, due within a day, or plain. */
const stateOf = thing => thing.done ? 'done' : Date.parse(thing.due) < Date.now() ? 'over' : Date.parse(thing.due) - Date.now() < 86400000 ? 'soon' : '';

/** The day's heading as Trello writes it: Today or Tomorrow and the weekday, another day by its weekday. */
function heading() {
  const strong = isToday() ? t('plannerToday') : day.getTime() === nextDay(midnight(new Date())).getTime() ? t('plannerTomorrow') : weekday(day, 'short');
  const rest = isToday() || day.getTime() === nextDay(midnight(new Date())).getTime() ? `${weekday(day, 'short')} ${monthDay(day)}` : monthDay(day);
  return el('h3', {}, el('strong', { text: strong }), rest);
}

/** One thing due as a Planner card: its name, its board and list, and its time in its state. */
function plannerCard(thing) {
  const chip = el('span', { class: `planner-time${stateOf(thing) ? ` ${stateOf(thing)}` : ''}` }, icon('clock'), el('span', { text: time(thing.due) }));
  return el('li', {}, el('a', { href: `c/${thing.card}`, class: `planner-card${thing.done ? ' is-done' : ''}`, dir: 'auto' },
    el('span', { class: 'planner-name', text: thing.name }),
    el('span', { class: 'planner-where', dir: 'auto', text: whereOf(thing) }), chip));
}

/** A block of focus time as a Planner card: its name, its hours, and the way to take it off. */
function plannerBlock(block) {
  const named = block.item?.name ?? block.card?.name ?? block.title ?? t('plannerFocus');
  const when = `${time(block.start)} – ${time(block.end)}`;
  return el('li', { class: 'planner-block', 'data-block': block.id },
    el('span', { class: 'planner-name', dir: 'auto' },
      block.card ? el('a', { href: `c/${block.card.id}`, text: named }) : named),
    el('span', { class: 'planner-when', text: when }),
    el('button', { type: 'button', class: 'planner-remove', 'aria-label': t('plannerRemoveFocus', `${when} ${named}`), onclick: async () => {
      try { await api('DELETE', `me/focus/${block.id}`); await readPlanner(); } catch (error) { say(failedWith(error)); }
    } }, icon('close')));
}

/** The day's two shapes and its actions, drawn once its read is back. */
function draw() {
  const things = dueThings();
  const scroll = panel.querySelector('.planner-days');
  const keep = scroll.scrollTop;
  const body = view === 'list' ? listOf(things) : hoursOf(things);
  scroll.replaceChildren(body);
  if (view === 'day') placeNow(scroll);
  scroll.scrollTop = keep;
}

/** Trello's List shape: the day's heading, how many cards are due, the cards, the focus time, then what adds to the day. */
function listOf(things) {
  const due = things.length ? el('ul', { class: 'planner-due', 'aria-labelledby': 'planner-due-title' }, things.map(plannerCard))
    : el('p', { class: 'planner-empty', text: t('plannerNothingDue') });
  const blocks = held.blocks.length ? el('ol', { class: 'planner-blocks', 'aria-labelledby': 'planner-focus-title' }, held.blocks.map(plannerBlock))
    : el('p', { class: 'planner-empty', text: t('plannerNoFocus') });
  return el('section', { class: 'planner-day' }, heading(),
    el('h4', { id: 'planner-due-title', class: 'planner-due-count', text: countOf(things.length) }), due,
    el('h4', { id: 'planner-focus-title', class: 'planner-focus', text: t('plannerFocus') }), blocks,
    actions(things));
}

/** Trello's Day shape: the day's heading, then its hours with each thing and block at its own. */
function hoursOf(things) {
  // A block that runs past midnight belongs at the selected day's beginning, not at the hour it started on the day
  // before; its original start and end stay for the time it shows.
  const blocks = held.blocks.map(block => ({ ...block, hour: new Date(Math.max(Date.parse(block.start), day.getTime())).getHours() }));
  const rows = [];
  for (let hour = 7; hour <= 22; hour++) {
    const label = new Intl.DateTimeFormat(locale, { hour: 'numeric' }).format(at(`${String(hour).padStart(2, '0')}:00`));
    const here = things.filter(thing => clamp(new Date(thing.due).getHours()) === hour);
    const focus = blocks.filter(block => clamp(block.hour) === hour);
    rows.push(el('div', { class: 'planner-hour', 'data-hour': String(hour) }, el('span', { text: label }),
      el('div', { class: 'slot' }, ...focus.map(plannerBlock), ...here.map(plannerCard))));
  }
  const nowHour = new Date().getHours() + new Date().getMinutes() / 60;
  const now = isToday() && nowHour >= 7 && nowHour <= 23 ? el('span', { class: 'planner-now', 'aria-hidden': 'true' }) : null;
  return el('section', { class: 'planner-day' }, heading(),
    el('div', { class: 'planner-hours' }, rows, now), actions(things));
}
/** An hour outside Trello's 7 to 22 grid is shown at its nearest edge, so nothing due is left out of the day. */
const clamp = hour => Math.min(22, Math.max(7, hour));

/** Today's time is a line across its hour, after the hours above it are drawn, whose heights the day's entries may grow. */
function placeNow(scroll) {
  const line = scroll.querySelector('.planner-now');
  if (!line) return;
  const row = scroll.querySelector(`.planner-hour[data-hour="${clamp(new Date().getHours())}"]`);
  if (!(row instanceof HTMLElement)) return;
  const minutes = new Date().getMinutes() / 60;
  line.style.top = `${row.offsetTop + minutes * row.offsetHeight}px`;
}

/** How many of the day's things are due, in Trello's words. */
const countOf = count => count === 1 ? t('plannerOneDue') : t('plannerCardsDue', String(count));

/** Plan my day, and the form that adds a block of focus time, under the day's work. */
function actions(things) {
  return el('div', { class: 'planner-actions' },
    el('button', { type: 'button', class: 'planner-action', text: t('plannerPlanDay'), onclick: planDay }), addForm(things));
}

/** Plan my day: from 09:00, or today from the next quarter hour if that is later. */
async function planDay() {
  const asked = day.getTime();
  let start = at('09:00');
  if (isToday()) {
    const now = new Date();
    const quarter = new Date(Math.ceil(now.getTime() / (15 * 60 * 1000)) * 15 * 60 * 1000);
    if (quarter > start) start = quarter;
  }
  if (start >= nextDay(day)) { say(t('plannerDayOver')); return; }
  try {
    const read = await api('POST', 'me/plan-day', { from: day.toISOString(), to: nextDay(day).toISOString(), start: start.toISOString() });
    // Laid all the same; drawn only while its day is the one shown.
    if (asked !== day.getTime()) return;
    held = read;
    draw();
    say(read.laid ? t('plannerPlanned', String(read.laid)) : t('plannerNothingToPlan'));
  } catch (error) { say(failedWith(error)); }
}

/** The form that adds a block of focus time: from, to, and one of the day's things or a title of its own. */
function addForm(things) {
  const from = el('input', { id: 'planner-from', type: 'time', value: '09:00', required: true });
  const to = el('input', { id: 'planner-to', type: 'time', value: '10:00', required: true });
  const own = el('option', { value: '', text: t('plannerOwnTitle') });
  const what = el('select', { id: 'planner-for' }, own, things.map(thing => el('option', { value: `${thing.kind}:${thing.id}`, text: thing.name })));
  const title = el('input', { id: 'planner-focus-name', type: 'text', dir: 'auto', maxlength: '200', autocomplete: 'off' });
  const titled = el('div', { class: 'planner-titled' }, el('label', { for: title.id, text: t('plannerFocusTitle') }), title);
  what.addEventListener('change', () => { titled.hidden = Boolean(what.value); });
  const note = el('p', { class: 'note', role: 'status' });
  return el('details', { class: 'planner-add' }, el('summary', { text: t('plannerAddFocus') }),
    el('form', { onsubmit: async event => {
      event.preventDefault();
      const [kind, id] = what.value.split(':');
      const body = { start: at(from.value).toISOString(), end: at(to.value).toISOString(), ...(what.value ? { [kind]: id } : { title: title.value }) };
      try { await api('POST', 'me/focus', body); await readPlanner(); say(''); }
      catch (error) { note.textContent = failedWith(error); }
    } },
    el('div', { class: 'row' }, el('label', { for: from.id, text: t('plannerFrom') }), from, el('label', { for: to.id, text: t('plannerTo') }), to),
    el('label', { for: what.id, text: t('plannerFor') }), what, titled,
    el('button', { type: 'submit', text: t('plannerAddFocus') }), note));
}

/** The day picker and the view menu, closed by Escape or a press outside them. */
let monthButton = null, viewButton = null, picker = null, viewMenu = null;
function closeMenus() {
  if (!picker || !viewMenu) return;
  picker.hidden = true; viewMenu.hidden = true;
  monthButton?.setAttribute('aria-expanded', 'false');
  viewButton?.setAttribute('aria-expanded', 'false');
}
/** The view menu: Trello's List and Day, the one shown marked. */
function openView() {
  if (!viewMenu.hidden) { closeMenus(); return; }
  closeMenus();
  viewMenu.replaceChildren(...[['list', t('plannerList')], ['day', t('plannerDay')]].map(([name, text]) =>
    el('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(view === name), text, onclick: () => { view = name; closeMenus(); drawHeader(); if (held) draw(); } })));
  viewMenu.hidden = false;
  viewButton.setAttribute('aria-expanded', 'true');
  viewMenu.querySelector('button')?.focus();
}

/** The Planner's panel, drawn into `into`, and read whenever the panel is opened. */
export function startPlanner(into) {
  panel = into;
  monthButton = el('button', { type: 'button', class: 'planner-month', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': `${t('plannerPickDay')}: ${monthLong(day)}`, onclick: () => {
    const open = picker.hidden;
    closeMenus();
    picker.hidden = !open;
    monthButton.setAttribute('aria-expanded', String(open));
    if (open) picker.querySelector('input')?.focus();
  } }, icon('calendar'), el('span', { text: monthShort(day) }), icon('chevDown'));
  const prev = el('button', { type: 'button', class: 'planner-step', 'aria-label': t('plannerPrevious'), onclick: () => show(previousDay(day)) }, icon('chevLeft'));
  const next = el('button', { type: 'button', class: 'planner-step', 'aria-label': t('plannerNext'), onclick: () => show(nextDay(day)) }, icon('chevRight'));
  const today = el('button', { type: 'button', class: 'planner-today', text: t('plannerToday'), onclick: () => show(midnight(new Date())) });
  viewButton = el('button', { type: 'button', class: 'planner-view', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': t('plannerView'), onclick: openView }, icon('listCheck'), icon('chevDown'));
  picker = el('div', { class: 'planner-picker', role: 'dialog', 'aria-label': t('plannerPickDay'), hidden: true });
  const picked = el('input', { type: 'date', value: localDate(day), onchange: () => {
    const [y, m, d] = picked.value.split('-').map(Number);
    if (y && m && d) show(new Date(y, m - 1, d));
  } });
  picker.append(el('label', { for: 'planner-picked-day', text: t('plannerPickDaySaid') }), picked);
  picked.id = 'planner-picked-day';
  viewMenu = el('div', { class: 'planner-view-menu', role: 'menu', hidden: true });
  panel.append(
    el('div', { class: 'pane-head' }, monthButton,
      el('div', { class: 'planner-nav' }, prev, today, next), el('span', { class: 'planner-grow' }), viewButton),
    picker, viewMenu,
    el('h2', { id: 'planner-title', class: 'visually-hidden', text: t('plannerTitle') }),
    el('div', { class: 'planner-days' }, el('p', { class: 'planner-empty', text: '…' })));
  document.addEventListener('pointerdown', event => {
    const outOfPicker = !picker.hidden && !picker.contains(event.target) && !monthButton.contains(event.target);
    const outOfView = !viewMenu.hidden && !viewMenu.contains(event.target) && !viewButton.contains(event.target);
    if (outOfPicker || outOfView) closeMenus();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    const wasPicker = !picker.hidden, wasView = !viewMenu.hidden;
    if (!wasPicker && !wasView) return;
    event.stopPropagation();
    closeMenus();
    (wasPicker ? monthButton : viewButton)?.focus();
  });
  drawHeader();
}
