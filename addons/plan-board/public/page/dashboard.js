import { api, canChange, canvas, colourOf, el, failedWith, say, t } from './shared.js';
import { boardId } from './board.js';
import { draw } from './lists.js';
import { personOf } from './card.js';
import { labelText } from './activity-words.js';
import { views } from './views.js';
import { held } from './state.js';
import { countsOf, mostTiles, tileCharts, tileData } from '../tiles.mjs';

// The Dashboard view (#1388, spec #1365 story 72): the board's tiles, each counting its cards per list, per due date,
// per member (with Unassigned) or per label (with No label), as a bar or a pie chart. A board starts with one tile of
// each; its Members and Admins change a tile's data or chart, remove it and add tiles (store/dashboard.mjs). The tiles
// are read as the view opens; their counts are worked out from the board as the page holds it (../tiles.mjs), so they
// follow every change of the board as it happens.
Object.assign(held, { dashboard: { tiles: null, reading: false, editing: null, menu: null, failed: false, focus: null, chosen: null } });
const ns = 'http://www.w3.org/2000/svg';
const svg = (tag, attributes) => { const made = document.createElementNS(ns, tag); for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value); return made; };
// The colours a tile draws with (tokens.css): a due date's states as its card front colours them, then one hue per part
// in a fixed order for a pie of lists or members, and one for a bar chart's single series. A part with none (Unassigned,
// No label, No due date) is grey.
const stateColours = { complete: 'var(--pb-colour-green)', soon: 'var(--pb-colour-amber)', later: 'var(--pb-colour-blue)', overdue: 'var(--pb-colour-red)', none: 'var(--pb-colour-slate)' };
const partColours = ['blue', 'teal', 'violet', 'amber', 'rose', 'indigo', 'sky', 'green'].map(hue => `var(--pb-colour-${hue})`);
const dueWords = { complete: 'tileDueComplete', soon: 'tileDueSoon', later: 'tileDueLater', overdue: 'tileDueOverdue', none: 'tileDueNone' };

function readTiles() {
  const dashboard = held.dashboard;
  if (dashboard.reading) return;
  dashboard.reading = true;
  api('GET', `boards/${boardId}/dashboard`).then(read => { dashboard.tiles = read.tiles; dashboard.failed = false; }, () => { dashboard.failed = true; })
    .finally(() => { dashboard.reading = false; if (held.view === 'dashboard') draw(); });
}
/** Each part of a tile's counts with its name and colour, in its order; a pie's parts past eight fold into Other. */
function partsOf(tile) {
  const counts = countsOf(held.board, tile.data, Date.now());
  const parts = counts.map(({ key, count }, index) => {
    if (tile.data === 'due') return { key, count, name: t(dueWords[key]), colour: stateColours[key] };
    if (key === null) return { key, count, name: t(tile.data === 'member' ? 'tileUnassigned' : 'tileNoLabel'), colour: stateColours.none };
    if (tile.data === 'list') return { key, count, name: held.board.lists.find(list => list.id === key)?.name ?? '', colour: partColours[index] };
    if (tile.data === 'member') return { key, count, name: personOf(key).name, colour: partColours[index] };
    const label = held.board.labels.find(one => one.id === key);
    return { key, count, name: label ? labelText(label) : '', colour: colourOf(label?.colour).value };
  });
  if (tile.chart !== 'pie' || tile.data === 'due' || tile.data === 'label') return parts;
  const named = parts.filter(part => part.key !== null), none = parts.filter(part => part.key === null);
  if (named.length <= partColours.length) return parts.map((part, index) => part.key === null ? part : { ...part, colour: partColours[index] });
  const kept = named.slice(0, partColours.length - 1);
  const other = { key: 'other', name: t('tileOther'), colour: 'var(--pb-colour-slate)', count: named.slice(kept.length).reduce((sum, part) => sum + part.count, 0) };
  return [...kept, other, ...none];
}

