import { readSessionTip, restoreSessionMarks, sessionIdLike, strayedTo } from '../sessions.mjs';
import { reachable } from '../wire.mjs';
import { held } from '../../open-turns.mjs';
import { chatOf, keep, newChat } from './chats.mjs';
import { ownFolder } from './projects.mjs';
import { attaching, bind, catchUp, lostStart, rebound, resumeSession } from './resume.mjs';
import { call, linkOf, ready, Refused } from './socket.mjs';
import { goalChecked, shelfResumed } from './shelf.mjs';
import { subagentsLost } from './subagents.mjs';

// Opening a Conversation's session for a Turn (#1753): resumed, or made where the Engine holds none.
// Where each concern of the Conversation lives: docs/conversation-code.md.

/**
 * A send's work on its Conversation (`act`), from before its row names a session until its open settled (#1921): the
 * send writes the row on the session id gtmworks chose and reads its Agent's Engine before it asks the Engine to open
 * the session, and a read of the Conversation meanwhile finds a session the Engine does not hold. Held as opening all
 * that time (heldSession), so the read answers that it holds no message yet. Two sends at once are each counted.
 * @template T @param {string} conversation @param {()=>Promise<T>} act @returns {Promise<T>}
 */
export async function sendOpening(conversation,act) {
 held.sending.set(conversation,(held.sending.get(conversation)??0)+1);
 try { return await act(); }
 finally {
  const left=(held.sending.get(conversation)??1)-1;
  if(left>0) held.sending.set(conversation,left); else held.sending.delete(conversation);
 }
}

/**
 * A Conversation's session on its Engine, made ready for a Turn: the stored session `session` resumed on the socket, a
 * session a Run made included, or, where the Engine holds no such session (a Conversation whose first Turn this is), a
 * new session made for it, whose stored id is answered (`made`). Kept open on the socket from here on. With `resumeOnly`
 * (a Turn the Engine runs, recovered; an act on one of its messages, a reaction, #1492), a session the Engine refuses is
 * `missing`, and none is made in its place.
 * @param {{address:string,key:string,managementAddress?:string,profile:string}} connection
 * A Conversation started in a project (`project`, the Engine's own id of one of this profile's projects, #1497) has its
 * session made in the project's folder, where the Agent then works; one whose project the Engine no longer holds, or
 * holds outside the Agent's own work folder, is not opened (`noProject`). A session already made keeps its folder.
 * `held`: the session was open on the socket already, so the Engine was asked nothing.
 * `of` names the Company and the Agent the Conversation is with, so an Agent's face reads its Turns (`openTurnsOf`).
 * @param {{conversation:string,session:string|null,resumeOnly?:boolean,of?:{company:string,agent:string},project?:string|null}} open
 * @returns {Promise<{state:'open',session:string,made:boolean,held?:true}|{state:'missing'|'unreachable'|'noProject'}>}
 */
