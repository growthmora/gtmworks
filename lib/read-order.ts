// The order of reads (ADR 0063): a read takes the next number when it is asked for, never when it lands, and its answer
// carries it. `draw` says whether an answer may replace what a newer read already drew, so the last read to land never
// wins just for landing last. A screen reads through `ask` (or `take`, in a function that goes on after its answer), which
// does the whole of it; `next` and `draw` are for an owner whose answers have rules of their own (the Conversation's store).
// `scripts/ordered-reads.mjs` (`./ci.sh tree`) names a read that reaches a screen any other way (#4455).
/** How many reads of a chat in a row may fail before its page says so (#4214, #5826): one is a moment on the network. */
export const unreadAfter=3;
type Told={
 /** The read gave no answer, and no newer one is drawn: the screen says so, or keeps what it has. */
 failed?:()=>void,
};
/** What became of a read: its answer, now drawn; no answer; or null, when a newer read or a change came before it. */
type Taken<T>={answer:T}|{answer:null}|null;
export type ReadOrder={
 /** The number of a read being asked for now. */
 next:()=>number,
 /** The number of the newest read whose answer was drawn, or of the last fence; 0 while neither was. */
 drawn:()=>number,
 /** Whether this answer is older than one already drawn. */
 older:(order:number)=>boolean,
 /** Draws this answer: false, and nothing changes, when it is older than one drawn. */
 draw:(order:number)=>boolean,
 /** A cut (a change the page made): every read asked before it is older from now on, so its answer is dropped whichever
  * lands, and only a read asked after it is drawn (#2984). A read `ask` or `take` still has out is over: its request goes on,
  * unheard. True when one was out, for an owner whose change does not carry the whole state, which then reads again. */
 fence:()=>boolean,
 /** Sends one change whose answer is the state itself, and gives it to `draw` as the newest: every read asked before it
  * landed is dropped. False, and nothing is drawn, when the answer of a change sent after it is drawn already: the two
  * answers may each lack the other's change, so the owner reads again. A change that fails throws, and changes nothing. */
 change:<T>(write:()=>Promise<T>,draw:(answer:T)=>void)=>Promise<boolean>,
 /** Asks one read and gives its answer to `draw`, unless a newer read was drawn or a change fenced it before it landed. A
  * read that answers null, or throws, gave none: it takes no place in the order. Returns what lets the read go and cancels its request, so an
  * effect is `useEffect(()=>reads.ask(signal=>fetch(…,{signal}).then(…),draw),[…])` and a new question drops the old answer. */
 ask:<T>(read:(signal:AbortSignal)=>Promise<T|null|undefined>,draw:(answer:T)=>void,told?:Told)=>()=>void,
 /** `ask` for a function that goes on after the answer: null when the answer may not be drawn. `until` lets the read go. */
 take:<T>(read:(signal:AbortSignal)=>Promise<T|null|undefined>,until?:AbortSignal)=>Promise<Taken<T>>,
};
/** `open` is told how many reads of `ask` and `take` are out, as each begins and once its answer is drawn (`useReads`). */
export function readOrder(open:(reads:number)=>void=()=>{}):ReadOrder {
 let last=0; let drawn=0; let changed=0;
 // Each read out, by its number, and how it is dropped.
 const out=new Map<number,()=>void>();
 const older=(order:number)=>order<drawn;
 const draw=(order:number)=>{ if(older(order)) return false; drawn=order; return true; };
 const read=<T,>(asked:(signal:AbortSignal)=>Promise<T|null|undefined>,landed:(taken:Taken<T>)=>void)=>{
  const mine=++last; const stop=new AbortController();
  // A read dropped is over at once: whatever it still brings is no answer of this screen's.
  const over=(taken:Taken<T>)=>{ if(!out.delete(mine)) return; landed(taken); open(out.size); };
  const drop=()=>over(null); out.set(mine,drop); open(out.size);
  const land=(answer:T|null|undefined)=>{
   if(older(mine)) over(null);
   else if(answer===null||answer===undefined) over({answer:null});
   else if(out.has(mine)) { drawn=mine; over({answer}); }
  };
  void (async()=>{ let answer:T|null|undefined; try { answer=await asked(stop.signal); } catch { answer=null; } land(answer); })();
  return ()=>{ drop(); stop.abort(); };
 };
 const fence=()=>{ drawn=++last; const had=out.size>0; for(const drop of [...out.values()]) drop(); return had; };
 return {next:()=>++last,drawn:()=>drawn,older,draw,
  fence,
  change:async(write,drawIt)=>{ const mine=++last; const answer=await write(); if(mine<changed) return false; changed=mine; fence(); drawIt(answer); return true; },
  ask:(asked,drawIt,{failed}={})=>read(asked,taken=>{ if(!taken) return; if(taken.answer===null) failed?.(); else drawIt(taken.answer); }),
  take:(asked,until)=>new Promise(resolve=>{
   if(until?.aborted) { resolve(null); return; }
   const leave=read(asked,resolve); until?.addEventListener('abort',leave,{once:true});
  }),
 };
}
