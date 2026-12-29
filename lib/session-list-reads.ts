import type { SessionListRead, SessionListed } from './engine.mjs';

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
// One the Engine answered missing that this process has opened since (`opened`: its first send made it) is read again at that
// pace too, or its Conversation kept its Agent's name until the read was stale (#5502).
// `read`: begin a read now. `wait`: the list waits a moment for the read out, as it may hold what was asked.
export const youngFor=10*60*1000;
const freshFor=15000, settleEvery=2000;

type Listed={title?:string|null,preview?:string|null};
// `at` and `tried`: when the last good read ended and when the last read was tried, for the paces only. `beganOrder` and
// `triedOrder`: the place in the list's count of the read the last good read was and of the last read tried; `wanted`:
// each session's place in that count when it was first asked for; `count`: the last place given.
export type ListKept={at:number,tried:number,count:number,beganOrder:number,triedOrder:number,reading:unknown,sessions:Map<string,Listed>,wanted:Map<string,number>,missing:Set<string>};

const none:ReadonlySet<string>=new Set();
export function listRead(kept:ListKept,asked:string[],young:ReadonlySet<string>,now:number,opened=none):{read:boolean,wait:boolean} {
 // A read out, or the last one answered: a session asked for after the last good read began waits for the next. The last
 // one failed: a session asked for after it was tried waits for the next, one asked before waits for the list to be stale.
 const answered=kept.beganOrder>=kept.triedOrder;
 const unheld=asked.some(id=>{
  const order=kept.wanted.get(id);
  return order===undefined||order>kept.beganOrder&&(answered||!!kept.reading||order>kept.triedOrder);
 });
 const unsettled=asked.some(id=>{
  if(!young.has(id)||!kept.wanted.has(id)||kept.missing.has(id)&&!opened.has(id)) return false;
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
export function askList(kept:ListKept,asked:string[],young:ReadonlySet<string>,now:number,canRead:boolean,opened=none):{begin:number|null,wait:boolean} {
 const {read,wait}=listRead(kept,asked,young,now,opened);
 const fresh=asked.filter(id=>!kept.wanted.has(id));
 if(fresh.length) { const place=++kept.count; for(const id of fresh) kept.wanted.set(id,place); }
 if(!read||!canRead) return {begin:null,wait};
 kept.tried=now;
 return {begin:kept.triedOrder=++kept.count,wait};
}

/** Whether a Conversation's session is still being started, as far as the last good read says (#5502): its row names the
 * session from before the Engine makes it, and its options and first words cannot be read until then. The read lacks the
 * session while its row is `young` or its first send is `starting` it here, or holds it with no words while that send or
 * its Turn runs. A read that is not the whole of what was asked, or that lacks an older session, proves nothing. */
export function notMadeYet(kept:Pick<SessionsKept,'complete'|'sessions'>|null,session:string|null,{young,starting}:{young:boolean,starting:boolean}):boolean {
 if(!session||!kept?.complete) return false;
 const held=kept.sessions.get(session);
 return held?starting&&!(held.title||held.preview):young||starting;
}

// What is kept of one Agent's sessions (lib/conversation-list.ts says each field) and how it is read.
export type SessionsKept={early:Map<string,SessionListed>|null,mark:string,chat:SessionListed|null,at:number,began:number,tried:number,count:number,beganOrder:number,triedOrder:number,sessions:Map<string,SessionListed>,complete:boolean,gone:boolean,missing:Set<string>,wanted:Map<string,number>,noted:Map<string,{at:number,change:Partial<SessionListed>}>};
type Newest=(SessionListRead&{mark:string,chat?:SessionListed|null})|{state:'unchanged'};
type Sessions={newest:(ask:{limit:number,mark?:string})=>Promise<Newest>,
 named:(sessions:string[])=>Promise<{state:'found',sessions:SessionListed[]}|{state:'missing'|'older'|'refused'|'unreachable'}>};
// An Agent's list is read its newest sessions, which hold what changed lately, and each one asked for that those do not
// show is asked for by its id, so how many sessions an Agent has never decides whether a Conversation has its title and its
// archived mark. An Agent with an hourly Routine makes 8,760 sessions a year.
// An Engine whose plugin cannot be asked by id (an update runs the web beside it for a moment) is read its thousand newest,
// and one older than those is drawn from its row until the plugin can.
const newestSessions=100, olderPluginSessions=1000;

/** One read of an Agent's sessions into `kept`, the read's place in the count (`askList`) being `order`. A read that fails
 * leaves what is kept as it was. `chatOf` finds the Bot Chat in a list, for a plugin that does not name it. */
export async function readList(kept:SessionsKept,on:Sessions,order:number,{chatOf,newest=newestSessions}:{chatOf:(sessions:SessionListed[])=>SessionListed|null,newest?:number}) {
 const began=Date.now();
 // Nothing written to the Agent's store since the last read, and nothing asked for that it did not settle: it stands as it
 // is. A change noted here is read again whatever the store says.
 const settled=!kept.noted.size&&[...kept.wanted].every(([id,asked])=>asked<=kept.beganOrder&&(kept.sessions.has(id)||kept.missing.has(id)||!kept.complete));
 let read=await on.newest({limit:newest,...(settled&&kept.mark?{mark:kept.mark}:{})});
 if(read.state==='unchanged') { Object.assign(kept,{at:Date.now(),began,beganOrder:order}); return; }
 // A profile the Engine does not know holds no session: its Agent was deleted there.
 const gone=read.state==='missing';
 if(!gone&&read.state!=='found') return;
 const sessions=new Map<string,SessionListed>(); const missing=new Set<string>(); let complete=true;
 const take=(listed:SessionListed[])=>{ for(const session of listed) if(kept.wanted.has(session.id)) sessions.set(session.id,session); };
 if(read.state==='found') {
  take(read.sessions);
  const unseen=[...kept.wanted.keys()].filter(id=>!sessions.has(id));
  if(unseen.length) {
   const named=await on.named(unseen);
   if(named.state==='found') { take(named.sessions); for(const id of unseen) if(!sessions.has(id)) missing.add(id); }
   else if(named.state==='older') {
    complete=false;
    if(read.sessions.length<read.total) { const more=await on.newest({limit:olderPluginSessions}); if(more.state!=='found') return; read=more; take(more.sessions); }
   }
   else return;
  }
 }
 const chat=read.state!=='found'?null:read.chat===undefined?chatOf(read.sessions):read.chat;
 for(const [id,{at,change}] of kept.noted) { if(at<began) kept.noted.delete(id); else { const held=sessions.get(id); if(held) Object.assign(held,change); } }
 // Before anyone's rows have named a session, the first read's list is held whole (lib/lists-at-start.ts).
 const early=kept.at||read.state!=='found'?null:new Map(read.sessions.map(session=>[session.id,session]));
 Object.assign(kept,{at:Date.now(),began,beganOrder:order,early,sessions,complete,gone,missing,chat,mark:read.state==='found'?read.mark:''});
}