export async function openTurns(connection,{conversation,session,resumeOnly=false,of,project=null}) {
 if(!reachable(connection)) return {state:'unreachable'};
 if(of) held.of.set(conversation,{company:of.company,agent:of.agent});
 // One open at a time for a Conversation: two tabs sending at once share one session and one record of its events.
 const before=held.opening.get(conversation)??Promise.resolve();
 const now=before.then(()=>openOnce(connection,{conversation,session,resumeOnly,project}));
 const settled=now.catch(()=>{});
 held.opening.set(conversation,settled);
 void settled.then(()=>{ if(held.opening.get(conversation)===settled) held.opening.delete(conversation); });
 return now;
}
/** @returns {Promise<{state:'open',session:string,made:boolean,held?:true}|{state:'missing'|'unreachable'|'noProject'}>} */
async function openOnce(connection,{conversation,session,resumeOnly,project}) {
 const link=linkOf(connection);
 const known=chatOf(conversation);
 if(known&&known.link===link&&known.attached&&link.socket&&(!session||known.stored===session)) { keep(conversation,known); return {state:'open',session:known.stored,made:false,held:true}; }
 if(!await ready(link)) return {state:'unreachable'};
 const chat=known&&known.link===link?known:newChat(conversation,link,connection.profile,known);
 chat.profile=connection.profile;
 // A sub-agent's view belongs to the session and the Engine it came on: one still working on another is let go.
 if(known&&known.link!==link) { subagentsLost(chat); chat.moved=true; }
 // One attach at a time for a session: one the socket's return began (attachAgain) is waited for, and is this open when
 // it holds the session asked for; two at once would each ask what was missed, and share what the socket sent meanwhile.
 while(chat.attaching) {
  await chat.attaching.catch(()=>{});
  if(chat.attached&&link.socket&&(!session||chat.stored===session)) { keep(conversation,chat); return {state:'open',session:chat.stored,made:false,held:true}; }
 }
 return await attaching(chat,openOn(link,connection,{conversation,session,resumeOnly,project,chat}));
}
/** @returns {Promise<{state:'open',session:string,made:boolean,held?:true}|{state:'missing'|'unreachable'|'noProject'}>} */
async function openOn(link,connection,{conversation,session,resumeOnly,project,chat}) {
 try {
  let made=false; let answer=null; /** @type {{state:string,session?:string}|null} */ let ready=null;
  if(session) {
   // The Engine's resume walks as its read does (#3558): a sub-agent's row on the walk that lost its mark would take it
   // into the sub-agent's session. gtmworks's plugin gives that row its mark back first, with the Engine's own write, so
   // the resume lands where the Conversation's next Turn belongs. Should it not answer, the resume goes as the Engine
   // takes it, and the guards below still refuse a session that is not the Conversation's.
   ready=await restoreSessionMarks(connection,session);
   try { answer=await resumeSession(link,session,connection.profile); }
   catch(error) { if(!(error instanceof Refused&&error.code===4007)) throw error; }
  }
  if(!answer&&resumeOnly) return {state:'missing'};
  if(!answer) {
   // The project's folder is read from the Engine now, not taken from the page: one deleted since, or outside the Agent's
   // own work folder, opens nothing.
   let cwd=null;
   if(project) {
    const found=await call(link,'projects.get',{profile:connection.profile,id:project}).catch(error=>{ if(error instanceof Refused&&error.code===5062) return null; throw error; });
    cwd=ownFolder(connection.profile,found?.project)?.path??null;
    if(!cwd) return {state:'noProject'};
   }
   // The key names the profile too: the Engine answers one key with the session it made for it, whichever profile asks, and
   // a new chat whose first command ran on one Agent may send its first message to another (#4828).
   answer=await call(link,'session.create',{profile:connection.profile,idempotency_key:`gtmworks:${conversation}:${connection.profile}`,...(cwd?{cwd,cwd_explicit:true}:{})});
   made=true;
  }
  const live=String(answer?.session_id??''); const stored=String(answer?.stored_session_id??answer?.resumed??session??'');
  if(!sessionIdLike.test(live)||!sessionIdLike.test(stored)) return {state:'unreachable'};
  // A resume the Engine took to a sub-agent's session (#3400, sessions.mjs strayedTo) is never the Conversation's: the row
  // would take it, and the next Turn would be written there. Nothing is opened. The lookup is a wait of its own: a socket
  // that closed during it opens nothing either, and what the live session sent meanwhile is caught up below.
  const looked=!made&&!!session&&stored!==session;
  if(looked) {
   const socket=link.socket;
   if(await strayedTo(connection,session,stored)!==false||!socket||link.socket!==socket) return {state:'unreachable'};
  }
  // The page reads the Conversation where gtmworks's plugin says its next Turn belongs (#3534, sessions.mjs
  // readSessionTip). A resume the Engine took to another session of its own line (an empty sub-agent's row newer than
  // the Conversation's continuation stops its walk at the session before) would write the next Turn where the page does
  // not read, so nothing is opened. A tip that cannot be read now leaves the resume as the Engine took it. Making the
  // session ready said it already, by the same walk of the same rows (#4510); it is read by itself only when it did not.
  if(!made&&session) {
   const socket=link.socket;
   const tip=ready?.state==='found'?ready:await readSessionTip(connection,session);
   if(tip.state==='found'&&tip.session!==stored||!socket||link.socket!==socket) return {state:'unreachable'};
  }
  // A live session's events are numbered from its start: the same live session goes on from the last one taken, unless
  // the Engine restarted since, which ends what this process followed of it.
  rebound(link,chat,live,!!answer?.auto_continue);
  if(chat.stored&&chat.stored!==stored) subagentsLost(chat);
  shelfResumed(chat,answer,stored);
  // A session made here may not be read on the Engine's routes until its first Turn is stored (#1921): heldSession names it
  // made while a send or a Turn of it is under way. A session resumed is one the Engine reads already.
  if(made) chat.made=stored; else if(chat.stored!==stored) chat.made='';
  chat.stored=stored;
  // The model and provider the session runs on (#2103): kept from its resume or make, and from the Engine's settled
  // `session.info`, so a Turn moves it only when a provider stops serving it.
  if(typeof answer?.info?.model==='string') chat.model=answer.info.model;
  if(typeof answer?.info?.provider==='string') chat.provider=answer.info.provider;
  if(typeof answer?.info?.fast==='boolean') chat.fast=answer.info.fast;
  if(typeof answer?.info?.reasoning_effort==='string') chat.reasoningEffort=answer.info.reasoning_effort;
  if(typeof answer?.info?.show_reasoning==='boolean') chat.showReasoning=answer.info.show_reasoning;
  // A Turn the Engine still runs on this session (one this process did not see begin, a process of gtmworks started
  // since included) is followed from its first event the Engine keeps; one it runs again after its restart, too.
  const running=answer?.info?.running===true||answer?.running===true||!!answer?.auto_continue;
  // A session whose /bg task is still followed is caught up even with no Turn of its own: the task's end comes as an
  // event of this session, live or in the replay (#1757).
  const pending=!!chat.backgrounds?.size;
  const behind=running||pending||looked;
  if(behind) chat.buffer=[];
  bind(link,chat,live);
  if(behind) await catchUp(link,chat,running&&lostStart(answer));
  keep(conversation,chat);
  if(!made) goalChecked(chat);
  // A Conversation that moved to another Engine is read from here on: its readers are told now it is the one held.
  if(chat.moved) { chat.moved=false; for(const listener of chat.listeners) listener(); }
  return {state:'open',session:stored,made};
 } catch(error) {
  return {state:error instanceof Refused&&error.code===4064?'missing':'unreachable'};
 }
}
