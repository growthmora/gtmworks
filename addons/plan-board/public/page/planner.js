import { api, el, failedWith, locale, say, t } from './shared.js';
import { icon } from './plan-icons.js';
import { connectApps } from './inbox.js';

// The Planner (#1394, spec #1365 story 84; #2359 draws it as Trello's Planner): the person's own day, a panel of the split
// screen (split.js). One day of their own time zone at a time, the day before and after a press away, today's at another,
// or a day picked from the month button. In Trello's List shape the day's dated work is a card per thing, with its board
// and list and its due time; in its Day shape the same work sits by the hour, and today's time is a line across it. The
// day holds the Plan cards they are a member of (and their Drawer's) and the checklist items given to them due that day,
// each with its time and its board, and their focus time. Plan my day lays a half hour of focus time for each thing due
// that has none, from 09:00 or, today, from the next quarter hour; a block of focus time is added for one of the day's
// things or under a title of its own, and taken off. Every block is theirs alone (store/planner.mjs).
// Trello's list of the days ahead (#2597) is a third shape: three weeks from the day shown, a day a section with its
// cards, a week at a press, the weekends left out when the person's settings say so. Its calendar banner and its ⋯ menu
// (#2598) lead to gtmworks's Connect apps, where Google Calendar and Microsoft Outlook are connected as Hermes's Apps:
// nothing of a calendar is connected here. Putting the banner away and showing the weekends are the person's own settings.

let panel = null;
/** The day shown, as its local midnight, and the Planner as last read for it. */
let day = midnight(new Date());
let held = null;
/** Trello's shapes: a list of the day's work, its hours, or the days ahead (#2597). */
let view = 'list';
/** How many days the days ahead show, and how far a press of the arrows moves them. */
const ahead = 21, week = 7;
/** The person's Planner settings (#2598): the banner stays away until they are read. */
let settings = { weekends: true, bannerDismissed: true };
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
/** The midnight `count` days after a day's, by the calendar. */
const addDays = (at, count) => { const made = new Date(at); made.setDate(made.getDate() + count); return midnight(made); };
const stretch = () => `from=${encodeURIComponent(day.toISOString())}&to=${encodeURIComponent((view === 'days' ? addDays(day, ahead) : nextDay(day)).toISOString())}`;
/** The day's time at hours and minutes (`HH:MM`), on the day shown. */
const at = clock => { const [hours, minutes] = clock.split(':').map(Number); const made = new Date(day); made.setHours(hours, minutes, 0, 0); return made; };
const isToday = () => day.getTime() === midnight(new Date()).getTime();

