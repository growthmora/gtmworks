import { frame, lastSent, onWrites, requestOf, writing } from './shared.js';
import { held } from './state.js';

// What was changed on the page and is not saved yet, when the person leaves it (#4226). The page's writes go one after
// another (board.js `write`), so on a slow line, or behind a file on its way, several wait; the page's end took them with it.
// gtmworks's page around this one goes on (app/c/[slug]/plan/[[...path]]/plan-frame.tsx): the write on its way is asked
// through it, and those waiting are handed to it, to be sent in their order. A page that ends with this one, a reload or a
// tab closed, asks the person first, as the browser asks of any page with unsaved work.
const waiting = new Set();
let handed = false;
/** A write joins the queue: until its turn, it is what leaving the page hands over. @param {{method:string,path:any,body:any,headers?:object}} one */
export const waits = one => { waiting.add(one); asks(); return one; };
/** A write's turn comes: false when it was handed over meanwhile, so it is not sent twice. */
export const itsTurn = one => { waiting.delete(one); return !handed; };
const unsaved = () => waiting.size > 0 || writing();

// gtmworks's page about to go, by a reload or a closed tab, takes this one with it: the browser asks the person first, and
// only while something is unsaved (#4301): a page that always listens for its end is held back by the browser at each one.
const ask = event => event.preventDefault();
let asking = false;
function asks(on = unsaved()) {
  if (on === asking) return;
  asking = on;
  const page = frame ?? window;
  if (on) page.addEventListener('beforeunload', ask); else page.removeEventListener('beforeunload', ask);
}
onWrites(() => asks());

// What the page has not been given an id for yet (`pending-3`) cannot be named by a write sent without it.
const unnamed = /[/"]pending-/;
/** A waiting write as it is asked, its path and body read now; none when it names something not saved yet. */
function asked({ method, path, body, headers }) {
  try {
    const [url, init] = requestOf(method, typeof path === 'function' ? path() : path, typeof body === 'function' ? body() : body, true, headers);
    return unnamed.test(url) || (typeof init.body === 'string' && unnamed.test(init.body)) ? [] : [{ url, init }];
  } catch { return []; }
}
addEventListener('pagehide', () => {
  asks(false);
  if (!frame || !waiting.size) return;
  handed = true;
  frame.dispatchEvent(new frame.CustomEvent('planboard:left', { detail: { after: lastSent(), writes: [...waiting].flatMap(asked) } }));
});
// A page the browser kept and shows again has handed its writes over: it is read afresh.
addEventListener('pageshow', event => { if (event.persisted && handed) location.reload(); });
// A link that opens another of gtmworks's pages in this one's place waits for what is on its way, for a moment: a Guest's, and
// any where gtmworks's page around this one does not open it itself (plan-frame.tsx, #5284).
const moment = 3000;
document.addEventListener('click', event => {
  const link = event.target.closest?.('a[target="_top"]');
  if (!link || !unsaved() || event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
  event.preventDefault();
  Promise.race([held.writes, new Promise(done => setTimeout(done, moment))]).then(() => window.top.location.assign(link.href));
});
