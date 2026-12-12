// When an Agent's list of sessions in the Engine is read again (lib/conversation-list.ts keeps the last good read, in the
// server's memory only, ADR 0030). A read is fresh for 15 seconds. A session asked for the first time is read at once.
// A session asked for in the last 10 minutes that the last read drew without its first words, because the Engine had not
// made it yet or had made it with no message yet (it makes the session, then takes the message), is read again at most
// every 2 seconds, so a Conversation just started is listed by its first words with the next poll rather than by its
// Agent's name for up to 15 seconds (#2731). One the Engine answered missing is not.
// `read`: begin a read now. `wait`: the list waits a moment for the read out, as it may hold what was asked.
export const freshFor=15000, youngFor=10*60*1000;
const settleEvery=2000;

type Listed={title?:string|null,preview?:string|null};
export type ListKept={at:number,tried:number,reading:unknown,sessions:Map<string,Listed>,wanted:Map<string,number>,missing:Set<string>};

export function listRead(kept:ListKept,asked:string[],now:number):{read:boolean,wait:boolean} {
 const unheld=asked.some(id=>!kept.wanted.has(id));
 const unsettled=asked.some(id=>{
  const first=kept.wanted.get(id);
  if(first===undefined||now-first>=youngFor||kept.missing.has(id)) return false;
  const held=kept.sessions.get(id);
  return !held||!(held.title||held.preview);
 });
 const due=unheld||(now-kept.at>=freshFor&&now-kept.tried>=freshFor)||(unsettled&&now-kept.tried>=settleEvery);
 const read=due&&!kept.reading;
 return {read,wait:(read||!!kept.reading)&&(kept.at===0||unheld||unsettled)};
}