/** Each read of the Planner and each Plan my day in turn: only the last one asked for is drawn, so a day's answer never lands over the days ahead (or the other way). */
let asks = 0;
/** The Planner of the day shown, read again and drawn. */
export async function readPlanner() {
  const mine = ++asks;
  try {
    const read = await api('GET', `me/planner?${stretch()}`);
    if (mine !== asks) return;
    held = read;
    draw();
  } catch (error) {
    if (mine !== asks) return;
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
  viewButton.replaceChildren(icon(view === 'day' ? 'clock' : view === 'days' ? 'calendar' : 'listCheck'), icon('chevDown'));
  viewButton.setAttribute('aria-label', t('plannerView'));
  prevButton.setAttribute('aria-label', t(view === 'days' ? 'plannerPreviousWeek' : 'plannerPrevious'));
  nextButton.setAttribute('aria-label', t(view === 'days' ? 'plannerNextWeek' : 'plannerNext'));
}

/** The things due that day, cards and items, in the order they are due. */
const dueThings = () => [...held.cards.map(card => ({ ...card, kind: 'card', done: card.complete, card: card.id })),
  ...held.items.map(item => ({ ...item, kind: 'item', done: item.checked }))].sort((a, b) => a.due.localeCompare(b.due));
/** What a thing due is about, in Trello's one line: its board and its list, or the Drawer alone. */
const whereOf = thing => thing.drawer ? t('drawer') : t('plannerInList', thing.boardName, thing.listName);
/** A thing's due time in its state: done, overdue, due within a day, or plain. */
const stateOf = thing => thing.done ? 'done' : Date.parse(thing.due) < Date.now() ? 'over' : Date.parse(thing.due) - Date.now() < 86400000 ? 'soon' : '';

/** The day's heading as Trello writes it: Today or Tomorrow and the weekday, another day by its weekday. */
function heading(of = day) {
  const today = of.getTime() === midnight(new Date()).getTime(), tomorrow = of.getTime() === nextDay(midnight(new Date())).getTime();
  const strong = today ? t('plannerToday') : tomorrow ? t('plannerTomorrow') : weekday(of, 'short');
  const rest = today || tomorrow ? `${weekday(of, 'short')} ${monthDay(of)}` : monthDay(of);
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
  const body = view === 'list' ? listOf(things) : view === 'day' ? hoursOf(things) : daysOf(things);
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
  return el('section', { class: 'planner-day', 'data-day': localDate(day) }, heading(),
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
  return el('section', { class: 'planner-day', 'data-day': localDate(day) }, heading(),
    el('div', { class: 'planner-hours' }, rows, now), actions(things));
}
/**
 * Trello's list of the days ahead (#2597): a section for each of the three weeks' days from the day shown, the weekends
 * left out when the person's settings say so, each with its heading and its cards, or that nothing is planned. Each day
 * is where an Inbox card dragged onto it is given that date (drawer.js).
 */
function daysOf(things) {
  const sections = [];
  for (let index = 0; index < ahead; index++) {
    const of = addDays(day, index);
    if (!settings.weekends && (of.getDay() === 0 || of.getDay() === 6)) continue;
    const date = localDate(of), today = of.getTime() === midnight(new Date()).getTime();
    const due = things.filter(thing => localDate(new Date(thing.due)) === date);
    const titled = `planner-day-${date}`;
    sections.push(el('section', { class: 'planner-day', 'data-day': date, 'aria-labelledby': titled },
      Object.assign(heading(of), { id: titled }),
      ...(due.length ? [el('h4', { class: 'planner-due-count', text: countOf(due.length) }), el('ul', { class: 'planner-due' }, due.map(plannerCard))]
        : [el('p', { class: 'planner-empty', text: t(today ? 'plannerNothingToday' : 'plannerNothing') })])));
  }
  return el('div', { class: 'planner-ahead' }, sections);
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
  let start = at('09:00');
  if (isToday()) {
    const now = new Date();
    const quarter = new Date(Math.ceil(now.getTime() / (15 * 60 * 1000)) * 15 * 60 * 1000);
    if (quarter > start) start = quarter;
  }
  if (start >= nextDay(day)) { say(t('plannerDayOver')); return; }
  const mine = ++asks;
  try {
    const read = await api('POST', 'me/plan-day', { from: day.toISOString(), to: nextDay(day).toISOString(), start: start.toISOString() });
    // Laid all the same; drawn only while its day is the one shown and nothing was read since. A read since may have
    // come before these blocks were laid, so the stretch shown now is read again.
    if (mine !== asks) { await readPlanner(); return; }
    held = read;
    draw();
    say(read.laid ? t('plannerPlanned', String(read.laid)) : t('plannerNothingToPlan'));
  } catch (error) {
    // A read this plan overtook (an Inbox card dropped on a day, say) is asked again, so a change made before it still shows.
    say(failedWith(error));
    if (mine === asks) await readPlanner();
  }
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
let monthButton = null, viewButton = null, picker = null, viewMenu = null, prevButton = null, nextButton = null;
function closeMenus() {
  if (!picker || !viewMenu) return;
  picker.hidden = true; viewMenu.hidden = true;
  monthButton?.setAttribute('aria-expanded', 'false');
  viewButton?.setAttribute('aria-expanded', 'false');
  closeMore();
}

// ---------- the calendar banner, the ⋯ menu and the Planner's settings (#2598) ----------
let banner = null, moreButton = null, moreBox = null;
/** The ⋯ popover's panel ('menu', 'connect', 'settings'), or null while it is closed; and the control that opened it. */
let moreMode = null, moreOpener = null;
/** The days ahead drawn again when they are shown: the weekends setting changes them. */
const redrawAhead = () => { if (held && view === 'days') draw(); };
/** The person's Planner settings read, and the banner drawn as they say. */
async function readSettings() {
  const mine = settingsAsks;
  let read;
  try { read = await api('GET', 'me/planner/settings'); } catch { read = { weekends: true, bannerDismissed: true }; }
  // A choice made while the read was on its way is newer than what it read.
  if (mine !== settingsAsks) return;
  settings = read;
  drawBanner();
  redrawAhead();
  if (moreMode === 'settings') drawMore();
}
/** The settings' saves, one after another in the order they were made, and how many were asked for: only the last one's answer is kept. */
let settingsSaves = Promise.resolve(), settingsAsks = 0;
/**
 * One of the Planner's settings kept for the person; drawn at once. When the last save is refused, what is kept is read
 * again: an earlier save may have been refused as well, so no value drawn before it can be trusted.
 */
async function saveSetting(change) {
  const mine = ++settingsAsks;
  settings = { ...settings, ...change };
  drawBanner();
  redrawAhead();
  const save = settingsSaves.then(() => api('PUT', 'me/planner/settings', change));
  settingsSaves = save.catch(() => {});
  let saved = null, failed = null;
  try { saved = await save; } catch (error) { failed = error; }
  if (mine !== settingsAsks) return;
  if (failed) { say(failedWith(failed)); await readSettings(); return; }
  settings = saved;
  drawBanner();
  redrawAhead();
  if (moreMode === 'settings') drawMore();
}
/** Trello's banner over the days: Connect your calendar account, and the way to put it away for good. */
function drawBanner() {
  banner.hidden = settings.bannerDismissed;
  if (banner.hidden) { banner.replaceChildren(); return; }
  const arcs = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  for (const [key, value] of Object.entries({ class: 'planner-arcs', viewBox: '0 0 376 200', preserveAspectRatio: 'none', 'aria-hidden': 'true' })) arcs.setAttribute(key, value);
  for (const d of ['M262 -10 C 330 50, 392 130, 366 214', 'M314 -14 C 372 50, 352 150, 300 214', 'M-12 124 C 40 140, 84 176, 100 214']) {
    const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
    path.setAttribute('d', d);
    arcs.append(path);
  }
  const connect = el('button', { type: 'button', class: 'planner-connect', 'aria-haspopup': 'dialog', 'aria-expanded': String(moreMode === 'connect' && moreOpener === 'banner'),
    onclick: event => { event.stopPropagation(); openMore('connect', 'banner', true); } }, icon('sync'), el('span', { text: t('plannerConnect') }));
  banner.replaceChildren(arcs,
    el('button', { type: 'button', class: 'planner-dismiss', 'aria-label': t('plannerBannerDismiss'), title: t('plannerBannerDismiss'), onclick: () => {
      saveSetting({ bannerDismissed: true });
      moreButton.focus();
    } }, icon('close')),
    el('h3', { id: 'planner-banner-title', text: t('plannerConnectTitle') }), el('p', { text: t('plannerConnectSaid') }), connect);
}
function closeMore(focus = false) {
  if (!moreBox || moreMode === null) return;
  const opener = moreOpener;
  moreMode = null; moreOpener = null;
  drawMore();
  if (focus) (opener === 'banner' ? banner.querySelector('.planner-connect') : moreButton)?.focus();
}
/** The ⋯ popover opened at a panel, from the ⋯ itself or from the banner's Connect an account. */
/** Opens the ⋯ popover's `which` panel; `toggle` when its own button was pressed, which closes it again (Back only moves to the menu). */
function openMore(which, from = 'more', toggle = false) {
  const was = moreMode;
  picker.hidden = true; viewMenu.hidden = true;
  monthButton.setAttribute('aria-expanded', 'false'); viewButton.setAttribute('aria-expanded', 'false');
  if (toggle && was !== null && moreOpener === from) { closeMore(); return; }
  moreMode = which; moreOpener = from;
  drawMore();
  moreBox.querySelector('a, button:not(.pane-icon), input')?.focus();
}
const moreTitles = { menu: 'plannerTitle', connect: 'plannerConnectPick', settings: 'plannerSettings' };
/** The ⋯ popover: its menu (Connect an account, Planner settings), the calendars to connect, and the settings. */
function drawMore() {
  moreBox.hidden = moreMode === null;
  moreButton.setAttribute('aria-expanded', String(moreMode !== null && moreOpener === 'more'));
  banner.querySelector('.planner-connect')?.setAttribute('aria-expanded', String(moreMode !== null && moreOpener === 'banner'));
  moreBox.classList.toggle('from-banner', moreOpener === 'banner');
  if (moreMode === null) { moreBox.replaceChildren(); return; }
  const body = el('div', { class: 'planner-more-body' });
  if (moreMode === 'menu') body.append(
    el('button', { type: 'button', class: 'planner-more-item', id: 'planner-more-connect', onclick: () => openMore('connect', 'more') }, icon('sync'), el('span', { text: t('plannerConnect') })),
    el('button', { type: 'button', class: 'planner-more-item', id: 'planner-more-settings', onclick: () => openMore('settings', 'more') }, icon('gear'), el('span', { text: t('plannerSettings') })));
  // The calendars are Hermes's Apps, connected in gtmworks's Connect apps, outside the frame (Omar, 2026-12-11).
  if (moreMode === 'connect') body.append(
    ...[['google', 'plannerGoogle'], ['outlook', 'plannerOutlook']].map(([name, key]) =>
      el('a', { class: 'planner-more-item', href: connectApps(), target: '_top', 'data-calendar': name, 'aria-label': t('plannerConnectApp', t(key)) }, icon('calendar'), el('span', { text: t(key) }))),
    el('p', { class: 'planner-more-note', text: t('plannerConnectNote') }));
  if (moreMode === 'settings') {
    const weekends = el('input', { type: 'checkbox', id: 'planner-weekends', role: 'switch', checked: settings.weekends, onchange: () => saveSetting({ weekends: weekends.checked }) });
    body.append(el('label', { class: 'planner-setting', for: weekends.id }, el('span', { text: t('plannerShowWeekends') }), weekends));
  }
  moreBox.setAttribute('aria-label', t(moreTitles[moreMode]));
  const kept = moreBox.contains(document.activeElement) ? document.activeElement.id : '';
  moreBox.replaceChildren(
    el('div', { class: 'planner-more-head' },
      moreMode !== 'menu' && moreOpener === 'more' ? el('button', { type: 'button', class: 'pane-icon', 'aria-label': t('back'), onclick: () => openMore('menu', 'more') }, icon('chevLeft')) : null,
      el('h3', { text: t(moreTitles[moreMode]) }),
      el('button', { type: 'button', class: 'pane-icon', 'aria-label': t('close'), onclick: () => closeMore(true) }, icon('close'))),
    body);
  if (kept) moreBox.querySelector(`#${CSS.escape(kept)}`)?.focus();
  // Opened from the banner, it stands 8 px under the banner's button; from the ⋯, under the head (split.css).
  const connect = banner.querySelector('.planner-connect');
  moreBox.style.insetBlockStart = moreOpener === 'banner' && connect ? `${connect.getBoundingClientRect().bottom - panel.getBoundingClientRect().top + 8}px` : '';
}
/** The view menu: Trello's List and Day, the one shown marked. */
function openView() {
  if (!viewMenu.hidden) { closeMenus(); return; }
  closeMenus();
  viewMenu.replaceChildren(...[['list', t('plannerList')], ['day', t('plannerDay')], ['days', t('plannerDays')]].map(([name, text]) =>
    el('button', { type: 'button', role: 'menuitemradio', 'aria-checked': String(view === name), text, onclick: () => {
      // The days ahead read a longer stretch than one day: a change to or from them reads the Planner again.
      const reread = (view === 'days') !== (name === 'days');
      view = name; closeMenus();
      if (reread) show(day); else { drawHeader(); if (held) draw(); }
    } })));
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
  // A day at a press, or a week in the days ahead.
  const prev = prevButton = el('button', { type: 'button', class: 'planner-step', 'aria-label': t('plannerPrevious'), onclick: () => show(view === 'days' ? addDays(day, -week) : previousDay(day)) }, icon('chevLeft'));
  const next = nextButton = el('button', { type: 'button', class: 'planner-step', 'aria-label': t('plannerNext'), onclick: () => show(view === 'days' ? addDays(day, week) : nextDay(day)) }, icon('chevRight'));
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
  moreButton = el('button', { type: 'button', class: 'planner-view planner-more-button', 'aria-haspopup': 'dialog', 'aria-expanded': 'false', 'aria-label': t('plannerMore'), title: t('plannerMore'),
    onclick: event => { event.stopPropagation(); openMore('menu', 'more', true); } }, icon('more'));
  moreBox = el('div', { class: 'planner-more', role: 'dialog', hidden: true });
  banner = el('section', { class: 'planner-banner', 'aria-labelledby': 'planner-banner-title', hidden: true });
  panel.append(
    el('div', { class: 'pane-head' }, monthButton,
      el('div', { class: 'planner-nav' }, prev, today, next), el('span', { class: 'planner-grow' }), viewButton, moreButton),
    picker, viewMenu, moreBox, banner,
    el('h2', { id: 'planner-title', class: 'visually-hidden', text: t('plannerTitle') }),
    el('div', { class: 'planner-days' }, el('p', { class: 'planner-empty', text: '…' })));
  document.addEventListener('pointerdown', event => {
    const outOfPicker = !picker.hidden && !picker.contains(event.target) && !monthButton.contains(event.target);
    const outOfView = !viewMenu.hidden && !viewMenu.contains(event.target) && !viewButton.contains(event.target);
    if (outOfPicker || outOfView) closeMenus();
    if (moreMode !== null && !moreBox.contains(event.target) && !moreButton.contains(event.target) && !banner.querySelector('.planner-connect')?.contains(event.target)) closeMore();
  });
  document.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    if (moreMode !== null) { event.stopPropagation(); closeMore(true); return; }
    const wasPicker = !picker.hidden, wasView = !viewMenu.hidden;
    if (!wasPicker && !wasView) return;
    event.stopPropagation();
    closeMenus();
    (wasPicker ? monthButton : viewButton)?.focus();
  });
  drawHeader();
  readSettings();
}
