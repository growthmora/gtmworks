// Who answered a past question or Permission request of an Agent's Team chat, drawn beside its card (#2834, ADR 0041 items 6
// and 7).
//
// gtmworks keeps one row for an answer given in the Team chat: the Member, the Engine's id of the prompt and the moment
// (team_chat_answers). The Engine's session keeps the call that asked it and the call's result, each with its own time, and no
// prompt id on either (docs/engine-probes/bot-mode.md, question 7), so the two are joined by the moment, as a stop is
// (lib/team-chat-stops.mjs): an answer is given while its card waits, between the call that asked it and the result its
// answer brought, and kept within moments of the Engine taking it.
// shortcut: an answer is joined to the card whose wait it is nearest, within a minute and a half of it, nearest pairs first,
// each answer to one card. Upgrade when the pinned Engine names the prompt's id on its stored rows; the row already holds it.

/** How far outside a card's wait its answer may be kept (ms): the answer's row is written once the Engine took the answer, and
 * the result is stored as the call ends, within a few seconds. */
export const answerWindow=90*1000;

/** The name of who answered each settled card. A card's wait runs from the call that asked it (`from`) to its result (`to`);
 * an answer inside it is 0 away, one outside it as far as it is from the nearer end. The pairs within the window are taken
 * nearest first, each card and each answer once, so a card no answer was kept for (answered elsewhere, or a name that could
 * not be kept) never takes the name of the answer that belongs to the card beside it; an answer equally near two cards names
 * neither.
 * @param {{id:number,from:string,to:string}[]} cards the settled cards, by message id and ISO times
 * @param {{at:string,name:string}[]} answers
 * @param {{from?:number,to?:number}} [reach] the moments the page's cards can answer for: an answer outside it may belong to a
 * card on a page not read, so it names none here
 * @returns {Map<number,string>} */
export function namedAnswers(cards,answers,reach={}) {
 const free=answers.flatMap(answer=>{ const at=Date.parse(answer.at); return Number.isFinite(at)&&answer.name&&at>=(reach.from??-Infinity)&&at<=(reach.to??Infinity)?[{at,name:answer.name}]:[]; });
 const pairs=[];
 for(const card of cards) {
  const from=Date.parse(card.from); const to=Math.max(from,Date.parse(card.to));
  if(!Number.isFinite(from)||!Number.isFinite(to)) continue;
  free.forEach((answer,index)=>{ const apart=answer.at<from?from-answer.at:answer.at>to?answer.at-to:0; if(apart<=answerWindow) pairs.push({card:card.id,answer:index,apart,at:from}); });
 }
 pairs.sort((a,b)=>a.apart-b.apart||a.at-b.at);
 // An answer equally near two cards cannot say which is its own: it names neither, and takes no other card's place.
 const nearest=new Map();
 for(const pair of pairs) {
  const found=nearest.get(pair.answer);
  if(!found) nearest.set(pair.answer,{apart:pair.apart,cards:[pair.card]});
  else if(found.apart===pair.apart) found.cards.push(pair.card);
 }
 const named=new Map(); const used=new Set(); const unsure=new Set();
 for(const [answer,{cards:tied}] of nearest) if(tied.length>1) { used.add(answer); tied.forEach(card=>unsure.add(card)); }
 for(const pair of pairs) {
  if(named.has(pair.card)||used.has(pair.answer)||unsure.has(pair.card)) continue;
  named.set(pair.card,free[pair.answer].name); used.add(pair.answer);
 }
 return named;
}
