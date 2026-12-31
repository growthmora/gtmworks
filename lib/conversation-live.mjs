import { appToolOf } from './app-catalogue.mjs';
import { armableRetry, askedChoices, askedText, backgroundOf, followTurns, forwardedTurn, markSettled, openTurn, scheduledRetry, turnEvents, turnKey, turnRow, turnUid, unansweredTurn } from './engine/handle.mjs';
import { buildOf, choicesFor } from './asked-build.mjs';
import { detailLine, foldedLines, liveChange, liveView, withStep } from './live-steps.mjs';
// The causes of a model call no retry can fix (#422, #457, #642), which a Turn's end names as a Run's did (#1511).
const modelCauses=new Set(['noModel','credit','key','model','access']);

// The open Turn of a private Conversation, as its person's browser reads it (#1473, #1484): the lines the socket holder
// keeps of it (lib/engine/turns.mjs), and between them what the Turn waits on its person for. Nothing of it is kept.

/** @typedef {import('./engine.mjs').PermissionChoice} PermissionChoice */
// `parts`: a question of several parts asked at once on a Turn on the Engine's socket (#1484, B21), each answered or
// skipped and confirmed together; its `text`, `choices` and `multiple` are its first part's. `answers` settles one, a
// part skipped as null.
/** @typedef {{text:string,choices:string[],multiple:boolean}} LivePart */
// `recovered` (#3225): a question asked back from the Engine's playback, whose Turn's earlier questions this process may not hold.
// A Permission request for a tool a rule holds (#5144) is described by its App and `tool`, not by the rule; `cut`: its `command` stops early.
/** @typedef {{kind:'question',run:string,id:string,text:string,choices:string[],multiple:boolean,parts?:LivePart[],recovered?:true}|{kind:'permission',run:string,id:string,description:string,command:string,choices:PermissionChoice[],tool?:string,cut?:true,build?:import('./asked-build.mjs').BuildRequest}|{kind:'box',run:string,id:string,apps:string[],skills:import('./engine/skill-offers.mjs').SkillOffer[],plugins:import('./engine/agent-plugin-offers.mjs').PluginOffer[],connected?:string[]}|{kind:'signIn',run:string,id:string,want:'login'|'code',site:string}} LiveAsking */
// `by`: who answered a Team chat's prompt (#2083), told to every reader of the chat. `with`: what went with each part's answer (#5400).
/** @typedef {({kind:'question',id:string,answer:string|string[],with?:(import('./conversations').AnswerWith|null)[]}|{kind:'question',id:string,answers:(string|string[]|null)[],with?:(import('./conversations').AnswerWith|null)[]}|{kind:'question',id:string,closed:true}|{kind:'permission',id:string,choice:PermissionChoice,expired?:true}|{kind:'permission',id:string,closed:true}|{kind:'box',id:string,connected:string[]}|{kind:'box',id:string,closed:true}|{kind:'signIn',id:string,given:true}|{kind:'signIn',id:string,declined:true}|{kind:'signIn',id:string,late:true}|{kind:'signIn',id:string,closed:true})&{by?:string}} LiveSettled */
/** @typedef {{asking:LiveAsking}|{settled:LiveSettled}} LiveAskingLine */

// The choices a question's card draws: none when they cannot all be drawn (more than four, or one longer than 1000
// characters), so the person answers in words. A pick names one of these by its place, here and on the answer's route
// (lib/conversation-steer.ts).
/** @param {{choices:string[]}} question */
const drawnChoices=question=>question.choices.length<=4&&question.choices.every(choice=>choice.trim()&&choice.length<=1000)?question.choices:[];

