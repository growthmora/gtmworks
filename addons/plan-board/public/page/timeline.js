import { canChange, colourOf, el, locale, t } from './shared.js';
import { current, idle, write } from './board.js';
import { saved } from './changes.js';
import { draw } from './lists.js';
import { initials, openCard, personOf, saveCard, saveDates, zone } from './card.js';
import { labelText } from './activity-words.js';
import { focusNext, viewBar, viewClose, viewIcon, viewSelect, viewStep } from './views.js';
import { held } from './state.js';
import { filteredBoard } from './filter.js';
import { dayOf, groupings, groupsOf, movedDates, scales, stepped, windowOf } from '../timeline.mjs';
import { asksNewTab } from './card-tab.js';

// The Timeline view (#1388, spec #1365 story 71; Trello's look from spec #2350): the board's Plan cards as bars from their
// start to their due date, on a scale of days, weeks, months, quarters or years, grouped by list, member or label or not at
// all, each group saying how many of its cards are not scheduled and listing them on a press. A Member drags a bar to move
// its dates by whole days, or one of its ends to move that date alone (a card's Dates, saved as the Dates popover saves
// them, so each date changed is an entry of the card's activity); and adds a card to a list with its dates. The reckoning
// is ../timeline.mjs's; this file draws it, in Trello's panel: a 200 px group column that stays in view, day columns behind
// it, 32 px bars, and the Add at the panel's foot.
/** What a bar needs beside its name (its ends, its complete box and each face), the least of a name worth reading, and the
    room a bar that cannot hold it keeps after it for the whole name, in pixels. */
const barRoom = 60, faceRoom = 22, nameRoom = 96, nameAfter = 200;
const besideName = card => barRoom + Math.min(card.members.length, 3) * faceRoom;
const nameIsAfter = (bar, width) => (bar.to - bar.from) * width < besideName(bar.card) + nameRoom;
const dayWidths = { day: 64, week: 24, month: 6, quarter: 3, year: 1.2 };
/** The first day of a week, from the page's locale's. */
const weekStart = (() => { try { const first = /** @type {any} */ (new Intl.Locale(locale)).getWeekInfo?.()?.firstDay ?? new Intl.Locale(locale).weekInfo?.firstDay; return first ? first % 7 : 1; } catch { return 1; } })();
Object.assign(held, { timeline: { scale: 'week', grouping: 'list', anchor: dayOf(Date.now()), open: new Set(), adding: null, scrollTop: 0 } });
const dayText = (day, options) => new Intl.DateTimeFormat(locale, { timeZone: 'UTC', ...options }).format(new Date(day * 86400000));
/** A column's heading, as its scale reads it. */
function headingOf(scale, column) {
  if (scale === 'day') return dayText(column.from, { weekday: 'short', day: 'numeric' });
  if (scale === 'week') return dayText(column.from, { day: 'numeric', month: 'short', ...new Date(column.from * 86400000).getUTCFullYear() !== new Date().getFullYear() && { year: 'numeric' } });
  if (scale === 'month') return dayText(column.from, { month: 'short', year: 'numeric' });
  if (scale === 'quarter') { const at = new Date(column.from * 86400000); return t('timelineQuarter', String(Math.floor(at.getUTCMonth() / 3) + 1), dayText(column.from, { year: 'numeric' })); }
  return dayText(column.from, { year: 'numeric' });
}
/** A group's name: its list's, its member's or its label's, or what a group of none is called. */
function groupName(grouping, group) {
  if (grouping === 'list') return group.name;
  if (grouping === 'none') return t('timelineAllCards');
  if (group.key === null) return t(grouping === 'member' ? 'timelineNoMember' : 'timelineNoLabel');
  if (grouping === 'member') return personOf(group.key).name;
  const label = held.board.labels.find(one => one.id === group.key);
  return label ? labelText(label) : '';
}
/** The dates a bar shows, read out. */
const spanText = card => {
  const at = iso => new Intl.DateTimeFormat(locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(iso));
  return card.start && card.due ? t('datesFromTo', at(card.start), at(card.due)) : card.due ? t('dueOn', at(card.due)) : t('startsOn', at(card.start));
};

