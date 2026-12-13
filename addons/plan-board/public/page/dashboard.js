import { api, canChange, colourOf, el, rtl, t } from './shared.js';
import { boardId, write } from './board.js';
import { draw } from './lists.js';
import { personOf } from './card.js';
import { labelText } from './activity-words.js';
import { focusNext, viewClose, viewIcon } from './views.js';
import { held } from './state.js';
import { busyOf, hold, region } from './settled.js';
import { readOrder } from './read-order.js';
import { countsOf, mostTiles, tileCharts, tileData } from '../tiles.mjs';

// The Dashboard view (#1388, spec #1365 story 72; Trello's look from spec #2350): the board's tiles, each counting its
// cards per list, per due date, per member (with Unassigned) or per each of the board's labels, as a bar graph, a pie chart or a line graph (#2452). A
// board starts with one tile of each; its Members and Admins change a tile's data or chart, remove it and add tiles
// (store/dashboard.mjs). The tiles are read as the view opens; their counts are worked out from the board as the page
// holds it (../tiles.mjs), so they follow every change of the board as it happens. The screen is Trello's: its sunken
// ground, two columns of white chart tiles, the Add tile cell, and the tile's own menu and dialog.
Object.assign(held, { dashboard: { tiles: null, reading: false, editing: null, menu: null, failed: false, chosen: null, changing: false } });
const ns = 'http://www.w3.org/2000/svg';
const svg = (tag, attributes) => { const made = document.createElementNS(ns, tag); for (const [name, value] of Object.entries(attributes)) made.setAttribute(name, value); return made; };
// The colours a tile draws with (tokens.css): a due date's states as Trello's dashboard draws them, then one hue per part
// in a fixed order for a pie of lists or members, and one for a bar chart's single series. A part with none (Unassigned,
// No label, No due date) is grey.
const stateColours = { complete: 'var(--pb-colour-green)', soon: 'var(--pb-view-soon)', later: 'var(--pb-view-later)', overdue: 'var(--pb-colour-red)', none: 'var(--pb-colour-slate)' };
const partColours = ['blue', 'teal', 'violet', 'amber', 'rose', 'indigo', 'sky', 'green'].map(hue => `var(--pb-colour-${hue})`);
/** A count of cards, in words. */
const cardsText = count => count === 1 ? t('tileCard', '1') : t('tileCards', String(count));
const dueWords = { complete: 'tileDueComplete', soon: 'tileDueSoon', later: 'tileDueLater', overdue: 'tileDueOverdue', none: 'tileDueNone' };

// The order of the tiles' reads (#3082, ADR 0064): each read of them, and each change whose answer is the board's tiles,
// takes its number as it is asked, and an answer older than one drawn is not drawn. Each opening of the view asks anew: an
// answer that comes once the view is left, or opened again, is not this opening's, and is dropped, so the next opening
// reads the tiles afresh (CodeRabbit on #1871).
const tileReads = readOrder();
// Each time the view is left counts (`left`): a change sent before is not this opening's, and leaves its controls alone.
let left = 0;
// The view is busy while its tiles are read (#2890).
region('dashboard', () => document.querySelector('#canvas .dashboard'));
function readTiles() {
  const dashboard = held.dashboard;
  if (dashboard.reading) return;
  dashboard.reading = true;
  const mine = tileReads.next(), done = hold('dashboard');
  api('GET', `boards/${boardId}/dashboard`).then(read => { if (tileReads.draw(mine)) { dashboard.tiles = read.tiles; dashboard.failed = false; } }, () => { if (!tileReads.older(mine)) dashboard.failed = true; })
    .finally(() => { done(); if (tileReads.older(mine)) return; dashboard.reading = false; if (held.view === 'dashboard') draw(); });
}
/**
 * A change of the tiles, one at a time: its controls wait while one is sent. It is one of the board's writes (board.js
 * `write`), which holds the view busy from its send until its answer is drawn, as while its tiles are read, since drawing
 * it draws every tile anew (#3088, #3082); it makes no change of the board, so none comes back on the socket. The answer
 * is the board's tiles; a change refused, or whose answer is lost, reads them again rather than putting back what the page
 * had.
 */
