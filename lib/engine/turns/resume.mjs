import { sessionIdLike } from '../sessions.mjs';
import { reachable } from '../wire.mjs';
import { held } from '../../open-turns.mjs';
import { chatOf, textOf } from './chats.mjs';
import { begin, ended, heard } from './events.mjs';
import { openTurns } from './open.mjs';
import { openTurn } from './read.mjs';
import { answeredMethods, asked } from './requests.mjs';
import { letGo } from './send.mjs';
import { servedBy } from './served.mjs';
import { goalChecked, shelfResumed } from './shelf.mjs';
import { call, decline, following, linkOf, ready, Refused } from './socket.mjs';
import { backgroundDone, backgroundsLost } from './side.mjs';
import { subagentsLost, subagentWorking } from './subagents.mjs';
import { runsAgain } from './told.mjs';

// Restart and resume (#1486, #1753): a session attached again after the socket's drop or the Engine's restart, and
// played back from the events it missed; a Turn this process did not see begin, found and followed.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// A Turn lives on the Engine, not in this process (#1486). When this process starts again (an update, a crash), the
// Engine's sessions with a Turn running are found by asking it (`runningSessions`, session.active_list) and each is
// resumed and played back from its first event, so its reader sees the Turn whole, from its start
// (lib/conversation-turns-resume.mjs). When the Engine restarts, the socket comes back to a new replay epoch: the live
// session is gone and its Turn with it, so the Turn open is ended as failed, `restarted`. The messages that waited in the
// Engine's queue went with its process, and it retires their rows as it resumes the session: they end `lost`, as a send
// the Engine may never have had, so the page that sent one keeps its words and offers to send them again. The session is
// resumed all the same: the Engine runs a cut
// turn again on its own when it finds it fresh (session_auto_continue.py, read in code), and that is followed as a Turn
// it began.
// A Turn the Engine runs whose start it no longer keeps (its replay ring holds a session's last 512 events) is begun
// here as its events are played back, from the first the Engine keeps: it can be stopped and its requests answered, its
// reader reads the rest of its reply, and the session holds the whole of it.

