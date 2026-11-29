import { bodyLimit, engineRequest, engineSocket, onProfile } from './transport.mjs';
import { boundedJson, reachable, refusal, requestTime } from './wire.mjs';
import { readSessionList, readSessionMessages, sessionIdLike } from './sessions.mjs';
import { startSessionRun } from './runs.mjs';

// An Agent's team chat is the Engine's Bot Chat (ADR 0037, #1027): one permanent session of the Agent's profile, whose
// title the Engine recognises and by which `message_agent` and the Engine's own deliveries find it. Nothing outside this
// file knows that title, how the profile is marked a Bot, or how a Turn's reply links back to the person who wrote. The
// whole of it goes through the Engine's own routes: marking a profile with the management listener's `profiles.configure`
// on its JSON-RPC socket (v0.23.0 tui_gateway/methods_profiles.py, the Desktop's Bots editor call), the chat made with
// `POST /api/sessions` on the Run API (the create-if-missing of `hermes peer dm`, api_server_bot_chat.py), a Turn started
// and read with the Run API's own routes, and the chat read with the session routes spec #864 reads a Conversation with.
// Measured in docs/engine-probes/bot-mode.md.
const botChatTitle='Bot Chat';
// One marking call, one chat read or one create: the Engine answers a management call within the time any other gets.
const callTime=requestTime;

// One JSON-RPC call on the management listener's socket (/api/ws, tui_gateway/ws.py), as the Screen's calls are made: the
// Engine's `gateway.ready` event first, then the call, and its one answer. A socket the Engine refuses reads unreachable.
/** @param {any} connection @param {string} method @param {Record<string,unknown>} params
 * @returns {Promise<{result:any}|{error:{code:number,message:string}}|null>} */
function engineCall(connection,method,params) {
 if(!reachable(connection)) return Promise.resolve(null);
 return new Promise(resolve=>{
  let socket; let done=false;
  const finish=answer=>{ if(done) return; done=true; clearTimeout(timer); try { socket?.close(); } catch { /* already closed */ } resolve(answer); };
  const timer=setTimeout(()=>finish(null),callTime);
  try { socket=engineSocket(connection,{path:'/api/ws',search:{token:connection.key}}); } catch { finish(null); return; }
  let ready=false;
  socket.addEventListener('error',()=>finish(null));
  socket.addEventListener('close',()=>finish(null));
  socket.addEventListener('message',event=>{
   if(typeof event.data!=='string'||event.data.length>bodyLimit) return finish(null);
   let frame; try { frame=JSON.parse(event.data); } catch { return finish(null); }
   if(!ready) {
    if(frame?.method!=='event'||frame.params?.type!=='gateway.ready') return;
    ready=true;
    socket.send(JSON.stringify({jsonrpc:'2.0',id:1,method,params}));
    return;
   }
   if(frame?.id!==1) return;
   if(frame.error&&typeof frame.error==='object') return finish({error:{code:Number(frame.error.code),message:String(frame.error.message??'')}});
   finish({result:frame.result??null});
  });
 });
}

// A profile is a Bot when the Engine's own marking says so, with the name people know it by and the speciality the
// roster shows: the Desktop's Bots editor writes `ui_meta['hermes-bots'].title` and the profile's description through
// profiles.configure, which merges one key of the profile's metadata. The description is the Agent's own About, which a
// person may have written; the speciality fills it only while it is empty, so marking never rewrites an About.
// `missing` is a profile the Engine does not have.
/** @param {any} connection @param {{name:string,speciality?:string}} bot
 * @returns {Promise<import('../engine.mjs').BotChatMark>} */
async function markBot(connection,{name,speciality}) {
 const listed=await engineCall(connection,'profiles.list',{});
 const held=listed&&'result' in listed&&Array.isArray(listed.result?.profiles)?listed.result.profiles.find((/** @type {any} */ row)=>row?.name===connection.profile):null;
 // A description the list could not read is left as it is, never overwritten with the speciality.
 const described=!held||(typeof held.description==='string'&&held.description.trim()!=='');
 const role=typeof speciality==='string'?speciality.trim().slice(0,300):'';
 const answer=await engineCall(connection,'profiles.configure',{name:connection.profile,ui_meta:{'hermes-bots':{title:name}},...(!described&&role?{description:role}:{})});
 if(!answer) return 'unreachable';
 if('error' in answer) return answer.error.code===4064?'missing':answer.error.code===401||answer.error.code===403?'refused':'unreachable';
 return answer.result?.ok===true?'marked':'failed';
}

