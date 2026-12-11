// Where the video overview of rules plays (#2595): an address under the install's own guides (the gate tells the page where
// they are, `data-docs` on the board), opened in a new tab by page/rule-video.js. It is a link out of the board, never a
// player inside it; the file is read by the page and by its test.

/** The overview's address for the guides at `docs`, or null where the install tells of none. @param {string|undefined} docs */
export const ruleOverviewVideo = docs => docs ? `${docs.replace(/\/$/, '')}/tree/main/addons/plan-board` : null;
