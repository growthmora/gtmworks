import { el, locale, t } from './shared.js';
import { cardOf, cardWindow, datesOf, localDate, localTime, reminderWords, repeatWords, saveDates, zone } from './card.js';
import { held } from './state.js';
import { icon } from '../card-icons.js';
import { popoverHead } from './popover-parts.js';

// The Dates popover of the open card (#1372, #2356): Trello's date range picker, a month's calendar over the start and due
// dates, each with its box, the due time, how it repeats and when it reminds. A day pressed in the calendar sets the
// date of the box last in hand (the due date at first); the boxes stay, so a date is typed as it always was.
const parsed = text => /^\d{4}-\d{2}-\d{2}$/.test(text) && !Number.isNaN(new Date(`${text}T00:00`).getTime()) && localDate(new Date(`${text}T00:00`)) === text ? new Date(`${text}T00:00`) : null;
/** The first day of the week: Sunday, as Trello draws it. */
const weekStart = () => 0;

export function drawDatesPopover(card, close) {
  const shownCard = card;
  // The due date the form shows: the occurrence a save is made for (#1881).
  const seenDue = card.due;
  held.datesShown = datesOf(card);
  const now = new Date();
  const due = card.due ? new Date(card.due) : new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1, 12, 0);
  const start = card.start ? new Date(card.start) : new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const startOn = el('input', { type: 'checkbox', checked: Boolean(card.start), 'aria-label': t('startDate') });
  const dateBox = (label, value, on) => el('input', { type: 'text', inputmode: 'numeric', dir: 'ltr', maxlength: '10', autocomplete: 'off', placeholder: t('dateFormat'), 'aria-label': label, value, disabled: !on });
  const startDay = dateBox(t('startDateDay'), localDate(start), Boolean(card.start));
  const dueOn = el('input', { type: 'checkbox', checked: Boolean(card.due), 'aria-label': t('dueDate') });
  const dueDay = dateBox(t('dueDateDay'), localDate(due), Boolean(card.due));
  // Opened, the keyboard is on the due date: its box, or its tick while the card has none (#5455).
  (card.due ? dueDay : dueOn).setAttribute('data-first', '');
  const dueTime = el('input', { type: 'time', value: localTime(due), 'aria-label': t('dueDateTime'), disabled: !card.due });
  const repeat = el('select', { 'aria-label': t('repeat'), disabled: !card.due }, el('option', { value: '', text: t('repeatNever') }),
    Object.entries(repeatWords).map(([value, text]) => el('option', { value, text, selected: card.repeat === value })));
  const reminder = el('select', { 'aria-label': t('setReminder'), disabled: !card.due }, el('option', { value: '', text: t('reminderNone') }),
    Object.entries(reminderWords).map(([value, text]) => el('option', { value, text, selected: card.reminder === Number(value) })));
  const error = el('p', { class: 'error', role: 'alert' });
  // Why a Save was refused is said above the actions, which a low window keeps over the box's end (#5475): brought into sight.
  const refuse = words => { error.textContent = words; error.scrollIntoView({ block: 'nearest' }); };

  // The calendar: one month at a time, the days of the boxes marked, the range between them shaded.
  let month = new Date((dueOn.checked ? parsed(dueDay.value) : null) ?? (startOn.checked ? parsed(startDay.value) : null) ?? now);
  month = new Date(month.getFullYear(), month.getMonth(), 1);
  let target = 'due';
  const title = el('h4', { class: 'dp-month', 'aria-live': 'polite' });
  const grid = el('div', { class: 'dp-grid', role: 'group', 'aria-labelledby': 'dp-month-title' });
  title.id = 'dp-month-title';
  const step = by => { month = new Date(month.getFullYear(), month.getMonth() + by, 1); drawGrid(); };
  const pick = (which, day) => {
    const [on, box] = which === 'start' ? [startOn, startDay] : [dueOn, dueDay];
    // A day of a neighbouring month shown greyed turns the grid to its month first, so the redraws keep it and its focus.
    month = new Date(day.getFullYear(), day.getMonth(), 1);
    if (!on.checked) { on.checked = true; on.dispatchEvent(new Event('change')); }
    box.value = localDate(day);
    error.textContent = '';
    drawGrid();
  };
  function drawGrid() {
    const from = startOn.checked ? parsed(startDay.value) : null, to = dueOn.checked ? parsed(dueDay.value) : null;
    // A day pressed keeps the focus through the redraw, so the card's keys (Escape) still reach it.
    const kept = grid.contains(document.activeElement) ? document.activeElement.dataset.day : null;
    title.textContent = new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(month);
    const first = (month.getDay() - weekStart() + 7) % 7;
    // The grid has one tab stop: the day the boxes name, or else the month's first when they name none of this month.
    const named = [to, from, now].map(one => one && localDate(one)).find(one => one && one.slice(0, 7) === localDate(month).slice(0, 7)) ?? localDate(month);
    const days = [...Array(7)].map((_, index) => el('span', { class: 'dp-week', 'aria-hidden': 'true', text: new Intl.DateTimeFormat('en', { weekday: 'short' }).format(new Date(2023, 0, 1 + ((weekStart() + index) % 7))) }));
    const cells = [...Array(42)].map((_, index) => {
      const day = new Date(month.getFullYear(), month.getMonth(), index - first + 1), said = localDate(day);
      const edge = (from && localDate(from) === said) || (to && localDate(to) === said);
      return el('button', { type: 'button', class: `dp-day${day.getMonth() === month.getMonth() ? '' : ' outside'}${said === localDate(now) ? ' today' : ''}${edge ? ' on' : ''}${from && to && day > from && day < to ? ' between' : ''}`,
        'aria-label': new Intl.DateTimeFormat(locale, { dateStyle: 'full' }).format(day), 'aria-pressed': String(Boolean(edge)), 'data-day': said, tabindex: said === named ? '0' : '-1',
        text: new Intl.NumberFormat(locale, { useGrouping: false }).format(day.getDate()), onclick: () => pick(target, day) });
    });
    grid.replaceChildren(...days, ...cells);
    if (kept) grid.querySelector(`[data-day="${kept}"]:not(.outside)`)?.focus();
  }
  startOn.addEventListener('change', () => { startDay.disabled = !startOn.checked; drawGrid(); });
  dueOn.addEventListener('change', () => { for (const field of [dueDay, dueTime, repeat, reminder]) field.disabled = !dueOn.checked; drawGrid(); });
  startDay.addEventListener('focus', () => { target = 'start'; });
  dueDay.addEventListener('focus', () => { target = 'due'; });
  for (const box of [startDay, dueDay]) box.addEventListener('input', () => { const read = parsed(box.value); if (read) { month = new Date(read.getFullYear(), read.getMonth(), 1); drawGrid(); } });
  // The arrow keys walk the days, a month on when the walk leaves it; a day the walk lands on takes the focus.
  grid.addEventListener('keydown', event => {
    const day = event.target.closest?.('.dp-day');
    const by = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[event.key];
    if (!day || !by) return;
    event.preventDefault();
    const next = new Date(`${day.dataset.day}T00:00`);
    next.setDate(next.getDate() + by);
    if (next.getMonth() !== month.getMonth() || next.getFullYear() !== month.getFullYear()) { month = new Date(next.getFullYear(), next.getMonth(), 1); drawGrid(); }
    grid.querySelector(`[data-day="${localDate(next)}"]:not(.outside)`)?.focus();
  });
  drawGrid();

  const save = dates => {
    if (dates.start && dates.due && dates.start > dates.due) { refuse(t('startAfterDue')); return; }
    // The card as the page has it now: a board read again while the form was open has a new one in its place.
    const card = cardOf(shownCard.id)?.card;
    if (!card) return close();
    Object.assign(card, { start: dates.start, due: dates.due, repeat: dates.repeat, reminder: dates.reminder });
    if (!dates.due) card.complete = false;
    held.popover = null;
    saveDates(card, { ...dates, zone }, seenDue);
    cardWindow.querySelector('[data-focus="dates"]')?.focus();
  };
  // A date whose controls were left as they were keeps the instant it has, so saving from another time zone (or in
  // the hour a clock reads twice) moves nothing; one set or changed is read on this browser's clock.
  const shown = { startDay: startDay.value, dueDay: dueDay.value, dueTime: dueTime.value };
  const asked = () => {
    if ((startOn.checked && !parsed(startDay.value)) || (dueOn.checked && !parsed(dueDay.value))) { refuse(t('dateInvalid')); return null; }
    const dueAt = !dueOn.checked || !dueDay.value ? null
      : card.due && dueDay.value === shown.dueDay && dueTime.value === shown.dueTime ? card.due
        : new Date(`${dueDay.value}T${dueTime.value || '12:00'}`).toISOString();
    return {
      start: !startOn.checked || !startDay.value ? null
        : card.start && startDay.value === shown.startDay ? card.start : new Date(`${startDay.value}T00:00`).toISOString(),
      due: dueAt,
      repeat: dueAt && repeat.value ? repeat.value : null,
      reminder: dueAt && reminder.value !== '' ? Number(reminder.value) : null,
    };
  };
  const saveAsked = () => { const dates = asked(); if (dates) save(dates); };
  // Enter in a date's or the time's box saves, as Save does (#5153).
  for (const box of [startDay, dueDay, dueTime]) box.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); saveAsked(); } });
  const calendar = el('div', { class: 'dp-cal', role: 'group', 'aria-label': t('calendar') },
    el('div', { class: 'dp-head' },
      el('button', { type: 'button', class: 'dp-step', 'aria-label': t('previousMonth'), onclick: () => step(-1) }, icon('chevLeft')),
      title,
      el('button', { type: 'button', class: 'dp-step', 'aria-label': t('nextMonth'), onclick: () => step(1) }, icon('chevRight'))),
    grid);
  return el('div', { class: 'popover dates-popover', role: 'dialog', 'aria-label': t('dates'),
    onkeydown: event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); close(); } } },
  popoverHead(t('dates'), close),
  el('div', { class: 'popover-body' }, calendar,
    el('div', { class: 'date-group' }, el('p', { class: 'field-name', 'aria-hidden': 'true', text: t('startDate') }), el('div', { class: 'date-row' }, el('label', { class: 'tick-hit' }, startOn), startDay)),
    el('div', { class: 'date-group' }, el('p', { class: 'field-name', 'aria-hidden': 'true', text: t('dueDate') }), el('div', { class: 'date-row' }, el('label', { class: 'tick-hit' }, dueOn), dueDay, dueTime)),
    el('label', { class: 'field' }, t('repeat'), repeat),
    el('label', { class: 'field' }, t('setReminder'), reminder),
    el('p', { class: 'hint', text: t('reminderHint') }),
    error,
    el('div', { class: 'date-actions' }, el('button', { type: 'button', class: 'primary', text: t('save'), onclick: saveAsked }),
      el('button', { type: 'button', text: t('remove'), onclick: () => save({ start: null, due: null, repeat: null, reminder: null }) }))));
}
