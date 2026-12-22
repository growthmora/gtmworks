import { canChange, colourOf, colours, colourWords, editRefusal, el, notice, t } from './shared.js';
import { boardId, current, write } from './board.js';
import { draw } from './lists.js';
import { localDate, localTime, saveCard } from './card.js';
import { valueWords } from './activity-words.js';
import { closed, drawBoardMenu, morePanels, showPanel } from './board-menu.js';
import { featureOn } from './features.js';
import { held } from './state.js';
import { icon } from '../card-icons.js';

/** When this area starts: its panel is in the board menu before the menu is first drawn, after Board features', where it is turned on (../../areas.mjs pageAreas). */
export const starts = { when: 'menu-panels', after: ['features'] };

// Custom Fields (#1386, spec #1365 story 48), while the board has them on (features.js): the board menu's panel, where its
// Members and Admins make fields of five kinds, rename, order and delete them, choose which show on card fronts and give
// a dropdown its options with their colours; the open card's section, where a value of each is set, changed and cleared;
// and the badges on a card's front. Each change is an entry of the board's activity, a value's of the card's too.
export const kinds = ['text', 'number', 'date', 'checkbox', 'dropdown'];
const kindWords = { text: 'fieldText', number: 'fieldNumber', date: 'fieldDate', checkbox: 'fieldCheckbox', dropdown: 'fieldDropdown' };
/** The colours an option takes: the labels' ten plain ones, or none. */
const optionColours = () => colours.filter(colour => !colour.shade);
/** The board's fields in their order, while it has Custom Fields on: none when it is off. */
export const fieldsShown = () => featureOn('customFields') ? held.board.fields ?? [] : [];

/** The badges of the fields a card's front shows (story 32): each with a value, in the fields' order. */
export function fieldBadges(card) {
  return fieldsShown().filter(field => field.onFront && card.fields?.[field.id] !== undefined).map(field => {
    const value = card.fields[field.id];
    if (field.kind === 'checkbox') return el('span', { class: 'badge field-badge checkbox', title: field.name, 'aria-label': t('fieldTicked', field.name) },
      el('span', { 'aria-hidden': 'true', text: '✓ ' }), el('bdi', { text: field.name }));
    const option = field.kind === 'dropdown' ? field.options.find(one => one.id === value) : null;
    const colour = option?.colour ? colourOf(option.colour) : null;
    const said = t('fieldIs', field.name, valueWords(field, value, { short: true }));
    return el('span', { class: `badge field-badge ${field.kind}${colour ? ' coloured' : ''}`, title: said, 'aria-label': said, style: colour ? `--label: ${colour.value}; --ink: ${colour.ink}` : undefined },
      field.kind === 'dropdown' ? el('bdi', { text: option?.name ?? '…' }) : [el('bdi', { class: 'field-name', text: `${field.name}: ` }), el('bdi', { text: valueWords(field, value, { short: true }) })]);
  });
}

/** A card's value of a field set (or cleared, `value` null) by a Member: drawn at once, saved in the board's order of writes. */
function setValue(card, field, value) {
  card = current(card);
  const fields = { ...card.fields };
  if (value === null) delete fields[field.id]; else fields[field.id] = value;
  card.fields = fields;
  saveCard(card, `/fields/${field.id}`, 'PUT', { value }, { front: field.onFront });
}
/** A date-and-time box's value as an instant with its offset, or null. */
const instantOf = typed => typed ? new Date(typed).toISOString() : null;
/** An instant as a date-and-time box shows it, in the person's own time. */
const typedOf = iso => { if (!iso) return ''; const at = new Date(iso); return `${localDate(at)}T${localTime(at)}`; };

/**
 * What a person typed in a card's text or number field and has not saved yet, by card and field: the open card drawn
 * again for someone else's change keeps it.
 */
