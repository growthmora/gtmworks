import { teamMembers } from './agent-seers.mjs';
import { isMainAgentProfile } from './agent-toolsets.mjs';
import { agentEngine, claimTurns, companyEngine, heldSession, inReadScope, sendOpening, stoppableTurn, turnSettled, turnsWriter } from './engine/handle.mjs';
import { logFallbackMove } from './fallback-model.mjs';
import { withCarried } from './carried-boards.mjs';
import { carriedFor } from './carried-check.mjs';
import { eventAddress } from './agent-events.mjs';
import { mentionedAgent } from './composer-mentions.mjs';
import { logActionFailure, messageSentLine } from './diagnostics.mjs';
import { wordsJoin } from './agent-turn.mjs';
import { recordConversationWriter } from './conversation-writers.mjs';
import { outsideAssistantMark } from './outside-assistant-mark.mjs';
import { pressMark } from './page-press.mjs';
import { modelOffered, providerSwitchOff, readModelAccess, serverAccessReader } from './provider-models.mjs';
import { copiesWithheld } from './library-attachments.mjs';
import { checkReferences, letCopiesGo, letImagesGo, oneSendAtATime, prepareAttachments, prepareReferences, referenceEngine, referenceRefusals, referenceStatus } from './conversation-references.mjs';
import { readCompanyEffort } from './company-effort.mjs';

/** The Company's offered Provider and model list, as the settings pickers read it (#1134), for the plugin's settings
 * tool to refuse a model outside it. Null when it could not be read now, which the tool answers with that reason; an
 * empty list is a Company with no Provider, as the screens show no choices.
 * @param {any} db @param {string} company @returns {Promise<{provider:string,models:string[]|null}[]|null>} */
export async function offeredModels(db,company) {
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return null;
 const found=await readModelAccess(db,{company,engine});
 if(!found) return null;
 return found.entries.flatMap(entry=>typeof entry?.provider==='string'
  ?[{provider:entry.provider,models:Array.isArray(entry.models)?entry.models:null}]:[]);
}

/** @typedef {{state:'started',conversation:string,run?:string,queued:boolean,row?:number,again?:boolean,running?:boolean,moved?:import('./engine/turns/model.mjs').Moved}|{state:'refused',code?:string,error?:string,status?:number}} ConversationStart */

/** @typedef {(step:'checked'|'session'|'open',session?:'held'|'resumed'|'made')=>void} Reached */
/** @typedef {{agent:string,session:string,note:string|null,owner?:boolean,made?:boolean,opening?:{owner:string|null,lead:string,company:string|null}}} CheckedSend */
// A send checked on the server before the Engine is asked: the Agent it goes to (a new
// Conversation's first message that calls another Agent the sender sees goes to that Agent, #153), the database's
// check of it (start_engine_conversation: an active Member, not a Viewer, their own Conversation, an Agent they may
// talk to; a new Conversation's row is written then), and the Agent's profile. Whether the Engine still holds that profile
// is read beside opening the session (openSessionChecked, #4510).
// A send in one of the chosen Agent's projects (#1497), or a command checked against the chosen Agent's catalogue (#1490),
// stays with that Agent (`pinned`): naming another Agent in the message does not move it.
/** @param {any} db @param {{company:string,conversation:string,agent?:string,message:string,pinned?:boolean}} send
 * @returns {Promise<{checked:CheckedSend,target:{engine:import('./engine/handle.mjs').ProfileEngine}}|{state:'refused',code?:string,error?:string,status?:number,made?:boolean}>} */
async function checkedSend(db,{company,conversation,agent:chosen,message,pinned=false}) {
 let agent=chosen??null;
 if(chosen&&!pinned) agent=mentionedAgent(message,(await db.from('hermes_agents').select('id,name,is_default').eq('company_id',company)).data||[])||chosen;
 if(!agent) agent=(await db.from('hermes_agents').select('id').eq('company_id',company).eq('is_default',true).maybeSingle()).data?.id??null;
 const {data:opened,error}=await db.rpc('start_engine_conversation',{c:company,conversation,agent,message});
 if(error) return {state:'refused',code:error.code};
 /** @type {CheckedSend} */
 const checked=opened;
 const target=await agentEngine(db,{company,agent:checked.agent});
 const made=checked.made===true;
 if(target.state==='missing') return {state:'refused',error:'conversationNotFound',status:404,made};
 if(target.state!=='found') return {state:'refused',error:'conversationHermesFailed',status:502,made};
 return {checked,target};
}

