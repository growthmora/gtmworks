// The icons a board's buttons are drawn with (#1393): gtmworks's own, each a few strokes on a 24 by 24 grid, drawn in the
// text's colour by the page (page/buttons.js). Their names are ../rules.mjs `buttonIcons`, the ones the store allows
// (tests/plan-board-buttons.test.mjs holds the two the same).

/** Each icon's strokes, by its name. */
export const iconPaths = Object.freeze({
  bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  check: 'M4 12.5 9.5 18 20 6',
  flag: 'M5 21V4m0 0h11l-2 4 2 4H5',
  star: 'm12 3 2.8 5.8 6.2.9-4.5 4.4 1.1 6.2L12 17.3l-5.6 3 1.1-6.2L3 9.7l6.2-.9z',
  clock: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zm0 4v5l3 3',
  calendar: 'M4 6h16v14H4zm0 4h16M8 3v4m8-4v4',
  person: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9c0-4 3-6 7-6s7 2 7 6',
  tag: 'M3 12V4h8l10 10-8 8zm5-4h.01',
  arrow: 'M4 12h15m-6-6 6 6-6 6',
  bell: 'M6 16V11a6 6 0 0 1 12 0v5l2 2H4zm4 4h4',
  chat: 'M4 5h16v11H9l-5 4z',
  chart: 'M4 20V4m0 16h16M8 16v-5m4 5V8m4 8v-3',
});
