import { agentEngine, companyEngine, sendOpening, turnSettled } from './engine/handle.mjs';
import { logFallbackMove } from './fallback-model.mjs';
import { mentionedAgent } from './composer-mentions.mjs';
import { imageInput, noteInstructions } from './run-parts.mjs';
import { logActionFailure } from './diagnostics.mjs';
import { answeringOpening, openingFor } from './lead-opening.mjs';
import { readModelAccess } from './provider-models.mjs';
import { checkReferences, letImagesGo, oneSendAtATime, prepareAttachments, prepareReferences, referenceEngine, referenceRefusals, referenceStatus } from './conversation-references.mjs';

// How long a send the Engine answers "retry" for is asked again before it is left in the box as not sent (#877).
const busyFor=8000;

/** The Company's offered Provider and model list, as the settings pickers read it (#1134), for the plugin's settings
 * tool to refuse a model outside it. Null when it could not be read now, which the tool answers with that reason; an
 * empty list is a Company with no Provider, as the screens show no choices.
 * @param {any} db @param {string} company @returns {Promise<{provider:string,models:string[]|null}[]|null>} */
async function offeredModels(db,company) {
 const engine=await companyEngine(company,{reader:db});
 if(!engine) return null;
 const found=await readModelAccess(db,{company,engine});
 if(!found) return null;
 return found.entries.flatMap(entry=>typeof entry?.provider==='string'
  ?[{provider:entry.provider,models:Array.isArray(entry.models)?entry.models:null}]:[]);
}

/** @typedef {{state:'started',conversation:string,run?:string,queued:boolean,row?:number,again?:boolean}|{state:'refused',code?:string,error?:string,status?:number}} ConversationStart */

/** @typedef {{agent:string,session:string,note:string|null,owner?:boolean,opening?:{owner:string|null,language:string|null,lead:string,company:string|null}}} CheckedSend */
// A send checked on the server before the Engine is asked, for a Run and a Turn alike: the Agent it goes to (a new
// Conversation's first message that calls another Agent the sender sees goes to that Agent, #153), the database's
// check of it (start_engine_conversation: an active Member, not a Viewer, their own Conversation, an Agent they may
// talk to; a new Conversation's row is written then), and the Agent's profile on its Engine.
// A send in one of the chosen Agent's projects (#1497), or a command checked against the chosen Agent's catalogue (#1490),
// stays with that Agent (`pinned`): naming another Agent in the message does not move it.
/** @param {any} db @param {{company:string,conversation:string,agent?:string,message:string,pinned?:boolean}} send
 * @returns {Promise<{checked:CheckedSend,target:{engine:import('./engine/handle.mjs').ProfileEngine}}|{state:'refused',code?:string,error?:string,status?:number}>} */
async function checkedSend(db,{company,conversation,agent:chosen,message,pinned=false}) {
 let agent=chosen??null;
 if(chosen&&!pinned) agent=mentionedAgent(message,(await db.from('hermes_agents').select('id,name,is_default').eq('company_id',company)).data||[])||chosen;
 if(!agent) agent=(await db.from('hermes_agents').select('id').eq('company_id',company).eq('is_default',true).maybeSingle()).data?.id??null;
 const {data:opened,error}=await db.rpc('start_engine_conversation',{c:company,conversation,agent,message});
 if(error) return {state:'refused',code:error.code};
 /** @type {CheckedSend} */
 const checked=opened;
 const target=await agentEngine(db,{company,agent:checked.agent,presence:true});
 if(target.state==='profileMissing') return {state:'refused',error:'conversationAgentMissing',status:409};
 if(target.state==='missing') return {state:'refused',error:'conversationNotFound',status:404};
 if(target.state!=='found') return {state:'refused',error:'conversationHermesFailed',status:502};
 return {checked,target};
}

