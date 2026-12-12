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

import { joinedByMoment } from './team-chat-moments.mjs';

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
 const apart=(/** @type {{from:string,to:string}} */ card,/** @type {number} */ at)=>{
  const from=Date.parse(card.from); const to=Math.max(from,Date.parse(card.to));
  return at<from?from-at:at>to?at-to:0;
 };
 return joinedByMoment(cards,answers,apart,card=>Date.parse(card.from),answerWindow,reach);
}
