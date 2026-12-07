import { api, el, failedWith, t } from './shared.js';

// A person's email notifications (#1396, spec #1365 story 90), in the bell's panel (bell.js), worded as the REA reading
// records them: their frequency (Never, Periodically, Instantly) and the events they choose to be emailed of. Offered
// only while the install sends email: until its owner set a sending service, the section is not shown.
const place = document.getElementById('bell-email');
const frequencyWords = { never: 'emailNever', periodically: 'emailPeriodically', instantly: 'emailInstantly' };
/** Each event a person chooses, in the order the store keeps them (store/notifications.mjs emailEventKinds). */
const eventWords = ['mentions', 'comments', 'dueDates', 'removedFromCard', 'attachments', 'cardsCreated', 'cardsMoved', 'cardsArchived'];
const wordOf = event => `emailEvent${event[0].toUpperCase()}${event.slice(1)}`;
/** The person's choice as the Add-on answers it, null until read or when it could not be. */
let settings = null;
let saving = false;

/** The person's choice read again, as the bell's panel opens. */
export async function readEmail() {
  if (!place) return;
  try { settings = await api('GET', 'email'); } catch { settings = null; }
  draw();
}
async function save(change) {
  if (saving) return;
  saving = true;
  let said;
  try { settings = await api('PUT', 'email', change); said = t('emailSaved'); }
  catch (error) { said = failedWith(error); }
  saving = false;
  draw(said);
}
function draw(said = '') {
  place.hidden = !settings?.sending;
  if (!settings?.sending) { place.replaceChildren(); return; }
  const focused = document.activeElement && place.contains(document.activeElement) ? document.activeElement.id : null;
  const never = settings.frequency === 'never';
  const frequency = el('select', { id: 'email-frequency', 'aria-describedby': 'email-frequency-said', onchange: () => save({ frequency: frequency.value }) },
    Object.entries(frequencyWords).map(([value, word]) => el('option', { value, selected: settings.frequency === value, text: t(word) })));
  const events = el('fieldset', { class: 'bell-email-events', disabled: never },
    el('legend', { text: t('emailEvents') }),
    el('p', { class: 'note', text: t(never ? 'emailEventsOff' : 'emailEventsSaid') }),
    eventWords.map(event => el('label', { class: 'bell-toggle' },
      el('input', { type: 'checkbox', id: `email-event-${event}`, checked: settings.events.includes(event), 'aria-describedby': `email-event-${event}-said`,
        onchange: changed => save({ events: changed.target.checked ? [...settings.events, event] : settings.events.filter(one => one !== event) }) }),
      el('span', {}, el('strong', { text: t(wordOf(event)) }), el('small', { id: `email-event-${event}-said`, text: t(`${wordOf(event)}Said`) })))),
    el('p', { class: 'note', text: t('emailEventsWatching') }));
  place.replaceChildren(el('h3', { id: 'bell-email-title', text: t('emailTitle') }),
    el('label', { class: 'bell-email-frequency' }, `${t('emailFrequency')} `, frequency),
    el('p', { class: 'note', id: 'email-frequency-said', text: t(never ? 'emailNeverSaid' : 'emailFrequencySaid') }), events,
    el('p', { class: 'note', id: 'bell-email-said', role: 'status', text: said }));
  if (focused) document.getElementById(focused)?.focus();
}
