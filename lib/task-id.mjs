// The Engine's task id (spec #831): what names a Card on the Company's Engine's own Kanban board, 1 to 64 letters,
// digits, `_` or `-`. The one rule every reader of a Card's id holds to (#905): the Engine board reader
// (lib/engine/board.mjs), each Card write, the routes and the board in the browser. It sits outside lib/engine/, which
// the rest reach through the handle alone (ADR 0009), and imports nothing, so the browser may load it.
const taskId=/^[A-Za-z0-9_-]{1,64}$/;

/** How many Tasks one call of a bulk act on the board names at most (#2160): the page asks for more a part at a time, and the
 * route holds to the same number. */
export const bulkLimit=200;

/** Whether `value` is an Engine task id. @param {unknown} value @returns {value is string} */
export const isTaskId=value=>typeof value==='string'&&taskId.test(value);