// The main Agent's Conversation is marked for its team tools, with the Company's offered models the settings tool chooses
// from, the Company's Members it answers for who reads an Agent (#1134, #3371), and the Company's default thinking level for a
// new Agent (#3986). Another Agent's is not marked: only the main Agent manages the team, and an App is connected by the press
// of its box, whose person the server checks (#4561).
// A mark the Engine did not take sends the message all the same: the tool then refuses, and the Agent says why.
// The models offered are read of every provider the Company signed in to, which a busy Engine takes seconds over, and only
// the settings tool chooses from them: the message does not wait for them (#4510). The mark goes `pending`, and what is
// answered here gives it the list once the message has gone; the tool waits for it. A plugin of an earlier release waits for
// none, so for it the list is read first and the mark written again with it, as before.
/** @param {import('./engine/handle.mjs').ProfileEngine} engine @param {{session:string,person:string,agent:string,access:()=>Promise<{provider:string,models:string[]|null}[]|null>,members?:{name:string,role:string,agents:string[]}[]|null,effort?:string|null,seconds?:number}} mark `seconds`: how long it lives, the plugin's own life when none is said; `agent`: the main Agent's id, by which the plugin knows its webhooks' public address (#5330)
 * @returns {Promise<()=>Promise<void>>} gives the mark its models; called once the message has gone or was refused */
export async function markOwner(engine,{session,person,agent,access,members,effort=null,seconds}) {
 /** @param {object} models */
 const mark=models=>engine.plugin.markOwner({session,person,tools:['make','pause'],events:eventAddress(agent,''),...(seconds?{seconds}:{}),...models,...(Array.isArray(members)?{members}:{}),
  ...(typeof effort==='string'?{effort}:{})}).catch(()=>({state:'unreachable'}));
 // `unread` for the plugin that does not know `pending`: until it has the list it lets no model be chosen.
 let marked=await mark({unread:true,pending:true});
 const waits='pending' in marked&&typeof marked.pending==='number'?marked.pending:null;
 if(marked.state==='marked'&&waits===null) { const models=await access(); if(models) marked=await mark({access:models}); }
 if(marked.state!=='marked') logActionFailure('conversation',new Error(`Owner session not marked for the main Agent's plugin: ${marked.state}`));
 return async()=>{
  if(waits===null) return;
  const settled=await engine.plugin.settleOwner({session,marked:waits,access:await access()}).catch(()=>({state:'unreachable'}));
  if(!['settled','gone'].includes(settled.state)) logActionFailure('conversation',new Error(`The models offered did not reach the main Agent's plugin: ${settled.state}`));
 };
}
// A Manager's message to the main Agent is marked for its Pause tool and nothing else (#5938, ADR 0105 item 4). The mark takes the place of
// one left on the session; one the Engine did not take leaves the tool refusing. `connections` is named beside it for the plugin of an earlier
// release, which reads a mark of no tool it knows as one that lets every one (gtmworks-plugin/marks.py). False when it was not written.
/** @param {import('./engine/handle.mjs').ProfileEngine} engine @param {{session:string,person:string,seconds?:number}} mark @returns {Promise<boolean>} */
export async function markManager(engine,{session,person,seconds}) {
 const marked=await engine.plugin.markOwner({session,person,tools:['connections','pause'],...(seconds?{seconds}:{})}).catch(()=>({state:'unreachable'}));
 if(marked.state!=='marked') logActionFailure('conversation',new Error(`Manager session not marked for the main Agent's plugin: ${marked.state}`));
 return marked.state==='marked';
}
// A Turn by a person who is not an Administrator takes any Administrator mark left on its session off (#3903): the mark
// follows the Turn's writer, so the main Agent's team tools refuse this Turn.
// The Agents' plugin that cannot take it off by session (#4491) would leave the mark to this person, so their message is not
// sent while the session has one: false then.
/** @param {import('./engine/handle.mjs').ProfileEngine} engine @param {{session:string}} which @returns {Promise<boolean>} */
async function clearOwner(engine,{session}) {
 const cleared=await engine.plugin.forgetOwnerSession({session}).catch(()=>({state:'unreachable'}));
 if(cleared.state!=='forgotten'&&cleared.state!=='missing') logActionFailure('conversation',new Error(`Owner session not cleared for the main Agent's plugin: ${cleared.state}`));
 if(cleared.state!=='older') return true;
 // One it does not hold needs no taking off.
 const held=await engine.plugin.ownerSessions().catch(()=>({state:'unreachable'}));
 return held.state==='found'&&!held.sessions.some((/** @type {{session:string}} */ one)=>one.session===session);
}