function changeTiles(method, path, body) {
  const dashboard = held.dashboard, mine = tileReads.next(), opening = left;
  dashboard.changing = true;
  draw();
  write(method, path, body, { changes: 0 }).then(made => {
    // The answer of an opening since left is not the next opening's, so it leaves that one's controls waiting on its own.
    if (opening !== left) return;
    // An answer older than the tiles drawn draws nothing of its own.
    if (made ? tileReads.drawNewest(mine) : !tileReads.older(mine)) dashboard.tiles = made ? made.tiles : null;
    dashboard.changing = false;
    draw();
  });
}
/** Each part of a tile's counts with its name and colour, in its order; a pie's parts past eight fold into Other. */
function partsOf(tile) {
  const counts = countsOf(held.board, tile.data, Date.now());
  const parts = counts.map(({ key, count }, index) => {
    if (tile.data === 'due') return { key, count, name: t(dueWords[key]), colour: stateColours[key] };
    if (key === null) return { key, count, name: t('tileUnassigned'), colour: stateColours.none };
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
  return Object.assign([...kept, other, ...none], { shown: kept.length, of: named.length });
}
/**
 * A tile with nothing to count says so, as the reading words it: a board with no lists, or no card with a due date, a
 * member or a label.
 */
function emptyOf(tile, parts) {
  if (tile.data === 'list') return !parts.length;
  return !parts.some(part => part.count && part.key !== null && part.key !== 'none');
}

/** A bar chart's scale: as many steps of a round size as a chart of its numbers reads best. */
const niceStep = max => { if (max <= 4) return 1; const raw = max / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), n = raw / p; return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p; };
/** A tile's bar colour, as Trello paints its dashboard: a due date's state or a label's own, and the board's ink for the rest. */
const barColour = (tile, part) => tile.data === 'due' || tile.data === 'label' ? part.colour : part.key === null ? 'var(--pb-colour-slate)' : 'var(--pb-list-fg)';

/**
 * The grid a bar graph and a line graph share, as Trello draws them: its numbers, a slot per part with the part's name
 * under it, and the box that holds the chart and the counts said to a screen reader as a table. `marks` draws what the
 * parts add over the grid (the bars, or the line and its points) from `place`: where a count and a part's slot stand.
 */
function gridChart(tile, parts, marks) {
  const width = 600, height = 340, left = 36, right = 8, top = 12, bottom = 84;
  const plot = width - left - right, plotHeight = height - top - bottom;
  const most = Math.max(1, ...parts.map(part => part.count));
  const step = niceStep(most), ceiling = Math.max(step * 4, Math.ceil(most / step) * step);
  const x = at => rtl ? width - at : at;
  const slot = plot / Math.max(parts.length, 1);
  const place = { x, y: count => top + plotHeight * (1 - count / ceiling), base: top + plotHeight, slot, left, middle: at => x(left + at * slot + slot / 2) };
  const grid = [];
  for (let value = 0; value <= ceiling + 1e-9; value += step) {
    const y = place.y(value);
    const ticks = svg('text', { x: String(rtl ? width - left + 14 : left - 14), y: String(y + 4), 'text-anchor': rtl ? 'start' : 'end' });
    ticks.textContent = String(+value.toFixed(1));
    grid.push(svg('line', { class: 'grid-line', x1: String(x(left)), x2: String(x(width - right)), y1: String(y), y2: String(y) }), ticks);
  }
  for (const [at, part] of parts.entries()) {
    const middle = place.middle(at);
    const label = svg('text', { x: String(middle), y: String(place.base + 14), 'text-anchor': rtl ? 'start' : 'end', transform: `rotate(${rtl ? 40 : -40} ${middle} ${place.base + 14})` });
    label.textContent = part.name.length > 16 ? `${part.name.slice(0, 15)}…` : part.name;
    grid.push(label);
  }
  grid.push(svg('line', { class: 'axis', x1: String(x(left)), x2: String(x(width - right)), y1: String(place.base), y2: String(place.base) }));
  const chart = svg('svg', { class: 'chart', viewBox: `0 0 ${width} ${height}`, preserveAspectRatio: 'xMidYMid meet', 'aria-hidden': 'true' });
  chart.append(...grid, ...marks(place));
  return el('div', { class: 'tile-chart-box' }, chart, countsTable(tile, parts));
}
/** A graph's mark of one part: a shape that says the part's name and count to a screen reader and on hover. */
function partMark(tag, attributes, part) {
  const said = t('tilePart', part.name, cardsText(part.count));
  const mark = svg(tag, { ...attributes, role: 'img', 'aria-label': said });
  const title = svg('title', {});
  title.textContent = said;
  mark.append(title);
  return mark;
}
/** A bar graph, as Trello draws it: a bar per part, with the part's name under it. */
function barChart(tile, parts) {
  return gridChart(tile, parts, ({ x, y, base, slot, left }) => parts.map((part, at) => {
    const barWidth = Math.min(34, slot * 0.7), barLeft = left + at * slot + (slot - barWidth) / 2;
    return partMark('rect', { class: 'bar', x: String(x(barLeft + barWidth)), y: String(y(part.count)), width: String(barWidth), height: String(Math.max(base - y(part.count), 0)), rx: '2', fill: barColour(tile, part) }, part);
  }));
}
/**
 * A line graph, as Trello draws it (#2452): the same grid, a point per part at its count in the part's slot, and one line
 * through the points in the parts' order, which the reading starts from at either side. A point has the colour the part's
 * bar has.
 */
function lineChart(tile, parts) {
  return gridChart(tile, parts, ({ y, middle }) => [
    svg('polyline', { class: 'line', fill: 'none', points: parts.map((part, at) => `${middle(at)},${y(part.count)}`).join(' ') }),
    ...parts.map((part, at) => partMark('circle', { class: 'point', cx: String(middle(at)), cy: String(y(part.count)), r: '5', fill: barColour(tile, part) }, part))]);
}
/** The drawer of each chart a tile may keep (tileCharts, ../tiles.mjs). */
const drawers = { bar: barChart, pie: pieChart, line: lineChart };
/** The counts a chart draws, as a table for a screen reader. */
function countsTable(tile, parts) {
  return el('table', { class: 'visually-hidden tile-bars' }, el('caption', { text: t(`tileTitle_${tile.data}`) }),
    el('tbody', {}, parts.map(part => el('tr', { title: t('tilePart', part.name, cardsText(part.count)) },
      el('th', { scope: 'row' }, el('bdi', { text: part.name })),
      el('td', { class: 'tile-count', text: String(part.count) })))));
}
/** A pie chart: its slices, with a legend of each part's name and count beside it. */
function pieChart(tile, parts) {
  const total = parts.reduce((sum, part) => sum + part.count, 0);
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
    title.textContent = t('tilePart', part.name, cardsText(part.count));
    slice.append(title);
    pie.append(slice);
    turned += share;
  }
  return el('div', { class: 'tile-pie-chart' }, pie,
    el('ul', { class: 'tile-legend' }, parts.map(part => el('li', {}, el('span', { class: 'tile-key', style: `--part: ${part.colour}`, 'aria-hidden': 'true' }),
      el('bdi', { text: part.name }), el('span', { class: 'tile-count', text: String(part.count) })))));
}