// The main Agent's Conversation is marked for its team tools and for App sign-ins, with the Company's offered models the
// settings tool chooses from; another Agent's for App sign-ins alone (#885, #1133): only the main Agent manages the team.
// A mark the Engine did not take sends the message all the same: the tool then refuses, and the Agent says why.
/** @param {import('./engine/handle.mjs').ProfileEngine} engine @param {{session:string,person:string,main:boolean,access:{provider:string,models:string[]|null}[]|null}} mark */
async function markOwner(engine,{session,person,main,access}) {
 const tools=main?['make','connections']:['connections'];
 const marked=await engine.plugin.markOwner({session,person,tools,
  ...(Array.isArray(access)?{access}:{}),...(main&&access===null?{unread:true}:{})}).catch(()=>({state:'unreachable'}));
 if(marked.state!=='marked') logActionFailure('conversation',new Error(`Owner session not marked for the main Agent's plugin: ${marked.state}`));
}

// Whether a Company's private Conversations run their Turns on the Engine's socket (#1473, ADR 0046 item 7): the switch
// the install owner turns on for the test Company first. Read with the reader's own session, which reads only a Company
// they are a Member of; one it cannot read is off, as every Company is until it is turned on.
/** @param {any} db @param {string} company @returns {Promise<boolean>} */
export async function turnsOnSocket(db,company) {
 const {data}=await db.from('companies').select('conversation_socket').eq('id',company).maybeSingle();
 return data?.conversation_socket===true;
}

// The answers of the sends this process took as Turns, by their send key, for a few minutes: the same send asked again
// (an answer lost on its way to the page, a Try again with the same key) answers the Turn it started, never a second,
// marked `again` so the page knows its message was taken already and may be drawn from the session (#1500).
/** @type {Map<string,{at:number,answer:Promise<ConversationStart>}>} */
const turnSends=/** @type {any} */(globalThis)[Symbol.for('gtmworks.turnSends')]??=new Map();
const turnSendLife=10*60*1000;

// A person's message in their Conversation as one Turn on the Engine's own chat socket (#1473, ADR 0046): the send is
// checked as a Run's is, the Conversation's session opened on the socket gtmworks holds (resumed, a session a Run made
// included, or made where the Engine holds none, whose stored id the row then keeps: hold_conversation_session), an
// Administrator's session marked for the plugin by that stored id as before each Run, and the message sent. A message
// sent while a Turn runs is queued by the Engine and runs after it (`queued`). `run` names the Turn, as the
// Conversation's live read names it. Nothing of the message is stored in gtmworks.
// shortcut: a Turn carries no member's note and no opening of the main Agent's yet: the socket's turn takes no
// instructions (#1473 notes it for Omar).
// What the person referenced with "@" (#1501) is checked before anything is opened: a path outside the Agent's own work
// folder, and `@git:`, `@diff` or `@staged`, refuse the send with the words left in the box. Each file, folder and image
// is then read in the Work sandbox and staged on the Engine for this Turn (lib/conversation-references.mjs).
// What the person attached in the box (#1494) goes with it the same way, through the same staging (prepareAttachments):
// sent once and kept nowhere here; the route checked it first (lib/attachments.mjs turnFilesProblem, attachedLink).
// `refs` are the references a message sent again already carried, read from its own row (lib/conversation-send.ts).
/** @typedef {{name:string,type:string,body:Uint8Array}} TurnFile */
/** @param {any} db @param {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>}} service
 * A new Conversation's first message may name one of its Agent's projects (`project`, #1497): its session is made in the
 * project's folder, where the Agent then works. A Conversation whose session is made already keeps its folder.
 * `kept`: the message is the Conversation's own unanswered one, sent again (Try again), whose staged files stay as named.
 * `idle` (#1500): a message from the queue above the box is refused while a Turn runs (`queueBusy`, 409): it waits for it.
 * `again` (#1500): the queue's hand-off asked again under its key, its first asking's answer lost. A key known here is
 * answered with the Turn it started. An unknown one is never sent: the first asking may still be on its way, or have
 * been taken before a restart or before its key was let go, and nothing can rule that out, as the Engine's socket carries
 * no key. It is refused as unknown (`queueUnknown`, 409), for its person to send again or delete.
 * `from`: the Conversation is run again from the person's message on that Engine row (#1504, Regenerate and edit).
 * @param {{company:string,person:string,conversation:string,agent?:string,message:string,sendKey:string,files?:TurnFile[],links?:string[],refs?:string[],project?:string,kept?:boolean|ReadonlySet<string>,idle?:boolean,again?:boolean,from?:number,latest?:boolean}} send
 * @returns {Promise<ConversationStart>} */
