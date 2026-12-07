import { api, canChange, canvas, el, say, t } from './shared.js';
import { write } from './board.js';
import { draw, drawShownView, warnPast } from './lists.js';
import { openCard } from './card.js';
import { saved } from './changes.js';
import { shown } from './filter.js';
import { layers, tileMap } from './map-tiles.js';
import { held } from './state.js';

// The Map view (#1389, spec #1365 story 73): the board's open Plan cards that have a location, each a pin at it on the
// install's map (OpenStreetMap's tiles unless the install names others, satellite where it has them, map-tiles.js), the
// board's filter applied as on its lists. A pin opens its card. A Member presses a point of the map (or Enter at its
// centre) to add a card there: named, put at the end of the list chosen, its location the point, named by the place
// search. It is offered while the board has the Map board feature on (#1386); with the feature off, the board shows its
// Board view.
/** A card being added at a point: the point, its place once named, what is typed, and the list chosen. */
Object.assign(held, { mapAdding: null, mapDraft: '', mapList: null });
let map = null, fittedFor = null, pinsOf = '';

/** Whether a board can show its Map view: it has the Map on, and the install's map reached the page. */
export const mapShown = () => Boolean(held.board?.features?.map && layers);

/** The open cards a pin is drawn for: those with a location the filter shows, each with its list. */
const located = () => held.board.lists.flatMap(list => list.cards.filter(card => card.location && !card.mirrorOf && shown(card)).map(card => ({ card, list })));

/** A point pressed on the map: the composer opens there, and the place search names it. */
async function pressedAt(point) {
  if (!canChange || !held.board.lists.length) { if (canChange) say(t('addListFirst')); return; }
  const lat = Math.round(point.lat * 1e6) / 1e6, lng = Math.round(point.lng * 1e6) / 1e6;
  const adding = { lat, lng, name: t('locationPoint', lat.toFixed(5), lng.toFixed(5)), address: '', naming: true };
  held.mapAdding = adding;
  held.mapList ??= held.board.lists[0].id;
  draw();
  canvas.querySelector('.map-composer input')?.focus();
  try {
    const { places } = await api('GET', `places?${new URLSearchParams({ lat: String(lat), lng: String(lng) })}`);
    if (places[0]) Object.assign(adding, { name: places[0].name, address: places[0].address });
  } catch { /* named by its point */ }
  adding.naming = false;
  if (held.mapAdding === adding) { draw(); say(t('mapAddAt', adding.name)); }
}

/** A card added at the point chosen: at the end of the list chosen, with its location. */
function addAt(name) {
  const adding = held.mapAdding, list = held.board.lists.find(one => one.id === held.mapList) ?? held.board.lists[0];
  if (!adding || !list) return;
  const location = { name: adding.name, address: adding.address, lat: adding.lat, lng: adding.lng };
  const card = { id: `pending-${++held.pending}`, list: list.id, name, start: null, due: null, complete: false, repeat: null, reminder: null, description: '', members: [], labels: [],
    checklists: [], attachments: [], cover: null, stickers: [], number: null, template: false, mirrorOf: null, voters: [], fields: {}, comments: 0, location };
  list.cards.push(card);
  warnPast(list);
  held.mapAdding = null;
  held.mapDraft = '';
  draw();
  say(t('mapCardAdded', name, location.name));
  write('POST', () => `lists/${list.id}/cards`, { name, at: 'end', location }).then(made => {
    if (made) { saved(card, made, 'card'); if (canvas.dataset.view === 'map' && !held.dragging) drawShownView(); }
  });
}

/** The composer of a card added at a point: its place, its name, the list it goes to, Add and Cancel. */
function drawComposer() {
  const adding = held.mapAdding;
  const input = el('input', { type: 'text', value: held.mapDraft, 'aria-label': t('enterCardName'), placeholder: t('enterCardName'), dir: 'auto', 'data-key': 'map-composer-name', maxlength: '16384' });
  input.addEventListener('input', () => { held.mapDraft = input.value; });
  const cancel = () => { held.mapAdding = null; held.mapDraft = ''; draw(); canvas.querySelector('.map-viewport')?.focus(); };
  input.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); } });
  return el('form', { class: 'map-composer', 'aria-label': t('mapAddAt', adding.name),
    onsubmit: event => { event.preventDefault(); const name = held.mapDraft.trim(); if (name) addAt(name); else input.focus(); } },
  el('p', { class: 'map-composer-place' }, el('span', { class: 'pin-mark', 'aria-hidden': 'true' }), el('bdi', { text: adding.naming ? t('locationSearching') : adding.name })),
  input,
  el('label', { class: 'map-composer-list' }, t('mapInList'), ' ', el('select', { 'data-key': 'map-composer-list', onchange: event => { held.mapList = event.target.value; } },
    held.board.lists.map(list => el('option', { value: list.id, selected: list.id === held.mapList, text: list.name })))),
  el('div', { class: 'row' }, el('button', { type: 'submit', class: 'primary', text: t('addCard') }), el('button', { type: 'button', text: t('cancel'), onclick: cancel })));
}

/** The Map view, drawn in the board's place: its map kept from one drawing to the next, with its place and zoom. */
export function drawMap() {
  if (!map) {
    map = tileMap({ label: t('mapOfBoard'), onPress: canChange ? pressedAt : null, className: 'board-map' });
    map.element.querySelector('.map-viewport').dataset.key = 'map-viewport';
  }
  const cards = located();
  const pins = cards.map(({ card, list }) => ({ key: card.id, lat: card.location.lat, lng: card.location.lng, label: t('mapPin', card.name, card.location.name, list.name),
    onActivate: () => openCard(card.id) }));
  if (held.mapAdding) pins.push({ key: 'adding', lat: held.mapAdding.lat, lng: held.mapAdding.lng, label: held.mapAdding.name, current: true });
  map.setPins(pins);
  // The map is fitted to the board's pins when it is first shown for the board, or its pins first come.
  const now = cards.map(({ card }) => card.id).join();
  if (fittedFor !== held.board.id || (!pinsOf && now)) { fittedFor = held.board.id; requestAnimationFrame(() => map.show(pins)); }
  pinsOf = now;
  const all = held.board.lists.reduce((count, list) => count + list.cards.filter(card => !card.mirrorOf).length, 0);
  return el('section', { class: 'map-view', 'aria-label': t('viewMap') },
    el('div', { class: 'map-head' },
      el('p', { class: 'map-count', text: t('mapCount', String(cards.length), String(all - held.board.lists.reduce((count, list) => count + list.cards.filter(card => card.location && !card.mirrorOf).length, 0))) }),
      canChange ? el('p', { class: 'note', text: t('mapAddHint') }) : null),
    held.mapAdding ? drawComposer() : null,
    map.element,
    cards.length ? null : el('p', { class: 'map-empty', text: t('mapEmpty') }));
}