/**
 * The wizard a tile is added or edited by, as Trello's dialog: its Type (a bar graph, a pie chart or a line graph), Next, then what it
 * counts, Back, and the submit that says what it makes ("Add bar graph", "Edit pie chart").
 */
function tileForm(tile) {
  const dashboard = held.dashboard;
  // The choices and the step are kept while the wizard is open, so a change of the board drawn meanwhile keeps them.
  const chosen = dashboard.chosen ??= { data: tile?.data ?? 'list', chart: tile?.chart ?? 'bar', step: 'type' };
  const close = () => { dashboard.editing = null; dashboard.chosen = null; focusNext(tile ? `tile-menu-${tile.id}` : 'tile-add'); draw(); };
  const step = to => { chosen.step = to; focusNext(to === 'type' ? `tile-chart-${chosen.chart}` : 'tile-data'); draw(); };
  const body = chosen.step === 'type'
    ? [el('fieldset', {}, el('legend', { text: t('tileType') }), tileCharts.map(chart => el('label', { class: 'tile-chart-choice' },
        el('input', { type: 'radio', name: 'chart', value: chart, 'data-key': `tile-chart-${chart}`, checked: chart === chosen.chart, onchange: () => { chosen.chart = chart; } }), el('span', { text: t(`tileChart_${chart}`) })))),
      el('div', { class: 'row' }, el('button', { type: 'button', class: 'primary', 'data-key': 'tile-next', text: t('tileNext'), onclick: () => step('data') }), el('button', { type: 'button', text: t('cancel'), onclick: close }))]
    : [el('label', {}, el('span', { text: t('tileData') }), el('select', { name: 'data', 'aria-label': t('tileData'), 'data-key': 'tile-data', onchange: event => { chosen.data = event.target.value; } },
        tileData.map(data => el('option', { value: data, selected: data === chosen.data, text: t(`tileTitle_${data}`) })))),
      el('div', { class: 'row' }, el('button', { type: 'submit', class: 'primary', disabled: dashboard.changing, text: t(`tile${tile ? 'Edit' : 'Add'}_${chosen.chart}`) }),
        el('button', { type: 'button', text: t('tileBack'), onclick: () => step('type') }), el('button', { type: 'button', text: t('cancel'), onclick: close }))];
  const form = el('form', { class: 'tile-form', 'aria-label': t(tile ? 'tileEditTile' : 'tileAdd') }, body);
  form.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); close(); } });
  form.addEventListener('submit', event => {
    event.preventDefault();
    if (dashboard.changing) return;
    const asked = { data: chosen.data, chart: chosen.chart };
    dashboard.tiles = tile ? dashboard.tiles.map(one => one.id === tile.id ? { ...one, ...asked } : one) : [...dashboard.tiles, { id: 'pending', ...asked }];
    dashboard.editing = null;
    dashboard.chosen = null;
    if (tile) changeTiles('PATCH', `boards/${boardId}/dashboard/tiles/${tile.id}`, asked); else changeTiles('POST', `boards/${boardId}/dashboard/tiles`, asked);
  });
  const dialog = el('div', { class: 'tile-dialog', role: 'dialog', 'aria-modal': 'true', 'aria-label': t(tile ? 'tileEditTile' : 'tileAdd') },
    el('div', { class: 'tile-dialog-head' }, el('h2', { text: t(tile ? 'tileEditTile' : 'tileAdd') }),
      el('button', { type: 'button', class: 'view-close inline', 'aria-label': t('close'), title: t('close'), onclick: close }, viewIcon('close'))),
    form);
  dialog.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); close(); } });
  return dialog;
}
function removeTile(tile) {
  const dashboard = held.dashboard;
  if (dashboard.changing) return;
  dashboard.tiles = dashboard.tiles.filter(one => one.id !== tile.id);
  dashboard.menu = null;
  changeTiles('DELETE', `boards/${boardId}/dashboard/tiles/${tile.id}`);
}

