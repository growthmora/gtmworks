import { heldTool, inEngineWords, readAskedCall } from './asked-call.mjs';
import { chatOf } from './chats.mjs';
import { add } from './events.mjs';
import { signInAsked, signInMethods } from './sign-ins.mjs';
import { call, NotSent } from './socket.mjs';

// The Engine's requests a Turn waits on (#1484, #1753): a question or a Permission request, asked, answered and settled.
// Where each concern of the Conversation lives: docs/conversation-code.md.

// The Engine's own requests of a Turn (#1484): a question (`clarify`, one to five parts, each answered by its own
// clarify.lock, a skipped one by null, the last lock settling it) and a Permission request (`approval`, answered with
// approval.respond and the choice) are the Conversation's events too: asked, and settled with the answer, with the
// choice, or with none once the Engine stopped waiting (its `request.cancel`: its time limit, a stop, another surface).
// They are kept with the Turn whether or not a page reads it, so a person who opens the Conversation later answers them
// there; one the socket missed while it was away comes back with the playback (`open_requests`). Any other request of
// the Engine (a sudo, an API key, a window's read) is declined at once, so no Turn waits its time limit on it here.
// Read in the pinned Engine's code (tui_gateway/server_requests.py, methods_prompt.py, tools/clarify_batch.py), as Hermes
// Desktop's chat answers them (apps/desktop/src/components/assistant-ui/clarify/pending.tsx, store/prompts.ts).
// A Turn played back from its first event after this process started again (#1486) is asked its requests the same way:
// those still open come with `open_requests`, and one the Engine withdrew meanwhile is never asked.

/** @typedef {{qid:string,text:string,choices:string[],multiple:boolean}} AskedPart */
/** @typedef {'once'|'session'|'always'|'deny'} TurnChoice */
// `tool` (#5144): the tool whose call a rule of the Engine's holds, its arguments one to a line in `command`; `cut`: they are the
// Engine's own text, which stops before the end of the call.
// A box's `connected` (#4832): what the Engine says is connected or installed already, while the rest of the box still waits.
/** @typedef {{id:string,kind:'question',parts:AskedPart[]}|{id:string,kind:'permission',description:string,command:string,choices:TurnChoice[],keys:string[],tool?:string,cut?:true}|{id:string,kind:'box',apps:string[],skills:import('../skill-offers.mjs').SkillOffer[],plugins:import('../agent-plugin-offers.mjs').PluginOffer[],connected?:string[]}|{id:string,kind:'signIn',want:'login'|'code',site:string,origin:string}} TurnAsk */
// `by`: who answered, named for a Team chat's prompt answered in gtmworks (#2083), so every reader's card says it.
/** @typedef {({id:string,kind:'question',answers:(string|string[]|null)[],with?:(import('../../conversations').AnswerWith|null)[]}|{id:string,kind:'question',closed:true}|{id:string,kind:'permission',choice:TurnChoice}|{id:string,kind:'permission',expired:true}|{id:string,kind:'permission',closed:true}|{id:string,kind:'box',connected:string[]}|{id:string,kind:'box',closed:true}|{id:string,kind:'signIn',given:true}|{id:string,kind:'signIn',declined:true}|{id:string,kind:'signIn',late:true}|{id:string,kind:'signIn',closed:true})&{by?:string}} TurnSettled */