/** A bar chart: a row per part, its name, its bar and its count, so it reads as a table too. */
function barChart(tile, parts) {
  const most = Math.max(1, ...parts.map(part => part.count));
  return el('table', { class: 'tile-bars' }, el('caption', { class: 'visually-hidden', text: t(`tileTitle_${tile.data}`) }),
    el('tbody', {}, parts.map(part => el('tr', { title: t('tilePart', part.name, String(part.count)) },
      el('th', { scope: 'row', dir: 'auto', text: part.name }),
      el('td', { class: 'tile-bar-cell', 'aria-hidden': 'true' }, el('span', { class: 'tile-bar', style: `inline-size: ${(part.count / most) * 100}%; --part: ${tile.data === 'list' || tile.data === 'member' ? partColours[0] : part.colour}` })),
      el('td', { class: 'tile-count', text: String(part.count) })))));
}
/** A pie chart: its slices, with a legend of each part's name and count beside it. */
function pieChart(tile, parts) {
  const total = parts.reduce((sum, part) => sum + part.count, 0);
  if (!total) return el('p', { class: 'empty', text: t('tileNoCards') });
  const pie = svg('svg', { viewBox: '-1 -1 2 2', class: 'tile-pie', role: 'img', 'aria-label': t(`tileTitle_${tile.data}`) });
  let turned = 0;
  for (const part of parts.filter(one => one.count)) {
    const share = part.count / total;
    const point = turn => `${Math.sin(turn * 2 * Math.PI).toFixed(5)} ${(-Math.cos(turn * 2 * Math.PI)).toFixed(5)}`;
    const slice = share === 1 ? svg('circle', { r: '1' })
      : svg('path', { d: `M 0 0 L ${point(turned)} A 1 1 0 ${share > 0.5 ? 1 : 0} 1 ${point(turned + share)} Z` });
    slice.setAttribute('style', `fill: ${part.colour}`);
    slice.setAttribute('class', 'tile-slice');
    const title = svg('title', {});
    title.textContent = t('tilePart', part.name, String(part.count));
    slice.append(title);
    pie.append(slice);
    turned += share;
  }
  return el('div', { class: 'tile-pie-chart' }, pie,
    el('ul', { class: 'tile-legend' }, parts.map(part => el('li', {}, el('span', { class: 'tile-key', style: `--part: ${part.colour}`, 'aria-hidden': 'true' }),
      el('span', { dir: 'auto', text: part.name }), el('span', { class: 'tile-count', text: String(part.count) })))));
}

/** The form a tile is changed or added by: what it counts and its chart. */
function tileForm(tile) {
  const dashboard = held.dashboard;
  // The choices are kept while the form is open, so a change of the board drawn meanwhile keeps them.
  const chosen = dashboard.chosen ??= { data: tile?.data ?? 'list', chart: tile?.chart ?? 'bar' };
  const close = () => { dashboard.editing = null; dashboard.chosen = null; draw(); };
  const form = el('form', { class: 'tile-form', 'aria-label': t(tile ? 'tileChange' : 'tileAdd') },
    el('label', {}, el('span', { text: t('tileData') }), el('select', { name: 'data', 'data-focus': 'tile-data', onchange: event => { chosen.data = event.target.value; } },
      tileData.map(data => el('option', { value: data, selected: data === chosen.data, text: t(`tileTitle_${data}`) })))),
    el('fieldset', {}, el('legend', { text: t('tileChart') }), tileCharts.map(chart => el('label', { class: 'tile-chart-choice' },
      el('input', { type: 'radio', name: 'chart', value: chart, 'data-focus': `tile-chart-${chart}`, checked: chart === chosen.chart, onchange: () => { chosen.chart = chart; } }), el('span', { text: t(`tileChart_${chart}`) })))),
    el('div', { class: 'row' }, el('button', { type: 'submit', class: 'primary', text: t(tile ? 'tileSave' : 'tileAddButton') }), el('button', { type: 'button', text: t('cancel'), onclick: close })));
  form.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); close(); } });
  form.addEventListener('submit', event => {
    event.preventDefault();
    const was = dashboard.tiles;
    dashboard.tiles = tile ? was.map(one => one.id === tile.id ? { ...one, ...chosen } : one) : [...was, { id: 'pending', ...chosen }];
    dashboard.editing = null;
    dashboard.chosen = null;
    draw();
    (tile ? api('PATCH', `boards/${boardId}/dashboard/tiles/${tile.id}`, chosen) : api('POST', `boards/${boardId}/dashboard/tiles`, chosen))
      .then(read => { dashboard.tiles = read.tiles; }, error => { dashboard.tiles = was; say(failedWith(error)); })
      .finally(() => { draw(); });
  });
  return form;
}
function removeTile(tile) {
  const dashboard = held.dashboard, was = dashboard.tiles;
  dashboard.tiles = was.filter(one => one.id !== tile.id);
  dashboard.menu = null;
  draw();
  api('DELETE', `boards/${boardId}/dashboard/tiles/${tile.id}`).then(read => { dashboard.tiles = read.tiles; }, error => { dashboard.tiles = was; say(failedWith(error)); }).finally(() => draw());
}

