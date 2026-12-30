import { chatOf, held } from '../../open-turns.mjs';
import { sameMessage } from '../../conversation-same-message.mjs';
/** @typedef {import('./events.mjs').TurnEvent} TurnEvent */

// Reading a Conversation's Turns (#1753): the one open, the session held, and the events as they come, with no Engine call.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/** The Turn the Conversation has open now, as this process follows it, or the one a send just started, which the Engine
 * has not begun yet; null when it has none. @param {string} conversation */
export const openTurn=conversation=>{ const chat=chatOf(conversation); return chat?.turn??chat?.waiting[0]??chat?.retry?.turn??chat?.background??null; };

/** When this process last heard the Conversation act, in ms, or null when it holds none (#2050): a Turn's start, a Step,
 * a word or its end, heard with no page open, which the lists date the row by before the session list is read again.
 * @param {string} conversation */
export const turnActivity=conversation=>{ const at=chatOf(conversation)?.lastAt; return typeof at==='number'&&at>0?at:null; };

/** A send waiting in the gateway's queue behind a Turn of the gateway's own this socket is not told of (#2882): open, but
 * not running until its own Turn begins. @param {string} conversation @param {string} turn */
export const forwardedTurn=(conversation,turn)=>!!chatOf(conversation)?.forwarded?.has(turn);
/** A send the Engine has not answered yet and whose Turn has not begun (#5557): whether it runs the message or forwards it
 * is not known. @param {string} conversation @param {string} turn */
export const unansweredTurn=(conversation,turn)=>{ const chat=chatOf(conversation); return chat?.unanswered===turn&&chat.waiting.includes(turn); };
/** The open Turn a stop reaches: the Conversation's own, a retry waiting for its rate limit's reset too, not a `/bg` task
 * it follows, which the Engine has no stop for on its socket (#1502). Archiving asks about and stops this one only.
 * @param {string} conversation */
export const stoppableTurn=conversation=>{ const chat=chatOf(conversation); return chat?.turn??chat?.waiting[0]??chat?.retry?.turn??null; };

/** The Conversation's session as this process holds it on the Engine's socket: `session`, the Engine's own stored id,
 * once open, which a first send's row takes only after, `made` while it is one this process made and a send (sendOpening)
 * or a Turn of it is under way, or it holds a loop, a heartbeat or a goal and no Turn yet (standingWork, #4828), which the
 * Engine may not read yet (#1921); a send refused, or a Turn ended, leaves it the
 * Engine's to answer; `opening` from a send's start (sendOpening) and while the Engine
 * makes or resumes it, when the row may still name the id gtmworks chose, which the Engine does not hold; null when this
 * process holds none.
 * @param {string} conversation @returns {{session:string,made?:true}|{opening:true}|null} */
export const heldSession=conversation=>{
 const chat=chatOf(conversation); const stored=chat?.stored;
 if(stored) return chat.made===stored&&(!!chat.turn||chat.waiting.length>0||held.sending.has(conversation)||chat.standing===stored&&!chat.turnsBegun)?{session:stored,made:true}:{session:stored};
 return held.opening.has(conversation)||held.sending.has(conversation)?{opening:true}:null;
};

/** The stop's mark this process is writing for the Conversation's Turn it stopped (#3194, events.mjs), which a read of its
 * session waits for, at most `waitMs`, so the Turn reads stopped, not cut, the moment its end is told. Never rejects.
 * @param {string} conversation @param {number} [waitMs] @returns {Promise<void>} */
export const stopMarked=(conversation,waitMs=3000)=>{
 const marking=chatOf(conversation)?.marking;
 if(!marking) return Promise.resolve();
 return Promise.race([marking.then(()=>{},()=>{}),new Promise(resolve=>setTimeout(resolve,waitMs).unref?.())]);
};

/** The stop's mark settled (#3233): with no Turn open, a live read waits for the mark this process is writing, so the page
 * reads the session again once it lands, though its first read after the Turn's end drew the Turn as one that did not finish,
 * the mark having taken longer than `stopMarked` waits. Ends at once with no mark on its way, when a Turn opens, when `signal`
 * ends the read, or after `waitMs`. @param {string} conversation @param {AbortSignal} signal @param {number} [waitMs]
 * @returns {Promise<void>} */
export const markSettled=(conversation,signal,waitMs=30000)=>new Promise(resolve=>{
 const chat=chatOf(conversation);
 const settled=()=>!chat?.marking||!!openTurn(conversation)||signal.aborted;
 if(!chat||settled()) { resolve(); return; }
 const done=()=>{ chat.listeners.delete(woken); signal.removeEventListener('abort',done); clearTimeout(timer); resolve(); };
 const woken=()=>{ if(settled()) done(); };
 const timer=setTimeout(done,waitMs); timer.unref?.();
 chat.listeners.add(woken); signal.addEventListener('abort',done,{once:true});
});

/** Whether a Turn of the Conversation ended in this process, among the events it keeps. @param {string} conversation */
export const turnEnded=conversation=>(chatOf(conversation)?.events??[]).some(event=>event.kind==='end');

/** The messages of the Conversation's Turns this process knows, in the order they began, each by the Engine's row its send was
 * told and its own uid once known (#4477): those that ended among the events it keeps, then the one open now, once its row is
 * known. What each Turn did is read from the
 * answers after its own message (app/api/conversation-live/route.ts sessionHooks), so a Turn that began after another hides none of
 * its answers. @param {string} conversation @returns {{row:number,uid?:string}[]} */