export function startConversationTurn(db,service,send) {
 const key=`${send.conversation}:${send.sendKey}`;
 for(const [held,{at}] of turnSends) if(Date.now()-at>turnSendLife) turnSends.delete(held);
 const kept=turnSends.get(key);
 if(kept) return kept.answer.then(done=>done.state==='started'?{...done,again:true}:done);
 if(send.again) return Promise.resolve({state:'refused',error:'queueUnknown',status:409});
 const answer=turnOf(db,service,send);
 turnSends.set(key,{at:Date.now(),answer});
 // A refused send leaves nothing started: the same key may be sent again.
 void answer.then(done=>{ if(done.state!=='started') turnSends.delete(key); },()=>turnSends.delete(key));
 return answer;
}
/** @param {any} db @param {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>}} service
 * @param {{company:string,person:string,conversation:string,agent?:string,message:string,files?:TurnFile[],links?:string[],refs?:string[],project?:string,kept?:boolean|ReadonlySet<string>,idle?:boolean,from?:number,latest?:boolean}} send
 * @returns {Promise<ConversationStart>} */
function turnOf(db,service,send) {
 // Held as opening from the row's write until the message went (#1921): a session the open made reads as holding nothing
 // yet all that time, and a send refused leaves it the Engine's to answer.
 return sendOpening(send.conversation,()=>sentTurn(db,service,send));
}
/** turnOf's own work, held as opening around it. @param {any} db @param {any} service @param {any} send @returns {Promise<ConversationStart>} */
async function sentTurn(db,service,send) {
 // A project is an Agent's own: a send naming one names its Agent too.
 if(send.project&&!send.agent) return {state:'refused',error:'conversationFailed',status:400};
 const checked=checkReferences(send.message,{kept:send.kept??false});
 if(checked.state!=='ok') return {state:'refused',error:referenceRefusals[checked.state],status:400};
 const opened=await openTurnSession(db,service,{...send,pinned:!!send.project});
 if(opened.state!=='open') return opened;
 const sent=await sendStaged(opened.engine,{...send,staged:checked.references.length>0});
 if(sent.state==='refused') return sent;
 void logTurnFallback(service,{company:send.company,conversation:send.conversation,turn:sent.turn,engine:opened.engine});
 return {state:'started',conversation:send.conversation,run:sent.turn,queued:sent.state==='queued',...(sent.row!==undefined?{row:sent.row}:{})};
}

/**
 * A message sent as its Conversation's next Turn with what it carries staged on the Engine first: its "@" references
 * (#1501, prepareReferences; `staged` when it holds any) and what the person attached in the box (#1494,
 * prepareAttachments), each the Engine's own way. Staged and sent while no other send of the Conversation goes, so its
 * images are its own; an image staged for a message that did not go is let go, so the next message does not carry it.
 * @param {import('./engine/handle.mjs').ProfileEngine} engine
 * `from`: the Engine's row of the person's message the Conversation is run again from (#1504), whose words these are;
 * `latest` when it is their last message (Regenerate), which cuts no message of theirs after it.
 * @param {{conversation:string,message:string,files?:TurnFile[],links?:string[],refs?:string[],kept?:boolean|ReadonlySet<string>,staged?:boolean,idle?:boolean,from?:number,latest?:boolean}} send
 * @returns {Promise<{state:'started'|'queued',turn:string,row?:number}|{state:'refused',error:string,status:number}>} */
