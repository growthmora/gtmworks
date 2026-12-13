// The order of the Plan board page's reads (#3082, ADR 0064, the Add-on's port of lib/read-order.ts, ADR 0055): a read takes
// the next number when it is asked for, never when it lands, and its answer carries it. `draw` says whether an answer may
// replace what a newer read already drew, so the last read to land never wins just for landing last. A read of a new
// question (another card, day, filter or query: `anew`) fences every read asked before it, so an answer to a question no
// longer asked is never drawn, whether or not anything was drawn since.
/**
 * @typedef {{
 *   next: () => number,
 *   anew: () => number,
 *   drawn: () => number,
 *   asked: () => number,
 *   older: (order: number) => boolean,
 *   draw: (order: number) => boolean,
 *   drawNewest: (order: number) => boolean,
 * }} ReadOrder
 * `next`: the number of a read of the same question, asked now. `anew`: the number of a read of a new question, asked now,
 * which fences every read asked before it. `drawn`: the number of the newest read whose answer was drawn, 0 while none was.
 * `asked`: the number of the newest read asked, so a write's answer can tell whether a read was asked while it was out.
 * `older`: whether this answer is older than one drawn, or fenced. `draw`: draws this answer: false, and nothing changes,
 * when it is older. `drawNewest`: draws the answer of a write sent as `order` whose answer is the state itself (a renewed
 * address, a day planned, the tiles changed) as the newest, numbered as it lands, so a read asked before it lands, which
 * may have been answered before the write was saved, is older; false, and nothing changes, when it is older itself.
 */
/** @returns {ReadOrder} */
export function readOrder() {
  let last = 0, drawn = 0, fence = 0;
  const older = order => order < drawn || order <= fence;
  return {
    next: () => ++last,
    anew: () => { fence = last; return ++last; },
    drawn: () => drawn,
    asked: () => last,
    older,
    draw: order => { if (older(order)) return false; drawn = order; return true; },
    drawNewest: order => { if (older(order)) return false; drawn = ++last; return true; },
  };
}