const text=value=>typeof value==='string'?value:'';
/** @type {TurnChoice[]} */
const permissionChoices=['once','session','always','deny'];
/** The Engine's own requests a person answers in gtmworks; any other is declined as it comes (#4494). */
export const answeredMethods=['approval','clarify',...signInMethods];
/** A request of the Engine as gtmworks reads it, or null for one nobody could answer here. @returns {TurnAsk|null} */
function askOf(method,params) {
 // The box that connects an App (#4561) or installs a Skill (#4563) or a plugin (#4564), read from the Engine's card by connections.mjs, which
 // also closes it.
 if(method==='box') return {id:'',kind:'box',apps:params.apps,skills:params.skills,plugins:params.plugins};
 // The box for a sign-in or a one-time code (#5402), given by sign-ins.mjs.
 if(signInMethods.includes(method)) return signInAsked(method,params);
 if(method==='clarify') {
  const parts=(Array.isArray(params?.questions)?params.questions:[]).slice(0,5).flatMap(part=>{
   const qid=text(part?.qid); const choices=Array.isArray(part?.choices)&&part.choices.every(choice=>typeof choice==='string')?part.choices:[];
   return qid&&/^[\w-]{1,64}$/.test(qid)&&text(part?.question).trim()?[{qid,text:text(part.question),choices,multiple:part?.multi_select===true}]:[];
  });
  return parts.length?{id:'',kind:'question',parts}:null;
 }
 const offered=Array.isArray(params?.choices)?params.choices:[];
 const choices=permissionChoices.filter(choice=>offered.includes(choice));
 // A request without once and deny, or with nothing to show, is not one a person can answer: its time limit refuses it.
 if(!choices.includes('once')||!choices.includes('deny')||!text(params?.request_id)||!text(params?.description).trim()&&!text(params?.command).trim()) return null;
 const keys=[...new Set([...(Array.isArray(params?.pattern_keys)?params.pattern_keys:[]),params?.pattern_key].filter(key=>typeof key==='string'&&key))];
 const asked={description:text(params.description),command:text(params.command)}; const tool=heldTool(asked);
 return {id:'',kind:'permission',...asked,choices,keys,...(tool?{tool}:{})};
}
// A request of the Engine the Turn now waits on, told once. A held tool's (#5144) is told with its whole call, once that is read
// (asked-call.mjs), or without it a moment later.
// `recovered` (#3225): asked back from the playback (`open_requests`), when this process may not hold the Turn's earlier
// requests, so a reader cannot count which of the Turn's questions it is.
export function asked(chat,frame,recovered=false) {
 const id=String(frame?.id??'');
 if(!/^[\w@-]{1,120}$/.test(id)||chat.requests.has(id)||chat.settledRequests.has(id)||!chat.turn) return;
 const ask=askOf(frame.method,frame.params);
 if(!ask) return;
 ask.id=id;
 const open={ask,turn:chat.turn,claimed:false,delivering:null,approval:text(frame.params?.request_id),reading:ask.kind==='permission'&&!!ask.tool,recovered};
 chat.requests.set(id,open);
 if(ask.kind!=='permission'||!ask.tool) { tell(chat,open); return; }
 void readAskedCall(chat.link.connection,open.approval,ask.tool,chat.team===true).then(command=>{
  // Settled meanwhile: told already.
  if(chat.requests.get(id)!==open) return;
  open.ask=command===null?inEngineWords(ask):{...ask,command};
  open.reading=false; tell(chat,open);
 });
}
const tell=(chat,open)=>add(chat,{turn:open.turn,kind:'asking',ask:open.ask,...(open.recovered?{recovered:true}:{})});
// What an open box has already (#4832), told as the same request once more, so each reader draws it over the one it holds.
export function boxMoved(chat,id,connected) {
 const open=chat.requests.get(id);
 if(open?.ask.kind!=='box'||connected.join()===(open.ask.connected??[]).join()) return;
 open.ask={...open.ask,connected};
 add(chat,{turn:open.turn,kind:'asking',ask:open.ask});
}
// A request that no longer waits, kept so it is never asked again (the last 200).
export function noLongerWaits(chat,id) {
 chat.settledRequests.add(id);
 if(chat.settledRequests.size>200) chat.settledRequests.delete(chat.settledRequests.values().next().value);
}
// A request settled, told once: with the answers or the choice this process delivered, or as no longer waited on.
export function settle(chat,id,how) {
 const open=chat.requests.get(id); if(!open) return;
 chat.requests.delete(id); noLongerWaits(chat,id); open.settled=how;
 // One settled while its call was read was not told yet, and nothing settles that was not asked.
 if(open.reading) tell(chat,{...open,ask:open.ask.kind==='permission'?inEngineWords(open.ask):open.ask});
 add(chat,{turn:open.turn,kind:'settled',settled:/** @type {TurnSettled} */({id,kind:open.ask.kind,...how})});
}

// Who answered a request already settled (#2083), told after it as the same settlement with the name: the name is known only
// once gtmworks kept it, and the request is settled first, so a Turn that ends meanwhile never closes an answered request.
/** @param {any} chat @param {string} turn @param {TurnSettled} settled */
export function namedSettle(chat,turn,settled) {
 add(chat,{turn,kind:'settled',settled});
}