/** Words that join a Turn already running (a steer, an answer to its question) bring no right with them (#3903): on the main
 * Agent, those of a person who is not an Administrator, sent into a Turn another person's message began, first take that
 * Turn's mark off. False when it could not be taken off, and the words are then not sent.
 * @param {any} db @param {import('./engine/handle.mjs').ProfileEngine} engine @param {{company:string,person?:string,conversation:string}} words
 * @returns {Promise<boolean>} */
export async function joinsWithoutRight(db,engine,{company,person,conversation}) {
 // Nor does the Turn act on whiteboards as the one whose message it answers from then on (#5051).
 const running=heldSession(conversation); if(person&&turnsWriter(conversation)!==person&&running&&'session' in running) wordsJoin(running.session,person);
 if(!isMainAgentProfile(engine.profile)||turnsWriter(conversation)===person) return true;
 const {data:admin}=await db.rpc('is_company_owner',{c:company});
 if(admin===true) return true;
 const held=heldSession(conversation);
 return !held||!('session' in held)||clearOwner(engine,{session:held.session});
}

// The answers of the sends this process took as Turns, by their send key, for a few minutes: the same send asked again
// (an answer lost on its way to the page, a Try again with the same key) answers the Turn it started, never a second,
// marked `again` so the page knows its message was taken already and may be drawn from the session (#1500).
/** @type {Map<string,{at:number,answer:Promise<ConversationStart>}>} */
export const turnSends=/** @type {any} */(globalThis)[Symbol.for('gtmworks.turnSends')]??=new Map();
const turnSendLife=10*60*1000;

// A person's message in their Conversation as one Turn on the Engine's own chat socket (#1473, ADR 0046; every
// Company's since #1511, and no Conversation's message is a Run): the send is checked first, the Conversation's session
// opened on the socket gtmworks holds (resumed, a session a Run made before the move included, or made where the Engine
// holds none, whose stored id the row then keeps: hold_conversation_session), an
// Administrator's session marked for the plugin by that stored id before each Turn, and the message sent. A message
// sent while a Turn runs is queued by the Engine and runs after it (`queued`). `run` names the Turn, as the
// Conversation's live read names it. Nothing of the message is stored in gtmworks.
// shortcut: a Turn carries no member's note and no opening of the main Agent's yet: the socket's turn takes no
// instructions (#1473 notes it for Omar).
// What the person referenced with "@" (#1501) is checked before anything is opened: a path outside the Agent's own work
// folder, and `@git:`, `@diff` or `@staged`, refuse the send with the words left in the box. Each file, folder and image
// is then read in the Work sandbox and staged on the Engine for this Turn (lib/conversation-references.mjs).
// What the person attached in the box (#1494) goes with it the same way, through the same staging (prepareAttachments):
// sent once and kept nowhere here; the route checked it first (lib/attachments.mjs turnFilesProblem, attachedLink).
// `refs` are the references a message sent again already carried, read from its own row (lib/conversation-send.ts), and `paths`
// where the Agent's tools open the files among them (#4633).
/** @typedef {{name:string,type:string,body:Uint8Array}} TurnFile */
/** @param {any} db @param {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>}} service
 * A new Conversation's first message may name one of its Agent's projects (`project`, #1497): its session is made in the
 * project's folder, where the Agent then works. A Conversation whose session is made already keeps its folder.
 * `kept`: the message is the Conversation's own unanswered one, sent again (Try again), whose staged files stay as named.
 * `idle` (#1500): a message from the queue above the box is refused while a Turn runs (`queueBusy`, 409): it waits for it.
 * `rerun` (#5897): Try again on the person's last message. While a Turn of the Conversation runs or waits to begin, nothing is sent and
 * the answer names that Turn (`running`), for the page to follow.
 * `again` (#1500): the queue's hand-off asked again under its key, its first asking's answer lost. A key known here is
 * answered with the Turn it started. An unknown one is never sent: the first asking may still be on its way, or have
 * been taken before a restart or before its key was let go, and nothing can rule that out, as the Engine's socket carries
 * no key. It is refused as unknown (`queueUnknown`, 409), for its person to send again or delete.
 * `from`: the Conversation is run again from the person's message on that Engine row (#1504, Regenerate and edit).
 * `via` (#2135): the Outside assistant the person sent this through, from /mcp: its marker heads the Turn's text, and the
 * message writes one Activity log row naming it, never its words. `mark` is a marker without a log row: Regenerate and
 * Try again of assistant-sent words keep their mark, though the browser, not the assistant, asks again.
 * `pressed` (#4565): the page whose button the person pressed. The words are the Agent's, so the Turn goes under the press's
 * own marker line and never carries an Administrator's right, whoever pressed.
 * `carry` (#5173): the board open beside the chat and the Tasks and nodes put into the message, by ids. Each is asked again as the
 * person's here, once the Conversation's own Agent is known, and one that may not be named refuses the send (lib/carried-check.mjs).
 * `pinned` (#5242): a new Conversation stays with the Agent named, whoever the words call.
 * @param {{company:string,person:string,conversation:string,agent?:string,message:string,sendKey:string,pinned?:boolean,carry?:readonly import('./carried-boards.mjs').CarriedRef[],files?:TurnFile[],links?:string[],refs?:string[],paths?:string[],project?:string,kept?:boolean|ReadonlySet<string>,idle?:boolean,rerun?:boolean,again?:boolean,from?:number,latest?:boolean,via?:string,mark?:string,pressed?:string}} send
 * @returns {Promise<ConversationStart>} */