const drafts = new Map();
/** A typed box that keeps its draft across the card drawn again, dropped once it is saved or left as it was. */
function typedBox(card, field, value, attributes, save) {
  const key = `${card.id} ${field.id}`;
  const input = el('input', { ...attributes, value: drafts.get(key) ?? value ?? '' });
  // A half-typed number the browser refuses (`1e`) reads as empty: it is no draft to keep, so the card drawn again
  // under it shows the saved value, as leaving the box puts it back (#1917).
  input.addEventListener('input', () => { if (input.value === '' && input.validity.badInput) drafts.delete(key); else drafts.set(key, input.value); });
  input.addEventListener('change', () => { drafts.delete(key); save(input); });
  return input;
}

/** One field's control on the open card: what a Member sets its value with, or its value read. */
function controlOf(card, field, live) {
  const value = card.fields?.[field.id];
  const id = `card-field-${field.id}`;
  // One who may not change the board sees each field as its control, disabled, with what lets them (#3703, round 9 of
  // design-reference-layout): its value is read in it, and nothing they type reaches it. An archived card reads its values.
  if (!live && !canChange) return disabledControl(field, value, id);
  if (!live) {
    const text = field.kind === 'checkbox' ? t(value ? 'fieldTickedShort' : 'fieldNotTicked') : value === undefined ? t('fieldEmpty') : valueWords(field, value);
    return el('p', { class: 'field-value', id, dir: 'auto', text });
  }
  const label = { id, 'data-focus': id, 'aria-labelledby': `${id}-name` };
  switch (field.kind) {
    case 'checkbox':
      return el('input', { type: 'checkbox', ...label, checked: Boolean(value), onchange: event => setValue(card, field, event.target.checked ? true : null) });
    case 'dropdown':
      return el('select', { ...label, onchange: event => setValue(card, field, event.target.value || null) },
        el('option', { value: '', text: t('fieldChoose') }),
        field.options.map(option => el('option', { value: option.id, selected: option.id === value, text: option.colour ? `${option.name} (${colourWords(option.colour)})` : option.name })));
    case 'date':
      return el('input', { type: 'datetime-local', ...label, value: typedOf(value), onchange: event => setValue(card, field, instantOf(event.target.value)) });
    case 'number':
      return typedBox(card, field, value, { type: 'number', step: 'any', ...label, dir: 'ltr' }, input => {
        // A half-typed number (`1e`) reads as empty to the page, with the box's badInput: it is refused, not a clear.
        if (input.value.trim() === '' && !input.validity.badInput) return setValue(card, field, null);
        const number = Number(input.value);
        if (input.validity.badInput || !Number.isFinite(number) || Math.abs(number) >= 1e15) { notice(t('fieldNumberInvalid')); input.value = value ?? ''; return; }
        setValue(card, field, String(number));
      });
    default: {
      const input = typedBox(card, field, value, { type: 'text', ...label, dir: 'auto', maxlength: '1000', placeholder: t('fieldAddText') },
        typed => setValue(card, field, typed.value.replace(/\s+/g, ' ').trim() || null));
      input.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); input.blur(); } });
      return input;
    }
  }
}
/** A field's control drawn disabled, its value in it and the reason it is not open (shared.js editRefusal). */
function disabledControl(field, value, id) {
  const said = { id, disabled: true, title: editRefusal('change'), 'aria-labelledby': `${id}-name`, 'aria-describedby': 'card-fields-refusal' };
  if (field.kind === 'checkbox') return el('input', { type: 'checkbox', ...said, checked: Boolean(value) });
  if (field.kind === 'dropdown') return el('select', said, el('option', { value: '', text: value === undefined ? t('fieldChoose') : valueWords(field, value), selected: true }));
  if (field.kind === 'date') return el('input', { type: 'datetime-local', ...said, value: typedOf(value) });
  if (field.kind === 'number') return el('input', { type: 'number', ...said, dir: 'ltr', value: value ?? '', placeholder: t('fieldEmpty') });
  // A text value of up to 1000 characters wraps and is read whole, where one line would cut it (#3703's review).
  const text = el('textarea', { ...said, class: 'field-read', dir: 'auto', rows: String(Math.max(1, Math.ceil(String(value ?? '').length / 18))), placeholder: t('fieldEmpty') });
  text.value = value ?? '';
  return text;
}
/**
 * The open card's Custom Fields section: each of the board's fields in order, with its value. Hidden while they are off,
 * so it comes back when they are turned on again with a form open in the card (card.js `showFeatures`).
 */
