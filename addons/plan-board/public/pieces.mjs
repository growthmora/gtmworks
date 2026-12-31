// The entries of cards that are one piece on several channels (#5556): cards said to be of one piece (`piece`) and due at
// the same minute are one entry, in the order they came; every other card is an entry of its own, a card of the same title
// too, since a piece is never read from a title. The Calendar draws them (page/calendar-view.js). This file imports nothing.
/** @typedef {{id:string,piece?:string|null,due:string|null,number?:number|null,name?:string|null,channels?:{name:string,platform?:string|null}[]|null}} PieceCard */
/** The minute a due date falls in, the same in every time zone. @param {string} due */
const minuteOf=due=>Math.floor(Date.parse(due)/60000);
/** @template {PieceCard} C @param {C[]} cards each with a due date @returns {C[][]} */
export function entriesOf(cards) {
 /** @type {Map<string,C[]>} */
 const entries=new Map();
 for(const card of cards) {
  const key=card.piece?`${card.piece} ${minuteOf(/** @type {string} */(card.due))}`:card.id, entry=entries.get(key);
  if(entry) entry.push(card); else entries.set(key,[card]);
 }
 return [...entries.values()];
}
/** What a card of a piece is called beside the others: the channels it was submitted for, or else its number and its name. @param {PieceCard} card */
export const channelOf=card=>card.channels?.map(one=>one.name).join(', ')||[card.number?`#${card.number}`:'',card.name??''].filter(Boolean).join(' ');
