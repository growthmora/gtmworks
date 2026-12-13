// A Team chat Turn's reply is drawn once (#2731). The page reads the session on its own while a Turn is open (team-chat.tsx),
// so it can hold the Turn's stored reply before the live read's end arrives. While the Turn is drawn live, a reply the
// session holds beyond those the page held when the Turn began (`held`) is that Turn's own: it waits, and the live words
// stand for it, until the Turn's end reads the session and lets them go, as a card the live read draws waits (#2083).
// `held` is null when no Turn is drawn live: every message is drawn.
// The Engine stores a queued Turn's message only once that Turn begins, after the reply of the Turn before it: a reply a
// person's message follows belongs to a Turn that ended, and is drawn whatever the page held (#2695). A page whose live read
// began only on the second of two queued Turns (opened last, on a loaded machine) held no reply of the first, which it
// then never drew while the second stayed open.
type Message={id:number,author:string,kind?:unknown};

/** The Agent's own replies in a read of the session: not a card or a notice, and a Routine's result and an exchange with
 * another Agent are no reply to a Member's turn. */
export const repliesIn=(messages:readonly Message[])=>messages.filter(message=>message.author==='agent'&&!message.kind).map(message=>message.id);

export function withoutTurnReply<T extends Message>(messages:T[],held:ReadonlySet<number>|null):T[] {
 if(!held) return messages;
 const lastPerson=messages.findLastIndex(message=>message.author==='person');
 const waiting=new Set(repliesIn(messages.slice(lastPerson+1)).filter(id=>!held.has(id)));
 return waiting.size?messages.filter(message=>!waiting.has(message.id)):messages;
}