function drawTile(tile) {
  const dashboard = held.dashboard;
  const title = t(`tileTitle_${tile.data}`);
  if (dashboard.editing === tile.id) return el('article', { class: 'tile editing', 'aria-label': title }, el('h2', { text: title }), tileForm(tile));
  const menuOpen = dashboard.menu === tile.id;
  const head = el('div', { class: 'tile-head' }, el('h2', { text: title }),
    canChange && tile.id !== 'pending' ? el('button', { type: 'button', class: 'tile-menu-button', 'aria-haspopup': 'true', 'aria-expanded': String(menuOpen), 'aria-label': t('tileActions', title), text: '⋯', 'data-focus': `tile-menu-${tile.id}`,
      onclick: () => { dashboard.menu = menuOpen ? null : tile.id; draw(); } }) : null);
  const parts = partsOf(tile);
  return el('article', { class: 'tile', 'aria-label': title, 'data-tile': tile.id, 'data-data': tile.data, 'data-chart': tile.chart }, head,
    menuOpen ? el('div', { class: 'tile-menu', role: 'menu' },
      el('button', { type: 'button', role: 'menuitem', text: t('tileChange'), onclick: () => { dashboard.menu = null; dashboard.chosen = null; dashboard.editing = tile.id; dashboard.focus = '[data-focus="tile-data"]'; draw(); } }),
      el('button', { type: 'button', role: 'menuitem', class: 'danger', text: t('tileRemove'), onclick: () => removeTile(tile) })) : null,
    tile.chart === 'pie' ? pieChart(tile, parts) : barChart(tile, parts));
}

function drawDashboard() {
  const dashboard = held.dashboard;
  if (!dashboard.tiles) {
    if (!dashboard.reading && !dashboard.failed) readTiles();
    canvas.replaceChildren(el('p', { class: 'empty', text: dashboard.failed ? t('loadFailed') : '…' }));
    return;
  }
  const adding = dashboard.editing === 'new';
  canvas.replaceChildren(el('div', { class: 'dashboard' },
    el('div', { class: 'tiles' }, dashboard.tiles.map(drawTile),
      adding ? el('article', { class: 'tile editing', 'aria-label': t('tileAdd') }, el('h2', { text: t('tileAdd') }), tileForm(null)) : null),
    dashboard.tiles.length ? null : el('p', { class: 'empty', text: t('tileNone') }),
    canChange && !adding && dashboard.tiles.length < mostTiles
      ? el('button', { type: 'button', class: 'tile-add', text: `+ ${t('tileAdd')}`, onclick: () => { dashboard.editing = 'new'; dashboard.chosen = null; dashboard.menu = null; dashboard.focus = '[data-focus="tile-data"]'; draw(); } }) : null));
  if (dashboard.focus) { canvas.querySelector(dashboard.focus)?.focus(); dashboard.focus = null; }
}

// The tiles are read again each time the view opens, so another person's change of them is there then.
views.push({ name: 'dashboard', word: 'viewDashboard', draw: drawDashboard, leave: () => { Object.assign(held.dashboard, { tiles: null, editing: null, chosen: null, menu: null, failed: false }); } });