// The chat the Engine names as the profile's canonical session, if it has one (profiles.list's own answer).
/** @param {any} connection @returns {Promise<string|null>} */
async function canonicalChat(connection) {
 const answer=await engineCall(connection,'profiles.list',{});
 if(!answer||'error' in answer||!Array.isArray(answer.result?.profiles)) return null;
 const found=answer.result.profiles.find((/** @type {any} */ row)=>row?.name===connection.profile);
 const id=found?.canonical_session?.id;
 return typeof id==='string'&&sessionIdLike.test(id)&&!id.includes('..')?id:null;
}

// The Bot Chat a profile has, made when it has none: a session titled exactly `Bot Chat`, which the Engine's own
// create-if-missing refuses a second time (`invalid_title`) and names as the profile's canonical session. The Engine's
// canonical answer is asked first, then the profile's sessions by that title, so a second open finds the same one and
// makes nothing. `created` says a create made it now, which is the moment a Company's first profile is marked.
/** @param {any} connection @returns {Promise<import('../engine.mjs').BotChatFound>} */
export async function findBotChat(connection) {
 const canonical=await canonicalChat(connection);
 if(canonical) return {state:'found',session:canonical,created:false};
 const listed=await readSessionList(connection,{limit:100});
 if(listed.state!=='found') return {state:listed.state};
 const found=listed.sessions.find(row=>row.title===botChatTitle);
 if(found) return {state:'found',session:found.id,created:false};
 try {
  const created=await engineRequest(connection,{method:'POST',path:onProfile(connection.profile,'/api/sessions'),body:{title:botChatTitle},deadline:15000});
  const result=await boundedJson(created);
  const id=/** @type {any} */(result)?.session?.id;
  if(created.ok&&typeof id==='string'&&sessionIdLike.test(id)&&!id.includes('..')) return {state:'found',session:id,created:true};
  // The Engine holds the chat under a title it refuses to make again: it was made between the list and the create.
  if(created.status===400) {
   const again=await readSessionList(connection,{limit:100});
   const row=again.state==='found'?again.sessions.find(one=>one.title===botChatTitle):null;
   return row?{state:'found',session:row.id,created:false}:{state:'refused'};
  }
  return {state:refusal(created)};
 } catch { return {state:'unreachable'}; }
}

// The Bot Chat among a profile's listed sessions, or null when the list holds none: the sidebar reads its last activity
// from the list it already reads (#1028), and only this file knows the title that names it.
/** @param {import('../engine.mjs').SessionListed[]} sessions @returns {import('../engine.mjs').SessionListed|null} */
export function listedBotChat(sessions) {
 return sessions.find(row=>row.title===botChatTitle)??null;
}

// The chat opened for a person: the profile marked with the Agent's name and speciality, then its Bot Chat found or made.
/** @param {any} connection @param {{name:string,speciality?:string}} bot @returns {Promise<import('../engine.mjs').BotChatOpened>} */
export async function openBotChat(connection,{name,speciality}) {
 // An Agent's name may be 100 characters (hermes_agents_name_check); the Bot's title is that name, not the profile id.
 if(typeof name!=='string'||!name.trim()||name.length>100) return {state:'failed',session:null,created:false};
 const marked=await markBot(connection,{name:name.trim(),speciality});
 if(marked!=='marked') return {state:marked,session:null,created:false};
 const chat=await findBotChat(connection);
 return chat.state==='found'?{state:'found',session:chat.session,created:chat.created}:{state:chat.state,session:null,created:false};
}

// One person's turn in the chat: a Run on the chat's own session, its input the person's words under the head the Engine
// itself uses for a message from another Agent, and the send key as the Run's idempotency key, so the same send replays
// the same Run. The Engine queues it behind a turn already working the chat, each whole.
/** @param {any} connection @param {{session:string,input:string,idempotencyKey:string}} turn */
export function sendBotChat(connection,{session,input,idempotencyKey}) {
 return startSessionRun({...connection,session,input,idempotencyKey});
}

// The chat as a page reads it: the newest messages of its session, the Engine's own routes (readSessionMessages).
/** @param {any} connection @param {string} session @param {{offset?:number,limit?:number}} [page] */
export function readBotChat(connection,session,page) {
 return readSessionMessages(connection,session,page);
}