// The open Turn of a Conversation on the Engine's socket (#1473, ADR 0046), in the live lines the page reads (lib/live-steps.mjs): its view (the Steps so far and the call made now) as the read opens, then what each call that starts or ends changes in it (`change`, #5542),
// its thinking's words as they come with how long it has thought (#1487) and the calls they came after (#5523), the reply's words as they come, and its end, which names the Turn, and how it ended when it did not finish. A reader
// who comes in mid-Turn, in this tab or another, is told where it stands at once (`foldedLines`, #5220), then each thing as it
// comes: the socket holder keeps its events (lib/engine/turns.mjs), whether or not any page was open. A Conversation with no Turn open ends at once (`none`).
// A Turn the Engine's restart cut says so (`restarted`, #1486): it did not finish, and that is why.
// A message whose answer was lost and whose Turn never began says so (`lost`, #1940): the Engine may never have had it.
// A retry waiting for its rate limit's reset (#1493) is the open Turn: it opens with when it is sent (`retry`), not with a
// view, since nothing works on it yet, and its view comes once it begins. A Turn a rate limit ended says so at its end,
// with the reset and the retry scheduled then; a retry cancelled ends stopped with the same cause.
// The steers sent into it (#1499), where each is: waiting, landed after the Steps so far, the next Turn, or let go.
// The person's messages sent from another page of the Conversation (#1589): each as it was handed to the Engine, before the
// Agent's reply, with the Turn it starts and the Engine's row of it once written.
// Between them (#1484), what the Turn waits on its person for, asked by the Engine and kept by the holder whether or not a
// page was open: `{asking}` with the choices of a Permission request this person's Role may send (`may`), and
// `{settled}` with the answer or choice delivered, a Permission request past the Engine's limit as not allowed, as a
// Run's card settled, and a request closed by a stop or a failure as closed: its outcome is not known.
// `sends` (#1589): the person's messages sent from another page, each with its Turn and the Engine's row once written, for
// the Conversation's own page to draw at once; a test that reads Turns only leaves them out.
// `mine` (#1511): the Turn the reader's page sent and follows by its name, as a Conversation's first message handed from
// the Agent's empty chat: one that ended before the page read is told by its own end line, as the page would have read
// it live, so a failed Turn's cause still reaches it; any other Turn's end is the reader's only while it is open.
/** @param {string} conversation @param {AbortSignal} signal @param {PermissionChoice[]} [may] @param {{mine?:string|null,sends?:boolean,administrator?:boolean}} [options]
 * @returns {AsyncGenerator<import('./live-steps.mjs').LiveLine|import('./live-steps.mjs').LiveChange|import('./live-steps.mjs').LiveDelta|import('./live-steps.mjs').LiveDetail|import('./live-steps.mjs').LiveThought|import('./live-steps.mjs').LiveWait|import('./live-steps.mjs').LiveSumming|import('./live-steps.mjs').LiveRetry|import('./live-steps.mjs').LiveSteer|import('./live-steps.mjs').LiveSent|import('./live-steps.mjs').LiveReacted|LiveAskingLine>} */