export function drawCardFields(card, live) {
  const fields = held.board.fields ?? [];
  if (!fields.length || card.mirrorOf) return null;
  return el('section', { class: 'card-custom-fields card-section', 'aria-labelledby': 'card-custom-fields', 'data-feature': 'customFields', hidden: !featureOn('customFields') },
    el('div', { class: 'card-section-head' }, icon('textField', 20), el('h3', { id: 'card-custom-fields', text: t('customFields') })),
    el('div', { class: 'custom-fields-grid card-section-body' }, fields.map(field => el('div', { class: `custom-field ${field.kind}` },
      el('label', { id: `card-field-${field.id}-name`, for: `card-field-${field.id}`, dir: 'auto', text: field.name }), controlOf(card, field, live)))),
    !live && !canChange ? el('p', { class: 'muted fields-refusal', id: 'card-fields-refusal', text: editRefusal('change') }) : null);
}

// ---------- the Custom Fields panel of the board menu ----------
/** What the panel shows: the board's fields (null), a new field being made ('new'), or one field's id being edited. */
let editing = null, draft = { name: '', kind: 'text' }, confirming = false, saving = false;
/** One write of the panel: its answer holds the board's fields as they are now, which the panel shows. */
async function change(method, path, body, said = '') {
  if (saving) return null;
  saving = true; held.menuSaid = '';
  drawBoardMenu();
  const made = await write(method, path, body);
  saving = false;
  if (made) { held.board.fields = made.fields; held.menuSaid = said; dropGone(); draw(); } else held.menuSaid = t('saveFailed');
  drawBoardMenu();
  return made;
}
const fieldOf = id => held.board.fields.find(field => field.id === id);
/**
 * Each card's value of a field or an option no longer on the board taken off it: this page's own deletion reaches it by
 * its answer, not its socket, which brings other people's.
 */
function dropGone() {
  const options = new Map(held.board.fields.map(field => [field.id, field.kind === 'dropdown' ? new Set(field.options.map(option => option.id)) : null]));
  for (const card of [...held.board.lists.flatMap(list => list.cards), ...(held.board.archivedCards ?? [])]) {
    const kept = Object.entries(card.fields ?? {}).filter(([field, value]) => options.has(field) && (options.get(field)?.has(value) ?? true));
    if (kept.length !== Object.keys(card.fields ?? {}).length) card.fields = Object.fromEntries(kept);
  }
}
const focus = id => document.getElementById(id)?.focus();
function list() { editing = null; confirming = false; held.menuSaid = ''; drawBoardMenu(); }
function edit(id) { editing = id; confirming = false; held.menuSaid = ''; drawBoardMenu(); focus(id === 'new' ? 'new-field-name' : 'field-name'); }
/** A field or option moved one place up or down among its neighbours, to the position between the two it lands between. */
const positionTo = (items, index, by) => {
  const to = index + by, other = items[to];
  if (!other) return null;
  const beyond = items[to + by];
  return beyond ? (other.position + beyond.position) / 2 : by < 0 ? other.position / 2 : other.position + 16384;
};

function drawFieldsList(body, changes) {
  const fields = held.board.fields ?? [];
  body.append(fields.length ? el('ul', { class: 'fields-list' }, fields.map((field, index) => el('li', { class: 'field-row' },
    el('span', { class: 'field-row-name' }, el('bdi', { text: field.name }), el('span', { class: 'note', text: ` · ${t(kindWords[field.kind])}` }), field.onFront ? el('span', { class: 'note', text: ` · ${t('fieldOnFrontShort')}` }) : null),
    changes ? el('span', { class: 'row' },
      el('button', { type: 'button', class: 'icon', id: `field-up-${field.id}`, 'aria-label': t('fieldMoveUp', field.name), disabled: index === 0 || saving, text: '↑',
        onclick: async () => { await change('PATCH', `fields/${field.id}`, { position: positionTo(fields, index, -1) }); focus(`field-up-${field.id}`); } }),
      el('button', { type: 'button', class: 'icon', id: `field-down-${field.id}`, 'aria-label': t('fieldMoveDown', field.name), disabled: index === fields.length - 1 || saving, text: '↓',
        onclick: async () => { await change('PATCH', `fields/${field.id}`, { position: positionTo(fields, index, 1) }); focus(`field-down-${field.id}`); } }),
      el('button', { type: 'button', class: 'edit', id: `edit-field-${field.id}`, 'aria-label': t('editField', field.name), text: '✎', onclick: () => edit(field.id) })) : null)))
    : el('p', { class: 'empty', text: t('noFields') }));
  if (changes) body.append(el('button', { type: 'button', class: 'wide', id: 'new-field', text: t('newField'), onclick: () => { draft = { name: '', kind: 'text' }; edit('new'); } }));
  if (changes) drawSuggested(body, fields);
}
/**
 * Suggested fields (#3704, design-reference-layout: Custom Fields): the ones a marketing team adds first, each made in one
 * press with its kind and a dropdown's options, and offered while the board has no field of that name.
 */