export function startConversationTurn(db,service,send) {
 const key=`${send.conversation}:${send.sendKey}`;
 for(const [held,{at}] of turnSends) if(Date.now()-at>turnSendLife) turnSends.delete(held);
 const kept=keptTurn(key);
 if(kept) return kept.answer.then(done=>done.state==='started'?{...done,again:true}:done);
 if(send.again) return Promise.resolve({state:'refused',error:'queueUnknown',status:409});
 const answer=turnOf(db,service,send);
 turnSends.set(key,{at:Date.now(),answer});
 // A refused send leaves nothing started: the same key may be sent again.
 void answer.then(done=>{ if(done.state!=='started') turnSends.delete(key); },()=>turnSends.delete(key));
 return answer;
}
/** The entry a send key keeps, if it is still within its life; one past it is let go here, as startConversationTurn lets
 * every entry go. @param {string} key @returns {{at:number,answer:Promise<ConversationStart>}|null} */
function keptTurn(key) {
 const kept=turnSends.get(key);
 if(!kept) return null;
 if(Date.now()-kept.at>turnSendLife) { turnSends.delete(key); return null; }
 return kept;
}
/** The Turn this send key already asked for, if it is still kept (#1918): the route answers it rather than classifying the
 * same words as a new send. One past its life is let go, and its words are a new send. @param {string} conversation
 * @param {string} sendKey @returns {Promise<ConversationStart>|null} */
export function takenSend(conversation,sendKey) { return keptTurn(`${conversation}:${sendKey}`)?.answer??null; }
/** @param {any} db @param {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>}} service
 * @param {{company:string,person:string,conversation:string,agent?:string,message:string,carry?:readonly import('./carried-boards.mjs').CarriedRef[],files?:TurnFile[],links?:string[],refs?:string[],paths?:string[],project?:string,kept?:boolean|ReadonlySet<string>,idle?:boolean,rerun?:boolean,from?:number,latest?:boolean,via?:string,mark?:string,pressed?:string}} send
 * @returns {Promise<ConversationStart>} */
function turnOf(db,service,send) {
 // Held as opening from the row's write until the message went (#1921): a session the open made reads as holding nothing
 // yet all that time, and a send refused leaves it the Engine's to answer.
 const began=performance.now(); /** @type {{checked?:number,session?:number,open?:number,done?:number}} */ const steps={};
 /** @type {'held'|'resumed'|'made'|undefined} */ let session;
 return sendOpening(send.conversation,()=>sentTurn(db,service,send,(step,how)=>{ steps[step]=performance.now()-began; session=how??session; })).then(done=>{
  steps.done=performance.now()-began;
  console.log(messageSentLine({company:send.company,conversation:send.conversation,state:done.state,session,steps}));
  return done;
 });
}
/** The switched-on Providers' models (#2103), as the pickers read them: a Provider the Administrator switched off keeps its
 * credential in the Engine, so the Engine's own list alone would still offer its models. Read only when the Turn's session
 * is not on its Agent's model, or that model's Provider is switched off (lib/engine/turns/model.mjs, #4379, #5014), in one call; when either read cannot answer, the Turn
 * goes as it did and the Engine decides. `off`, a read of its own from the database alone: whether the Administrator switched
 * off any account of one (#4996, #5014).
 * @param {any} db @param {string} company @param {import('./engine/handle.mjs').ProfileEngine} engine
 * @returns {import('./engine/turns/model.mjs').Offer} */
