import { useEffect, useState } from 'react';
import type { AgentDetailsView } from '@/app/agent-details-drawn';

/** A chat with the details of its Agent, a piece of its read that comes after it (device/reads.ts). Read again, it has them in place. */
export type Chat<Screen>=Screen&{details:Promise<AgentDetailsView>|AgentDetailsView|null};

/** A piece as it lands, given to the page by a draw of its own. React holds a part that waited for its promise back until 300 ms after the
 * last placeholder it drew, however soon the piece came; what a draw brings it shows at once. */
export function useLanded<Piece>(piece:Piece):Piece {
 const [landed,setLanded]=useState<{of:Piece,as:Piece}|null>(null);
 useEffect(()=>{
  if(!(piece instanceof Promise)) return;
  let here=true;
  // Marked as React marks a promise it has read, so it is read in that same draw. One that failed is the page's own to say.
  piece.then(value=>{ if(here) setLanded({of:piece,as:Object.assign(Promise.resolve(value),{status:'fulfilled',value}) as Piece}); },()=>undefined);
  return ()=>{ here=false; };
 },[piece]);
 return landed?.of===piece?landed.as:piece;
}