export async function* turnLines(conversation,signal,may=[],options={}) {
 // Every line of a Turn carries the key of the send that started it (#2755), so the page joins the Turn's Steps, its end and
 // its message in whatever order they and the send's answer arrive. A line names its Turn (a view, an end, a retry, a message
 // another page sent); the lines between them (words, thinking, a wait, a card, a steer) belong to the Turn the read follows.
 let followed=openTurn(conversation);
 for await(const line of linesOf(conversation,signal,may,options)) {
  // An end that schedules a retry names both: its own Turn is the one it ends, the retry's name is only the next one's.
  const named='sent' in line?line.sent.turn:'run' in line&&typeof line.run==='string'?line.run:'retry' in line?line.retry.run:null;
  if(named&&!('sent' in line)) followed=named;
  const key=turnKey(conversation,named??followed??'');
  yield key?{...line,key}:line;
 }
}
/** @param {string} conversation @param {AbortSignal} signal @param {PermissionChoice[]} may @param {{mine?:string|null,sends?:boolean,administrator?:boolean}} options */
async function* linesOf(conversation,signal,may,{mine=null,sends=false,administrator=false}) {
 // A Turn this process stopped whose mark is still on its way (#3233): the read waits for it before saying no Turn is open,
 // so the page's read after this one draws the Turn stopped, though its read at the Turn's end drew it as not finished.
 if(!openTurn(conversation)) await markSettled(conversation,signal);
 if(signal.aborted) return;
 let turn=openTurn(conversation);
 // A message whose Turn ended with no row on the Engine was never stored: no page draws it, as a send's page ends its
 // message (#1101, #1589).
 const unstored=new Set(turnEvents(conversation,0).flatMap(event=>event.kind==='end'&&event.row===undefined?[event.turn]:[]));
 // The Turn the page sent ended before this read, while another Turn opened since (another tab's send): its own end is
 // told, so its cause still reaches the page that sent it; the page then reads again and follows the open one.
 if(mine&&turn&&turn!==mine) {
  const ended=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===mine);
  if(ended?.kind==='end') { yield endLine(conversation,mine,ended,[]); return; }
 }
 // No Turn open: a steer let go with the Turn that ended is told first (#1837), as a page whose read was cut while Stop
 // ended that Turn reads again here and would never hear of it; only a page that held that steer gives its words back.
 if(!turn) {
  // So is a steer refused after its Turn's end carried it on (#1855): a page that drew it as the next Turn may have read
  // again before that Turn's end was told, and lets its message go here.
  const events=turnEvents(conversation,0);
  const refused=new Set(events.filter(event=>event.kind==='end'&&event.cause==='refused').map(event=>event.turn));
  for(const event of events) if(event.kind==='steer'&&(event.steer.state==='dropped'||event.steer.state==='next'&&refused.has(event.steer.id))) yield {steer:event.steer.state==='dropped'?event.steer:{id:event.steer.id,text:event.steer.text,state:/** @type {const} */('refused')}};
  // A message another page sent whose Turn ended before this read: the Engine's row of it is told, so the page retires the
  // copy it drew and the session's read replaces it (#1589). Its own end may already be gone with the reader's arrival.
  if(sends) for(const event of events) if(event.kind==='sent') {
   if(turnRow(conversation,event.turn)!==null&&!unstored.has(event.turn)) yield sentLine(conversation,event);
  }
  const own=mine?events.find(event=>event.kind==='end'&&event.turn===mine):undefined;
  if(own?.kind==='end') { yield endLine(conversation,mine,own,[]); return; }
  yield {end:'none'}; return;
 }
 let calls=/** @type {import('./live-steps.mjs').LiveCall[]} */([]);
 // When the Turn followed began (#1549), as the holder kept it: each view says how long it and its call made now have run.
 /** @param {string} which */
 const startOf=which=>turnEvents(conversation,0).findLast(event=>event.kind==='turn'&&event.turn===which)?.at;
 let since=startOf(turn);
 /** @template {Pick<import('./live-steps.mjs').LiveView,'now'>} V @param {V} view @returns {V} */
 const timed=view=>{
  const now=Date.now(); const ended=view.now?-Infinity:Math.max(...calls.map(call=>call.endedAt??-Infinity)); const at=calls.findLast(call=>call.state==='started')?.at;
  return {...view,...(since!==undefined?{ran:Math.max(0,now-since),began:since}:{}),...(Number.isFinite(ended)?{idle:Math.max(0,now-ended)}:{}),now:view.now&&at!==undefined?{...view.now,ran:Math.max(0,now-at)}:view.now};
 };
 // The Turn's whole view, which this read's first step needs before it: every one after is told as what it changed (#5542).
 let viewed=false;
 const whole=()=>{ viewed=true; return timed(liveView(turn,calls,{named:true})); };
 // A /bg's task (#1502) runs on no session this socket holds: its view says so, and nothing stops it from here. A Turn
 // of the session's own that begins meanwhile (its person sent there) is followed instead, to its end: the page then reads
 // again, and follows the task again while it still runs.
 let background=backgroundOf(conversation)===turn;
 // A Turn begun after this read did is followed even when it already ended; one played back from before only while open.
 const from=turnEvents(conversation,0).at(-1)?.n??0;
 const waiting=scheduledRetry(conversation)?.turn===turn?scheduledRetry(conversation):null;
 // The Turns that ended without beginning after this one began: messages queued behind it that the Engine let go with
 // it (a stop clears its queue). Its end names them, so the page lets their sends go too.
 const begun=new Set(); let open=false; const dropped=[]; const unsent=[];
 /** What this read opens with, before any event. @returns {Generator<any>} */
 function* opening() {
  if(background) yield {...whole(),background:true};
  else if(waiting) yield {retry:{run:turn,in:Math.max(0,waiting.at-Date.now())}};
  // A send forwarded behind the gateway's own Turn (#2882) is drawn once its Turn begins: the page keeps it waiting till then.
  // One the Engine has not answered yet may be forwarded too, so it is drawn once it is answered or begins (#5557).
  else if(!forwardedTurn(conversation,turn)&&!unansweredTurn(conversation,turn)) yield whole();
 }
 /** The lines one event of the Conversation's Turns is told in.
  * @param {import('./engine/turns/events.mjs').TurnEvent} event @returns {Generator<any>} */
 function* linesFor(event) {
  if(event.kind==='sent') {
   if(sends&&!unstored.has(event.turn)) yield sentLine(conversation,event);
   // The send this read opened before is answered, or its answer was lost (#5557): drawn, unless it is known to be forwarded.
   if(event.turn===turn&&!viewed&&!waiting&&!forwardedTurn(conversation,turn)) yield whole();
   return;
  }
  // The message's uid is known now (#4477): its line again, with it, for the copy the page holds of it.
  // So it is once it is known to have begun with the Turn before it (#5168), which answers both.
  if(event.kind==='uid'||event.kind==='joined') {
   const told=turnEvents(conversation,0).findLast(each=>each.kind==='sent'&&each.turn===event.turn);
   if(sends&&told?.kind==='sent') { const line=sentLine(conversation,told); yield event.kind==='joined'?{sent:{...line.sent,joined:true}}:line; }
   return;
  }
  if(event.kind==='turn') {
   begun.add(event.turn);
   if(background&&event.turn!==turn&&(event.n>from||event.turn===openTurn(conversation))) { turn=event.turn; since=event.at; background=false; calls=[]; open=true; yield whole(); return; }
   // A start not yet told (the reader opened before the Turn began, or a retry began it again) is sent with a view at once,
   // so a Turn of words alone counts its time too.
   if(event.turn===turn) { open=true; const told=since; since=event.at; if(waiting||!viewed||since!==told) yield whole(); }
  }
  if(event.turn!==turn) {
   // One lost while this read waits for a Turn that had not begun itself (an Engine's restart) is told too.
   if(event.kind==='end'&&!begun.has(event.turn)&&(open||event.cause==='lost'&&event.n>from)) { dropped.push(event.turn); if(event.cause==='lost') unsent.push(event.turn); }
   return;
  }
  if(event.kind==='step') {
   const next=withStep(calls,event.step); if(next!==calls) { const change=liveChange(calls,next); calls=next; yield viewed?{change:timed({run:turn,...change})}:whole(); }
   // What the call opens to now (#1475), once the view names it.
   const detail=detailLine(calls,event.step); if(detail) yield detail;
  }
  else if(event.kind==='delta') yield {delta:event.text};
  else if(event.kind==='wait') yield {wait:event.text};
  else if(event.kind==='summing') yield {summing:event.on};
  else if(event.kind==='thought') yield {thought:event.text,after:calls.length,...(event.ms!==undefined?{ms:event.ms}:{})};
  // The Agent reacted to a person's message (#4567): the page reads the session again, which holds it on the message's row.
  else if(event.kind==='reacted') yield {reacted:true};
  else if(event.kind==='asking') { const asking=liveAskingOf(turn,event.ask,may,administrator); if(asking) yield {asking:asking.kind==='question'&&event.recovered?{...asking,recovered:true}:asking}; }
  else if(event.kind==='settled') yield {settled:liveSettledOf(event.settled)};
  // A steer (#1499): one that landed names how many of the view's Steps it came after, so the page draws it there.
  else if(event.kind==='steer') yield {steer:{...event.steer,...(event.steer.state==='landed'?{after:calls.filter(call=>call.state!=='started').length}:{})}};
  else if(event.kind==='end') { yield endLine(conversation,turn,event,dropped,unsent); return; }
 }
 /** The lines of what was kept as this read opened: read one by one, so nothing past the Turn's end is.
  * @param {import('./engine/turns/events.mjs').TurnEvent[]} events @returns {Generator<any>} */
 function* kept(events) { yield* opening(); for(const event of events) yield* linesFor(event); }
 for await(const given of followTurns(conversation,0,signal,true)) {
  // What was kept as the read opened comes first, together, and is told as where the Turn stands now, never played again
  // (#5220). This read's place is held by then, so whatever comes while the page takes these lines is read after them.
  const lines=Array.isArray(given)?foldedLines(kept(given)):linesFor(given);
  for(const line of lines) { yield line; if('end' in line) return; }
 }
 // A reader that went away is not told its Turn closed: the end of a stream it aborted is not the Turn's (#2215).
 if(signal.aborted) return;
 yield {end:'closed'};
}