// The live session this process followed is gone from the Engine: the messages waiting in its queue went with it, and
// the Turn open did not finish. `restarted` when the Engine's process restarted (a new replay epoch).
const cut=(chat,cause)=>{
 // With no Turn open, the first message waiting was taken to run at once and had not begun: it ends as a Turn cut.
 const taken=chat.turn?undefined:chat.waiting[0];
 letGo(chat,'failed',Infinity,turn=>turn===taken?cause:'lost');
 if(chat.turn) ended(chat,'failed',cause?{cause}:undefined);
 // Its sub-agents went with it (#1488): the session's record says how each ended.
 subagentsLost(chat);
 // A /bg task runs in the Engine's process: one cut with it has no end this process can hear (#1757).
 backgroundsLost(chat);
};
// A session resumed as `live`: another live session than the one followed, or the same Engine numbering its events anew
// (a new replay epoch: its process restarted), ends what this process followed of it, before any event of the new one is
// taken (a cut turn the Engine runs again is a Turn of its own), and its events are counted from the first.
// `again`: the Engine runs the cut turn again on its own.
export function rebound(link,chat,live,again=false) {
 const restarted=!!chat.epoch&&!!link.epoch&&chat.epoch!==link.epoch;
 if(chat.live&&(live!==chat.live||restarted)) { if(again) runsAgain(chat); cut(chat,restarted?'restarted':undefined); }
 if(live!==chat.live||restarted) chat.seq=0;
}
// Whether a resume's answer says the Engine runs a Turn on the session now. A cut turn it runs again on its own
// (`auto_continue`) begins after the answer, with a start of its own, so is not one.
export const lostStart=answer=>(answer?.info?.running===true||answer?.running===true)&&!answer?.auto_continue;
// After the socket opened again: each Conversation of this Engine with a Turn open is resumed on it (the same live
// session, section 8 of the probe) and given the events it missed, by sequence number.
// A session the Engine refuses to resume (it no longer holds it: deleted, or its profile removed) ends its Turns as
// failed, that Conversation alone: the socket stays open for the others, whose sends would fail while it was tried again.
export async function attachAgain(link) {
 for(const chat of [...link.byLive.values()]) {
  const idle=()=>!following(chat)&&!subagentWorking(chat);
  if(chat.attached||idle()) continue;
  if(chat.attaching) { await chat.attaching.catch(()=>{}); if(chat.attached||idle()) continue; }
  // A session attached again only to learn which model served its ended Turn holds up no other: one whose playback
  // fails goes without that model (its Turn names none), and the others are attached all the same.
  const settlingOnly=!chat.turn&&!chat.waiting.length&&!chat.recovering&&!subagentWorking(chat);
  // A session followed only for a /bg task: a failed attach ends that task not known rather than closing the socket the
  // other Conversations on this link share (#1757).
  const backgroundOnly=!!chat.backgrounds?.size&&!chat.turn&&!chat.waiting.length&&!chat.recovering&&!subagentWorking(chat);
  const back=await attaching(chat,attach(link,chat)).then(()=>true,error=>error instanceof Refused?'refused':false);
  if(!back&&backgroundOnly) { chat.attached=false; chat.recovering=false; backgroundsLost(chat); continue; }
  if(!back&&settlingOnly&&!chat.turn&&!chat.waiting.length) { chat.attached=false; chat.settling=null; continue; }
  if(back==='refused') {
   chat.attached=false; chat.recovering=false;
   if(link.byLive.get(chat.live)===chat) link.byLive.delete(chat.live);
   letGo(chat,'failed');
   if(chat.turn) ended(chat,'failed');
   subagentsLost(chat);
   backgroundsLost(chat);
   continue;
  }
  if(!back) { chat.attached=false; return false; }
 }
 return true;
}
// The attach a session has in flight, kept on it until it settles.
export function attaching(chat,work) {
 chat.attaching=work;
 const done=()=>{ if(chat.attaching===work) chat.attaching=null; };
 work.then(done,done);
 return work;
}
// A stored session resumed on the socket. Its transcript is left out of the answer (`omit_messages`): the page reads it in
// pages of its own, and the whole of a long Conversation is longer than one frame the socket takes (#5442).
export const resumeSession=(link,session,profile)=>call(link,'session.resume',{session_id:session,profile,omit_messages:true});
export async function attach(link,chat) {
 const resumed=await resumeSession(link,chat.stored,chat.profile);
 const live=String(resumed?.session_id??'');
 // Followed until its playback is taken, though the Engine's restart ends what it held: a playback that fails is asked
 // again on the next try, and the Turn the Engine runs again is followed then.
 chat.recovering=true;
 rebound(link,chat,live,!!resumed?.auto_continue);
 // The to-do list the session holds now, which the playback's older lists (by their revision) do not undo (#1508).
 shelfResumed(chat,resumed,chat.stored);
 chat.buffer=[];
 bind(link,chat,live);
 const open=chat.turn; const settled=chat.settling;
 await catchUp(link,chat,lostStart(resumed));
 chat.recovering=false;
 goalChecked(chat);
 // A Turn whose end the Engine no longer plays back (its ring moved past it) has ended all the same: the session holds
 // its record, which the page reads at the end. Only the Turn open before the playback: one the playback began started
 // after the session was resumed not running, and runs on.
 // The resumed info is that settled session's, so it names the model that served the Turn, as its settled
 // session.info would have (a Fallback move is logged from it).
 if(resumed?.info?.running===false&&open&&chat.turn===open) { letGo(chat,'done'); ended(chat,'done'); servedBy(chat,open,resumed.info); }
 // A Turn that ended before the socket dropped, whose settled session.info never came: the resumed info names its model.
 // Only while no later Turn ended in the playback: the resumed info, read before it, may then be either Turn's.
 else if(resumed?.info?.running===false&&settled&&chat.settling===settled) { chat.settling=null; servedBy(chat,settled,resumed.info); }
}
// The events a session's live socket sent while its missed ones were asked for are held (`buffer`) and taken with them,
// in the Engine's order: one taken first would make the missed ones before it look already seen.
// An ask that fails takes none of them, for they would move the count past the missed ones: the session is let go from
// the socket, and the next attach asks again from the same number.
// The requests the Engine still waits on are played back with them (`open_requests`): open from here on, and answered
// on this socket.
// `runs`: the Engine runs a Turn on the session now. One whose start the playback no longer holds is begun before it.
export async function catchUp(link,chat,runs=false) {
 let missed;
 try { missed=await call(link,'session.events.since',{session_id:chat.live,last_seen:chat.seq}); }
 catch(error) { chat.buffer=null; chat.attached=false; throw new Error('catch-up failed',{cause:error}); }
 const buffered=chat.buffer??[];
 const all=[...(Array.isArray(missed?.events)?missed.events:[]),...buffered.filter(event=>!event?.request)].sort((a,b)=>(Number(a?.seq)||0)-(Number(b?.seq)||0));
 chat.buffer=null;
 // A Turn begun before this process saw its start ran and thought for a time it cannot know (#1487, #1549).
 if(runs&&!chat.turn&&!all.some(event=>event?.type==='message.start')) begin(chat,true);
 // An event the live socket sent meanwhile was heard at a known time (#1549), whichever copy of it comes first: a Turn or
 // a Step it starts keeps that time. One known only from the playback keeps none.
 const heardAt=new Map(buffered.filter(event=>!event?.request&&Number.isSafeInteger(Number(event?.seq))).map(event=>[Number(event.seq),event.heardAt]));
 chat.replaying=true;
 try {
  for(const event of all) {
   chat.heardAt=heardAt.get(Number(event?.seq));
   // A /bg's end came on this session while the socket was away: the replay holds it, and its Conversation's Turn ends
   // with it (#1757, probe 17.38).
   if(event?.type==='background.complete') {
    const seq=Number(event.seq);
    if(Number.isSafeInteger(seq)) { if(seq<=chat.seq) continue; chat.seq=seq; }
    backgroundDone(link,textOf(event.payload?.task_id));
   } else heard(chat,event);
  }
 } finally { chat.replaying=false; chat.heardAt=undefined; }
 // A replay the Engine cut short no longer holds every event: a task whose end it dropped has no end this process can
 // hear, so its Turn ends not known, and its reply is read from its stored session (#1757).
 if(missed?.truncated) backgroundsLost(chat);
 // The requests still waiting, the ones written while this socket was away among them (`open_requests`), and those
 // that came while the missed events were asked for.
 const waiting=[...(Array.isArray(missed?.open_requests)?missed.open_requests:[]).map(request=>({request,recovered:true})),...buffered.flatMap(event=>event?.request?[{request:event.request,recovered:false}]:[])];
 // One gtmworks does not answer that came while no socket of gtmworks's answered is declined now (#4494), as it is live.
 for(const {request,recovered} of waiting) {
  if(answeredMethods.includes(request?.method)) asked(chat,request,recovered);
  else if(typeof request?.id==='string') decline(link,request);
 }
}
export function bind(link,chat,live) {
 if(chat.live&&link.byLive.get(chat.live)===chat) link.byLive.delete(chat.live);
 chat.live=live; chat.attached=true; chat.epoch=link.epoch;
 link.byLive.set(live,chat);
}

