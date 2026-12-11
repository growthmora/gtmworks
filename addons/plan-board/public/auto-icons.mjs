// The Automation and Power-Ups screens' icons (#2361): gtmworks's own line icons, the ones the approved Plan board
// reference draws (design-reference-plan-board/shared/icons.js), each a few strokes on a 16 by 16 grid in the text's
// colour. The buttons' own set stays in button-icons.mjs.

/** Each icon's strokes, by its name. */
const iconPaths = Object.freeze({
  bolt: '<path d="M9 2 4 9h3.5L7 14l5-7H8.5z"/>',
  rule: '<path d="M3 4.5h6M3 8h4M3 11.5h6"/><path d="m11 6 2.5 2-2.5 2"/>',
  calendar: '<rect x="2.5" y="3.5" width="11" height="10" rx="1.5"/><path d="M2.5 6.5h11M5.5 2v3M10.5 2v3"/>',
  clock: '<circle cx="8" cy="8" r="5.75"/><path d="M8 4.75V8l2.25 1.5"/>',
  card: '<rect x="2" y="3.5" width="12" height="9" rx="1.5"/><path d="M4.5 6.5h5M4.5 9h3"/>',
  board: '<rect x="2.5" y="2.5" width="3" height="11" rx="1"/><rect x="6.5" y="2.5" width="3" height="7" rx="1"/><rect x="10.5" y="2.5" width="3" height="9" rx="1"/>',
  plug: '<path d="M6 2.5v3M10 2.5v3"/><path d="M4.5 5.5h7v2a3.5 3.5 0 0 1-7 0z"/><path d="M8 11v2.5"/>',
  chart: '<path d="M2.5 13.5h11"/><path d="M4.5 11V8M8 11V4.5M11.5 11V6.5"/>',
  activity: '<path d="M2 8.5h2.5L6 4l3 8 1.5-3.5H14"/>',
  gear: '<circle cx="8" cy="8" r="2"/><path d="M8 1.75v1.6M8 12.65v1.6M3.6 3.6l1.1 1.1M11.3 11.3l1.1 1.1M1.75 8h1.6M12.65 8h1.6M3.6 12.4l1.1-1.1M11.3 4.7l1.1-1.1"/>',
  search: '<circle cx="7" cy="7" r="4.25"/><path d="M10.25 10.25 13.5 13.5"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
  plus: '<path d="M8 3v10M3 8h10"/>',
  pencil: '<path d="M10.5 2.75 13.25 5.5 5.5 13.25H2.75V10.5z"/><path d="m9 4.25 2.75 2.75"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.25a1 1 0 0 0 1 .75h3.8a1 1 0 0 0 1-.75l.6-8.25"/>',
  play: '<path d="M5.5 3.5 12 8l-6.5 4.5z"/>',
  check: '<path d="m3.25 8.5 3 3 6.5-7"/>',
  chevLeft: '<path d="M9.75 4.5 6.25 8l3.5 3.5"/>',
  chevRight: '<path d="M6.25 4.5 9.75 8l-3.5 3.5"/>',
  arrowRight: '<path d="M2.5 8h11M9.5 4l4 4-4 4"/>',
  tag: '<path d="M2.5 2.5h5.25l5.75 5.75-5.25 5.25L2.5 7.75z"/><circle cx="5.5" cy="5.5" r=".9"/>',
  people: '<circle cx="5.5" cy="6" r="2"/><path d="M2 12.5a3.5 3.5 0 0 1 7 0"/><circle cx="11" cy="6.5" r="1.6"/><path d="M10 9.6a3 3 0 0 1 4 2.9"/>',
  comment: '<path d="M2.5 3.5h11v7.5h-6l-3 2.5V11h-2z"/>',
  sort: '<path d="M4.5 3v10M2.5 11l2 2 2-2M11.5 13V3M9.5 5l2-2 2 2"/>',
  textField: '<rect x="2" y="4.5" width="12" height="7" rx="1.5"/><path d="M5 7v2M4 7h2"/>',
  star: '<path d="m8 2.5 1.7 3.5 3.8.5-2.8 2.6.7 3.8L8 11.1l-3.4 1.8.7-3.8L2.5 6.5l3.8-.5z"/>',
  pin: '<path d="M9.5 2.5 13.5 6.5 11 7.5 8.5 10l.5 3-6-6 3 .5L8.5 5z"/><path d="M5.5 10.5 2.5 13.5"/>',
  copy: '<rect x="5" y="5" width="8.5" height="8.5" rx="1.5"/><path d="M11 5V3.5A1 1 0 0 0 10 2.5H3.5a1 1 0 0 0-1 1V10a1 1 0 0 0 1 1H5"/>',
  bulb: '<path d="M6.5 12.5h3M7 14h2"/><path d="M8 2a4 4 0 0 0-2 7.4V11h4V9.4A4 4 0 0 0 8 2z"/>',
  feedback: '<path d="M2.5 3h11v8H7.5l-3 2.5V11h-2z"/><path d="M5.5 6h5M5.5 8.25h3"/>',
  history: '<path d="M2.5 8a5.5 5.5 0 1 0 1.7-4"/><path d="M2.5 2.5v3h3"/><path d="M8 5.25V8l2 1.25"/>',
  video: '<rect x="2" y="4" width="8.5" height="8" rx="1.5"/><path d="m10.5 7.25 3.25-1.75v5L10.5 8.75z"/>',
  external: '<path d="M9.5 2.5h4v4M13.5 2.5 8 8"/><path d="M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"/>',
});

/** One icon as an SVG element, hidden from screen readers: the control around it says what it does. */
export function icon(name, size = 16) {
  const ns = 'http://www.w3.org/2000/svg';
  const made = document.createElementNS(ns, 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 16 16', width: String(size), height: String(size), fill: 'none', stroke: 'currentColor',
    'stroke-width': '1.5', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false', class: 'auto-icon', 'data-icon': name })) made.setAttribute(key, value);
  made.innerHTML = iconPaths[name] ?? '<circle cx="8" cy="8" r="5.75"/>';
  return made;
}