export function sendStaged(engine,send) {
 return oneSendAtATime(send.conversation,async()=>{
  let text=send.message; const staging=referenceEngine(engine,send.conversation);
  /** @type {string[]} */
  let images=[];
  if(send.staged) {
   const ready=await prepareReferences(staging,send.message,{kept:send.kept??false});
   if(ready.state!=='ready') return {state:'refused',error:referenceRefusals[ready.state],status:referenceStatus(ready.state)};
   text=ready.text; images=ready.images;
  }
  const attached={files:send.files??[],links:send.links??[],refs:send.refs??[]};
  if(attached.files.length||attached.links.length||attached.refs.length) {
   const ready=await prepareAttachments(staging,{text,...attached});
   if(ready.state!=='ready') {
    await letImagesGo(staging.detach,images);
    // A file the Engine would not take sends nothing: the message stays in the box with the line that says so.
    return ready.state==='refused'?{state:'refused',error:'attachFileNotTaken',status:422}:{state:'refused',error:'conversationHermesFailed',status:502};
   }
   text=ready.text; images=[...images,...ready.images];
  }
  // Regenerate and edit (#1504) send the words as the Conversation run again from the person's message on the Engine's row
  // `from`: the session cut before it, the Engine's own way (lib/engine/turns/rerun.mjs).
  const sent=send.from!==undefined?await engine.turns.rerun({conversation:send.conversation,row:send.from,text,latest:send.latest===true}):await engine.turns.send({conversation:send.conversation,text,...(send.idle?{idle:true}:{})});
  if(sent.state!=='started'&&sent.state!=='queued') {
   await letImagesGo(staging.detach,images);
   // A message the session no longer holds (another tab ran it again first), or a Turn that did not end after its stop:
   // nothing was sent, and the page reads the session again.
   if(sent.state==='missing') return {state:'refused',error:'conversationRerunMoved',status:409};
   // A message from the queue above the box (#1500) waits for the Turn that runs.
   if(sent.state==='busy') return send.from===undefined&&send.idle?{state:'refused',error:'queueBusy',status:409}:{state:'refused',error:'conversationEngineBusy',status:503};
   return {state:'refused',error:'conversationHermesFailed',status:502};
  }
  return sent;
 });
}

/**
 * The Conversation's session made ready for a Turn or a command on the Engine's socket (#1473, #1490): the send checked
 * as a Run's is (`message` is what the person typed), the session opened on the socket gtmworks holds (resumed, a
 * session a Run made included, or made where the Engine holds none, whose stored id the row then keeps:
 * hold_conversation_session; in a project's folder when it names one, #1497), and an Administrator's session marked for the plugin by that stored id as before each Run.
 * @param {any} db @param {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>}} service
 * @param {{company:string,person:string,conversation:string,agent?:string,message:string,pinned?:boolean,project?:string}} send
 * @returns {Promise<{state:'open',agent:string,engine:import('./engine/handle.mjs').ProfileEngine}|{state:'refused',code?:string,error?:string,status?:number}>} */
export function openTurnSession(db,service,{company,person,conversation,agent,message,pinned=false,project}) {
 // From the row's write on (checkedSend) until the open settled, the Conversation reads as holding no message yet (#1921).
 return sendOpening(conversation,()=>openSessionChecked(db,service,{company,person,conversation,agent,message,pinned,project}));
}
/** openTurnSession's own work, held as opening around it. @param {any} db @param {any} service @param {any} send */
async function openSessionChecked(db,service,{company,person,conversation,agent,message,pinned,project}) {
 const send=await checkedSend(db,{company,conversation,agent,message,pinned});
 if('state' in send) return send;
 const {checked,target}=send;
 const [opened,owner,access]=await Promise.all([
  target.engine.turns.open({conversation,session:checked.session,of:{company,agent:checked.agent},project:project??null}),
  checked.owner===true?Promise.resolve(true):db.rpc('is_company_owner',{c:company}).then((/** @type {any} */ answer)=>answer.data===true,()=>false),
  checked.owner===true?offeredModels(db,company).catch(()=>null):Promise.resolve(null),
 ]);
 if(opened.state==='missing') return {state:'refused',error:'conversationAgentMissing',status:409};
 // The project was deleted since the page drew it, or is not the Agent's: nothing is sent, and the words stay in the box.
 if(opened.state==='noProject') return {state:'refused',error:'conversationProjectMissing',status:409};
 if(opened.state!=='open') return {state:'refused',error:'conversationHermesFailed',status:502};
 if(opened.session!==checked.session) {
  // The row keeps the session the Engine made from here on: every read of the Conversation reads it by that id.
  const {data:kept,error}=await service.rpc('hold_conversation_session',{conversation,person,held:checked.session,session:opened.session});
  if(error||kept!==true) { logActionFailure('conversation',new Error('Conversation session not held on its row')); return {state:'refused',error:'conversationHermesFailed',status:502}; }
 }
 if(owner) await markOwner(target.engine,{session:opened.session,person,main:checked.owner===true,access});
 return {state:'open',agent:checked.agent,engine:target.engine};
}

