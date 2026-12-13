// The order of reads (ADR 0055): a read takes the next number when it is asked for, never when it lands, and its answer
// carries it. `draw` says whether an answer may replace what a newer read already drew, so the last read to land never
// wins just for landing last.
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
  * lands, and only a read asked after it is drawn (#2984). */
 fence:()=>void,
};
export function readOrder():ReadOrder {
 let last=0; let drawn=0;
 return {next:()=>++last,drawn:()=>drawn,older:order=>order<drawn,draw:order=>{ if(order<drawn) return false; drawn=order; return true; },fence:()=>{ drawn=++last; }};
}
