import { el, notice, t } from './shared.js';
import { write } from './board.js';
import { colours, colourWords, redraw } from './card.js';
import { chip } from './front-parts.js';
import { drawBoardMenu, labelEditing } from './board-menu.js';
import { held } from './state.js';

// A board's labels (#1372, #1646, #1701): made, changed and deleted from the open card and the board menu.
function labelsShown() { redraw(); if (held.menuOpen && held.menuPanel === 'labels' && !labelEditing) drawBoardMenu(); }
function makeLabel(fields) {
  const label = { id: `pending-${++held.pending}`, ...fields };
  held.board.labels.push(label);
  write('POST', `boards/${held.board.id}/labels`, fields).then(made => {
    if (!made) return;
    for (const one of held.board.lists.flatMap(each => each.cards)) one.labels = one.labels.map(id => id === label.id ? made.id : id);
    label.id = made.id;
    labelsShown();
  });
  return label;
}
function changeLabel(label, fields) {
  Object.assign(label, fields);
  write('PATCH', () => `labels/${label.id}`, fields, { gone: 'labelGone' });
}
function deleteLabel(label) {
  held.board.labels.splice(held.board.labels.indexOf(label), 1);
  for (const one of held.board.lists.flatMap(each => each.cards)) one.labels = one.labels.filter(id => id !== label.id);
  write('DELETE', () => `labels/${label.id}`, undefined, { gone: 'labelGone' });
}
/**
 * The form a label is made or edited in: how it will look, its title, its thirty colours, and Create or Save, Back and
 * Delete. `editing` holds what is typed ({id, name, colour}, id null for a new label); `redraw` draws the form again,
 * and `root` is what it is drawn in; `back` leaves it (a button of the form's, unless `backInHead`: the popover's head has
 * one); `made` is told of a label made.
 */
export function labelForm(editing, { redraw: again, root, back, made = () => {}, backInHead = false }) {
  const name = el('input', { type: 'text', value: editing.name, maxlength: '100', dir: 'auto', 'aria-label': t('labelTitle'), 'data-focus': 'label-title' });
  name.addEventListener('input', () => { editing.name = name.value; preview.replaceWith(preview = chip({ name: editing.name.trim(), colour: editing.colour }, { 'aria-hidden': 'true' })); });
  let preview = chip({ name: editing.name.trim(), colour: editing.colour }, { 'aria-hidden': 'true' });
  const grid = el('div', { class: 'colours', role: 'radiogroup', 'aria-label': t('selectColour') }, colours.map(colour => el('button', { type: 'button', role: 'radio',
    class: `swatch pattern-${colour.hue}`, style: `--label: ${colour.value}; --ink: ${colour.ink}`, 'aria-checked': String(editing.colour === colour.name), 'aria-label': colourWords(colour.name), title: colourWords(colour.name),
    onclick: () => { editing.colour = colour.name; again(); root().querySelector('.colours [aria-checked="true"]')?.focus(); } })));
  const save = () => {
    // Its name as the store keeps it, its spaces folded, so the page searches the name that was saved.
    const fields = { name: editing.name.replace(/\s+/g, ' ').trim(), colour: editing.colour };
    const label = editing.id && held.board.labels.find(one => one.id === editing.id);
    if (label) changeLabel(label, fields);
    else if (!editing.id) made(makeLabel(fields));
    // Deleted by someone else while it was being edited: nothing is saved, and the person is told.
    else notice(t('labelGone'));
    back();
  };
  const remove = () => {
    const label = held.board.labels.find(one => one.id === editing.id);
    if (label) deleteLabel(label);
    else notice(t('labelGone'));
    back();
  };
  return [el('div', { class: 'preview' }, preview),
    el('label', { class: 'field' }, t('labelTitle'), name),
    el('p', { class: 'field-name', text: t('selectColour') }), grid,
    // No colour at all (#3704, Trello's Remove color): the label is its name alone, outlined.
    el('button', { type: 'button', class: 'label-no-colour', 'aria-pressed': String(editing.colour === 'none'),
      onclick: () => { editing.colour = 'none'; again(); root().querySelector('.label-no-colour')?.focus(); } }, t('labelRemoveColour')),
    el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', text: editing.id ? t('save') : t('create'), onclick: save }),
      backInHead ? null : el('button', { type: 'button', text: t('back'), onclick: back }),
      editing.id ? el('button', { type: 'button', class: 'danger', text: t('deleteLabel'), onclick: remove }) : null)];
}

