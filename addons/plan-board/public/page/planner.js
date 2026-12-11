import { api, el, failedWith, locale, say, t } from './shared.js';

// The Planner (#1394, spec #1365 story 84): the person's own day, a panel of the split screen (split.js). One day of
// their own time zone at a time, the day before and after a press away, and today's at another: the Plan cards they are a
// member of (and their Drawer's) and the checklist items given to them due that day, each with its time and its board,
// and their focus time that day. Plan my day lays a half hour of focus time for each thing due that has none, from 09:00
// or, today, from the next quarter hour; a block of focus time is added for one of the day's things or under a title of
// its own, and taken off. Every block is theirs alone (store/planner.mjs).

let panel = null;
/** The day shown, as its local midnight, and the Planner as last read for it. */
let day = midnight(new Date());
let held = null;
const time = at => new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(new Date(at));
const dayName = at => new Intl.DateTimeFormat(locale, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }).format(at);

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
    panel.querySelector('.planner-day').replaceChildren(el('p', { class: 'empty', text: t('loadFailed') }));
    say(failedWith(error));
  }
}
/** Another day shown: what was drawn for the day before goes at once, so nothing of it is pressed under the new day's name. */
const show = to => {
  day = to; held = null;
  panel.querySelector('.planner-date').textContent = dayName(day);
  panel.querySelector('.planner-day').replaceChildren(el('p', { class: 'empty', text: '…' }));
  readPlanner();
};

/** What a thing due is about: its board, or the card it is in and its board. */
const whereOf = thing => {
  const board = thing.drawer ? t('drawer') : thing.boardName;
  return thing.cardName !== undefined ? t('plannerInCard', thing.cardName, board) : t('plannerOnBoard', board);
};
/** The things due that day, cards and items, in the order they are due. */
const dueThings = () => [...held.cards.map(card => ({ ...card, kind: 'card', done: card.complete, card: card.id })),
  ...held.items.map(item => ({ ...item, kind: 'item', done: item.checked }))].sort((a, b) => a.due.localeCompare(b.due));

function draw() {
  const things = dueThings();
  const due = things.length ? el('ul', { class: 'planner-due', 'aria-labelledby': 'planner-due-title' }, things.map(thing => el('li', { class: thing.done ? 'done' : undefined, 'data-due': thing.id },
    el('time', { datetime: thing.due, text: time(thing.due) }),
    el('a', { href: `c/${thing.card}`, dir: 'auto', text: thing.name }),
    thing.done ? el('span', { class: 'note', text: t('plannerDone') }) : null,
    el('span', { class: 'note planner-where', dir: 'auto', text: whereOf(thing) }))))
    : el('p', { class: 'empty', text: t('plannerNothingDue') });
  const blocks = held.blocks.length ? el('ol', { class: 'planner-blocks', 'aria-labelledby': 'planner-focus-title' }, held.blocks.map(block => {
    const named = block.item?.name ?? block.card?.name ?? block.title ?? t('plannerFocus');
    const when = `${time(block.start)} – ${time(block.end)}`;
    return el('li', { class: 'planner-block', 'data-block': block.id },
      el('span', { class: 'planner-when', text: when }),
      block.card ? el('a', { href: `c/${block.card.id}`, dir: 'auto', text: named }) : el('span', { dir: 'auto', text: named }),
      el('button', { type: 'button', class: 'planner-remove', 'aria-label': t('plannerRemoveFocus', `${when} ${named}`), text: '×', onclick: async () => {
        try { await api('DELETE', `me/focus/${block.id}`); await readPlanner(); } catch (error) { say(failedWith(error)); }
      } }));
  })) : el('p', { class: 'empty', text: t('plannerNoFocus') });
  panel.querySelector('.planner-day').replaceChildren(
    el('h3', { id: 'planner-due-title', text: t('plannerDue') }), due,
    el('div', { class: 'planner-focus-head' }, el('h3', { id: 'planner-focus-title', text: t('plannerFocus') }),
      el('button', { type: 'button', class: 'planner-plan', text: t('plannerPlanDay'), onclick: planDay })),
    blocks, addForm(things));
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

/** The Planner's panel, drawn into `into`, and read whenever the panel is opened. */
export function startPlanner(into) {
  panel = into;
  panel.append(el('h2', { id: 'planner-title', text: t('plannerTitle') }),
    el('div', { class: 'planner-nav' },
      el('button', { type: 'button', 'aria-label': t('plannerPrevious'), text: '‹', class: 'planner-step', onclick: () => show(previousDay(day)) }),
      el('button', { type: 'button', text: t('plannerToday'), onclick: () => show(midnight(new Date())) }),
      el('button', { type: 'button', 'aria-label': t('plannerNext'), text: '›', class: 'planner-step', onclick: () => show(nextDay(day)) })),
    el('p', { class: 'planner-date', 'aria-live': 'polite', text: dayName(day) }),
    el('div', { class: 'planner-day' }, el('p', { class: 'empty', text: '…' })));
}
