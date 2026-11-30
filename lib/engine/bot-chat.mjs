import { createHash } from 'node:crypto';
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

// Agent to Agent (#1031, ADR 0037 item 6): inside a Bot Chat turn the Engine offers its own `message_agent`, and these
// are the shapes it stores for it (docs/engine-probes/bot-mode.md, questions 6 and 8; v0.23.0 tools/bot_mode_dm.py):
// - in the asking Agent's chat, the model's call (`message_agent {target, message}`) and the tool's `queued` answer,
//   whose `to` is the target's @handle;
// - in the asked profile's chat, a user turn under the head `message_agent` writes (bot_mode_dm.py:288),
//   `Message from 🤖 <name> (@<handle>): <message>`, then its reply;
// - back in the asking Agent's chat, the reply as a `process_complete` user turn (`_persist_reply_when_done`, the leg a
//   Run API sender gets): the Engine's `[IMPORTANT: Background process …]` wrapper around the delivery runner's command,
//   which names the target with `-p <profile>`, and its output, one JSON line holding the `reply` or the `error`.
// A handle is the profile's folder id; the root profile answers to @hermes (bot_mode_probe.py _handle).
const agentHead=/^Message from 🤖 ([^\n]{1,200}?) \(@([A-Za-z0-9_-]{1,100})\): ?/u;
const deliveryCommand=/bot_mode_dm\.py --run-delivery\b[^\n]*?\s-p\s+([A-Za-z0-9_-]{1,100})(?:\s|$)/;
const profileOfHandle=(/** @type {string} */ handle)=>handle==='hermes'?'default':handle;
/** The @handle a profile answers to in the Engine's roster: the root profile's is @hermes. @param {string} profile */
export const handleOfProfile=profile=>`@${profile==='default'?'hermes':profile}`;
const textOf=(/** @type {unknown} */ content)=>typeof content==='string'?content
 :Array.isArray(content)?content.flatMap(part=>typeof part?.text==='string'?[part.text]:[]).join(''):'';
const parsedJson=(/** @type {unknown} */ value)=>{ if(value&&typeof value==='object') return value; try { return JSON.parse(String(value)); } catch { return null; } };
const replyNotice=(/** @type {any} */ message)=>{
 if(message?.role!=='user'||message.display_kind!=='process_complete') return null;
 const text=textOf(message.content);
 const target=deliveryCommand.exec(text)?.[1];
 if(!target) return null;
 const output=/\nOutput:\n([\s\S]*?)\]?\s*$/.exec(text)?.[1]??'';
 const line=/** @type {any} */(parsedJson(output.trim().split('\n').findLast(row=>row.trim().startsWith('{'))??''));
 const reply=typeof line?.reply==='string'&&line.reply.trim()?line.reply:null;
 return {profile:target,reply};
};

/** What a stored message of a Bot Chat is in an exchange between Agents, or null when it is none: `from` another
 * profile's message to this chat's Agent, `asked` this chat's Agent's own message to another (with the profile the
 * Engine resolved it to), `answered` another profile's reply coming back (`reply` null when the delivery failed). Each
 * names the other side by its profile, `default` for the root. No wrapper or head of the Engine's is in `body`.
 * @param {any} message @param {any[]} messages the page it is on, where an ask's answer from the tool is found
 * @returns {({kind:'from',profile:string,name:string,body:string}|{kind:'asked',profile:string,body:string}|{kind:'answered',profile:string,body:string|null})[]|null} */
export function agentTurn(message,messages) {
 if(message?.role==='user') {
  const head=agentHead.exec(textOf(message.content));
  if(head) return [{kind:'from',profile:profileOfHandle(head[2]),name:head[1].trim(),body:textOf(message.content).slice(head[0].length).trim()}];
  const notice=replyNotice(message);
  return notice?[{kind:'answered',profile:notice.profile,body:notice.reply}]:null;
 }
 if(message?.role!=='assistant') return null;
 const calls=Array.isArray(message.tool_calls)?message.tool_calls:parsedJson(message.tool_calls);
 if(!Array.isArray(calls)) return null;
 const asks=calls.flatMap((/** @type {any} */ call)=>{
  if(call?.function?.name!=='message_agent') return [];
  const args=/** @type {any} */(parsedJson(call.function.arguments));
  if(typeof args?.message!=='string'||!args.message.trim()) return [];
  // The tool's answer names the profile the Engine resolved a friendly name to; without it, the name the model gave.
  const answer=/** @type {any} */(parsedJson(messages.find(other=>other?.role==='tool'&&other.tool_call_id===call.id)?.content));
  const handle=(typeof answer?.to==='string'?answer.to:typeof args.target==='string'?args.target:'').trim().replace(/^@/,'');
  // A name the Engine's answer does not resolve (on no page read) is kept as the model gave it, so the ask is still drawn.
  if(!handle) return [];
  return [{kind:/** @type {const} */('asked'),profile:/^[A-Za-z0-9_-]{1,100}$/.test(handle)?profileOfHandle(handle):handle.replace(/\s+/g,' ').slice(0,100),body:args.message.trim()}];
 });
 return asks.length?asks:null;
}

// The Run gtmworks starts in an Agent's team chat when another profile's reply to it landed there and nothing woke it
// (#1031): the pinned Engine admits the reply and runs no turn for a Run API sender (the probe's `6-woken`), and a Run
// then started in the chat gives the model the reply, folded into its turn. Its words are gtmworks's, so the page never
// shows them (isWakeTurn). Removed when the Engine wakes the Agent by itself, which the probe's own check shows.
const wakeInput='[gtmworks] The reply to the message you sent another agent has come back above. Carry on with it in this chat.';
/** Whether a stored user message is the wake's own words. @param {any} message */
export const isWakeTurn=message=>message?.role==='user'&&textOf(message.content).startsWith(wakeInput);
// A stored message's own key across reads: its id, else its time and words.
const keyOf=(/** @type {any} */ message)=>String(message?.message_uid??message?.id??`${Number(message?.timestamp)||0}:${createHash('sha1').update(textOf(message?.content)).digest('hex').slice(0,16)}`);

/** The reply a chat waits on: the key of another profile's newest reply when no turn has started since it landed (no
 * user turn of any kind after it), null otherwise. The asking turn may still store its last words after the reply came
 * back; that turn began before the reply, so it carried none of it. @param {any[]} messages the chat's newest, oldest first */
export function replyWaiting(messages) {
 const shown=messages.filter(message=>message?.display_kind!=='hidden');
 const at=shown.findLastIndex(message=>message?.role==='user');
 return at>=0&&replyNotice(shown[at])?keyOf(shown[at]):null;
}

/** One Run in the chat for the reply named by `notice`, keyed by it, so the same reply replays the same Run.
 * @param {any} connection @param {{session:string,notice:string}} wake */
export function wakeBotChat(connection,{session,notice}) {
 return startSessionRun({...connection,session,input:wakeInput,idempotencyKey:`agent-reply:${createHash('sha256').update(`${session}:${notice}`).digest('hex').slice(0,40)}`});
}