/** The Timeline drawn from the board as the page holds it. */
export function drawTimeline() {
  const state = held.timeline;
  const window = windowOf(state.scale, state.anchor, weekStart);
  const width = dayWidths[state.scale];
  const days = window.to - window.from;
  const at = day => `${(day - window.from) * width}px`;
  const today = dayOf(Date.now());
  const groups = groupsOf(filteredBoard(), state.grouping, window, bar => bar.to + (nameIsAfter(bar, width) ? Math.ceil(nameAfter / width) : 0)).map(group => {
    const name = groupName(state.grouping, group);
    const key = String(group.key);
    const open = state.open.has(key);
    // A group's head: its name and, for cards with no date, how many, listing them on a press.
    const head = el('div', { class: 'tl-group' }, el('h2', { dir: 'auto', text: name }),
      group.unscheduled.length ? el('span', { class: 'tl-unscheduled' },
        el('button', { type: 'button', class: 'timeline-unscheduled', 'data-key': `unscheduled-${key}`, 'aria-expanded': String(open),
          text: t('timelineNotScheduled', String(group.unscheduled.length)), onclick: () => { if (open) state.open.delete(key); else state.open.add(key); draw(); } }),
        el('button', { type: 'button', class: 'view-button-ob sq add', 'aria-label': t('timelineAddCard'), title: t('timelineAddCard'), onclick: () => openAdding(group.list ?? held.board.lists[0]?.id) }, viewIcon('plus'))) : null,
      open ? el('ul', { class: 'timeline-unscheduled-cards', 'aria-label': t('timelineNotScheduledIn', name) },
        group.unscheduled.map(card => el('li', { 'data-card-id': card.id }, el('button', { type: 'button', dir: 'auto', text: card.name, onclick: () => openCard(card.id) })))) : null);
    // Each lane's bars are one list of elements: `el` flattens its own children one level.
    const lanes = group.lanes.flatMap((lane, laneAt) => lane.map(bar => drawBar(bar, window, width, 8 + laneAt * 40)));
    const laneHeight = Math.max(57, 16 + group.lanes.length * 40);
    const track = el('div', { class: 'tl-lane', 'data-group': key, role: 'group', 'aria-label': name, style: `min-height: ${laneHeight}px; width: ${days * width}px` },
      today >= window.from && today < window.to ? el('span', { class: 'tl-today', style: `inset-inline-start: ${at(today)}; width: ${width}px`, 'aria-hidden': 'true' }) : null,
      lanes);
    return el('div', { class: 'tl-row timeline-group', 'data-group': key, 'aria-label': name }, head, track);
  });
  // The columns behind the groups, and their headings over them.
  const columns = el('div', { class: 'tl-cols', 'aria-hidden': 'true' }, window.columns.map((column, index) => el('div', {
    class: `tl-col${index % 2 ? ' off' : ''}${column.from <= today && today < column.to ? ' today' : ''}`, style: `inset-inline-start: ${at(column.from)}; width: ${(column.to - column.from) * width}px` })));
  const heads = el('div', { class: 'tl-head-row' }, el('div', { class: 'tl-corner' }, el('span', { class: 'visually-hidden', text: t('timelineGroupBy') })),
    el('div', { class: 'tl-head' }, window.columns.map(column => el('div', { class: 'tl-col-head', style: `inset-inline-start: ${at(column.from)}; width: ${(column.to - column.from) * width}px`, text: headingOf(state.scale, column) }))));
  const root = el('div', { class: 'timeline', 'data-scale': state.scale },
    viewBar(
      el('span', { class: 'view-bar-title big timeline-span', 'aria-live': 'polite', text: t('timelineShowing', dayText(window.from, { day: 'numeric', month: 'short', year: 'numeric' }), dayText(window.to - 1, { day: 'numeric', month: 'short', year: 'numeric' })) }),
      viewStep(t(`timelinePrevious_${state.scale}`), 'chevronLeft', () => { state.anchor = stepped(state.scale, state.anchor, -1); draw(); }),
      el('button', { type: 'button', class: 'view-button-ob', 'data-key': 'timeline-today', text: t('timelineToday'), onclick: () => { state.anchor = dayOf(Date.now()); draw(); } }),
      viewStep(t(`timelineNext_${state.scale}`), 'chevronRight', () => { state.anchor = stepped(state.scale, state.anchor, 1); draw(); }),
      el('span', { class: 'sep', 'aria-hidden': 'true' }),
      viewSelect(t('timelineScale'), state.scale, Object.keys(scales).map(scale => [scale, t(`timelineScale_${scale}`)]), value => { state.scale = value; draw(); }),
      viewSelect(t('timelineGroupBy'), state.grouping, groupings.map(grouping => [grouping, t(`timelineGroup_${grouping}`)]), value => { state.grouping = value; state.open.clear(); draw(); }),
      el('span', { class: 'grow' }),
      viewClose()),
    // Nothing in these dates is said once, above the lanes, never in each empty one.
    groups.length && groups.every(row => !row.querySelector('.timeline-bar')) ? el('p', { class: 'empty tl-none', role: 'status', text: t('timelineNothingHere') }) : null,
    el('div', { class: 'tl-scroll', onscroll: event => { state.scrollTop = event.target.scrollTop; } },
      el('div', { class: 'tl-inner', style: `--tl-w: ${days * width}px` }, columns, heads, groups)),
    state.adding ? drawAdding() : null,
    // One Add, at the foot of the view, as Trello draws it: a card in a list, with its dates.
    canChange && held.board.lists.length && !state.adding ? el('button', { type: 'button', class: 'view-fab', 'data-key': 'timeline-add', onclick: () => openAdding(held.board.lists[0].id) }, viewIcon('plus'), el('span', { text: t('timelineAdd') })) : null);
  queueMicrotask(() => { const scroll = root.querySelector('.tl-scroll'); if (scroll) scroll.scrollTop = state.scrollTop; });
  return root;
}