// A Turn the Company's Fallback model answered is logged in its Activity once (#644, #1485), as a Run is: this process
// follows the Turn it started to its end, whether or not a page reads it, and names it by the Turn, which the database
// keeps once (record_fallback_move). The model that served it is the one the Engine reports as the Turn settles; the one
// it was to run on is the Agent's own, read from its profile (a Turn names no model of its own).
/** @param {{rpc:(name:string,args:object)=>PromiseLike<{data?:unknown,error:unknown}>}} service
 * @param {{company:string,conversation:string,turn:string,engine:import('./engine/handle.mjs').ProfileEngine}} turn */
export async function logTurnFallback(service,{company,conversation,turn,engine}) {
 try {
  const settled=await turnSettled(conversation,turn);
  if(settled?.outcome!=='done'||!settled.served) return;
  await logFallbackMove(service,{company,run:turn,result:/** @type {any} */({state:'completed',served:settled.served}),
   engine:{models:()=>engine.models.read(),fallbackChain:()=>engine.models.fallbackChain()}});
 } catch(cause) { logActionFailure('conversation',new Error('Fallback model move of a Turn not logged',{cause})); }
}

// A person's message in their Conversation becomes one Run on its Engine session (#876, ADR 0033 item 1): checked on the
// server (start_engine_conversation: an active Member, not a Viewer, their own Conversation, an Agent they may talk to), a
// new Conversation's row written first on a session id the database chooses, then one Run started on that session with
// the message and its images, the sender's own note as its instructions, and the send key as its idempotency key. The row
// then holds the Run's id until its end is seen (app/api/conversation-live). Nothing of the message is stored in
// gtmworks: who wrote it is the row's person, the signed-in one of `db`, as the Engine's session keeps no author (ADR
// 0033). A new Conversation's first message that calls another Agent the sender sees goes to that Agent (#153).
// `service` is a service-role client: only the server holds the Run it started on the row (hold_conversation_run).
// The Run names no model: a Conversation runs on its Agent's model, set in the Agent's settings (#1095). The Conversation
// the main Agent opened (lib/lead-opening.mjs) tells its first Run the opening, in the sender's language: the first is the
// one whose session the Engine does not hold yet, so a send asked again keeps it.
// The app's route (lib/conversation-send.ts) and the install's proofs (scripts/check-install-*.mjs) both send through it.
/** @param {any} db @param {{rpc:(name:string,args:object)=>PromiseLike<{error:unknown}>}} service
 * @param {{company:string,person:string,conversation:string,agent?:string,message:string,sendKey:string,images?:{content_type:string,base64:string}[]}} send
 * @returns {Promise<ConversationStart>} */
