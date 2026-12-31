import { el, t } from './shared.js';

// A map drawn from the install's tiles (#1389, spec #1365 stories 49 and 73), with no script but the Add-on's: the
// board's Map view and a card's location draw on it. Its tiles come from the address the gate passes the page
// (contract.mjs gateHeaders.map; OpenStreetMap's own unless the install names another), at most a screenful and a ring
// of tiles at once, cached by the browser as the tile server says, and its attribution is always shown on it, as the
// tiles' terms ask. A person drags it or uses the arrows to move it, the wheel, the buttons or + and - to zoom, and
// presses a point (or Enter, at its centre) to choose it. The ground is not mirrored in Arabic: the map reads left to
// right in every language, and its buttons and attribution stand at the page's end.
const size = 256;
const minZoom = 1;
/** The install's layers, written on the board's page by the Add-on: a street one always, and a satellite one where the install has it. */
export const layers = (() => { try { return JSON.parse(document.getElementById('board')?.dataset.map || 'null'); } catch { return null; } })();

/** A point's place on the world at a zoom, in pixels from its top left. */
export function project(lat, lng, zoom) {
  const scale = size * 2 ** zoom, sin = Math.min(Math.max(Math.sin(lat * Math.PI / 180), -0.9999), 0.9999);
  return { x: (lng + 180) / 360 * scale, y: (0.5 - Math.log((1 + sin) / (1 - sin)) / (4 * Math.PI)) * scale };
}
/** The point at a place on the world at a zoom. */
export function unproject(x, y, zoom) {
  const scale = size * 2 ** zoom, n = Math.PI - 2 * Math.PI * y / scale;
  return { lat: 180 / Math.PI * Math.atan(Math.sinh(n)), lng: (((x / scale * 360) % 360) + 360) % 360 - 180 };
}

/**
 * A map: `label` names it to a screen reader; `onPress(point)` is told a point pressed on it (none when it is only read).
 * Returns its element, `setPins` (each `{ key, lat, lng, label, onActivate }`, drawn as a button), `show` (the map moved
 * to hold the points given), and `layerOf` (the layer shown).
 */