/**
 * The stored sessions the Engine has a Turn running on now, or waiting on its person's answer (session.active_list: its
 * live sessions, whatever socket made them), by their stored ids; null when the Engine cannot be asked. Asked at most
 * once a second for an Engine: every reader that opens a page at once is answered by the same ask.
 * @param {{address:string,key:string,managementAddress?:string}} connection @returns {Promise<Set<string>|null>}
 */
export async function runningSessions(connection) {
 if(!reachable(connection)) return null;
 const link=linkOf(connection);
 if(link.active&&Date.now()-link.active.at<1000) return link.active.answer;
 const answer=(async()=>{
  if(!await ready(link)) return null;
  try {
   const listed=await call(link,'session.active_list',{});
   const sessions=Array.isArray(listed?.sessions)?listed.sessions:[];
   return new Set(sessions.flatMap(session=>session?.status!=='idle'&&typeof session?.session_key==='string'&&sessionIdLike.test(session.session_key)?[session.session_key]:[]));
  } catch { return null; }
 })();
 link.active={at:Date.now(),answer};
 return answer;
}

/**
 * A Conversation this process holds nothing of, whose session the Engine runs a Turn on now (this process started after
 * it began, or its socket was let go since): its session resumed and its Turn followed from its start, as `openTurns` does. Answers whether it is
 * followed now. One this process holds already is left as it is; one it is opening now (another reader's recovery, a
 * send) is answered once that open settles, so no reader is told no Turn runs while it is being resumed. Only the stored
 * session is resumed: one the Engine refuses is not recovered, and no session is made in its place.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * `of` names its Company and Agent, as `openTurns` takes them, so its Agent's face shows the Turn recovered.
 * @param {{conversation:string,session:string,of?:{company:string,agent:string}}} held @returns {Promise<boolean>}
 */
export async function recoverTurns(connection,{conversation,session,of}) {
 for(let opening=held.opening.get(conversation);opening;opening=held.opening.get(conversation)) await opening;
 if(chatOf(conversation)?.attached) return openTurn(conversation)!==null;
 const running=await runningSessions(connection);
 if(!running?.has(session)) return false;
 const opened=await openTurns(connection,{conversation,session,resumeOnly:true,of});
 return opened.state==='open'&&openTurn(conversation)!==null;
}
