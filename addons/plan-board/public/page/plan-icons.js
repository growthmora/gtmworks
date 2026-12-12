// The Plan board's own line icons (#2359), drawn from the approved prototype (design-reference-plan-board/shared/icons.js):
// a 16 by 16 grid, 1.5 stroke, in the text's colour. gtmworks's own strokes, never Trello's artwork.
const ns = 'http://www.w3.org/2000/svg';
/** Each icon's strokes by its name. */
const paths = {
  inbox: 'M2.5 9 4 3.5h8L13.5 9v3.5a1 1 0 0 1-1 1h-9a1 1 0 0 1-1-1zM2.5 9h3.25l.75 1.5h3L10.25 9h3.25',
  planner: 'M4 3h8a1.5 1.5 0 0 1 1.5 1.5v8A1.5 1.5 0 0 1 12 14H4a1.5 1.5 0 0 1-1.5-1.5v-8A1.5 1.5 0 0 1 4 3ZM2.5 6h11M5 1.75V4M11 1.75V4M5 8.5h2M5 11h4',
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
  plus: 'M8 3v10M3 8h10',
  listCheck: 'm2.5 4.25 1 1 2-2M2.5 10.25l1 1 2-2M8 4.5h5.5M8 10.5h5.5',
  move: 'M3 8h9M8.5 4.5 12 8l-3.5 3.5',
  clip: 'M10.5 4.5 5.2 9.8a1.5 1.5 0 0 0 2.1 2.1l5.6-5.6a3 3 0 0 0-4.2-4.2L3.1 7.7a4.5 4.5 0 0 0 6.4 6.4l4-4',
  chat: 'M2.5 3.5h11v7h-6l-3 2.5v-2.5h-2z',
  lines: 'M3 4.5h10M3 8h10M3 11.5h6',
  mail: 'M3 4h10a1 1 0 0 1 1 1v6a1 1 0 0 1-1 1H3a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1ZM2.5 5l5.5 4 5.5-4',
  link: 'M6.5 9.5a2.5 2.5 0 0 0 3.5 0l2-2a2.5 2.5 0 0 0-3.5-3.5l-.75.75M9.5 6.5a2.5 2.5 0 0 0-3.5 0l-2 2a2.5 2.5 0 0 0 3.5 3.5l.75-.75',
  phone: 'M5 2.5h6a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1ZM7 11.5h2',
  archive: 'M2.5 3.5h11v2.5h-11ZM3.5 6v6.5a1 1 0 0 0 1 1h7a1 1 0 0 0 1-1V6M6.5 8.5h3',
  star: 'm8 2.5 1.7 3.5 3.8.5-2.8 2.6.7 3.8L8 11.1l-3.4 1.8.7-3.8L2.5 6.5l3.8-.5z',
  // The Planner's Connect an account and its settings (#2598).
  sync: 'M12.75 5.5A5.25 5.25 0 0 0 3.6 4.4M3.25 2.5v2.25H5.5M3.25 10.5a5.25 5.25 0 0 0 9.15 1.1M12.75 13.5v-2.25H10.5',
  gear: 'M10 8a2 2 0 1 1-4 0 2 2 0 0 1 4 0ZM8 1.75v1.6M8 12.65v1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M1.75 8h1.6M12.65 8h1.6M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1',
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