const suggested = [
  { name: 'fieldSuggestPlatform', kind: 'dropdown', options: ['fieldOptionInstagram', 'fieldOptionLinkedIn', 'fieldOptionTikTok', 'fieldOptionYouTube', 'fieldOptionNewsletter'] },
  { name: 'fieldSuggestPublishDate', kind: 'date' },
  { name: 'fieldSuggestPriority', kind: 'dropdown', options: ['fieldOptionHigh', 'fieldOptionMedium', 'fieldOptionLow'], colours: ['red', 'yellow', 'green'] },
  { name: 'fieldSuggestStatus', kind: 'dropdown', options: ['fieldOptionNotStarted', 'fieldOptionInProgress', 'fieldOptionDone'], colours: [null, 'blue', 'green'] },
  { name: 'fieldSuggestRisk', kind: 'dropdown', options: ['fieldOptionLow', 'fieldOptionMedium', 'fieldOptionHigh'], colours: ['green', 'yellow', 'red'] },
  { name: 'fieldSuggestEffort', kind: 'number' },
];
function drawSuggested(body, fields) {
  const had = new Set(fields.map(field => field.name.toLocaleLowerCase()));
  const offered = suggested.filter(one => !had.has(t(one.name).toLocaleLowerCase()));
  if (!offered.length) return;
  const add = async one => {
    const made = await change('POST', `boards/${boardId}/fields`, { name: t(one.name), kind: one.kind }, t('fieldMade', t(one.name)));
    const field = made && made.fields?.find(each => each.name === t(one.name));
    for (const [index, option] of (field ? one.options ?? [] : []).entries()) await change('POST', `fields/${field.id}/options`, { name: t(option), colour: one.colours?.[index] ?? null });
    focus('new-field');
  };
  body.append(el('section', { class: 'fields-suggested', 'aria-labelledby': 'fields-suggested-title' }, el('h3', { id: 'fields-suggested-title', text: t('fieldsSuggested') }),
    el('ul', {}, offered.map(one => el('li', {}, el('button', { type: 'button', class: 'field-suggestion', disabled: saving, onclick: () => add(one) },
      el('span', { text: t(one.name) }), el('span', { class: 'note', text: t(kindWords[one.kind]) })))))));
}
function drawNewField(body) {
  const name = el('input', { type: 'text', id: 'new-field-name', maxlength: '100', dir: 'auto', value: draft.name, 'aria-label': t('fieldName') });
  name.addEventListener('input', () => { draft.name = name.value; });
  const make = async () => {
    const named = draft.name.replace(/\s+/g, ' ').trim();
    if (!named) { held.menuSaid = t('nameMissing'); drawBoardMenu(); focus('new-field-name'); return; }
    const made = await change('POST', `boards/${boardId}/fields`, { name: named, kind: draft.kind }, t('fieldMade', named));
    // A new dropdown opens to add its options.
    if (made) { editing = made.id; drawBoardMenu(); focus(draft.kind === 'dropdown' ? 'new-option-name' : 'field-name'); }
  };
  name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); make(); } });
  body.append(el('label', { class: 'field', for: 'new-field-name', text: t('fieldName') }), name,
    el('fieldset', { class: 'setting', id: 'new-field-kind' }, el('legend', { text: t('fieldKind') }), kinds.map(kind => el('label', {},
      el('input', { type: 'radio', name: 'new-field-kind', value: kind, checked: draft.kind === kind, onchange: () => { draft.kind = kind; } }), el('span', { text: t(kindWords[kind]) })))),
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', id: 'make-field', disabled: saving, text: t('create'), onclick: make }),
      el('button', { type: 'button', text: t('back'), onclick: list })));
}
function drawOptions(body, field) {
  const options = field.options;
  const colourSelect = (id, colour, onchange, labelled) => el('select', { id, 'aria-label': t('optionColour', labelled), disabled: saving, onchange },
    el('option', { value: '', text: t('noColour'), selected: !colour }), optionColours().map(one => el('option', { value: one.name, selected: one.name === colour, text: colourWords(one.name) })));
  body.append(el('h3', { text: t('fieldOptions') }), options.length ? el('ul', { class: 'options-list' }, options.map((option, index) => {
    const name = el('input', { type: 'text', id: `option-name-${option.id}`, maxlength: '100', dir: 'auto', value: option.name, 'aria-label': t('optionName', option.name), disabled: saving });
    name.addEventListener('change', () => { const named = name.value.replace(/\s+/g, ' ').trim(); if (named && named !== option.name) change('PATCH', `options/${option.id}`, { name: named }); else name.value = option.name; });
    const colour = option.colour ? colourOf(option.colour) : null;
    return el('li', { class: 'option-row' },
      el('span', { class: `swatch option-swatch${colour ? ` pattern-${colour.hue}` : ' none'}`, 'aria-hidden': 'true', style: colour ? `--label: ${colour.value}; --ink: ${colour.ink}` : undefined }),
      name, colourSelect(`option-colour-${option.id}`, option.colour, async event => { await change('PATCH', `options/${option.id}`, { colour: event.target.value || null }); focus(`option-colour-${option.id}`); }, option.name),
      el('button', { type: 'button', class: 'icon', id: `option-up-${option.id}`, 'aria-label': t('fieldMoveUp', option.name), disabled: index === 0 || saving, text: '↑',
        onclick: async () => { await change('PATCH', `options/${option.id}`, { position: positionTo(options, index, -1) }); focus(`option-up-${option.id}`); } }),
      el('button', { type: 'button', class: 'icon', id: `option-down-${option.id}`, 'aria-label': t('fieldMoveDown', option.name), disabled: index === options.length - 1 || saving, text: '↓',
        onclick: async () => { await change('PATCH', `options/${option.id}`, { position: positionTo(options, index, 1) }); focus(`option-down-${option.id}`); } }),
      el('button', { type: 'button', class: 'icon danger', id: `option-delete-${option.id}`, 'aria-label': t('deleteOption', option.name), disabled: saving, text: '×',
        onclick: async () => { await change('DELETE', `options/${option.id}`); focus('new-option-name'); } }));
  })) : el('p', { class: 'empty', text: t('noOptions') }));
  const name = el('input', { type: 'text', id: 'new-option-name', maxlength: '100', dir: 'auto', placeholder: t('addOption'), 'aria-label': t('addOption') });
  let colour = '';
  const add = async () => {
    const named = name.value.replace(/\s+/g, ' ').trim();
    if (!named) return;
    await change('POST', `fields/${field.id}/options`, { name: named, colour: colour || null });
    focus('new-option-name');
  };
  name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); add(); } });
  body.append(el('div', { class: 'row new-option' }, name, colourSelect('new-option-colour', null, event => { colour = event.target.value; }, t('addOption')),
    el('button', { type: 'button', id: 'add-option', disabled: saving, text: t('addOptionButton'), onclick: add })));
}
function drawField(body, field) {
  const name = el('input', { type: 'text', id: 'field-name', maxlength: '100', dir: 'auto', value: field.name, 'aria-label': t('fieldName'), disabled: saving });
  const rename = () => { const named = name.value.replace(/\s+/g, ' ').trim(); if (named && named !== field.name) change('PATCH', `fields/${field.id}`, { name: named }, t('fieldSaved')); else name.value = field.name; };
  name.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.isComposing) { event.preventDefault(); rename(); } });
  name.addEventListener('change', rename);
  body.append(el('label', { class: 'field', for: 'field-name', text: t('fieldName') }), name,
    el('p', { class: 'note', id: 'field-kind', text: t('fieldKindIs', t(kindWords[field.kind])) }),
    el('label', { class: 'setting toggle' }, el('input', { type: 'checkbox', id: 'field-on-front', checked: field.onFront, disabled: saving,
      onchange: async event => { await change('PATCH', `fields/${field.id}`, { onFront: event.target.checked }); focus('field-on-front'); } }),
    el('span', {}, el('strong', { text: t('fieldOnFront') }), el('span', { class: 'note', text: t('fieldOnFrontSaid') }))));
  if (field.kind === 'dropdown') drawOptions(body, field);
  body.append(confirming ? confirmDelete(field)
    : el('div', { class: 'row' }, el('button', { type: 'button', id: 'fields-back', text: t('back'), onclick: () => { list(); focus(`edit-field-${field.id}`); } }),
      el('button', { type: 'button', class: 'danger', id: 'delete-field', disabled: saving, text: t('deleteField'), onclick: () => { confirming = true; drawBoardMenu(); focus('delete-field-name'); } })));
}
/**
 * Deleting a field asks for its name to be typed first, as the REA reading's does: its value goes from every card and
 * nothing brings it back.
 */
