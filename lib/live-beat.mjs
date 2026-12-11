// A live stream that stays open while its Turn is silent (#2512). The install's gateway ends a read that carries nothing
// for 60 s (nginx's default), and the page reads every cut as a lost connection (#1588): a line written well under that
// keeps the read alive, and the page skips it, drawing nothing.

/** The silence after which the stream writes a beat: well under the gateway's 60 s, so a slow link's delay never reaches it. */
export const beatEvery=20_000;

/** @typedef {{beat:true}} LiveBeat */
/** @type {LiveBeat} */
const beat={beat:true};

/**
 * `source`'s values as they come, and a beat each time `ms` passes with none. A value that comes after a beat is still the
 * next of `source`: the wait for it is kept, never asked again.
 * @template T
 * @param {AsyncIterable<T>} source @param {number} [ms]
 * @returns {AsyncIterableIterator<T|LiveBeat>}
 */
export function withBeat(source,ms=beatEvery) {
 const inner=source[Symbol.asyncIterator]();
 /** @type {Promise<IteratorResult<T>>|null} */
 let waiting=null;
 const quiet=Symbol('quiet');
 return {
  [Symbol.asyncIterator]() { return this; },
  async next() {
   waiting??=inner.next();
   const asked=waiting;
   /** @type {ReturnType<typeof setTimeout>|undefined} */
   let timer;
   try {
    const first=await Promise.race([asked,new Promise(resolve=>{ timer=setTimeout(resolve,ms,quiet); })]);
    if(first===quiet) return {done:false,value:beat};
    waiting=null;
    return /** @type {IteratorResult<T>} */(first);
   } catch(error) { waiting=null; throw error; }
   finally { clearTimeout(timer); }
  },
  async return(value) {
   waiting=null;
   await inner.return?.(value);
   return {done:true,value};
  },
 };
}
