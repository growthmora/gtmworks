import { api, el, failedWith, t } from './shared.js';

// A person's email notifications (#1396, spec #1365 story 90), worded as the REA reading records them: their frequency
// (Never, Periodically, Instantly) and the events they choose to be emailed of. One set is read for the page, and every
// place that draws it uses it: the bell's panel and the account's Settings page (#2362) show the same choice, a save in
// one updates both, and a change made while a save is on its way is queued after it rather than dropped.
const frequencyWords = { never: 'emailNever', periodically: 'emailPeriodically', instantly: 'emailInstantly' };
/** Each event a person chooses, in the order the store keeps them (store/notifications.mjs emailEventKinds). */
const eventWords = ['mentions', 'comments', 'dueDates', 'removedFromCard', 'attachments', 'cardsCreated', 'cardsMoved', 'cardsArchived'];
const wordOf = event => `emailEvent${event[0].toUpperCase()}${event.slice(1)}`;
/** The ids the bell gives its controls; another place gives its own, so two places on one page keep their labels. */
const bellIds = { frequency: 'email-frequency', event: event => `email-event-${event}`, said: 'bell-email-said', title: 'bell-email-title' };
/** The person's choice as the Add-on answers it, null until read or when it could not be, and what its last save said. */
let settings = null;
let said = '';
/** Saves are written one after another, in the order the person chose them. */
let writes = Promise.resolve();
/** How many saves are queued; the places are drawn again when the last answer is in. */
let queued = 0;
/** Every place this page draws the choice, so a save's answer reaches all of them. */
const panels = new Set();

/**
 * The person's email notifications in one place of a page, drawn only while the install sends email.
 * @param {HTMLElement|null} place @param {{frequency:string,event:(event:string)=>string,said:string,title:string}} [ids]
 * @returns {{read:()=>Promise<void>}}
 */
export function emailPanel(place, ids = bellIds) {
  const panel = { place, ids, draw: text => draw(panel, text) };
  panels.add(panel);
  /** The person's choice read again, as the place opens. */
  async function read() {
    await writes.catch(() => {});
    try { settings = await api('GET', 'email'); } catch { settings = null; }
    said = '';
    for (const one of panels) one.draw('');
  }
  return { read };
}
/** A change applied to the page's choice at once, and written after every change before it. */
function save(change) {
  if (!settings) return;
  settings = { ...settings, ...change };
  said = '';
  for (const one of panels) one.draw('');
  queued += 1;
  writes = writes.then(async () => {
    try { settings = await api('PUT', 'email', change); said = t('emailSaved'); }
    catch (error) {
      said = failedWith(error);
      // What the store still has, so the places show its choice rather than the one it refused.
      try { settings = await api('GET', 'email'); } catch { /* the panel keeps what it showed */ }
    }
    queued -= 1;
    if (!queued) for (const one of panels) one.draw(said);
  });
}
/** One place's controls, drawn from the page's choice. @param {{place:HTMLElement|null,ids:typeof bellIds,draw:(text:string)=>void}} panel */
function draw(panel, text) {
  const { place, ids } = panel;
  if (!place) return;
  place.hidden = !settings?.sending;
  if (!settings?.sending) { place.replaceChildren(); return; }
  const focused = document.activeElement && place.contains(document.activeElement) ? document.activeElement.id : null;
  const never = settings.frequency === 'never';
  const frequency = el('select', { id: ids.frequency, 'aria-describedby': `${ids.frequency}-said`, onchange: () => save({ frequency: frequency.value }) },
    Object.entries(frequencyWords).map(([value, word]) => el('option', { value, selected: settings.frequency === value, text: t(word) })));
  const events = el('fieldset', { class: 'bell-email-events', disabled: never },
    el('legend', { text: t('emailEvents') }),
    el('p', { class: 'note', text: t(never ? 'emailEventsOff' : 'emailEventsSaid') }),
    eventWords.map(event => {
      const box = ids.event(event);
      return el('label', { class: 'bell-toggle' },
        el('input', { type: 'checkbox', id: box, checked: settings.events.includes(event), 'aria-describedby': `${box}-said`,
          onchange: changed => save({ events: changed.target.checked ? [...settings.events, event] : settings.events.filter(one => one !== event) }) }),
        el('span', {}, el('strong', { text: t(wordOf(event)) }), el('small', { id: `${box}-said`, text: t(`${wordOf(event)}Said`) })));
    }),
    el('p', { class: 'note', text: t('emailEventsWatching') }));
  place.replaceChildren(el('h3', { id: ids.title, text: t('emailTitle') }),
    el('label', { class: 'bell-email-frequency' }, `${t('emailFrequency')} `, frequency),
    el('p', { class: 'note', id: `${ids.frequency}-said`, text: t(never ? 'emailNeverSaid' : 'emailFrequencySaid') }), events,
    el('p', { class: 'note', id: ids.said, role: 'status', text: text }));
  if (focused) document.getElementById(focused)?.focus();
}
