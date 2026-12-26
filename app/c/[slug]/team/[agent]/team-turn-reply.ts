import { isStandingTurn, type ConversationMessage } from '@/lib/conversations';

// A Team chat Turn's reply is drawn once (#2731). The page reads the session on its own while a Turn is open (team-chat.tsx),
// so it can hold the Turn's stored reply before the live read's end arrives. While the Turn is drawn live, a reply the
// session holds beyond those the page held when the Turn began (`held`) is that Turn's own: it waits, and the live words
// stand for it, until the Turn's end reads the session and lets them go, as a card the live read draws waits (#2083).
// `held` is null when no Turn is drawn live: every message is drawn.
// The Engine stores a queued Turn's message only once that Turn begins, after the reply of the Turn before it: a reply a
// person's message follows belongs to a Turn that ended, and is drawn whatever the page held (#2695), but for the case below. A page whose live read
// began only on the second of two queued Turns (opened last, on a loaded machine) held no reply of the first, which it
// then never drew while the second stayed open.
// A Turn queued behind the live one can begin, and store its message, before the live one's end is read (#5134): the reply
// above that message is still the live Turn's own and waits, or the page would draw it beside its live words. No stored
// message names its Turn, and the Engine's stream names no row to a watch, so `began`, when the live Turn began as its view
// says it, tells the two apart: a Turn answers the message stored nearest its start. The server's clock and the Engine's may
// so differ by less than half a Turn.
// A goal's or a loop's Turn (#5069) answers the Engine's own row, which begins it as a person's message begins theirs.
// shortcut: a Turn whose start the watch did not hear (it attached mid-Turn) is taken to answer the newest message, so such a
// reply can still be drawn beside its live words; upgrade if the Engine comes to name the stored message on its stream.
type Message=Pick<ConversationMessage,'id'|'author'|'kind'>&{created_at?:string};
const asks=(message:Message)=>message.author==='person'||isStandingTurn(message);

/** The Agent's own replies in a read of the session: not a card or a notice, and a Routine's result and an exchange with
 * another Agent are no reply to a Member's turn. */
export const repliesIn=(messages:readonly Message[])=>messages.filter(message=>message.author==='agent'&&!message.kind).map(message=>message.id);

/** Where the message the live Turn answers is, -1 when the page holds none. */
function askedIndex(messages:readonly Message[],began:number|undefined):number {
 const newest=messages.findLastIndex(asks);
 if(began===undefined) return newest;
 let found=newest; let nearest=Infinity;
 messages.forEach((message,index)=>{
  if(!asks(message)) return;
  const away=Math.abs(Date.parse(message.created_at??'')-began);
  if(away<=nearest) { found=index; nearest=away; }
 });
 return found;
}

export function withoutTurnReply<T extends Message>(messages:T[],held:ReadonlySet<number>|null,began?:number):T[] {
 if(!held) return messages;
 const waiting=new Set(repliesIn(messages.slice(askedIndex(messages,began)+1)).filter(id=>!held.has(id)));
 return waiting.size?messages.filter(message=>!waiting.has(message.id)):messages;
}