export function offerOf(db,company,engine) {
 return {off:provider=>providerSwitchOff(db,company,provider),offered:()=>inReadScope(async()=>{
  const [access,listed]=await Promise.all([readModelAccess(db,{company}),engine.models.read()]);
  return access&&listed.state==='found'
   ? listed.models.filter(row=>modelOffered(access,{provider:row.provider,model:row.model})).map(({provider,model})=>({provider,model}))
   : null;
 }).catch(()=>null)};
}
/** What those Providers offer an Agent's profile now, for a rate limit's retry at its reset (#4988): read then, as a Provider
 * may have been switched off while it waited, by the server itself, as the send's sign-in is long gone. Null when unread.
 * @param {{company:string,profile:string}} at @returns {Promise<{provider:string,model:string}[]|null>} */
export async function offeredAtReset({company,profile}) {
 const [reader,engine]=await Promise.all([serverAccessReader(company),companyEngine(company)]);
 const at=engine?.on(profile);
 return reader&&at?offerOf(reader,company,at).offered():null;
}
/** turnOf's own work, held as opening around it. @param {any} db @param {any} service @param {any} send
 * @param {Reached} reached told as each step of the send ends @returns {Promise<ConversationStart>} */
async function sentTurn(db,service,send,reached) {
 // A project is an Agent's own: a send naming one names its Agent too.
 if(send.project&&!send.agent) return {state:'refused',error:'conversationFailed',status:400};
 const checked=checkReferences(send.message,{kept:send.kept??false});
 if(checked.state!=='ok') return {state:'refused',error:referenceRefusals[checked.state],status:400};
 // A press waits for any Turn that runs, its own person's too (#4565): opened now, it would take the Administrator's mark off theirs.
 if(send.pressed&&send.idle&&stoppableTurn(send.conversation)) return {state:'refused',error:'queueBusy',status:409};
 const opened=await openTurnSession(db,service,{...send,pinned:!!send.project||!!send.pinned},reached);
 // A message from the queue above the box waits for that Turn as for any other.
 if(opened.state!=='open') return send.idle&&opened.error==='conversationOthersTurn'?{state:'refused',error:'queueBusy',status:409}:opened;
 reached('open');
 const carried=await carriedFor(db,{company:send.company,person:send.person,agent:opened.agent,conversation:send.conversation,refs:send.carry??[],...(send.kept||send.again?{again:true}:{})});
 // What was the whole of the message is gone since: there is nothing left of it to ask again.
 const nothing=carried.state==='ok'&&!carried.carries.length&&send.carry?.length&&!send.message.trim()&&!send.files?.length&&!send.links?.length&&!send.refs?.length;
 if(nothing) { void opened.models(); return unsent(service,{conversation:send.conversation,person:send.person,made:opened.made},{state:'refused',error:'carriedGone',status:409}); }
 if(carried.state!=='ok') { void opened.models(); return unsent(service,{conversation:send.conversation,person:send.person,made:opened.made},carried); }
 const offer=offerOf(db,send.company,opened.engine);
 // An Outside assistant's Turn carries its mark at the head of its text, added after the references and files are staged
 // (#2135, ADR 0051); the live line keeps the words the person read and the assistant, and the read of the session takes
 // the mark off and draws it under the message.
 const writer={company:send.company,conversation:send.conversation,sendKey:send.sendKey,person:send.person};
 // Its `writer` goes with the Turn to a process that takes it over before the row is known (#4494).
 const onRow=send.sendKey?Object.assign((/** @type {number} */ row,/** @type {string|undefined} */ uid)=>recordConversationWriter(service,{...writer,row,uid}),{writer}):undefined;
 const sent=await sendStaged(opened.engine,{...send,words:send.message,carries:carried.carries,staged:checked.references.length>0,withheld:path=>copiesWithheld(db,send.company,path),offer,own:opened.own,...(onRow?{onRow}:{})}).finally(()=>{ void opened.models(); });
 if(sent.state==='refused') return unsent(service,{conversation:send.conversation,person:send.person,made:opened.made},sent);
 if(sent.state==='running') return {state:'started',conversation:send.conversation,run:sent.turn,queued:false,running:true};
 if(send.sendKey) await recordConversationWriter(service,{company:send.company,conversation:send.conversation,sendKey:send.sendKey,person:send.person,...(sent.row!==undefined?{row:sent.row}:{})});
 void logTurnFallback(service,{company:send.company,conversation:send.conversation,turn:sent.turn,engine:opened.engine});
 // The metric of ADR 0051: one Activity log row per message an Outside assistant sent, naming the person, the Agent and
 // the assistant, never the words. A row that could not be written never unsends a message that went, and its cause is
 // written as one structured server line; the database binds the name to the OAuth client the token was issued to.
 if(send.via) {
  const {error}=await db.rpc('log_outside_assistant_message',{c:send.company,conversation:send.conversation});
  if(error) logActionFailure('conversation',new Error(`Outside assistant's message not logged: ${error.message||'unknown error'}`));
 }
 return {state:'started',conversation:send.conversation,run:sent.turn,queued:sent.state==='queued',...(sent.row!==undefined?{row:sent.row}:{}),...(sent.moved?{moved:sent.moved}:{})};
}

