// Where the overview of rules is read (#2595, #3704): the Plan board's Automation guide, docs/plan-board-automation.md,
// under the install's own repository address (the gate tells the page where it is, `data-docs` on the board, and gives
// gtmworks's own repository's when the install names no other, lib/plan-board-gate.mjs), opened in a new tab by
// page/rule-video.js. No video of gtmworks's exists (Hermes's answer on #3704): the guide is written, never a player
// inside the board. The file is read by the page and by its test.

/** The guide's address for the repository at `docs`, or null where the install tells of none. @param {string|undefined} docs */
export const ruleOverviewVideo = docs => docs ? `${docs.replace(/\/$/, '')}/blob/main/docs/plan-board-automation.md` : null;
