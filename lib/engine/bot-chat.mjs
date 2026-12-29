import { createHash } from 'node:crypto';
import { bodyLimit, engineRequest, engineSocket, onProfile } from './transport.mjs';
import { boundedJson, manage, reachable, refusal, requestTime } from './wire.mjs';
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
  try { socket=engineSocket(connection,{path:'/api/ws',search:{token:connection.key},call:true}); } catch { finish(null); return; }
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

// A profile is a Bot when the Engine's own marking says so, with the name people know it by: the Desktop's Bots editor
// writes `ui_meta['hermes-bots'].title` through profiles.configure, which merges one key of the profile's metadata. The
// profile's description is the Agent's own About, kept by the Engine alone (#2104): marking writes no description.
// `missing` is a profile the Engine does not have.
/** @param {any} connection @param {{name:string}} bot
 * @returns {Promise<import('../engine.mjs').BotChatMark>} */
async function markBot(connection,{name}) {
 const answer=await engineCall(connection,'profiles.configure',{name:connection.profile,ui_meta:{'hermes-bots':{title:name}}});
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

// A profile's Bot Chat as gtmworks's plugin reads it from that profile alone (#4510, gtmworks-plugin/teamchat.py): the name it
// is marked with, its session and, with a `limit`, the session's newest page. `profiles.list` answers after reading every
// profile the Engine has, over a socket of its own, and each open and each read of a chat waited for it. Null when the plugin
// did not answer (an earlier one, a store not made yet), and a null `session` when the profile has no such chat or one the
// Engine's roster is to judge (archived): the calls below are made then, as before.
/** @param {any} connection @param {number} [limit] @returns {Promise<{name:string|null,session:string|null,page:any}|null>} */
async function knownChat(connection,limit=0) {
 if(!reachable(connection)) return null;
 try {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/bot-chat?${new URLSearchParams({profile:connection.profile,limit:String(limit)})}`,{timeout:callTime});
  if(!response.ok||!result||typeof result!=='object') return null;
  const {name,session,page}=/** @type {any} */(result);
  return {name:typeof name==='string'?name:null,session:typeof session==='string'&&sessionIdLike.test(session)&&!session.includes('..')?session:null,page:Array.isArray(page?.messages)?page:null};
 } catch { return null; }
}
/** @param {{session:string|null,page:any}|null} known */
const foundIn=known=>known?.session?{state:/** @type {const} */('found'),session:known.session,created:false,...known.page?{page:known.page}:{}}:null;

// The Bot Chat a profile has, made when it has none: a session titled exactly `Bot Chat`, which the Engine's own
// create-if-missing refuses a second time (`invalid_title`) and names as the profile's canonical session. The Engine's
// canonical answer is asked first, then the profile's sessions by that title, so a second open finds the same one and
// makes nothing. `created` says a create made it now, which is the moment a Company's first profile is marked. `page` is the
// chat's newest `limit` messages when the plugin gave them with it, for `readBotChat` to take as read.
/** @param {any} connection @param {{limit?:number}} [first] @returns {Promise<import('../engine.mjs').BotChatFound>} */
export async function findBotChat(connection,{limit}={}) {
 return foundIn(await knownChat(connection,limit))??await listedChat(connection);
}
/** @param {any} connection @returns {Promise<import('../engine.mjs').BotChatFound>} */
async function listedChat(connection) {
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

// The Bot Chat a profile has now, never made: the Engine's canonical answer, then the profile's sessions by that title.
// A link to a Team chat is checked with it (#3706), so a send that is refused leaves the Engine as it was.
/** @param {any} connection @returns {Promise<{state:'found',session:string}|{state:'missing'}|{state:string}>} */
export async function heldBotChat(connection) {
 try {
  const known=await knownChat(connection);
  if(known?.session) return {state:'found',session:known.session};
  const canonical=await canonicalChat(connection);
  if(canonical) return {state:'found',session:canonical};
  const listed=await readSessionList(connection,{limit:100});
  if(listed.state!=='found') return {state:listed.state};
  const found=listed.sessions.find(row=>row.title===botChatTitle);
  return found?{state:'found',session:found.id}:{state:'missing'};
 } catch { return {state:'unreachable'}; }
}

// The messages of the chat whose Turn waits for a person's answer now (#5081, gtmworks-plugin/waiting.py): each prompt's id and
// the delivery of its message, as that message's Run names it. Null when it cannot be told: the Engine did not answer, or its
// plugin is from before this.
/** @param {any} connection @returns {Promise<{prompt:string,delivery:string}[]|null>} */
export async function readWaiting(connection) {
 if(!reachable(connection)) return null;
 try {
  const {response,result}=await manage(connection,`/api/plugins/gtmworks/waiting?${new URLSearchParams({profile:connection.profile})}`,{timeout:callTime});
  const waiting=/** @type {any} */(result)?.waiting;
  if(!response.ok||!Array.isArray(waiting)) return null;
  return waiting.flatMap(one=>typeof one?.prompt==='string'&&typeof one.delivery==='string'?[{prompt:one.prompt,delivery:one.delivery}]:[]);
 } catch { return null; }
}

// The Bot Chat among a profile's listed sessions, or null when the list holds none: the sidebar reads its last activity
// from the list it already reads (#1028), and only this file knows the title that names it.
/** @param {import('../engine.mjs').SessionListed[]} sessions @returns {import('../engine.mjs').SessionListed|null} */
export function listedBotChat(sessions) {
 return sessions.find(row=>row.title===botChatTitle)??null;
}

// The chat opened for a person: the profile marked with the Agent's name, then its Bot Chat found or made. A profile that
// already holds the name is not written again (#4510).
/** @param {any} connection @param {{name:string,limit?:number}} bot @returns {Promise<import('../engine.mjs').BotChatOpened>} */
export async function openBotChat(connection,{name,limit}) {
 // An Agent's name may be 100 characters (hermes_agents_name_check); the Bot's title is that name, not the profile id.
 if(typeof name!=='string'||!name.trim()||name.length>100) return {state:'failed',session:null,created:false};
 const known=await knownChat(connection,limit);
 if(known?.name!==name.trim()) {
  const marked=await markBot(connection,{name:name.trim()});
  if(marked!=='marked') return {state:marked,session:null,created:false};
 }
 const chat=foundIn(known)??await listedChat(connection);
 return chat.state==='found'?chat:{state:chat.state,session:null,created:false};
}

// One person's turn in the chat: a Run on the chat's own session, its input the person's words under the head the Engine
// itself uses for a message from another Agent, and the send key as the Run's idempotency key, so the same send replays
// the same Run. The Engine queues it behind a turn already working the chat, each whole.
/** @param {any} connection @param {{session:string,input:string,idempotencyKey:string,author?:{id:string}}} turn */
export function sendBotChat(connection,{session,input,idempotencyKey,author}) {
 return startSessionRun({...connection,session,input,idempotencyKey,author});
}

// The chat as a page reads it: the newest messages of its session, the Engine's own routes (readSessionMessages); `first` is
// the newest page when the chat was found with it.
/** @param {any} connection @param {string} session @param {{offset?:number,limit?:number,first?:any,enough?:(rows:any[],from:number)=>boolean,wants?:(rows:any[],from:number)=>boolean}} [page] */
export function readBotChat(connection,session,page) {
 return readSessionMessages(connection,session,page);
}

// Agent to Agent (#1031, ADR 0037 item 6): inside a Bot Chat turn the Engine offers its own `message_agent`, and these
// are the shapes it stores for it (docs/engine-probes/bot-mode.md, questions 6 and 8; v1.1.0 bots/dm_delivery.py):
// - in the asking Agent's chat, the model's call (`message_agent {target, message}`) and the tool's `queued` answer,
//   whose `to` is the target's @handle;
// - in the asked profile's chat, a user turn under the head `message_agent` writes (dm_delivery.py),
//   `Message from 🤖 <name> (@<handle>): <message>`, then its reply;
// - back in the asking Agent's chat, the reply as a `process_complete` user turn (`_persist_reply_when_done`, the leg a
//   Run API sender gets): the Engine's `[IMPORTANT: Background process …]` wrapper around the delivery runner's command,
//   which names the target with `-p <profile>`, and its output, one JSON line holding the `reply` or the `error`.
// A handle is the profile's folder id; the root profile answers to @hermes (bot_mode_probe.py _handle).
const agentHead=/^Message from 🤖 ([^\n]{1,200}?) \(@([A-Za-z0-9_-]{1,100})\): ?/u;
// The runner's name is `dm_delivery.py` since v1.1.0, and `bot_mode_dm.py` in what a chat kept before.
const deliveryCommand=/(?:dm_delivery|bot_mode_dm)\.py --run-delivery\b[^\n]*?\s-p\s+([A-Za-z0-9_-]{1,100})(?:\s|$)/;
// A call to several Agents starts one runner for them all (v1.1.0 bots/dm_coordination.py run_fan_out), whose command names no
// target: its result line holds each one's outcome.
const fanOutCommand=/dm_delivery\.py --fan-out(?:\s|$)/;
const profileOfHandle=(/** @type {string} */ handle)=>handle==='hermes'?'default':handle;
/** The profile a target of a call is: the handle the Engine resolved, or the name the model gave, kept as it is written when it is
 * no handle; '' when there is none. @param {unknown} target */
const profileOfTarget=target=>{
 const handle=(typeof target==='string'?target:'').trim().replace(/^@/,'');
 return /^[A-Za-z0-9_-]{1,100}$/.test(handle)?profileOfHandle(handle):handle.replace(/\s+/g,' ').slice(0,100);
};
/** Whether the tool's answer, or its entry for one of several, says the message never went: the Engine's own reading
 * (bots/dm_chain.py _definitely_not_sent). An `error` beside another status (`ambiguous`) leaves it unknown.
 * @param {any} answer */
const refusedToSend=answer=>!!answer?.error&&(answer.status===undefined||answer.status===null||answer.status==='failed');
/** The @handle a profile answers to in the Engine's roster: the root profile's is @hermes. @param {string} profile */
export const handleOfProfile=profile=>`@${profile==='default'?'hermes':profile}`;
const textOf=(/** @type {unknown} */ content)=>typeof content==='string'?content
 :Array.isArray(content)?content.flatMap(part=>typeof part?.text==='string'?[part.text]:[]).join(''):'';
const parsedJson=(/** @type {unknown} */ value)=>{ if(value&&typeof value==='object') return value; try { return JSON.parse(String(value)); } catch { return null; } };
// The notice is the pinned Engine's `format_process_notification` (tools/process_registry_notifications.py:505): a head
// naming the process and its exit code, `Command: <runner>`, `Output:` and the runner's output, closed by `]`, with the
// gateway's `[INTERNAL NOTIFICATION — …]` footer after it on the push path (gateway/run_notifications.py:91). The output is
// only the last ~2,000 characters snapped to a line (`_build_process_completion_event`, :1775): a reply longer than that
// leaves none of its one JSON line, only `[… output truncated — showing last 0 chars]`.
const noticeHead=/^\[IMPORTANT: Background process (\S{1,100}) /;
const noticeCommand=/\nCommand: ([^\n]+)\nOutput:\n/;
const noticeFooter=/\s*\[INTERNAL NOTIFICATION — [^\]\n]*\]\s*$/u;
const toolCallsOf=(/** @type {any} */ message)=>{ const calls=Array.isArray(message?.tool_calls)?message.tool_calls:parsedJson(message?.tool_calls); return Array.isArray(calls)?calls:[]; };
/** The runner's result: the last line of its output that reads as one JSON object, or null. @param {string} output */
const resultLine=output=>{
 for(const row of output.split('\n').reverse()) {
  if(!row.trim().startsWith('{')) continue;
  const line=/** @type {any} */(parsedJson(row.trim()));
  return line&&typeof line==='object'&&!Array.isArray(line)?line:null;
 }
 return null;
};
// The Engine names a delivery by its DM file: `delivery_id` is the sha256 of the file's path (bots/dm_delivery.py
// _dm_delivery_id), and the runner's command names that file after its mode (`_delivery_command`, shlex-joined).
const deliveryOfCommand=(/** @type {string} */ command)=>{
 const file=/\s(?:query-file|stdin) ('[^'\n]+'|[^\s'"]+)/.exec(command)?.[1]?.replace(/^'(.*)'$/,'$1');
 return file?createHash('sha256').update(file).digest('hex'):null;
};
/** The reply a clipped notice stood for, read back from the same chat's own record of the same delivery, or null when that
 * record is not there or does not hold one reply. The only record taken is the Agent's own `process_manage {action:'log'}`
 * call on the notice's process and the Engine's answer to that call (tools/process_registry.py:2017 read_log: the process,
 * its command, `exited` and the full output), whose command names the same DM file and target and whose runner line is
 * `settled` for this delivery; when the page holds the
 * `message_agent` answer that started the process, it must name the same delivery and target. A different process, command,
 * delivery or target, an answer to another call, or words written in a turn are no record of it.
 * @param {{process:string,profile:string,delivery:string|null}} notice @param {any[]} messages */
const loggedReply=(notice,messages)=>{
 if(!notice.delivery) return null;
 for(const message of messages) {
  if(message?.role!=='tool') continue;
  const ack=/** @type {any} */(parsedJson(textOf(message.content)));
  if(ack?.process_id!==notice.process) continue;
  if(ack.delivery_id!==notice.delivery||ack.to!==handleOfProfile(notice.profile)) return null;
 }
 const logs=new Set(messages.flatMap(message=>message?.role!=='assistant'?[]:toolCallsOf(message).flatMap((/** @type {any} */ call)=>{
  if(call?.function?.name!=='process_manage'||typeof call.id!=='string') return [];
  const args=/** @type {any} */(parsedJson(call.function.arguments));
  return args?.action==='log'&&typeof args.session_id==='string'&&args.session_id&&notice.process.startsWith(args.session_id)?[call.id]:[];
 })));
 const replies=new Set(messages.flatMap(message=>{
  if(message?.role!=='tool'||!logs.has(message.tool_call_id)) return [];
  const log=/** @type {any} */(parsedJson(textOf(message.content)));
  // The log's command is redacted by another of the Engine's redactors than the notice's, so it is bound by what it names:
  // the same DM file (so the same delivery) and the same target, never by its exact text.
  if(log?.session_id!==notice.process||log.status!=='exited'||typeof log.command!=='string'||typeof log.output!=='string') return [];
  if(deliveryOfCommand(log.command)!==notice.delivery||deliveryCommand.exec(log.command)?.[1]!==notice.profile) return [];
  const line=resultLine(log.output);
  return line?.status==='settled'&&line.delivery_id===notice.delivery&&typeof line.reply==='string'&&line.reply.trim()?[line.reply]:[];
 }));
 return replies.size===1?[...replies][0]:null;
};
/** The teammates of a call to several whose replies the process waited for, as the tool's answer beside the notice names them: an
 * entry with an `error` was never sent, and the notice says nothing of it.
 * @param {string|undefined} process @param {any[]} messages @returns {string[]} */
const fanOutTargets=(process,messages)=>{
 for(const message of process?messages:[]) {
  if(message?.role!=='tool') continue;
  const ack=/** @type {any} */(parsedJson(textOf(message.content)));
  if(ack?.process_id===process&&Array.isArray(ack.fan_out)) return ack.fan_out.flatMap((/** @type {any} */ one)=>one?.error?[]:[profileOfTarget(one?.to)]).filter(Boolean);
 }
 return [];
};
/** The replies of a call to several Agents, one part for each in the Engine's order. A result line the Engine clipped leaves each
 * teammate the tool's answer names `unread`, and with no such answer on the pages read one part that names nobody.
 * @param {string} text @param {any} line the runner's result line @param {any[]} messages @returns {AgentPart[]} */
const fanOutParts=(text,line,messages)=>{
 if(Array.isArray(line?.replies)&&line.replies.length) return line.replies.map((/** @type {any} */ one)=>{
  const profile=profileOfTarget(one?.to);
  if(one?.status==='settled'&&typeof one.reply==='string'&&one.reply.trim()) return {kind:'answered',profile,body:one.reply};
  return {kind:one?.status==='failed'?'undelivered':'noReply',profile};
 });
 const targets=fanOutTargets(noticeHead.exec(text)?.[1],messages);
 return (targets.length?targets:['']).map(profile=>({kind:'unread',profile}));
};
/** Other profiles' replies coming back as a notice, or null when the message is none. A single delivery is one part: `answered`,
 * `undelivered` when the runner's result line says it was not delivered (it holds no reply), and `unread` when the Engine clipped
 * that line and the chat holds no record of it: a failing exit alone is no word of the runner's (an `ambiguous` outcome exits 1 too).
 * @param {any} message @param {any[]} [messages] the messages read beside it @returns {AgentPart[]|null} */
const replyNotice=(message,messages=[])=>{
 if(message?.role!=='user'||message.display_kind!=='process_complete') return null;
 const text=textOf(message.content);
 const command=noticeCommand.exec(text)?.[1];
 const several=!!command&&fanOutCommand.test(command);
 const profile=several?undefined:deliveryCommand.exec(text)?.[1];
 if(!several&&!profile) return null;
 const at=text.indexOf('\nOutput:\n');
 const output=at<0?'':text.slice(at+'\nOutput:\n'.length).replace(noticeFooter,'').replace(/\]\s*$/,'');
 const line=resultLine(output);
 if(!profile) return fanOutParts(text,line,messages);
 if(line) return [typeof line.reply==='string'&&line.reply.trim()?{kind:'answered',profile,body:line.reply}:{kind:'undelivered',profile}];
 const head=noticeHead.exec(text);
 const reply=head&&command?loggedReply({process:head[1],profile,delivery:deliveryOfCommand(command)},messages):null;
 return [reply!==null?{kind:'answered',profile,body:reply}:{kind:'unread',profile}];
};

/** One part of a message between Agents (agentTurn).
 * @typedef {{kind:'from',profile:string,name:string,body:string}|{kind:'asked'|'answered',profile:string,body:string}|{kind:'undelivered'|'noReply'|'unread',profile:string}} AgentPart */
/** What a stored message of a Bot Chat is in an exchange between Agents, or null when it is none: `from` another
 * profile's message to this chat's Agent, `asked` this chat's Agent's own message to another (with the profile the
 * Engine resolved it to), `answered` another profile's reply coming back, `undelivered` a delivery the runner said failed, or a
 * message the Engine refused to send (#5511), which comes after every `asked` of its message so the asks keep their places,
 * `noReply` one of several asked at once that gave no reply, which the runner does not say failed (#5509), and `unread` a
 * delivery whose result line the Engine clipped, with no record of it on the pages read (#3548): its outcome is not known here, so
 * it is neither shown as a failure nor as a reply, and no words are guessed. Each names the other side by its profile, `default` for
 * the root and '' when nothing read names it. A call to several Agents, and the one notice their replies come back in, are a part
 * for each. No wrapper or head of the Engine's is in `body`.
 * @param {any} message @param {any[]} messages the page it is on with the messages read beside it, where an ask's answer
 * from the tool and a clipped reply's record are found
 * @returns {AgentPart[]|null} */
export function agentTurn(message,messages) {
 if(message?.role==='user') {
  const head=agentHead.exec(textOf(message.content));
  if(head) return [{kind:'from',profile:profileOfHandle(head[2]),name:head[1].trim(),body:textOf(message.content).slice(head[0].length).trim()}];
  return replyNotice(message,messages);
 }
 if(message?.role!=='assistant') return null;
 const refused=/** @type {AgentPart[]} */([]);
 const asks=toolCallsOf(message).flatMap((/** @type {any} */ call)=>{
  if(call?.function?.name!=='message_agent') return [];
  const args=/** @type {any} */(parsedJson(call.function.arguments));
  // A call with a `cancel` withdraws an earlier message and sends none, whatever else it holds (tools/message_agent_tool.py).
  if(typeof args?.message!=='string'||!args.message.trim()||args.cancel) return [];
  // The tool's answer names the profile the Engine resolved a friendly name to; without it, the name the model gave.
  const answer=/** @type {any} */(parsedJson(messages.find(other=>other?.role==='tool'&&other.tool_call_id===call.id)?.content));
  // A name the Engine's answer does not resolve (on no page read) is kept as the model gave it, so the ask is still drawn. A call to
  // several names them in its `target`, between commas, each once, and the answer in `fan_out` (bots/dm_coordination.py).
  const several=Array.isArray(answer?.fan_out)&&answer.fan_out.length?answer.fan_out:null;
  const targets=several?several.map((/** @type {any} */ one)=>one?.to)
   :typeof answer?.to==='string'?[answer.to]:typeof args.target==='string'?args.target.split(','):[];
  const profiles=/** @type {string[]} */([...new Set(targets.map(profileOfTarget))].filter(Boolean));
  const unsent=several?new Set(several.filter(refusedToSend).map((/** @type {any} */ one)=>profileOfTarget(one.to))):null;
  refused.push(...profiles.filter(profile=>unsent?unsent.has(profile):refusedToSend(answer)).map(profile=>({kind:/** @type {const} */('undelivered'),profile})));
  return profiles.map(profile=>({kind:/** @type {const} */('asked'),profile,body:args.message.trim()}));
 });
 return asks.length?[...asks,...refused]:null;
}

// Until Hermes v1.1.0 (#4864) gtmworks itself started the turn that carries another profile's reply on (#1031), with these
// words. Hermes does now, and a chat that kept one never shows it.
const wakeInput='[gtmworks] The reply to the message you sent another agent has come back above. Carry on with it in this chat.';
/** Whether a stored user message is the wake's own words. @param {any} message */
export const isWakeTurn=message=>message?.role==='user'&&textOf(message.content).startsWith(wakeInput);
