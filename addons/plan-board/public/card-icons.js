// The open card's own line icons (#2355), drawn for the Plan board's Trello look: 16 px, 1.5 stroke, round caps. They
// are ours, not Trello's artwork, as the rest of the look's icons are (#2351).
const paths = {
  plus: '<path d="M8 3v10M3 8h10"/>',
  close: '<path d="m4 4 8 8M12 4l-8 8"/>',
  // Open full and back to the side peek (#3703): the layout's arrows apart and together, at 16 px.
  expand: '<path d="M10 2.5h3.5V6M6 13.5H2.5V10M13.5 2.5 9 7M2.5 13.5 7 9"/>',
  shrink: '<path d="M2.5 9.5H6.5v4M13.5 6.5H9.5v-4M9.5 6.5 14 2M2 14l4.5-4.5"/>',
  chevDown: '<path d="m4.5 6.25 3.5 3.5 3.5-3.5"/>',
  chevLeft: '<path d="M9.75 4.5 6.25 8l3.5 3.5"/>',
  chevRight: '<path d="M6.25 4.5 9.75 8l-3.5 3.5"/>',
  pencil: '<path d="m10.5 3 2.5 2.5-7.5 7.5H3v-2.5z"/>',
  tag: '<path d="M2.5 8.5V3.5a1 1 0 0 1 1-1h5l5 5-6 6z"/><circle cx="5.75" cy="5.75" r=".75"/>',
  more: '<circle cx="3.5" cy="8" r=".6" fill="currentColor"/><circle cx="8" cy="8" r=".6" fill="currentColor"/><circle cx="12.5" cy="8" r=".6" fill="currentColor"/>',
  image: '<rect x="2.5" y="3" width="11" height="10" rx="1.5"/><circle cx="6" cy="6.5" r="1"/><path d="m3 12 3.5-3.5 2.5 2.5 1.5-1.5 2.5 2.5"/>',
  circle: '<circle cx="8" cy="8" r="6"/>',
  checkCircle: '<circle cx="8" cy="8" r="6.25" fill="currentColor" stroke="none"/><path d="m5.25 8.25 2 2 3.5-4" stroke="var(--pb-on-primary)"/>',
  check: '<path d="m3.25 8.5 3 3 6.5-7"/>',
  comment: '<path d="M2.5 3.5h11v7.5h-6l-3 2.5V11h-2z"/>',
  desc: '<path d="M2.5 4h11M2.5 8h11M2.5 12h7"/>',
  textField: '<rect x="2" y="4.5" width="12" height="7" rx="1.5"/><path d="M5 7v2M4 7h2"/>',
  clip: '<path d="m12.5 7.5-4.6 4.6a2.6 2.6 0 0 1-3.7-3.7l5-5a1.75 1.75 0 0 1 2.5 2.5l-5 5a.9.9 0 0 1-1.3-1.3l4.5-4.5"/>',
  checkSq: '<rect x="2.5" y="2.5" width="11" height="11" rx="2"/><path d="m5.25 8.25 2 2 3.5-4"/>',
  clock: '<circle cx="8" cy="8" r="5.75"/><path d="M8 4.75V8l2.25 1.5"/>',
  userPlus: '<circle cx="6.5" cy="5.5" r="2.5"/><path d="M2 13a4.5 4.5 0 0 1 8.5-2"/><path d="M12.5 9v4M10.5 11h4"/>',
  people: '<circle cx="5.5" cy="6" r="2"/><path d="M2 12.5a3.5 3.5 0 0 1 7 0"/><circle cx="11" cy="6.5" r="1.6"/><path d="M10 9.6a3 3 0 0 1 4 2.9"/>',
  trash: '<path d="M3 4.5h10M6.5 4.5V3h3v1.5M4.5 4.5l.6 8.5h5.8l.6-8.5M7 7v4M9 7v4"/>',
  move: '<path d="M2.5 8h10M9 4.5 12.5 8 9 11.5"/>',
  copy: '<rect x="5.5" y="5.5" width="8" height="8" rx="1.5"/><path d="M10.5 5.5v-2a1 1 0 0 0-1-1h-6a1 1 0 0 0-1 1v6a1 1 0 0 0 1 1h2"/>',
  mirror: '<path d="M8 2.5v11"/><path d="M6 4.5 2.5 8 6 11.5zM10 4.5 13.5 8 10 11.5z"/>',
  template: '<rect x="2.5" y="2.5" width="11" height="11" rx="1.5"/><path d="M2.5 6h11M6 6v7.5"/>',
  share: '<circle cx="4" cy="8" r="1.75"/><circle cx="12" cy="4" r="1.75"/><circle cx="12" cy="12" r="1.75"/><path d="m5.6 7.1 4.8-2.2M5.6 8.9l4.8 2.2"/>',
  hand: '<path d="M5.3 7.7V4a1 1 0 0 1 2 0v3.3M7.3 7V3a1 1 0 0 1 2 0v4M9.3 7V4a1 1 0 0 1 2 0v3.7"/><path d="M11.3 6.3a1 1 0 0 1 2 0v3A4.7 4.7 0 0 1 8.7 14h-.4a4 4 0 0 1-3.2-1.5L2.9 9.7a1 1 0 0 1 1.6-1.4l.8.9"/>',
  archive: '<rect x="2" y="3" width="12" height="3" rx="1"/><path d="M3 6v6.5a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1V6M6.5 9h3"/>',
  merge: '<path d="M4 3v3a4 4 0 0 0 4 4h4M12 7l3 3-3 3M4 13V9"/>',
  eye: '<path d="M1.75 8S4 3.75 8 3.75 14.25 8 14.25 8 12 12.25 8 12.25 1.75 8 1.75 8z"/><circle cx="8" cy="8" r="2"/>',
  plug: '<path d="M6 2.5v3M10 2.5v3"/><path d="M4.5 5.5h7v2a3.5 3.5 0 0 1-7 0z"/><path d="M8 11v2.5"/>',
  bolt: '<path d="M9 2 4 9h3.5L7 14l5-7H8.5z"/>',
  grip: '<circle cx="6" cy="4" r=".6" fill="currentColor"/><circle cx="10" cy="4" r=".6" fill="currentColor"/><circle cx="6" cy="8" r=".6" fill="currentColor"/><circle cx="10" cy="8" r=".6" fill="currentColor"/><circle cx="6" cy="12" r=".6" fill="currentColor"/><circle cx="10" cy="12" r=".6" fill="currentColor"/>',
  pin: '<path d="M9.5 2.5 13.5 6.5 11 7.5 8.5 10l.5 3-6-6 3 .5L8.5 5z"/><path d="M5.5 10.5 2.5 13.5"/>',
  external: '<path d="M9.5 2.5h4v4M13.5 2.5 8 8"/><path d="M11.5 9.5v3a1 1 0 0 1-1 1h-7a1 1 0 0 1-1-1v-7a1 1 0 0 1 1-1h3"/>',
  link: '<path d="M7 9a2.75 2.75 0 0 0 3.9 0l2-2a2.75 2.75 0 0 0-3.9-3.9l-.8.8"/><path d="M9 7a2.75 2.75 0 0 0-3.9 0l-2 2a2.75 2.75 0 0 0 3.9 3.9l.8-.8"/>',
};
/** One icon as an element: hidden from readers, the control it sits in gives its name. */
export function icon(name, size = 16) {
  const span = document.createElement('span');
  span.className = 'card-icon';
  span.setAttribute('aria-hidden', 'true');
  span.innerHTML = `<svg viewBox="0 0 16 16" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" focusable="false">${paths[name] ?? paths.circle}</svg>`;
  return span;
}
