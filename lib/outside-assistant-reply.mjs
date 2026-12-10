// The Agent's reply to one Turn, picked from a page of a Conversation's messages (#2136). The page's newest reply may be an
// earlier Turn's: a Turn that ended with no person's message stored (a carried steer refused, a submission lost) has no reply of
// its own, so a reply is told to be a Turn's only by the person's message that Turn took, found by its Run or its Engine row.
/** @typedef {{author:string,turn?:string,run?:string,row?:number,stopped?:boolean,cut?:boolean}} PageMessage */
/** @template {PageMessage} M @param {M[]} messages the page, oldest first
 * @param {{run:string,row?:number}} [of] the Turn that ended; the newest reply when absent
 * @returns {{turn:M[],stopped:boolean,cut:boolean,unbound?:true}} the agent messages of the reply's turn, none when it has none,
 * or `unbound` when the person's message of `of` is not in the page */
export function replyOfTurn(messages,of) {
 const said=messages.filter(message=>message.author==='agent'||message.author==='person');
 let key;
 if(of) {
  const asked=said.find(message=>message.author==='person'&&(message.run===of.run||of.row!==undefined&&message.row===of.row));
  if(!asked?.turn) return {turn:[],stopped:false,cut:false,unbound:true};
  key=asked.turn;
 }
 const turns=key===undefined?said:said.filter(message=>message.turn===key);
 const last=turns.at(-1);
 if(!last||last.author!=='agent') return {turn:[],stopped:false,cut:false};
 return {turn:turns.filter(message=>message.author==='agent'&&message.turn===last.turn),stopped:!!last.stopped,cut:!!last.cut};
}
