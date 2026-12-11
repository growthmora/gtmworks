// A Turn's frames filed by the key of the send that started it (ADR 0055, #2755). The page makes a key for each send and
// the server puts it on every line it relays for that Turn (the Steps so far, the end, the Engine's row of the message), so
// the page joins them to the send in whatever order they arrive: a Turn's end that comes before its send's answer waits for
// the send instead of being dropped (the shape of #1759 and #1795), and so do its Steps and a stop whose row is not known
// yet. The key is never shown, is let go with the message it names (`release`), and is never sent to the Engine.
// A frame that names no key (an older server, or a Turn another page sent) is filed under the Turn's own name, and joins
// the send as soon as the send's answer names that Turn.
export type TurnOutcome='done'|'stopped'|'failed'|'unknown';
export type Frame={kind:'steps',turn?:string,steps:number}|{kind:'end',turn?:string,outcome?:TurnOutcome,lost?:boolean,row?:number}|{kind:'row',turn?:string,row:number};
// `phase`: `sent` (the key left the page, nothing answered), `running` (the send's answer or a Step names the Turn), `ended`.
// A Turn that ended stays ended: a Step that arrives after its end, as a replay may send it, changes nothing.
export type FiledTurn={phase:'sent'|'running'|'ended',turn?:string,row?:number,steps:number,outcome?:TurnOutcome,lost?:boolean};
export type Filing={
 /** The key left the page with a send. */
 sent:(key:string)=>FiledTurn,
 /** The send's answer names its Turn (and the Engine's row of the message, when it wrote one at once). */
 answered:(key:string,answer:{turn?:string,row?:number})=>FiledTurn,
 /** A frame of a Turn, by the key it carries; without one, by the Turn's name. */
 frame:(key:string|undefined,frame:Frame)=>FiledTurn|undefined,
 /** What is filed under a key now. */
 turn:(key:string)=>FiledTurn|undefined,
 /** The message the key names was read from the session, or refused: nothing of it is kept. */
 release:(key:string)=>void,
};
const kept=100;
const byTurn=(turn:string)=>`turn:${turn}`;
export function newFiling():Filing {
 const filed=new Map<string,FiledTurn>();
 // The key a Turn's name was joined to by a send's answer, so a frame that names only the Turn finds the send's entry.
 const named=new Map<string,string>();
 const hold=(id:string,entry:FiledTurn)=>{
  filed.delete(id); filed.set(id,entry);
  for(const old of filed.keys()) { if(filed.size<=kept) break; filed.delete(old); }
  return entry;
 };
 const idOf=(key:string|undefined,turn:string|undefined)=>key??(turn?named.get(turn)??byTurn(turn):undefined);
 const merged=(before:FiledTurn|undefined,frame:Frame):FiledTurn=>{
  const now:FiledTurn=before?{...before}:{phase:'running',steps:0};
  if(frame.turn) now.turn=frame.turn;
  if(frame.kind==='steps') { now.steps=Math.max(now.steps,frame.steps); if(now.phase==='sent') now.phase='running'; return now; }
  if(frame.kind==='row') { now.row=frame.row; return now; }
  now.phase='ended';
  if(frame.outcome&&frame.outcome!=='done') now.outcome=frame.outcome; else now.outcome??='done';
  if(frame.lost) now.lost=true;
  if(frame.row!==undefined) now.row=frame.row;
  return now;
 };
 return {
  sent:key=>filed.get(key)??hold(key,{phase:'sent',steps:0}),
  answered:(key,{turn,row})=>{
   // What came under the Turn's name before the answer joins the key's entry.
   const early=turn?filed.get(byTurn(turn)):undefined;
   const before=filed.get(key);
   if(turn) { named.set(turn,key); filed.delete(byTurn(turn)); }
   const joined:FiledTurn={...(early??{steps:0,phase:'sent'}),...before,steps:Math.max(before?.steps??0,early?.steps??0)};
   const phase=before?.phase==='ended'||early?.phase==='ended'?'ended':'running';
   const outcome=before?.outcome??early?.outcome;
   return hold(key,{...joined,phase,...(turn?{turn}:{}),...(row!==undefined?{row}:joined.row!==undefined?{row:joined.row}:{}),...(outcome?{outcome}:{}),...(before?.lost||early?.lost?{lost:true}:{})});
  },
  frame:(key,frame)=>{
   const id=idOf(key,frame.turn); if(!id) return undefined;
   // A frame that carries both names the Turn for the key, so frames that name only the Turn find it.
   if(key&&frame.turn) { named.set(frame.turn,key); const early=filed.get(byTurn(frame.turn)); if(early) { filed.delete(byTurn(frame.turn)); filed.set(key,{...early,...filed.get(key)}); } }
   return hold(id,merged(filed.get(id),frame));
  },
  turn:key=>filed.get(key),
  release:key=>{ const gone=filed.get(key); filed.delete(key); if(gone?.turn&&named.get(gone.turn)===key) named.delete(gone.turn); },
 };
}