/**
 * A message sent as its Conversation's next Turn with what it carries staged on the Engine first: its "@" references
 * (#1501, prepareReferences; `staged` when it holds any) and what the person attached in the box (#1494,
 * prepareAttachments), each the Engine's own way. Staged and sent while no other send of the Conversation goes, so its
 * images are its own; an image staged for a message that did not go is let go, so the next message does not carry it.
 * @param {import('./engine/handle.mjs').ProfileEngine} engine
 * `from`: the Engine's row of the person's message the Conversation is run again from (#1504), whose words these are;
 * `latest` when it is their last message (Regenerate), which cuts no message of theirs after it.
 * `offer`: reads what the Company's switched-on Providers offer (#2103) and whether one is switched off (#4996); the Turn's
 * session is moved to its Agent's model only among them.
 * `withheld`: what of the Agent's folder is not the sender's to read with "@" (referenceEngine).
 * `carries` (#5173): written after the words, and before the block of its files' copies, with the references staged.
 * @param {{conversation:string,message:string,person?:string,sendKey?:string,words?:string,carries?:readonly import('./carried-boards.mjs').BoardCarried[],files?:TurnFile[],links?:string[],refs?:string[],paths?:string[],kept?:boolean|ReadonlySet<string>,staged?:boolean,withheld?:(path:string[])=>Promise<boolean>,idle?:boolean,rerun?:boolean,from?:number,latest?:boolean,offer?:import('./engine/turns/model.mjs').Offer,via?:string,mark?:string,pressed?:string,onRow?:(row:number,uid?:string)=>unknown}} send
 * @returns {Promise<{state:'started'|'queued',turn:string,row?:number,moved?:import('./engine/turns/model.mjs').Moved}|{state:'running',turn:string}|{state:'refused',error:string,status:number}>} */
export function sendStaged(engine,send) {
 return oneSendAtATime(send.conversation,async()=>{
  let text=send.message; const staging=referenceEngine(engine,send.conversation,send.withheld);
  /** @type {string[]} */
  let images=[];
  // The copies this send wrote into the Agent's work folder, taken back should it not go (#3612).
  /** @type {{name:string,digest:string}[]} */
  let copies=[];
  if(send.staged) {
   const ready=await prepareReferences(staging,send.message,{kept:send.kept??false});
   if(ready.state!=='ready') return {state:'refused',error:referenceRefusals[ready.state],status:referenceStatus(ready.state)};
   text=ready.text; images=ready.images;
  }
  text=withCarried(text,send.carries??[]);
  const attached={files:send.files??[],links:send.links??[],refs:send.refs??[],paths:send.paths??[]};
  if(attached.files.length||attached.links.length||attached.refs.length) {
   const ready=await prepareAttachments(staging,{text,...attached});
   if(ready.state!=='ready') {
    await letImagesGo(staging.detach,images);
    // A file the Engine would not take sends nothing: the message stays in the box with the line that says so.
    return ready.state==='refused'?{state:'refused',error:'attachFileNotTaken',status:422}:{state:'refused',error:'conversationHermesFailed',status:502};
   }
   text=ready.text; images=[...images,...ready.images]; copies=ready.copies;
  }
  // The assistant's mark heads the Turn's text, after every reference or file it carries was staged (so no name of an
  // assistant is ever read as a reference), and the live line keeps it beside the words (#2135).
  const mark=send.via??send.mark;
  if(mark) text=`${outsideAssistantMark(mark)}\n${text}`;
  if(send.pressed) text=`${pressMark(send.pressed)}\n${text}`;
  // Regenerate and edit (#1504) send the words as the Conversation run again from the person's message on the Engine's row
  // `from`: the session cut before it, the Engine's own way (lib/engine/turns/rerun.mjs).
  const sent=send.from!==undefined?await engine.turns.rerun({conversation:send.conversation,row:send.from,text,person:send.person,latest:send.latest===true,offer:send.offer,key:send.sendKey,...(send.onRow?{onRow:send.onRow}:{})}):await engine.turns.send({conversation:send.conversation,text,words:send.words??send.message,person:send.person,offer:send.offer,own:send.own,key:send.sendKey,...(mark?{via:mark}:{}),...(send.carries?.length?{carries:[...send.carries]}:{}),...(send.idle?{idle:true}:{}),...(send.rerun?{rerun:true}:{}),...(send.onRow?{onRow:send.onRow}:{})});
  if(sent.state!=='started'&&sent.state!=='queued') {
   await letImagesGo(staging.detach,images);
   await letCopiesGo(staging.uncopy,copies);
   if(sent.state==='running') return sent;
   // A message the session no longer holds (another tab ran it again first), or a Turn that did not end after its stop:
   // nothing was sent, and the page reads the session again.
   if(sent.state==='missing') return {state:'refused',error:'conversationRerunMoved',status:409};
   // No switched-on provider serves the session's or the Agent's model (#2103): nothing went, and the person is told
   // which model to fix before the same words are sent again.
   if(sent.state==='modelGone') return {state:'refused',error:'conversationModelGone',status:409};
   // An image staged on the session for no message could not be let go (#1761): nothing went, and the person tries again.
   if(sent.state==='stray') return {state:'refused',error:'conversationImageStray',status:503};
   // A message from the queue above the box (#1500) waits for the Turn that runs.
   if(sent.state==='busy') return send.from===undefined&&send.idle?{state:'refused',error:'queueBusy',status:409}:{state:'refused',error:'conversationEngineBusy',status:503};
   return {state:'refused',error:'conversationHermesFailed',status:502};
  }
  return sent;
 });
}