/**
 * A card's bar: its complete box, its name, which opens the card on a press, and its members' faces. Dragging it, or one
 * of its ends, moves its dates by whole days.
 */
function drawBar(bar, window, width, top) {
  const { card } = bar;
  const from = Math.max(bar.from, window.from), to = Math.min(bar.to, window.to);
  const said = spanText(card);
  const wide = Math.max((to - from) * width, 6);
  const labels = held.board.labels.filter(label => card.labels.includes(label.id));
  // A bar too short to hold its name writes it after its end, and one too short for its box and faces leaves them out.
  const look = el('div', { class: `timeline-bar${card.complete ? ' complete' : ''}${bar.before ? ' before' : ''}${bar.after ? ' after' : ''}${wide < besideName(card) + nameRoom ? ' name-after' : ''}${wide < besideName(card) ? ' narrow' : ''}`, 'data-card': card.id,
    style: `inset-inline-start: ${(from - window.from) * width}px; width: ${wide}px; top: ${top}px` },
  labels[0] ? el('span', { class: 'tl-stripe', style: `--stripe: ${colourOf(labels[0].colour).value}`, 'aria-hidden': 'true' }) : null,
  canChange ? el('span', { class: 'timeline-end start', 'data-part': 'start', 'aria-hidden': 'true' }) : null,
  completeBox(card),
  el('button', { type: 'button', class: 'timeline-bar-name', dir: 'auto', 'data-key': `bar-${card.id}`, 'aria-label': t('timelineBar', card.name, said), text: card.name,
    // A key opens the card here; a press, which the bar holds to drag it, opens it once let go unmoved (dragBar).
    onclick: event => { if (!canChange || event.detail === 0) openCard(card.id); } }),
  card.members.length ? el('span', { class: 'faces timeline-faces', 'aria-hidden': 'true' }, card.members.slice(0, 3).map(id => el('span', { class: 'face small', 'data-initials': initials(personOf(id).name) }))) : null,
  canChange ? el('span', { class: 'timeline-end due', 'data-part': 'due', 'aria-hidden': 'true' }) : null);
  if (canChange && !card.id.startsWith('pending-')) look.addEventListener('pointerdown', event => { if (!event.target.closest('.timeline-complete')) dragBar(event, look, card, width); });
  return look;
}
/** A bar's complete box, as a card front's (lists.js): a card with a due date is marked naming it. */
function completeBox(card) {
  const box = el(canChange ? 'button' : 'span', { class: 'timeline-complete', role: 'checkbox', 'aria-checked': String(Boolean(card.complete)),
    'aria-label': t('markComplete', card.name), title: card.complete ? t('markIncomplete') : t('markCompleteShort'), 'data-key': `complete-${card.id}` },
  viewIcon(card.complete ? 'checkCircle' : 'circle'));
  if (!canChange) return box;
  box.type = 'button';
  box.addEventListener('click', () => {
    // The card the board holds when the box is pressed, a read since this bar was drawn having made new ones (#3082).
    const now = current(card);
    if (now.id.startsWith('pending-')) return;
    now.complete = !now.complete;
    draw();
    saveCard(now, '', 'PATCH', now.due ? { complete: now.complete, due: now.due } : { complete: now.complete }, { draw: false }).then(redrawn);
  });
  return box;
}

