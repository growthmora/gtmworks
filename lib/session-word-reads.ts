import type { SessionWords } from './engine.mjs';

// When the side panel asks what a Conversation ended with (#4434; lib/session-words.ts keeps the answers in the server's
// memory only, ADR 0030, ADR 0033). An answer stands while its session does not move, so an Agent whose store was not
// written to is asked nothing (#4305), and after a write only the sessions that moved are asked of:
// - one never asked of,
// - one that moved since its answer (`moved`: its last activity and its count of messages, lib/conversation-list.ts),
// - one a Turn was heard in since its answer began, or whose Turn was heard after the Agent's list was last read when it was
//   asked (`early`): the answer may be from before the Turn's last row was stored, so it is asked once more when the list was
//   read after that Turn.
// A Turn heard since an answer began ends its question: the person answered it, or a newer reply is there; and so does it end
// that the last Turn left no answer (#5385). Until a new answer
// comes nothing is guessed. A failed ask leaves every answer as it was, and is tried again at the list's own pace.
const retryEvery=15000;
/** The most sessions one request names (gtmworks-plugin/session_reads.py MOST_ASKED); the rest go in further requests. */
const mostAsked=200;

type Kept={began:number,moved:string,early:boolean,words:SessionWords|null};
export type WordsKept={failed:number,sessions:Map<string,Kept>,reading:Promise<void>|null};
export const noWords=():WordsKept=>({failed:0,sessions:new Map(),reading:null});
/** One session with no Turn open: what changes when something is written in it, and when a Turn was last heard in it (ms), or null. */
export type WordsAsked={session:string,moved:string,heardAt:number|null};
type Read=(sessions:string[])=>Promise<{state:'found',sessions:Map<string,SessionWords>}|{state:string}>;

const heardSince=(kept:Kept,{heardAt}:WordsAsked)=>(heardAt??0)>=kept.began;
const unknown=(kept:Kept|undefined,one:WordsAsked)=>!kept||heardSince(kept,one);

/** Begins an ask when one is due. Answers whether the caller should wait a moment for the one now out: it may say what is
 * not known of a session yet. `listBegan`: when the last read of the Agent's session list began (ms), 0 before any. */
export function askWords(kept:WordsKept,asked:WordsAsked[],listBegan:number,read:Read|null,now:number=Date.now()):boolean {
 const due=asked.filter(one=>{ const held=kept.sessions.get(one.session); return unknown(held,one)||held!.moved!==one.moved||held!.early&&listBegan>(one.heardAt??0); });
 if(read&&due.length&&!kept.reading&&now-kept.failed>=retryEvery) {
  const ask=async()=>{
   for(let from=0;from<due.length;from+=mostAsked) {
    const part=due.slice(from,from+mostAsked);
    const answer=await read(part.map(one=>one.session));
    if(answer.state!=='found'||!('sessions' in answer)) { kept.failed=now; return; }
    // A session the store does not hold is kept as asked of, so it is not asked for again until it moves.
    for(const {session,moved,heardAt} of part) kept.sessions.set(session,{began:now,moved,early:heardAt!==null&&heardAt>=listBegan,words:answer.sessions.get(session)??null});
   }
   kept.failed=0;
  };
  kept.reading=ask().catch(()=>{ kept.failed=now; }).finally(()=>{ kept.reading=null; });
 }
 return !!kept.reading&&asked.some(one=>unknown(kept.sessions.get(one.session),one));
}

/** What a session ended with, as last answered; nothing asked, and nothing left unanswered, once a Turn was heard since. */
export function wordsHeld(kept:WordsKept|undefined,one:WordsAsked):SessionWords|null {
 const held=kept?.sessions.get(one.session);
 return held?.words?{asks:held.words.asks&&!heardSince(held,one),words:held.words.words,...(held.words.unanswered&&!heardSince(held,one)?{unanswered:true}:{})}:null;
}