function confirmDelete(field) {
  const typed = el('input', { type: 'text', id: 'delete-field-name', autocomplete: 'off', 'aria-describedby': 'delete-field-said' });
  const remove = el('button', { type: 'button', class: 'danger', id: 'confirm-delete-field', text: t('deleteField'), disabled: true,
    onclick: async () => { const made = await change('DELETE', `fields/${field.id}`, undefined, t('fieldDeleted', field.name)); if (made) { editing = null; confirming = false; drawBoardMenu(); focus('new-field'); } } });
  typed.addEventListener('input', () => { remove.disabled = typed.value.replace(/\s+/g, ' ').trim() !== field.name; });
  return el('div', { class: 'confirm', role: 'alertdialog', 'aria-labelledby': 'delete-field-said' }, el('p', { id: 'delete-field-said', text: t('deleteFieldSaid', field.name) }),
    el('label', { for: 'delete-field-name', text: t('deleteFieldType') }), typed,
    el('div', { class: 'row' }, remove,
      el('button', { type: 'button', id: 'cancel-delete-field', text: t('cancel'), onclick: () => { confirming = false; drawBoardMenu(); focus('delete-field'); } })));
}
function drawFields(body) {
  body.classList.add('board-fields');
  const changes = canChange && !closed;
  if (!featureOn('customFields')) { body.append(el('p', { class: 'note', text: t('customFieldsOff') })); return; }
  // A field deleted elsewhere while it was being edited: back to the list, saying so.
  if (editing && editing !== 'new' && !fieldOf(editing)) { editing = null; confirming = false; notice(t('fieldGone')); }
  if (editing === 'new' && changes) drawNewField(body);
  else if (editing && changes) drawField(body, fieldOf(editing));
  else drawFieldsList(body, changes);
}

/** The panel added to the board menu, before it is first drawn (start.js): this module is read deep in the page's imports. */
export const start = () => morePanels.push({
  name: 'fields', title: 'customFields', draw: drawFields, open: () => { editing = null; confirming = false; },
  // A field being made or edited is a panel of its own, as the reference's New field is; Back returns to the list.
  titleOf: () => editing === 'new' ? 'newField' : editing ? fieldOf(editing)?.name ?? 'customFields' : 'customFields',
  back: () => { if (editing) list(); else showPanel('menu'); },
  // Its list follows the board's fields as they change; a field being made or edited is not drawn again under the person's hands.
  live: () => editing === null,
  // Offered while the board has Custom Fields on, and nowhere while it is off.
  item: () => featureOn('customFields') ? el('button', { type: 'button', id: 'menu-fields', text: t('customFields'), onclick: () => showPanel('fields') }) : null,
});
