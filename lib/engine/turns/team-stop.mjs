import { nextWrite } from './chats.mjs';
import { askedRow, followedTurn } from './asked-row.mjs';
import { markStopped } from './events.mjs';
import { heldAtStop } from './team-shelf.mjs';
import { attachedNow, callRoute, isStale, placed, teamChatUnsettled, unhold } from './watch.mjs';

// A Team chat's Stop (#2082, ADR 0041 item 5), asked through the chat's watch (watch.mjs), and what becomes of one whose
// connection dropped as it was sent (#5807). Where each concern of the Conversation lives: docs/conversation-code.md.

/** A Stop (#2082, ADR 0041 item 5): the Turn this process follows on the Agent's Team chat, stopped with the Engine's own
 * `session.interrupt` through the watch, naming the Turn's execution generation. Answers `stopped` with that generation,
 * `none` for a chat the attached watch knows has no Turn open, `over` when the Engine says the Turn it named is not the one
 * running (it ended on its way), `unreachable` when no attached watch can ask and `failed` for any other refusal. A stop names
 * the Bot Chat session the Engine answered from (#3122), null when the route did not name it.
 * `later`, beside an `unreachable`: the connection dropped as the Stop went out, so the Engine may have taken it. It tells, once
 * the watch is attached again, the stop as `stopped` names it, or null when nobody is to be named for it (#5807).
 * `declined` when the given place was read while the watch's own latest read was, and is another: which chat is the Agent's
 * is not settled, so nothing is sent to a chat the Agent may have left (#3156).
 * `connection`: where the Agent is now; a watch held elsewhere is opened again there first (#2844), so the Stop asks the
 * Agent's chat, never the old one.
 * @param {string} agent @param {{address:string,key:string,managementAddress?:string,profile:string}} [connection]
 * @returns {Promise<{state:'stopped',generation:number,session:string|null}|{state:'unreachable',later:Promise<LateStop|null>}|{state:'none'|'over'|'unreachable'|'failed'|'declined'}>} */
export async function stopTeamChatTurn(agent,connection) {
 if(teamChatUnsettled(agent,connection)) return {state:'declined'};
 const watch=placed(agent,connection);
 // Only a watch attached to the Engine knows the chat is idle: with none held, or one that could not attach, a Turn may be
 // running that this process has not been told of (#2745). One attaching now is waited for (#2838). The watch is held while
 // it is, though the last reader leaves meanwhile.
 if(!watch) return {state:'unreachable'};
 watch.holds++;
 let attached;
 try { attached=await attachedNow(watch); }
 finally { unhold(watch); }
 // The Agent moved while the Stop waited for the attach: it asks the chat the Agent has now (#2957).
 if(!attached&&watch.moved) return stopTeamChatTurn(agent);
 if(!attached) return {state:'unreachable'};
 // A lost Stop being asked again is settled first: two at once would each take the other's place as the Turn's stop (#5807).
 if(watch.lostStop?.asking) { await watch.lostStop.asking; return stopTeamChatTurn(agent); }
 const generation=await followedTurn(watch);
 // A goal's Turn may just have ended, its next one not begun: what stands is held all the same (#5069).
 if(!watch.chat.turn||!Number.isSafeInteger(generation)) return {state:await heldAtStop(watch)?'none':'unreachable'};
 // The watch is held until the Engine answers or the wait ends, though the last reader leaves meanwhile (#2725).
 watch.holds++;
 // The Turn's end may arrive before the Engine's answer: the stop is this process's from the moment it is sent, so the
 // boundary the Engine closes the Turn with is marked as a Member's stop once it ends (#3194, events.mjs).
 const chat=watch.chat;
 const turn=chat.turn;
 const session=watch.session;
 /** @type {any} */ let stopping=null;
 let stopped=false; let pending=false;
 try {
  // The mark is bound to the stopped Turn's own message (#3225): the Engine's row of it, read before the Stop is sent, while
  // that Turn still runs. A row that could not be read binds nothing, and nothing is marked. A Turn that ended while its row
  // was read is over: nothing is sent, and the Stop record of a Turn that began meanwhile is left as it is.
  // An Engine slow to read it does not hold the Stop: the mark then waits for the row (`late`, #4595, events.mjs).
  const bound=session?await askedRow(watch,session):{};
  if(chat.turn!==turn||watch.running!==generation) return {state:await heldAtStop(watch)?'over':'unreachable'};
  stopping={turn,at:nextWrite(),...(session?{mark:{connection:watch.connection,profile:watch.connection.profile,session,...bound}}:{})};
  chat.stopping=stopping;
  const at=performance.now();
  const answer=await callRoute(watch,'interrupt',{execution_generation:generation});
  // A Turn heard stopped before its Stop's answer was lost is stopped: the end says so (#5807).
  if(answer.lost&&stopping.heard!=='stopped') {
   // A watch let go, moved or given up on attaches to that Turn no more, so nothing is left to tell what became of it.
   if(!answer.dropped||watch.gone||chat.turn!==turn||chat.stopping!==stopping) return {state:'unreachable'};
   pending=true;
   return {state:'unreachable',later:lostStop(watch,{stopping,generation,session,at,epoch:watch.epoch})};
  }
  if(answer.error) return {state:isStale(answer.error)?'over':'failed'};
  // The Engine answers a Turn that ended on its way, its generation still the last one, with the session idle and stops
  // nothing: nobody stopped it.
  if(answer.result?.execution_state==='idle') return {state:'over'};
  stopped=true;
  // The watch is held for a late row too, though the last reader leaves: it alone tells whether a later Turn began meanwhile.
  if(bound.late) { watch.holds++; void bound.late.then(()=>unhold(watch)); }
  return {state:'stopped',generation,session:watch.session};
 } finally {
  if(!stopped&&!pending&&stopping&&chat.stopping===stopping) chat.stopping=null;
  unhold(watch);
 }
}