// A person's message as the page draws it at once, with the Engine's row of it once written and its own uid once known, which
// the page tells it by when the Engine writes it on another row (#4477).
/** @param {string} conversation @param {Extract<import('./engine/turns/events.mjs').TurnEvent,{kind:'sent'}>} event @returns {import('./live-steps.mjs').LiveSent} */
function sentLine(conversation,event) {
 const uid=turnUid(conversation,event.turn);
 return {sent:{turn:event.turn,text:event.text,...(event.at!==undefined?{ago:Math.max(0,Date.now()-event.at)}:{}),...(event.via?{via:event.via}:{}),...(event.files?.length?{files:event.files}:{}),...(event.carries?.length?{carries:event.carries}:{}),row:turnRow(conversation,event.turn),...(uid?{uid}:{})}};
}

// A Turn's end as the page reads it: how it ended, and a model cause no retry can fix (#1511) told as a Run's end told it
// (lib/run-outcome.mjs).
/** @param {string} turn @param {Extract<import('./engine/turns/events.mjs').TurnEvent,{kind:'end'}>} event @param {string[]} dropped
 * @param {string[]} [unsent] those of `dropped` the Engine lost, rather than a Stop letting them go. */
function endLine(conversation,turn,event,dropped,unsent=[]) {
 const model=modelCauses.has(event.cause)?{cause:event.cause,...(event.resetsAt!==undefined?{resetsAt:new Date(event.resetsAt).toISOString()}:{})}:{};
 const limit=event.cause==='rateLimit'?{cause:/** @type {const} */('rateLimit'),...(event.resetsAt!==undefined?{resetsAt:new Date(event.resetsAt).toISOString()}:{}),
  ...(event.retry?{retry:{run:event.retry.turn,in:Math.max(0,event.retry.at-Date.now())}}:{}),...(event.armable&&armableRetry(conversation)===event.resetsAt?{armable:/** @type {const} */(true)}:{})}:{};
 return {end:/** @type {const} */('ended'),run:turn,...(event.outcome==='done'?{}:{outcome:event.outcome}),...(event.cause==='restarted'?{restarted:/** @type {const} */(true)}:{}),...(event.cause==='refused'?{refused:/** @type {const} */(true)}:{}),...(event.cause==='lost'?{lost:/** @type {const} */(true)}:{}),...(event.cause==='unfollowed'?{unfollowed:/** @type {const} */(true)}:{}),...(event.row!==undefined?{row:event.row}:{}),...(event.uid?{uid:event.uid}:{}),...(dropped.length?{dropped}:{}),...(unsent.length?{unsent}:{}),...model,...limit};
}

