// The board menu's icons as their own module (#3704), so the menu's file keeps to one area: imported by board-menu.js.
// The board menu's own icons (#2354): a few strokes on a 24 by 24 grid, drawn in the row's colour, the back arrow
// mirrored with the direction. gtmworks's own, never Trello's artwork.
const menuIcons = {
  share: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21c0-3.5 3-5.5 7-5.5s7 2 7 5.5M19 6v6M16 9h6',
  rename: 'M4 20h4L19 9l-4-4L4 16zM13 7l4 4',
  info: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5h.01',
  private: 'M6 11h12v9H6zM9 11V8a3 3 0 0 1 6 0v3',
  people: 'M9 11a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM2 20c0-3 3-4.5 7-4.5s7 1.5 7 4.5M17 11a3 3 0 1 0 0-6M18 20c0-2-.4-3.5-1.5-4.5',
  public: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.5 3.5 5.5 3.5 9s-1 6.5-3.5 9M12 3C9.5 5.5 8.5 8.5 8.5 12s1 6.5 3.5 9',
  print: 'M7 8V3h10v5M7 17H5V9h14v8h-2M7 13h10v8H7z',
  star: 'm12 3 2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 3 1.1-6.2L3 9.7l6.2-.9z',
  gear: 'M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7zM12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9 7 7M17 17l2.1 2.1M19.1 4.9 17 7M7 17l-2.1 2.1',
  field: 'M4 6V4h16v2M12 4v16M8 20h8',
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  tag: 'M3 12V4h8l10 10-8 8zM7 8h.01',
  template: 'M9 9h11v11H9zM4 15V4h11',
  grid: 'M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z',
  rows: 'M4 7h16M4 12h16M4 17h16',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4v5l3 3',
  archive: 'M4 4h16v4H4zM6 8v12h12V8M10 12h4',
  eye: 'M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12zm10 3a3 3 0 1 0 0-6 3 3 0 0 0 0 6z',
  copy: 'M9 9h11v11H9zM4 15V4h11',
  mail: 'M3 5h18v14H3zM3 6l9 7 9-7',
  calendar: 'M4 6h16v14H4zM4 10h16M8 3v4M16 3v4',
  check: 'M4 12.5 9.5 18 20 6',
  back: 'M15 18l-6-6 6-6',
  close: 'M6 6l12 12M18 6 6 18',
  sticker: 'M4 4h16v10l-6 6H4zM14 20v-6h6M9 10h.01M15 10h.01M9 14c1 1 3 1 4 0',
  flag: 'M5 21V4M5 4h11l-2 4 2 4H5',
};
/** An icon drawn as an SVG element, hidden from screen readers: the row's words say what it does. @param {string} name */
export const svgIcon = (name, className = 'menu-icon') => {
  const ns = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(ns, 'svg');
  for (const [key, value] of Object.entries({ viewBox: '0 0 24 24', width: '16', height: '16', 'aria-hidden': 'true', focusable: 'false', fill: 'none', stroke: 'currentColor',
    'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', class: className })) svg.setAttribute(key, value);
  const path = document.createElementNS(ns, 'path');
  path.setAttribute('d', menuIcons[name] ?? menuIcons.info);
  svg.append(path);
  return svg;
};
