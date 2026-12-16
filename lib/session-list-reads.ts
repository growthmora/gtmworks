// When an Agent's list of sessions in the Engine is read again (lib/conversation-list.ts keeps the last good read, in the
// server's memory only, ADR 0030): once the read is `freshFor` old, at once for a session asked for the first time, and
// at most every `settleEvery` for a session whose Conversation is `young` (its row made in the last `youngFor`, never
// counted from when this server first asked for it, which after a restart is every session) that the last read drew
// without its first words, because the Engine had not made it yet or had made it with no message yet (it makes the
// session, then takes the message), unless the Engine answered it missing or the last try failed. A Conversation just started is so listed by its first words with the
// sidebar's next poll rather than by its Agent's name until the read is stale (#2731). A session asked for while a read
// begun before was out counts as asked for the first time until a read begun after it answers, as that read may not hold
// it: it was drawn by its Agent's name until the read was stale. That read may fail: no read begun after the session was
// asked has then been tried, so the next ask begins one; only a read begun after it that fails waits for the list to be
// stale (#3301). Asks and reads are ordered by the list's own count, never by their times: an ask's time is taken by its
// caller, maybe before a read another ask began, and two times can be equal (#3453).
// `read`: begin a read now. `wait`: the list waits a moment for the read out, as it may hold what was asked.
export const youngFor=10*60*1000;
const freshFor=15000, settleEvery=2000;

type Listed={title?:string|null,preview?:string|null};
// `at` and `tried`: when the last good read ended and when the last read was tried, for the paces only. `beganOrder` and
// `triedOrder`: the place in the list's count of the read the last good read was and of the last read tried; `wanted`:
// each session's place in that count when it was first asked for; `count`: the last place given.
export type ListKept={at:number,tried:number,count:number,beganOrder:number,triedOrder:number,reading:unknown,sessions:Map<string,Listed>,wanted:Map<string,number>,missing:Set<string>};

export function listRead(kept:ListKept,asked:string[],young:ReadonlySet<string>,now:number):{read:boolean,wait:boolean} {
 // A read out, or the last one answered: a session asked for after the last good read began waits for the next. The last
 // one failed: a session asked for after it was tried waits for the next, one asked before waits for the list to be stale.
 const answered=kept.beganOrder>=kept.triedOrder;
 const unheld=asked.some(id=>{
  const order=kept.wanted.get(id);
  return order===undefined||order>kept.beganOrder&&(answered||!!kept.reading||order>kept.triedOrder);
 });
 const unsettled=asked.some(id=>{
  if(!young.has(id)||!kept.wanted.has(id)||kept.missing.has(id)) return false;
  const held=kept.sessions.get(id);
  return !held||!(held.title||held.preview);
 });
 // The quicker pace follows a read that answered: after one that failed (the last good read older than the last try), an
 // Engine that fails is asked again only once the read is stale, as before.
 const due=unheld||(now-kept.at>=freshFor&&now-kept.tried>=freshFor)||(unsettled&&answered&&now-kept.tried>=settleEvery);
 const read=due&&!kept.reading;
 return {read,wait:(read||!!kept.reading)&&(kept.at===0||unheld||unsettled)};
}

// One ask of the list: when to read (listRead), then the sessions asked for the first time take their place in the count
// before the read this ask begins, which so holds them; a session asked while a read is out takes a later place than that
// read, whatever time its caller took (#3453). `canRead`: the Engine can be asked. `begin`: the place of the read to begin
// now, which the caller sets as `beganOrder` when it answers, or null when none begins.
export function askList(kept:ListKept,asked:string[],young:ReadonlySet<string>,now:number,canRead:boolean):{begin:number|null,wait:boolean} {
 const {read,wait}=listRead(kept,asked,young,now);
 const fresh=asked.filter(id=>!kept.wanted.has(id));
 if(fresh.length) { const place=++kept.count; for(const id of fresh) kept.wanted.set(id,place); }
 if(!read||!canRead) return {begin:null,wait};
 kept.tried=now;
 return {begin:kept.triedOrder=++kept.count,wait};
}