// A Stop whose connection dropped as it was sent (#5807): the Engine may have taken it, its answer lost. The stop stays the chat's
// own (`chat.stopping`) and the watch is held, past its last reader too, until it attaches again and the Engine says what became of
// the Turn; or until the watch is let go, or has asked for about a minute (`lostStopMost`; watch.mjs `triesMost` when it cannot attach), when nobody is named for it. Only the
// Engine's same stream answers for the Turn: one that restarted numbers its Turns afresh, and cut the Turn itself, which must
// stay unmarked (gtmworks-plugin/stops.py).
/** How long after a Stop was lost its Turn, still running, is asked to stop once more (ms): a test shortens it. */
export const lostStopMost={ms:60000};
/** `at`: a moment just before the Turn was stopped (`performance.now()`, which no change of the clock moves), since its name is kept only later and is joined to the Engine's line by the moment (#5828).
 * @typedef {{generation:number,session:string|null,at:number}} LateStop */
/** @param {any} watch @param {{stopping:any,generation:number,session:string|null,at:number,epoch:string|null}} stop @returns {Promise<LateStop|null>} */
function lostStop(watch,stop) {
 lostStopSettled(watch,false);
 watch.holds++;
 return new Promise(settle=>{ watch.lostStop={...stop,settle,since:Date.now()}; });
}

/** The lost Stop is settled: the Turn was stopped by it, or not as far as anyone can tell. @param {any} watch @param {boolean} stopped */
export function lostStopSettled(watch,stopped) {
 const lost=watch.lostStop; if(!lost) return;
 watch.lostStop=null;
 if(!stopped&&watch.chat.stopping===lost.stopping) watch.chat.stopping=null;
 lost.settle(stopped?{generation:lost.generation,session:lost.session,at:lost.at}:null);
 unhold(watch);
}

/** The lost Stop, as the watch attaches again: its Turn, still running, is asked to stop once more; one that is over is marked
 * as its person's stop before it is told ended. @param {any} watch @param {any} payload the state the watch attached with */
export function lostStopOnAttach(watch,payload) {
 const lost=watch.lostStop; if(!lost) return;
 const same=!!lost.epoch&&payload.replay_epoch===lost.epoch&&payload.session===lost.session;
 const latest=same&&payload.execution_generation===lost.generation;
 if(latest&&payload.running===true&&Date.now()-lost.since>lostStopMost.ms) { lostStopSettled(watch,false); return; }
 if(latest) rowReadAgain(watch,lost);
 if(latest&&payload.running===true) { lost.asking=askedAgain(watch,lost).finally(()=>{ lost.asking=null; }); return; }
 if(same&&watch.chat.stopping===lost.stopping) markStopped(watch.chat);
 lostStopSettled(watch,same);
}

/** The row a lost Stop's mark names, read again when it had not landed before the connection dropped: no Turn began after the
 * stopped one, so the newest person's message is still its own, for as long as none begins on this connection (asked-row.mjs), which is held until it is read.
 * @param {any} watch @param {any} lost */
function rowReadAgain(watch,lost) {
 const mark=lost.stopping.mark; if(!mark||mark.after!==undefined) return;
 const {chat,socket}=watch; const begun=chat.turnsBegun;
 mark.still=()=>!watch.gone&&watch.socket===socket&&chat.turnsBegun===begun;
 watch.holds++;
 mark.late=askedRow(watch,lost.session).then(async read=>{ const row=read.after??await read.late??null; return mark.still()?row:null; }).finally(()=>unhold(watch));
}

/** The lost Stop asked once more of its Turn, which still runs. A Turn that ended on its way ended with the first ask on the
 * Engine: it counts as stopped, as one that ended before the watch attached does. @param {any} watch @param {any} lost */
async function askedAgain(watch,lost) {
 // Its Turn still ran when this connection was opened, past the ask before it. The Turn may end before this ask arrives, and a
 // moment after its end may be nearer to a later Turn's line: the connection's opening never is.
 lost.at=watch.openedAt;
 const answer=await callRoute(watch,'interrupt',{execution_generation:lost.generation});
 if(watch.lostStop!==lost) return;
 // Its end, once heard, says whether it was stopped or finished by itself.
 if(lost.stopping.heard) { lostStopSettled(watch,lost.stopping.heard==='stopped'); return; }
 // Dropped once more: the next attach settles it.
 if(answer.dropped&&!watch.gone) return;
 lostStopSettled(watch,!answer.lost&&(!answer.error||isStale(answer.error)));
}
