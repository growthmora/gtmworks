// The Plan board's own line icons (#2359), drawn from the approved prototype (design-reference-plan-board/shared/icons.js):
// a 16 by 16 grid, 1.5 stroke, in the text's colour. gtmworks's own strokes, never Trello's artwork.
const ns = 'http://www.w3.org/2000/svg';
/** Each icon's strokes by its name. */
const paths = {
  board: 'M3.5 2.5h2a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1ZM7.5 2.5h2a1 1 0 0 1 1 1v5a1 1 0 0 1-1 1h-2a1 1 0 0 1-1-1v-5a1 1 0 0 1 1-1ZM11.5 2.5h1a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-1a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1Z',
  boards: 'M3 3.5h10a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1ZM5.5 5.5v5M8 5.5v3M10.5 5.5v4',
  filter: 'M2.5 4.5h11M4.5 8h7M6.5 11.5h3',
  more: 'M3.5 6.9a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2ZM8 6.9a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2ZM12.5 6.9a.6.6 0 1 0 0 1.2.6.6 0 0 0 0-1.2Z',
  lock: 'M4.5 7h7a1 1 0 0 1 1 1v4.5a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1ZM5.5 7V5.5a2.5 2.5 0 0 1 5 0V7',
  clock: 'M8 2.25a5.75 5.75 0 1 0 0 11.5 5.75 5.75 0 0 0 0-11.5M8 4.75V8l2.25 1.5',
  calendar: 'M4 3.5h8a1.5 1.5 0 0 1 1.5 1.5v6.5a1.5 1.5 0 0 1-1.5 1.5H4a1.5 1.5 0 0 1-1.5-1.5V5A1.5 1.5 0 0 1 4 3.5ZM2.5 6.5h11M5.5 2v3M10.5 2v3',
  chevLeft: 'M9.75 4.5 6.25 8l3.5 3.5',
  chevRight: 'M6.25 4.5 9.75 8l-3.5 3.5',
  chevDown: 'M4.5 6.25 8 9.75l3.5-3.5',
  close: 'M4.5 4.5l7 7M11.5 4.5l-7 7',
  mic: 'M8 2.25a2 2 0 0 0-2 2v3.5a2 2 0 0 0 4 0v-3.5a2 2 0 0 0-2-2ZM4.25 7.5a3.75 3.75 0 0 0 7.5 0M8 11.25v2.5M6 13.75h4',
  plus: 'M8 3v10M3 8h10',
  listCheck: 'm2.5 4.25 1 1 2-2M2.5 10.25l1 1 2-2M8 4.5h5.5M8 10.5h5.5',
  move: 'M3 8h9M8.5 4.5 12 8l-3.5 3.5',
  clip: 'M10.5 4.5 5.2 9.8a1.5 1.5 0 0 0 2.1 2.1l5.6-5.6a3 3 0 0 0-4.2-4.2L3.1 7.7a4.5 4.5 0 0 0 6.4 6.4l4-4',
  chat: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z',
  lines: 'M3 4.5h10M3 8h10M3 11.5h6',
  mail: 'M3 4h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM2.5 5l5.5 4 5.5-4',
  link: 'M6.5 9.5a2.5 2.5 0 0 0 3.5 0l2-2a2.5 2.5 0 0 0-3.5-3.5l-.75.75M9.5 6.5a2.5 2.5 0 0 0-3.5 0l-2 2a2.5 2.5 0 0 0 3.5 3.5l.75-.75',
  archive: 'M2.5 3.5h11v2.5h-11ZM3.5 6v6.5a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V6M6.5 8.5h3',
  star: 'm8 2.5 1.7 3.5 3.8.5-2.8 2.6.7 3.8L8 11.1l-3.4 1.8.7-3.8L2.5 6.5l3.8-.5z',
  eye: 'M1.75 8S4 3.75 8 3.75 14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8ZM8 6.25a1.75 1.75 0 1 0 0 3.5 1.75 1.75 0 0 0 0-3.5',
  bell: 'M8 2.25a3.75 3.75 0 0 0-3.75 3.75v2.5L3 10.75h10l-1.25-2.25V6A3.75 3.75 0 0 0 8 2.25ZM6.5 12.75a1.5 1.5 0 0 0 3 0',
  template: 'M3 2.5h10a.5.5 0 0 1 .5.5v3a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V3a.5.5 0 0 1 .5-.5ZM3 8.5h4a.5.5 0 0 1 .5.5v4a.5.5 0 0 1-.5.5H3a.5.5 0 0 1-.5-.5V9a.5.5 0 0 1 .5-.5ZM10 8.5h3.5M10 11h3.5M10 13.5h2',
  starFill: 'm8 2.5 1.7 3.5 3.8.5-2.8 2.6.7 3.8L8 11.1l-3.4 1.8.7-3.8L2.5 6.5l3.8-.5z',
};
/** The icons drawn filled, the rest by their strokes. */
const filled = new Set(['more', 'starFill']);

/** One icon, hidden from screen readers: the control around it says what it does. @param {keyof typeof paths} name @param {number} [size] */
export function icon(name, size = 16) {
  const svg = document.createElementNS(ns, 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 16 16', width: String(size), height: String(size), 'aria-hidden': 'true', focusable: 'false', class: 'plan-icon', 'data-icon': name })) svg.setAttribute(key, value);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', paths[name] ?? paths.board);
  if (filled.has(name)) { path.setAttribute('fill', 'currentColor'); path.setAttribute('stroke', 'none'); }
  else for (const [key, value] of Object.entries({ fill: 'none', stroke: 'currentColor', 'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round' })) path.setAttribute(key, value);
  svg.append(path);
  return svg;
}