/** The Timeline drawn once a save is answered, unless a bar is being dragged: its end draws it (CodeRabbit on #1871). */
const redrawn = () => { if (!held.dragging) draw(); };
/** Dragging a bar, or one of its ends, by whole days: drawn as it goes, saved once it is let go. */
function dragBar(event, look, card, width) {
  if (event.button !== 0) return;
  // The dates the bar showed when it was picked up: an answer that moves the card on during the drag is not what the
  // person is dragging, and the store refuses a move made for the occurrence they saw (#1881).
  const seen = { start: card.start, due: card.due };
  const part = event.target.closest('[data-part]')?.dataset.part ?? 'bar';
  const onName = Boolean(event.target.closest('.timeline-bar-name'));
  const startX = event.clientX;
  const left = parseFloat(look.style.insetInlineStart), wide = parseFloat(look.style.width);
  let days = 0, dragged = false;
  held.dragging = true;
  look.setPointerCapture?.(event.pointerId);
  const move = moved => {
    const dx = moved.clientX - startX;
    days = Math.round(dx / width);
    if (Math.abs(dx) > 3) { dragged = true; look.classList.add('dragging'); }
    if (part === 'bar') look.style.insetInlineStart = `${left + days * width}px`;
    else if (part === 'start') { look.style.insetInlineStart = `${left + days * width}px`; look.style.width = `${Math.max(wide - days * width, width)}px`; }
    else look.style.width = `${Math.max(wide + days * width, width)}px`;
  };
  // Let go, the drag is saved; cancelled by the browser, it is drawn back as it was.
  const end = released => {
    look.removeEventListener('pointermove', move);
    look.removeEventListener('pointerup', end);
    look.removeEventListener('pointercancel', cancel);
    look.classList.remove('dragging');
    held.dragging = false;
    // Others' changes that came during the drag go on the board now.
    queueMicrotask(idle);
    if (!released) { draw(); return; }
    // A press asking for a new tab opens it there (card-tab.js), by the click that follows: the bar stays drawn for it.
    if (!dragged && asksNewTab(released)) return;
    if (!dragged) { if (onName) openCard(card.id); else draw(); return; }
    const dates = movedDates(seen, part, days);
    if (dates.start === seen.start && dates.due === seen.due) { draw(); return; }
    // The card the board holds once the bar is let go, a read during the drag having made new ones (#3082).
    const now = current(card);
    now.start = dates.start; now.due = dates.due;
    draw();
    saveDates(now, { start: dates.start, due: dates.due, repeat: now.repeat, reminder: now.reminder, zone }, seen.due, { draw: false }).then(redrawn);
  };
  const cancel = () => end(false);
  look.addEventListener('pointermove', move);
  look.addEventListener('pointerup', end);
  look.addEventListener('pointercancel', cancel);
}