export function tileMap({ label, onPress = null, className = '' }) {
  const street = layers?.street, satellite = layers?.satellite;
  let layer = 'street', zoom = 2, centre = project(20, 0, 2), pins = [], drawnAt = '', shownOnce = false;
  const tiles = el('div', { class: 'map-tiles', 'aria-hidden': 'true' });
  const pinLayer = el('div', { class: 'map-pins' });
  const viewport = el('div', { class: `map-viewport${onPress ? ' pressable' : ''}`, dir: 'ltr', tabindex: '0', role: 'application', 'aria-label': label,
    'aria-roledescription': t('mapRole') }, tiles, pinLayer);
  const credit = el('p', { class: 'map-credit' });
  const zoomIn = el('button', { type: 'button', class: 'map-zoom', 'aria-label': t('mapZoomIn'), text: '+', onclick: () => zoomTo(zoom + 1) });
  const zoomOut = el('button', { type: 'button', class: 'map-zoom', 'aria-label': t('mapZoomOut'), text: '−', onclick: () => zoomTo(zoom - 1) });
  const layerButtons = satellite ? ['street', 'satellite'].map(name => el('button', { type: 'button', class: 'map-layer', 'data-layer': name, 'aria-pressed': String(name === layer),
    text: t(name === 'street' ? 'mapStreet' : 'mapSatellite'), onclick: () => { layer = name; drawnAt = ''; tiles.replaceChildren(); draw(); } })) : [];
  const controls = el('div', { class: 'map-controls' },
    el('div', { class: 'map-zooms', role: 'group', 'aria-label': t('mapZoom') }, zoomIn, zoomOut),
    layerButtons.length ? el('div', { class: 'map-layers', role: 'group', 'aria-label': t('mapLayer') }, layerButtons) : null);
  // Said over a map none of whose tiles load (no map service): a broken picture a tile said nothing.
  const note = el('p', { class: 'map-note', role: 'status' });
  note.hidden = true;
  const say = lost => { note.hidden = !lost; note.textContent = lost ? t('mapNoTiles') : ''; };
  const missed = image => { image.classList.add('missing'); if (![...tiles.children].some(one => one.complete && one.naturalWidth)) say(true); };
  const element = el('div', { class: `tile-map ${className}`.trim() }, viewport, controls, credit, note);
  const shown = () => layer === 'satellite' && satellite ? satellite : street;
  const width = () => viewport.clientWidth || 1, height = () => viewport.clientHeight || 1;
  const wrapped = () => { const world = size * 2 ** zoom; centre = { x: ((centre.x % world) + world) % world, y: Math.min(Math.max(centre.y, 0), world) }; };

  let waiting = false;
  function draw() {
    if (!street) return;
    // Drawn while the page is being drawn again, the viewport is out of the page and has no size: drawn once it is back.
    if (!viewport.isConnected || !viewport.clientWidth) {
      if (!waiting) { waiting = true; requestAnimationFrame(() => { waiting = false; if (viewport.isConnected && viewport.clientWidth) draw(); }); }
      return;
    }
    wrapped();
    const w = width(), h = height(), left = centre.x - w / 2, top = centre.y - h / 2, count = 2 ** zoom;
    const at = `${layer}|${zoom}|${Math.round(left)}|${Math.round(top)}|${w}|${h}`;
    if (at !== drawnAt) {
      drawnAt = at;
      const wanted = new Map();
      for (let x = Math.floor(left / size) - 1; x <= Math.floor((left + w) / size) + 1; x++) {
        for (let y = Math.max(Math.floor(top / size) - 1, 0); y <= Math.min(Math.floor((top + h) / size) + 1, count - 1); y++) {
          const tileX = ((x % count) + count) % count;
          wanted.set(`${zoom}/${x}/${y}`, { src: shown().tiles.replace('{z}', zoom).replace('{x}', tileX).replace('{y}', y), left: x * size - left, top: y * size - top });
        }
      }
      for (const image of [...tiles.children]) if (!wanted.has(image.dataset.tile)) image.remove();
      for (const [key, tile] of wanted) {
        const image = tiles.querySelector(`[data-tile="${key}"]`) ?? tiles.appendChild(el('img', { 'data-tile': key, src: tile.src, alt: '', draggable: 'false', referrerpolicy: 'strict-origin-when-cross-origin', onload: () => say(false), onerror: event => missed(event.target) }));
        image.style.transform = `translate(${tile.left}px, ${tile.top}px)`;
      }
    }
    const world = size * 2 ** zoom;
    for (const pin of pinLayer.children) {
      const place = project(Number(pin.dataset.lat), Number(pin.dataset.lng), zoom);
      // The copy of the world nearest the centre.
      const x = place.x - centre.x + Math.round((centre.x - place.x) / world) * world + w / 2, y = place.y - top;
      pin.style.transform = `translate(${x}px, ${y}px)`;
      pin.hidden = x < -size || x > w + size || y < -size || y > h + size;
    }
    const said = shown();
    credit.replaceChildren(said.link ? el('a', { href: said.link, target: '_blank', rel: 'noopener noreferrer', text: said.attribution }) : el('span', { text: said.attribution }));
    zoomIn.disabled = zoom >= said.maxZoom;
    zoomOut.disabled = zoom <= minZoom;
    for (const button of layerButtons) button.setAttribute('aria-pressed', String(button.dataset.layer === layer));
  }
  /** Zoomed to a level, keeping a point of the viewport (its centre unless given) where it is. */
  function zoomTo(level, around = { x: width() / 2, y: height() / 2 }) {
    const next = Math.min(Math.max(Math.round(level), minZoom), shown().maxZoom);
    if (next === zoom) return;
    const fixed = { x: centre.x - width() / 2 + around.x, y: centre.y - height() / 2 + around.y }, scale = 2 ** (next - zoom);
    centre = { x: fixed.x * scale - around.x + width() / 2, y: fixed.y * scale - around.y + height() / 2 };
    zoom = next;
    draw();
  }
  const pointOf = (x, y) => unproject(centre.x - width() / 2 + x, centre.y - height() / 2 + y, zoom);

  // Dragged with the pointer, one finger or the mouse; a press that hardly moved chooses its point.
  viewport.addEventListener('pointerdown', event => {
    if (event.button !== 0 || event.target.closest('.map-pin')) return;
    const box = viewport.getBoundingClientRect(), from = { x: event.clientX, y: event.clientY }, was = { ...centre };
    let moved = false;
    viewport.setPointerCapture?.(event.pointerId);
    const move = on => {
      if (!moved && Math.hypot(on.clientX - from.x, on.clientY - from.y) < 5) return;
      moved = true;
      viewport.classList.add('moving');
      centre = { x: was.x - (on.clientX - from.x), y: was.y - (on.clientY - from.y) };
      draw();
    };
    const up = on => {
      viewport.removeEventListener('pointermove', move);
      viewport.removeEventListener('pointerup', up);
      viewport.removeEventListener('pointercancel', up);
      viewport.classList.remove('moving');
      if (!moved && on.type === 'pointerup' && onPress) onPress(pointOf(on.clientX - box.left, on.clientY - box.top));
    };
    viewport.addEventListener('pointermove', move);
    viewport.addEventListener('pointerup', up);
    viewport.addEventListener('pointercancel', up);
  });
  viewport.addEventListener('wheel', event => {
    event.preventDefault();
    const box = viewport.getBoundingClientRect();
    zoomTo(zoom + (event.deltaY < 0 ? 1 : -1), { x: event.clientX - box.left, y: event.clientY - box.top });
  }, { passive: false });
  viewport.addEventListener('keydown', event => {
    if (event.target !== viewport) return;
    const step = 80, moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
    if (moves[event.key]) { centre = { x: centre.x + moves[event.key][0], y: centre.y + moves[event.key][1] }; draw(); }
    else if (event.key === '+' || event.key === '=') zoomTo(zoom + 1);
    else if (event.key === '-' || event.key === '_') zoomTo(zoom - 1);
    else if (event.key === 'Enter' && onPress) onPress(pointOf(width() / 2, height() / 2));
    else return;
    event.preventDefault();
    event.stopPropagation();
  });
  new ResizeObserver(() => { if (pins.length && !shownOnce) show(pins); else draw(); }).observe(viewport);

  /** The pins on the map, each a button at its point; the pin of the same key keeps its element, so the keyboard stays on it. */
  function setPins(list) {
    pins = list;
    const focused = document.activeElement?.closest?.('.map-pin')?.dataset.key;
    pinLayer.replaceChildren(...list.map(pin => el('button', { type: 'button', class: `map-pin${pin.current ? ' current' : ''}`, 'data-key': pin.key, 'data-lat': pin.lat, 'data-lng': pin.lng,
      'aria-label': pin.label, title: pin.label, onclick: pin.onActivate, disabled: !pin.onActivate || undefined }, el('span', { class: 'map-pin-head', 'aria-hidden': 'true' }))));
    if (focused) pinLayer.querySelector(`[data-key="${CSS.escape(focused)}"]`)?.focus();
    draw();
  }
  /** The map moved and zoomed to hold the points given: one at a street's zoom, several all together, none the world. */
  function show(given, { most = 16 } = {}) {
    if (!viewport.isConnected || !viewport.clientWidth) { draw(); return; }
    shownOnce = true;
    if (!given.length) { zoom = 2; centre = project(20, 0, zoom); draw(); return; }
    // Each point taken on the copy of the world nearest the first, so points either side of the date line sit together.
    const points = given.map(point => ({ ...point, lng: point.lng + 360 * Math.round((given[0].lng - point.lng) / 360) }));
    const maxZoom = Math.min(most, shown().maxZoom);
    let level = maxZoom;
    if (points.length > 1) {
      for (; level > minZoom; level--) {
        const placed = points.map(point => project(point.lat, point.lng, level));
        const xs = placed.map(one => one.x), ys = placed.map(one => one.y);
        if (Math.max(...xs) - Math.min(...xs) <= width() - 80 && Math.max(...ys) - Math.min(...ys) <= height() - 80) break;
      }
    } else level = Math.min(15, maxZoom);
    zoom = level;
    const placed = points.map(point => project(point.lat, point.lng, zoom));
    centre = { x: (Math.min(...placed.map(one => one.x)) + Math.max(...placed.map(one => one.x))) / 2, y: (Math.min(...placed.map(one => one.y)) + Math.max(...placed.map(one => one.y))) / 2 };
    draw();
  }
  return { element, setPins, show, layerOf: () => layer, focus: () => viewport.focus(), shownOnce: () => shownOnce,
    center: () => pointOf(width() / 2, height() / 2),
    zoom: by => zoomTo(zoom + by),
    setLayer: name => { layer = name; drawnAt = ''; tiles.replaceChildren(); draw(); } };
}
