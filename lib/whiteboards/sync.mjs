import { opened, play, squeeze, take } from './doc.mjs';

// Saving an open whiteboard (#5050): what a person did shows at once, goes to the server a moment later, and is kept here
// until the server has it, through a lost connection too. The server's answer, and what the live socket brings, is taken
// under what is still waiting, so a person never sees their own words jump back.
/** @typedef {import('./doc.mjs').State} State @typedef {import('./doc.mjs').Act} Act @typedef {import('./doc.mjs').Answer} Answer */
/** @typedef {'saved'|'saving'|'offline'} Saving */
/** What a send came to: the server's answer, no answer (kept and sent again), or a refusal (let go, and the board read again).
 * @typedef {{answer:Answer}|{lost:true}|{refused:string}} Sent */

const againAfter = [1000, 2000, 5000, 10000];
const mostActs = 200;

/** @param {{first:Answer,send:(acts:Act[],since:number)=>Promise<Sent>,read:()=>Promise<Sent>,changed:()=>void,refused?:(why:string)=>void,wait?:number,again?:number[]}} on */
export function boardSync({ first, send, read, changed, refused, wait = 400, again = againAfter }) {
 let confirmed = opened(first);
 /** @type {Act[]} */ let sending = [];
 /** @type {Act[]} */ let waiting = [];
 let view = confirmed; let lost = false; let tries = 0; let ended = false; let busy = false;
 /** @type {ReturnType<typeof setTimeout>|undefined} */ let timer;
 const drawn = () => { view = play(confirmed, [...sending, ...waiting]); changed(); };
 const later = (/** @type {number} */ after) => { clearTimeout(timer); if (!ended) timer = setTimeout(() => void flush(), after); };

 async function flush() {
  clearTimeout(timer);
  if (busy || ended || !sending.length && !waiting.length) return;
  busy = true;
  if (!sending.length) { const few = squeeze(waiting); sending = few.slice(0, mostActs); waiting = few.slice(mostActs); }
  const sent = await send(sending, confirmed.board.seq).catch(() => /** @type {Sent} */({ lost: true }));
  busy = false;
  if (ended) return;
  if ('lost' in sent) { lost = true; later(again[Math.min(tries, again.length - 1)]); tries += 1; changed(); return; }
  lost = false; tries = 0; sending = [];
  if ('answer' in sent) confirmed = take(confirmed, sent.answer);
  else {
   refused?.(sent.refused);
   const now = await read().catch(() => /** @type {Sent} */({ lost: true }));
   if ('answer' in now) confirmed = opened(now.answer);
  }
  if (waiting.length) later(0);
  drawn();
 }

 return {
  view: () => view,
  /** The newest change of the server's this page holds. */
  since: () => confirmed.board.seq,
  /** @returns {Saving} */
  saving: () => lost ? 'offline' : sending.length || waiting.length ? 'saving' : 'saved',
  /** A person's acts: on the page now, to the server after `wait`. @param {Act[]} acts */
  commit(acts) { if (!acts.length) return; waiting.push(...acts); view = play(view, acts); if (!busy && !lost) later(wait); changed(); },
  /** What another person changed, or what this page missed. @param {Answer} answer */
  receive(answer) { confirmed = take(confirmed, answer); drawn(); },
  /** The connection is back, or the page is going: what waits is sent now. */
  flush,
  /** What waits to be sent, for a page that is going: the last chance to hand it over. */
  left: () => squeeze([...sending, ...waiting]),
  end() { ended = true; clearTimeout(timer); },
 };
}