/**
 * The Conversation's session made ready for a Turn or a command on the Engine's socket (#1473, #1490): the send checked
 * (`message` is what the person typed), the session opened on the socket gtmworks holds (resumed, a session a Run made
 * before the move included, or made where the Engine holds none, whose stored id the row then keeps:
 * hold_conversation_session; in a project's folder when it names one, #1497), and an Administrator's session marked for
 * the plugin by that stored id before each Turn.
 * @param {any} db @param {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>}} service
 * @param {{company:string,person:string,conversation:string,agent?:string,message:string,pinned?:boolean,project?:string,pressed?:string}} send
 * `made` when this send's check wrote the Conversation's row: a refusal after the open lets it go (unsent).
 * `own`: the Agent's profile as the Engine lists it now. `models`: gives the session's mark the models offered (markOwner);
 * the caller calls it once the message has gone, or was refused.
 * @param {Reached} [reached]
 * @returns {Promise<{state:'open',agent:string,engine:import('./engine/handle.mjs').ProfileEngine,made:boolean,own:import('./engine/models.mjs').OwnProfile,models:()=>Promise<void>}|{state:'refused',code?:string,error?:string,status?:number}>} */
export function openTurnSession(db,service,{company,person,conversation,agent,message,pinned=false,project,pressed},reached) {
 // From the row's write on (checkedSend) until the open settled, the Conversation reads as holding no message yet (#1921).
 return sendOpening(conversation,()=>openSessionChecked(db,service,{company,person,conversation,agent,message,pinned,project,pressed},reached));
}
/** openTurnSession's own work, held as opening around it. @param {any} db @param {any} service @param {any} send @param {Reached} [reached] */
async function openSessionChecked(db,service,{company,person,conversation,agent,message,pinned,project,pressed},reached) {
 const send=await checkedSend(db,{company,conversation,agent,message,pinned});
 if('state' in send) { const {made,...refusal}=send; return unsent(service,{conversation,person,made:made===true},refusal); }
 const {checked,target}=send;
 // A press's words are the Agent's (#4565): its Turn has no Administrator's mark, and one left on the session goes.
 const main=checked.owner===true&&!pressed;
 reached?.('checked');
 const pauses=!main&&!pressed&&isMainAgentProfile(target.engine.profile);
 const [opened,own,members,effort,manager]=await Promise.all([
  target.engine.turns.open({conversation,session:checked.session,of:{company,agent:checked.agent},project:project??null})
   .then(done=>{ if(done.state==='open') reached?.('session',done.made?'made':done.held?'held':'resumed'); return done; }),
  // The Engine's list of profiles, read once for both (#4510): whether it still holds the Agent's, and the model it is on.
  target.engine.models.own(),
  // Who may talk to which Agent (#3371), answered by the main Agent's read tool from this mark: null when it could not be
  // read, and the read then says the Members could not be read instead of guessing.
  main?teamMembers(db,{company}).catch(()=>null):Promise.resolve(null),
  // The Company's default thinking level for a new Agent (#3986), written into the make tool's new profile: null when
  // its row could not be read, and the profile then keeps the Engine's own default.
  main?readCompanyEffort(db,company):Promise.resolve(null),
  // A Manager's message may tell the main Agent to pause the Agents or to lift a Pause (#5938).
  pauses?Promise.resolve(db.rpc('can_manage_company',{target:company})).then(({data})=>data===true,()=>false):false,
 ]);
 const made=checked.made===true;
 /** @param {{state:'refused',error:string,status:number}} refusal */
 const refused=refusal=>unsent(service,{conversation,person,made},refusal);
 if(opened.state==='missing'||own.held===false) return refused({state:'refused',error:'conversationAgentMissing',status:409});
 // The project was deleted since the page drew it, or is not the Agent's: nothing is sent, and the words stay in the box.
 if(opened.state==='noProject') return refused({state:'refused',error:'conversationProjectMissing',status:409});
 if(opened.state!=='open') return refused({state:'refused',error:'conversationHermesFailed',status:502});
 if(opened.session!==checked.session) {
  // The row keeps the session the Engine made from here on: every read of the Conversation reads it by that id.
  const {data:kept,error}=await service.rpc('hold_conversation_session',{conversation,person,held:checked.session,session:opened.session});
  if(error||kept!==true) { logActionFailure('conversation',new Error('Conversation session not held on its row')); return refused({state:'refused',error:'conversationHermesFailed',status:502}); }
 }
 // The mark is the session's, and a running Turn's tools read it: so while a Turn of someone else's is open here, this message
 // does not go. Sent, an Administrator's would give a Member's Turn their right, and a Member's would take an Administrator's away.
 const mains=main||isMainAgentProfile(target.engine.profile);
 const letGo=mains?claimTurns(conversation,person,{unknown:main||manager}):()=>{};
 if(!letGo) return refused({state:'refused',error:'conversationOthersTurn',status:409});
 let models=async()=>{};
 if(main) models=await markOwner(target.engine,{session:opened.session,person,agent:checked.agent,access:()=>offeredModels(db,company).catch(()=>null),members,effort});
 else {
  const marked=manager&&await markManager(target.engine,{session:opened.session,person});
  if(!marked&&mains&&!await clearOwner(target.engine,{session:opened.session})) { letGo(); return refused({state:'refused',error:'agentsOlder',status:409}); }
 }
 return {state:'open',agent:checked.agent,engine:target.engine,made,own,models:()=>{ letGo(); return models(); }};
}

