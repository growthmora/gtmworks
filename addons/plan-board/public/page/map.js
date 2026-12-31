import { readOrder } from './read-order.js';
import { current } from './board.js';
import { api, el, failedWith, say, t, tn } from './shared.js';
import { cardOf, cardWindow, drawCard, saveCard } from './card.js';
import { layers, tileMap } from './map-tiles.js';
import { held } from './state.js';
import { icon } from '../card-icons.js';

// A Plan card's location (#1389, spec #1365 story 49): set in its Location popover by a place found in the install's
// place search (searched when the person presses Enter or Search, never as they type, as the search's terms ask) or by
// a point pressed on its map, which the search names; shown on the open card with its map, name and address, and as a
// badge with its name on the card's front; changed and taken off from the open card. All of it is the Map board feature's
// (#1386): while the board has the Map off, no location is offered or shown.
/** What the Location popover found, and whether it is asking. */
Object.assign(held, { places: { q: '', found: null, asking: false, said: '' } });
const mapOn = () => Boolean(held.board?.features?.map && layers);

/** The location badge on a card's front: its name, or null. */
export function locationBadge(card) {
  if (!mapOn() || !card.location) return null;
  return el('span', { class: 'badge-location', role: 'img', title: t('locationBadge', card.location.name), 'aria-label': t('locationBadge', card.location.name) },
    el('span', { class: 'pin-mark', 'aria-hidden': 'true' }), el('bdi', { text: card.location.name }));
}

/** A card's location set, as a place found or a point named, or taken off (null); drawn at once, then saved. */
function placeCard(given, location) {
  newTurn();
  // The card as the board now holds it: the board read again meanwhile holds another object for it.
  const card = cardOf(given.id)?.card;
  if (!card) return;
  card.location = location;
  held.popover = null;
  saveCard(card, '/location', location ? 'PUT' : 'DELETE', location ?? undefined).then(made => { if (made) current(card).location = made.location; });
  say(location ? t('locationSetTo', location.name) : t('locationRemoved'));
  cardWindow.querySelector('[data-focus="location-action"]')?.focus();
}

/** Only the latest search's answer is shown, and only in its own popover. */
const placeReads = readOrder();
/** Each press of the popover's map, a place chosen or removed, and the popover opened or closed, so a press whose place search answers late is let go. */
let picking = 0;
/** A place chosen or removed, or the popover opened or closed by its buttons: a press or search from before is let go, and the popover starts empty. */
function newTurn() {
  picking++;
  placeReads.fence();
  held.places = { q: '', found: null, asking: false, said: '' };
}
/** The Location popover opened afresh, or closed. */
const openLocation = open => { newTurn(); held.popover = open ? 'location' : null; drawCard(); };

// The open card's map and the popover's: one each, kept while the card is drawn again, so their place and zoom stay.
let cardMap = null, pickMap = null, cardMapOf = null;

/** The open card's Location: its map, name and address, with Change and Remove; hidden while the board has the Map off. */
export function drawCardLocation(card, live) {
  if (!card.location) return null;
  const { name, address, lat, lng } = card.location;
  if (layers && !cardMap) cardMap = tileMap({ label: t('locationMap'), className: 'card-location-map' });
  if (cardMap) {
    cardMap.setPins([{ key: card.id, lat, lng, label: name, current: true }]);
    if (cardMapOf !== `${card.id}|${lat}|${lng}`) { cardMapOf = `${card.id}|${lat}|${lng}`; requestAnimationFrame(() => cardMap.show([{ lat, lng }])); }
  }
  return el('section', { class: 'card-location card-section', 'aria-labelledby': 'card-location-title', 'data-feature': 'map', hidden: !mapOn() },
    el('div', { class: 'card-section-head' }, icon('pin', 20), el('h3', { id: 'card-location-title', text: t('location') })),
    cardMap?.element,
    el('p', { class: 'location-name' }, el('bdi', { text: name })),
    address && address !== name ? el('p', { class: 'location-address muted' }, el('bdi', { text: address })) : null,
    live && el('div', { class: 'row' },
      el('button', { type: 'button', 'data-focus': 'location-change', 'aria-haspopup': 'dialog', text: t('locationChange'), onclick: () => openLocation(true) }),
      el('button', { type: 'button', 'data-focus': 'location-remove', text: t('locationRemove'), onclick: () => placeCard(card, null) })));
}
/** The Location button among the card's actions, while the board has the Map on. */
export const locationAction = () => el('button', { type: 'button', 'data-focus': 'location-action', 'data-feature': 'map', hidden: !mapOn(), 'aria-haspopup': 'dialog',
  'aria-expanded': String(held.popover === 'location'), text: t('location'), onclick: () => openLocation(held.popover !== 'location') });