/** The request of the Engine the Conversation's Turn `turn` waits on, by its id, as this process keeps it; null when it
 * waits on no such request. @param {{conversation:string,turn:string,request:string}} which @returns {TurnAsk|null} */
export const askedTurn=({conversation,turn,request})=>{
 const open=chatOf(conversation)?.requests.get(request);
 return open&&open.turn===turn?open.ask:null;
};

/** The answer to the Engine's question the Turn waits on: one per part, in its order, each the words, the choices picked
 * (several, on a part that takes several) or null for a part skipped. Every part is locked in order, as Hermes Desktop's
 * Confirm does, so the last lock, which settles the question, never lands without an earlier one. One delivery at a
 * time: a second (another tab's) is `taken`. A lock that fails leaves the question open, and a delivery asked again
 * locks every part once more, which the Engine takes in place. A lock sent whose answer is lost may have landed: its
 * answers stay the ones on their way, so the Engine's word that it settled (`request.cancel`, resolved) settles it with
 * them; only a call never sent drops them.
 * `shown` (#5400): the answers as their person wrote them and what went with each, for the card, where the words the Agent is given
 * also name the files.
 * @param {{conversation:string,turn:string,request:string,answers:(string|string[]|null)[],shown?:{answers:(string|string[]|null)[],with:(import('../../conversations').AnswerWith|null)[]}}} answer
 * @returns {Promise<'answered'|'gone'|'taken'|'unreachable'>} */
export async function answerTurn({conversation,turn,request,answers,shown={answers}}) {
 const chat=chatOf(conversation); const open=chat?.requests.get(request);
 if(!chat||!open||open.turn!==turn||open.ask.kind!=='question'||answers.length!==open.ask.parts.length) return 'gone';
 if(open.claimed) return 'taken';
 if(!chat.attached||!chat.link.socket) return 'unreachable';
 const before=open.delivering; let locks=0;
 open.claimed=true; open.delivering=shown;
 try {
  for(const [at,part] of open.ask.parts.entries()) {
   const given=answers[at];
   // Several picks go as one JSON list of their words, as Hermes Desktop sends them (store/clarify.ts).
   const answer=Array.isArray(given)?JSON.stringify(given):given;
   const locked=await call(chat.link,'clarify.lock',{request_id:request,question_id:part.qid,answer});
   locks++;
   // Expired after an earlier delivery whose answer was lost: that one settled it.
   if(locked?.status==='expired') { settle(chat,request,before??{closed:true}); return 'gone'; }
  }
 } catch(error) { open.claimed=false; if(error instanceof NotSent&&!locks) open.delivering=before; return 'unreachable'; }
 settle(chat,request,shown);
 return 'answered';
}

/** A person's choice on the Engine's Permission request the Turn waits on: one the request offered. One delivery at a
 * time: a second (another tab's) is `taken`. A choice sent whose answer is lost may have landed, and the Engine may
 * have run the tool: it stays the choice on its way, so the Engine's word that the request settled (`request.cancel`,
 * resolved, read live or with the missed events) settles it with that choice; only a call never sent drops it.
 * @param {{conversation:string,turn:string,request:string,choice:TurnChoice}} chosen
 * @returns {Promise<'answered'|'gone'|'taken'|'unreachable'>} */
export async function chooseTurn({conversation,turn,request,choice}) {
 const chat=chatOf(conversation); const open=chat?.requests.get(request);
 if(!chat||!open||open.turn!==turn||open.ask.kind!=='permission'||!open.ask.choices.includes(choice)) return 'gone';
 if(open.claimed) return 'taken';
 if(!chat.attached||!chat.link.socket) return 'unreachable';
 const before=open.delivering;
 open.claimed=true; open.delivering={choice};
 let answer;
 try { answer=await call(chat.link,'approval.respond',{session_id:chat.live,request_id:open.approval,choice}); }
 catch(error) { open.claimed=false; if(error instanceof NotSent) open.delivering=before; return 'unreachable'; }
 // Nothing resolved after an earlier choice whose answer was lost: that one settled it.
 if(!(Number(answer?.resolved)>0)) { settle(chat,request,before??{closed:true}); return 'gone'; }
 settle(chat,request,{choice});
 return 'answered';
}
