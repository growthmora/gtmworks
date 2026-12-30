import { held } from './state.js';
import { idle } from './board.js';

// A word being written in a field of the board, its card or its comments is let end before the page draws that part again
// (a colleague's change), as a part under a held finger is (touch-drag.js): a phone's keyboard starts anew in a field that
// was drawn again, and what it had offered for the word is gone. A search box is drawn around instead (draw-in.js).
const waits = new Set();
let writing = null;
const ended = () => {
  if (!writing) return;
  writing = null; held.fingerHeld -= 1;
  queueMicrotask(() => { for (const work of [...waits]) { waits.delete(work); work(); } idle(); });
};
document.addEventListener('compositionstart', event => { if (writing || event.target.matches?.('input[type="search"]')) return; writing = event.target; held.fingerHeld += 1; });
document.addEventListener('compositionend', ended);
document.addEventListener('focusout', ended);
/** Whether a word is being written in a field of `box`; `draw` is then called when it ends. @param {Element} box @param {()=>void} draw */
export const writtenIn = (box, draw) => { if (!writing?.isConnected || !box.contains(writing)) return false; waits.add(draw); return true; };