/** The Add form: a card's name, its list and its dates, from today to a week on. */
function openAdding(list) {
  if (!list) return;
  const today = new Date(), due = new Date();
  due.setDate(due.getDate() + 7);
  const date = at => `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
  held.timeline.adding = { list, name: '', start: date(today), due: date(due) };
  focusNext('adding-name');
  draw();
}
function drawAdding() {
  const adding = held.timeline.adding;
  // A list archived meanwhile by someone else is not where the card goes: the one the form then shows is.
  if (!held.board.lists.some(list => list.id === adding.list)) adding.list = held.board.lists[0]?.id ?? null;
  const close = () => { held.timeline.adding = null; focusNext('timeline-add'); draw(); };
  const form = el('form', { class: 'timeline-adding', 'aria-label': t('timelineAddCard') },
    el('label', {}, el('span', { text: t('cardName') }), el('input', { type: 'text', name: 'name', 'aria-label': t('cardName'), 'data-key': 'adding-name', required: true, maxlength: '16384', dir: 'auto', value: adding.name, oninput: event => { adding.name = event.target.value; } })),
    el('label', {}, el('span', { text: t('list') }), el('select', { name: 'list', 'aria-label': t('list'), 'data-key': 'adding-list', onchange: event => { adding.list = event.target.value; } },
      held.board.lists.map(list => el('option', { value: list.id, selected: list.id === adding.list, text: list.name })))),
    el('label', {}, el('span', { text: t('startDate') }), el('input', { type: 'date', name: 'start', 'aria-label': t('startDate'), 'data-key': 'adding-start', value: adding.start, oninput: event => { adding.start = event.target.value; } })),
    el('label', {}, el('span', { text: t('dueDate') }), el('input', { type: 'date', name: 'due', 'aria-label': t('dueDate'), 'data-key': 'adding-due', value: adding.due, oninput: event => { adding.due = event.target.value; } })),
    el('div', { class: 'row' }, el('button', { type: 'submit', class: 'primary', text: t('addCardButton') }), el('button', { type: 'button', text: t('cancel'), onclick: close })),
    el('p', { class: 'error', role: 'alert', 'aria-live': 'polite' }));
  form.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); close(); } });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const name = adding.name.replace(/\s*[\r\n]+\s*/g, ' ').trim();
    const list = held.board.lists.find(one => one.id === adding.list);
    // A start on its day's first moment, a due date at noon, as a bar's end dragged out gives one (../timeline.mjs).
    const start = adding.start ? new Date(`${adding.start}T00:00:00`).toISOString() : null;
    const due = adding.due ? new Date(`${adding.due}T12:00:00`).toISOString() : null;
    if (!name || !list) return;
    if (start && due && start > due) { form.querySelector('.error').textContent = t('startAfterDue'); return; }
    const card = { id: `pending-${++held.pending}`, list: list.id, name, start, due, complete: false, repeat: null, reminder: null, description: '', members: [], labels: [],
      checklists: [], attachments: [], cover: null, stickers: [], number: null, template: false, mirrorOf: null, voters: [], comments: 0, fields: {} };
    list.cards.push(card);
    adding.name = '';
    draw();
    write('POST', `lists/${list.id}/cards`, { name, at: 'end' }).then(made => {
      if (!made) { list.cards.splice(list.cards.indexOf(card), 1); draw(); return; }
      saved(card, made, 'card');
      card.number = made.number;
      if (start || due) saveDates(card, { start, due, repeat: null, reminder: null, zone }, null, { draw: false }).then(redrawn);
      else draw();
    });
  });
  return form;
}

/** What the Timeline lets go of when the person leaves it for another view: a card being added. */
export function leaveTimeline() { held.timeline.adding = null; }