// A request the holder keeps (lib/engine/turns.mjs) as the card a Run's request draws: a question's words and choices
// without the Engine's hint and mark, as the session reads them back (#1328), and only the Permission choices this person
// may send: a build's (`build`, #5027) is allowed by an Administrator only (`administrator`). A question none of whose parts can be drawn is answered in words, as a Run's.
/** @param {string} tool */
const toolTitle=tool=>{ const of=appToolOf(tool); return of?`${of.app}: ${of.tool}`:tool; };
/** @param {string} turn @param {import('./engine/turns.mjs').TurnAsk} ask @param {PermissionChoice[]} may @param {boolean} [administrator] @returns {LiveAsking|null} */
export function liveAskingOf(turn,ask,may,administrator=false) {
 if(ask.kind==='permission') { const build=buildOf(ask); return {kind:'permission',run:turn,id:ask.id,description:ask.tool?toolTitle(ask.tool):ask.description,command:ask.command,choices:choicesFor(ask,ask.choices.filter(choice=>may.includes(choice)),administrator),...(ask.tool?{tool:ask.tool}:{}),...(ask.cut?{cut:ask.cut}:{}),...(build?{build}:{})}; }
 if(ask.kind==='box') return {kind:'box',run:turn,id:ask.id,apps:ask.apps,skills:ask.skills,plugins:ask.plugins,...(ask.connected?{connected:ask.connected}:{})};
 if(ask.kind==='signIn') return {kind:'signIn',run:turn,id:ask.id,want:ask.want,site:ask.site};
 const parts=ask.parts.map(part=>{ const choices=askedChoices(part.choices); return {text:askedText(part.text),choices:drawnChoices({id:'',text:'',choices,multiple:part.multiple}),multiple:part.multiple&&choices.length>0}; });
 const [first]=parts;
 return first?{kind:'question',run:turn,id:ask.id,...first,...(parts.length>1?{parts}:{})}:null;
}
/** @param {import('./engine/turns.mjs').TurnSettled} settled @returns {LiveSettled} */
function liveSettledOf(settled) {
 const told=settledOf(settled);
 return settled.by?{...told,by:settled.by}:told;
}
/** @param {import('./engine/turns.mjs').TurnSettled} settled @returns {LiveSettled} */
function settledOf(settled) {
 // Past the Engine's limit a Permission request is not allowed, in today's words; one closed by a stop or a failure has
 // no known outcome (the Engine may have taken a choice whose answer was lost), so it is closed, not refused.
 if(settled.kind==='permission') return 'choice' in settled?{kind:'permission',id:settled.id,choice:settled.choice}:'expired' in settled?{kind:'permission',id:settled.id,choice:'deny',expired:true}:{kind:'permission',id:settled.id,closed:true};
 if(settled.kind==='box'||settled.kind==='signIn') return settled;
 if(!('answers' in settled)) return {kind:'question',id:settled.id,closed:true};
 const went=settled.with?{with:settled.with}:{};
 if(settled.answers.length>1) return {kind:'question',id:settled.id,answers:settled.answers,...went};
 const [answer]=settled.answers;
 return answer===null||answer===undefined?{kind:'question',id:settled.id,closed:true}:{kind:'question',id:settled.id,answer,...went};
}