export const turnMessages=conversation=>{
 const chat=chatOf(conversation); if(!chat) return [];
 const named=(/** @type {number} */ row,/** @type {string|undefined} */ uid)=>({row,...(uid?{uid}:{})});
 const told=chat.events.flatMap((/** @type {any} */ event)=>event.kind==='end'&&event.row!==undefined?[named(event.row,event.uid)]:[]);
 const open=chat.turn?chat.rows.get(chat.turn):undefined;
 if(open!==undefined) told.push(named(open,chat.uids.get(chat.turn)));
 return [...new Map(told.map((/** @type {{row:number,uid?:string}} */ one)=>[one.row,one])).values()];
};
/** The rows of those messages, as their sends were told them. @param {string} conversation @returns {number[]} */
export const turnRows=conversation=>turnMessages(conversation).map(message=>message.row);

/** The Engine's row of the message a Turn answers (#1589): the one this process keeps while the Turn is open, or the one
 * its end named. Null when the Engine wrote none, or the Turn is not known. @param {string} conversation @param {string} turn
 * @returns {number|null} */
export const turnRow=(conversation,turn)=>{
 const chat=chatOf(conversation);
 const row=chat?.rows.get(turn)??chat?.events.findLast(event=>event.kind==='end'&&event.turn===turn)?.row;
 return typeof row==='number'?row:null;
};

/** The uid of the message a Turn answers (#4477), which stays its own when the Engine writes it on another row; null while it
 * is not known. @param {string} conversation @param {string} turn @returns {string|null} */
export const turnUid=(conversation,turn)=>{
 const chat=chatOf(conversation);
 return chat?.uids.get(turn)??chat?.events.findLast((/** @type {any} */ event)=>event.kind==='end'&&event.turn===turn)?.uid??null;
};

/** The key of the send that started a Turn (#2755), as its events carry it: known while the Turn's events are kept, so a line
 * of the live read that names the Turn tells it. Null for a Turn no send of this process named. @param {string} conversation
 * @param {string} turn @returns {string|null} */
export const turnKey=(conversation,turn)=>{
 const chat=chatOf(conversation);
 return chat?.keys?.get(turn)??chat?.events.findLast(event=>event.turn===turn&&event.key)?.key??null;
};

/** How long each piece of the thinking (#5523) took in the Turn that answered a person's message, known by its row and uids (lib/conversation-same-message.mjs), in milliseconds (#1487), while
 * this process keeps that Turn's end; null when it did not think, or is not kept. The time is measured as the Turn ran
 * and kept nowhere else: a read of the session after it is let go shows the thinking without its time.
 * @param {string} conversation @param {import('../../conversation-same-message.mjs').NamedMessage} message @returns {number[]|null} */
export const thoughtTimes=(conversation,message)=>{
 const end=chatOf(conversation)?.events.findLast(event=>event.kind==='end'&&sameMessage(event,message));
 return end?.kind==='end'?end.thoughts??null:null;
};

/** The Conversation's events after the `since`-th, as this process kept them. @param {string} conversation @param {number} since @returns {TurnEvent[]} */
export const turnEvents=(conversation,since)=>(chatOf(conversation)?.events??[]).filter(event=>event.n>since);

/**
 * The Conversation's events after the `since`-th as they come, until `signal` ends the read. With `placed`, those already kept
 * come first, together as one list (#5220), an empty one when there are none, once this reader's place is held: what a caller
 * tells before the first event is told then. Told before the read began, a page slow to take it while two Turns began lost the
 * end of the one it drew, and waited for it for ever.
 * @overload @param {string} conversation @param {number} since @param {AbortSignal} signal @returns {AsyncGenerator<TurnEvent>}
 */
/** @overload @param {string} conversation @param {number} since @param {AbortSignal} signal @param {true} placed @returns {AsyncGenerator<TurnEvent|TurnEvent[]>} */
/** @param {string} conversation @param {number} since @param {AbortSignal} signal @param {boolean} [placed] @returns {AsyncGenerator<TurnEvent|TurnEvent[]>} */
export async function* followTurns(conversation,since,signal,placed=false) {
 let seen=since;
 // Where this reader has read to, which the events kept never join across (compact).
 const reader={seen}; let reading=null;
 try {
  for(;;) {
   const chat=chatOf(conversation);
   if(chat&&reading!==chat) { reading?.readers.delete(reader); chat.readers.add(reader); reading=chat; }
   // The events read now are told from this copy, whatever the events kept become meanwhile: this reader's place is the
   // last of them from here on.
   const fresh=turnEvents(conversation,seen);
   reader.seen=fresh.at(-1)?.n??seen;
   if(placed) { placed=false; seen=reader.seen; yield fresh; }
   else for(const event of fresh) { seen=event.n; yield event; }
   if(signal.aborted) return;
   await new Promise(resolve=>{
    const listeners=chat?.listeners??null;
    const done=()=>{ listeners?.delete(done); signal.removeEventListener('abort',done); clearTimeout(timer); resolve(undefined); };
    // A Conversation this process holds nothing of yet is looked at again in a moment.
    const timer=setTimeout(done,listeners?60000:1000);
    listeners?.add(done); signal.addEventListener('abort',done,{once:true});
    // An event added while the reader was away (between its last yield and now) told no listener: it is read at once.
    if(turnEvents(conversation,seen).length) done();
   });
   if(signal.aborted) return;
  }
 } finally { reading?.readers.delete(reader); }
}