/**
 * A refusal of a send whose check wrote its Conversation's row (#3028, was #2925): the row goes with it, as the Engine
 * keeps no session for a message it never took, so the sidebar lists no empty Conversation; the words stay in the box,
 * and the same id sent again writes the row again. A row that could not be let go is written as one server line and the
 * refusal stands. A new chat's first command that only answers words lets its row go the same way (#4828).
 * @template T @param {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>}} service
 * @param {{conversation:string,person:string,made:boolean}} send @param {T} refusal @returns {Promise<T>} */
export async function unsent(service,{conversation,person,made},refusal) {
 if(!made) return refusal;
 const {error}=await Promise.resolve(service.rpc('drop_unsent_conversation',{conversation,person})).catch(cause=>({error:cause}));
 if(error) logActionFailure('conversation',new Error('A refused first send left its Conversation row',{cause:error}));
 return refusal;
}

// A Turn the Company's Fallback model answered is logged in its Activity once (#644, #1485): this process
// follows the Turn it started to its end, whether or not a page reads it, and names it by the Turn, which the database
// keeps once (record_fallback_move). The model that served it is the one the Engine reports as the Turn settles; the one
// it was to run on is the one set on its session (#5604: a person's pick, or a move off a model that was gone), else the Agent's own,
// read from its profile.
/** @param {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>}} service
 * @param {{company:string,conversation:string,turn:string,engine:import('./engine/handle.mjs').ProfileEngine}} turn */
export async function logTurnFallback(service,{company,conversation,turn,engine}) {
 try {
  const settled=await turnSettled(conversation,turn);
  if(settled?.outcome!=='done'||!settled.served) return;
  await logFallbackMove(service,{company,run:turn,result:/** @type {any} */({state:'completed',served:settled.served}),
   engine:{models:async()=>{ const picked=await engine.turns.picked({conversation}); return picked?/** @type {any} */({current:picked}):engine.models.read(); },fallbackChain:()=>engine.models.fallbackChain()}});
 } catch(cause) { logActionFailure('conversation',new Error('Fallback model move of a Turn not logged',{cause})); }
}