export async function startConversationRun(db,service,{company,person,conversation,agent:chosen,message,sendKey,images=[]}) {
 const send=await checkedSend(db,{company,conversation,agent:chosen,message});
 if('state' in send) return send;
 const {checked,target}=send;
 const opening=checked.opening?answeringOpening(openingFor(checked.opening)):null;
 // A person's images go in the Run's input (#880), each the image part the Engine reads, as base64 of its own bytes;
 // the route checked their kind, count and size before anything was sent. The Engine keeps them in the session, and
 // the Conversation reads them back from there: gtmworks keeps no copy.
 const input=images.length?imageInput(message,images):message;
 /** @param {boolean} told */
 const startOf=told=>{
  const instructions=[noteInstructions(checked.note),told?opening?.instructions:undefined].filter(Boolean).join('\n\n');
  return {session:checked.session,input,...(instructions?{instructions}:{}),...(told&&opening?{history:opening.history}:{}),idempotencyKey:`${conversation}:${sendKey}`};
 };
 // The first Run is the one whose session the Engine does not hold yet; an Engine that cannot say leaves the words in
 // the box, so the first answer is never sent without the opening. The providers the plugin's settings tool may choose
 // from are read beside it, so an Administrator's message does not wait on them in turn.
 const [sessionHeld,access]=await Promise.all([
  opening?target.engine.sessions.held(checked.session):'found',
  checked.owner===true?offeredModels(db,company).catch(()=>null):Promise.resolve(null),
 ]);
 if(sessionHeld==='unreachable') return {state:'refused',error:'conversationHermesFailed',status:502};
 const told=sessionHeld==='missing';
 // The same send key is the same Run: a start whose answer was lost is asked again with it, which replays that Run, a
 // few times; one still unknown is refused, and the person's Try again (the same key) replays it rather than start another.
 // The Engine answering "retry" (#877: it runs as many Runs at once as it takes) is asked again when it says, for a short
 // time (busyFor), then refused as busy; a session whose queue is full is refused at once. Neither made a Run.
 // An active Owner's Conversation is marked as an Owner's for the plugin, whichever Agent it is with (`owner` is set only
 // for the main Agent), through the plugin's own route with the Engine's key: the main Agent's team tools make an Agent
 // or change an Agent's setting in this Run (#885, #1134), and Hermes's connections tool starts an App's sign-in only in
 // a session an Administrator asked in (#1133). The mark has a short life and is set again before each Run. A mark the
 // Engine did not take sends the message all the same: the tool then refuses, and the Agent says why.
 const owner=checked.owner===true||await db.rpc('is_company_owner',{c:company}).then(answer=>answer.data===true,()=>false);
 if(owner) await markOwner(target.engine,{session:checked.session,person,main:checked.owner===true,access});
 let start=startOf(told);
 const began=Date.now(); let lost=false; let unsure=0;
 let run=await target.engine.sessions.send(start);
 // The Engine says the key was used with another body: a send asked again after its first answer was lost, which was
 // sent before the session held anything (with the opening). The other body it can have been replays its Run.
 const other=opening?startOf(!told):null;
 if(run&&typeof run==='object'&&run.state==='keyConflict'&&other&&JSON.stringify(other)!==JSON.stringify(start)) {
  start=other; run=await target.engine.sessions.send(start);
 }
 for(;;) {
  if(run===null||typeof run!=='object'||run.state==='keyConflict'||run.state==='queueFull') break;
  let wait;
  if(run.state==='busy') { wait=run.retryAfter*1000; if(Date.now()-began+wait>busyFor) break; }
  else { if(unsure>=3) break; lost||=run.state==='unknown'; wait=500*++unsure; }
  await new Promise(resolve=>setTimeout(resolve,wait));
  run=await target.engine.sessions.send({...start,retry:lost});
 }
 // A key the Engine still says was used with another body was admitted by an earlier start of this send, whose body
 // was made from names since changed (the Company's, the person's language): the message was sent, and its Run's reply
 // is the session's, read next. Leaving it in the box would refuse every Try again with the same key.
 if(run&&typeof run==='object'&&run.state==='keyConflict') return {state:'started',conversation,queued:false};
 if(typeof run!=='string') {
  // Once an answer was lost the Run may exist, so only Try again with the same key can say.
  if(!lost&&run?.state==='busy') return {state:'refused',error:'conversationEngineBusy',status:503};
  if(!lost&&run?.state==='queueFull') return {state:'refused',error:'conversationQueueFull',status:409};
  return {state:'refused',error:'conversationHermesFailed',status:502};
 }
 // A Run started while the row holds another may wait its turn in the Engine's queue: the Engine says whether it does,
 // and the page draws the message as waiting until its Run is followed.
 const {data:held}=await db.from('conversations').select('open_runs').eq('id',conversation).maybeSingle();
 const queued=(held?.open_runs??[]).some(/** @param {string} other */ other=>other!==run)&&await target.engine.sessions.queued(run).catch(()=>false);
 // The Run is on the Engine now; a row that could not take its id still gets the reply in the session, read on the next
 // open, so the send is not refused for it.
 const {error:unheld}=await service.rpc('hold_conversation_run',{conversation,person,run});
 if(unheld) logActionFailure('conversation',new Error('Open Run not held on its Conversation'));
 return {state:'started',conversation,run,queued};
}