/** Places asked of the install's place search through the gate: by words, or the place at a point. */
async function ask(query) {
  const mine = placeReads.anew();
  held.places = { ...held.places, asking: true, said: t('locationSearching') };
  drawCard();
  // A search asked again meanwhile is the one shown, and a popover closed meanwhile (by Escape, its close button or
  // another popover) shows none: this answer is let go, and says nothing.
  const late = () => placeReads.older(mine) || held.popover !== 'location';
  try {
    const { places } = await api('GET', `places?${new URLSearchParams(query)}`);
    if (late()) return places;
    held.places = { ...held.places, asking: false, found: places, said: places.length ? tn(places.length, 'locationFound', String(places.length)) : t('locationNone') };
    return places;
  } catch (error) {
    if (late()) return null;
    held.places = { ...held.places, asking: false, found: [], said: error.status === 503 ? t('locationBusy') : error.status === 404 ? t('locationNoSearch') : failedWith(error) };
    return null;
  } finally { if (!late()) { drawCard(); say(held.places.said); } }
}
/** A point pressed on the popover's map: named by the place search when it can be, by its point when not. */
async function pressed(card, point) {
  const lat = Math.round(point.lat * 1e6) / 1e6, lng = Math.round(point.lng * 1e6) / 1e6;
  const mine = ++picking;
  const places = await ask({ lat: String(lat), lng: String(lng) });
  // Chosen, removed, closed or pressed again meanwhile: this point is no longer the one asked for.
  if (mine !== picking || held.popover !== 'location' || cardOfPicking?.id !== card.id) return;
  const named = places?.[0];
  placeCard(card, { name: named?.name ?? t('locationPoint', lat.toFixed(5), lng.toFixed(5)), address: named?.address ?? '', lat, lng });
}

/** The Location popover: search for a place and choose one, or press a point on the map; Remove when the card has one. */
export function drawLocationPopover(card, shell) {
  const input = el('input', { type: 'search', value: held.places.q, placeholder: t('locationSearch'), 'aria-label': t('locationSearch'), dir: 'auto', maxlength: '200' });
  input.addEventListener('input', () => { held.places.q = input.value; });
  const form = el('form', { class: 'location-search', role: 'search', onsubmit: event => { event.preventDefault(); if (held.places.q.trim()) ask({ q: held.places.q.trim() }); } },
    input, el('button', { type: 'submit', disabled: held.places.asking || undefined, text: t('search') }));
  const found = held.places.found;
  const results = found === null ? null : found.length
    ? el('ul', { class: 'picks places' }, found.map((place, index) => el('li', {}, el('button', { type: 'button', 'data-focus': `place-${index}`, onclick: () => placeCard(card, place) },
      el('bdi', { class: 'place-name', text: place.name }), place.address && place.address !== place.name ? el('bdi', { class: 'place-address', text: place.address }) : null))))
    : el('p', { class: 'empty', text: held.places.said });
  if (layers && !pickMap) pickMap = tileMap({ label: t('locationPickMap'), onPress: point => pressed(cardOfPicking, point), className: 'pick-map' });
  cardOfPicking = card;
  if (pickMap) {
    pickMap.setPins(card.location ? [{ key: card.id, lat: card.location.lat, lng: card.location.lng, label: card.location.name, current: true }] : []);
    if (pickMapOf !== card.id) { pickMapOf = card.id; requestAnimationFrame(() => pickMap.show(card.location ? [card.location] : [])); }
  }
  // An install with no place search offers the map alone.
  const searched = layers?.search !== false;
  return shell(t('location'), searched ? form : el('p', { class: 'note', text: t('locationNoSearch') }),
    el('p', { class: 'note', role: 'status', text: held.places.asking ? held.places.said : '' }),
    results,
    pickMap && searched && el('p', { class: 'note', text: t('locationPickHint') }), pickMap?.element,
    card.location ? el('button', { type: 'button', class: 'wide', 'data-focus': 'location-remove-popover', text: t('locationRemove'), onclick: () => placeCard(card, null) }) : null);
}
let cardOfPicking = null, pickMapOf = null;