function drawTile(tile) {
  const dashboard = held.dashboard;
  const title = t(`tileTitle_${tile.data}`);
  const menuOpen = dashboard.menu === tile.id;
  const head = el('div', { class: 'tile-head' }, el('h2', { text: title }),
    canChange && tile.id !== 'pending' ? el('button', { type: 'button', class: 'tile-menu-button', disabled: dashboard.changing, 'aria-haspopup': 'true', 'aria-expanded': String(menuOpen), 'aria-label': t('tileActions', title), title: t('tileActions', title), 'data-key': `tile-menu-${tile.id}`,
      onclick: () => { dashboard.menu = menuOpen ? null : tile.id; if (!menuOpen) focusNext(`tile-edit-${tile.id}`); draw(); } }, viewIcon('more')) : null);
  const parts = partsOf(tile);
  return el('article', { class: 'tile', 'aria-label': title, 'data-tile': tile.id, 'data-data': tile.data, 'data-chart': tile.chart }, head,
    menuOpen ? el('div', { class: 'tile-menu', role: 'menu' },
      el('button', { type: 'button', role: 'menuitem', 'data-key': `tile-edit-${tile.id}`, text: t('tileEdit'), onclick: () => { dashboard.menu = null; dashboard.chosen = null; dashboard.editing = tile.id; focusNext(`tile-chart-${tile.chart}`); draw(); } }),
      el('button', { type: 'button', role: 'menuitem', class: 'danger', text: t('tileDelete'), onclick: () => removeTile(tile) })) : null,
    emptyOf(tile, parts) ? el('p', { class: 'empty tile-empty', text: t(`tileEmpty_${tile.data}`) }) : drawers[tile.chart](tile, parts),
    parts.shown ? el('p', { class: 'note tile-note', text: t('tileDisplaying', String(parts.shown), String(parts.of)) }) : null);
}

/** The Dashboard drawn from the board as the page holds it, its tiles read once the view opens. */
export function drawDashboard() {
  const dashboard = held.dashboard;
  if (!dashboard.tiles) {
    if (!dashboard.reading && !dashboard.failed) readTiles();
    return el('div', { class: 'dashboard', 'aria-busy': busyOf('dashboard') }, viewClose(), el('p', { class: 'empty tile-loading', role: dashboard.failed ? 'alert' : undefined, text: dashboard.failed ? t('tileLoadFailed') : '…' }));
  }
  const adding = dashboard.editing === 'new', editing = dashboard.editing && dashboard.editing !== 'new' ? dashboard.tiles.find(one => one.id === dashboard.editing) : null;
  return el('div', { class: 'dashboard', 'aria-busy': busyOf('dashboard') },
    viewClose(),
    el('div', { class: 'dash-scroll' },
      el('div', { class: 'dash-grid' }, dashboard.tiles.map(drawTile),
        canChange && !adding && !editing && dashboard.tiles.length < mostTiles
          ? el('button', { type: 'button', class: 'tile-add', 'data-key': 'tile-add', disabled: dashboard.changing, onclick: () => { dashboard.editing = 'new'; dashboard.chosen = null; dashboard.menu = null; focusNext('tile-chart-bar'); draw(); } }, viewIcon('plus'), el('span', { text: t('tileAdd') })) : null),
      dashboard.tiles.length ? null : el('p', { class: 'empty tile-none', text: t('tileNone') })),
    adding || editing ? tileForm(editing ?? null) : null);
}

// The tiles are read again each time the view opens, so another person's change of them is there then.
/** What the Dashboard lets go of when the person leaves it for another view. */
export function leaveDashboard() {
  tileReads.anew();
  left += 1;
  Object.assign(held.dashboard, { tiles: null, reading: false, editing: null, chosen: null, menu: null, failed: false, changing: false });
}
