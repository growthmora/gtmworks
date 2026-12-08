import { askedChoices, askedText, backgroundOf, followTurns, openTurn, scheduledRetry, turnEvents, turnRow } from './engine/handle.mjs';
import { detailLine, liveView, withStep } from './live-steps.mjs';
import { answerOf } from './run-answers.mjs';

// The open Run of a Conversation whose messages are the Engine's, as its person's browser reads it (#876, #878): the
// lines of its event stream (lib/live-steps.mjs liveLines: its Steps, its reply as it is written and its end), and
// between them what the Run waits on its person for, which the pinned release names only on the Run's own record (a
// question or a request to act, both in pending_controls): the record is read at once, again whenever the stream
// has been quiet for `every` milliseconds, and at once after a new event while a card is open, since a Run that goes on
// no longer waits.
// `{asking}` is the question or the request it waits on now, the request with the choices the Engine offered that this
// person's Role may send (`may`). `{settled}` closes it once the Engine no longer waits on it: with the answer or choice
// this server delivered for it (lib/run-answers.mjs, from any of the person's tabs), else, the Engine having stopped
// waiting with no answer, a question as closed and a request as not allowed, never as allowed. A question with no words,
// or a request with neither a description nor a command, is not drawn: nobody could answer it, and the Engine's time
// limit refuses it. Nothing of it is kept.

/** @typedef {import('./engine.mjs').PermissionChoice} PermissionChoice */
// `parts`: a question of several parts asked at once on a Turn on the Engine's socket (#1484, B21), each answered or
// skipped and confirmed together; its `text`, `choices` and `multiple` are its first part's. `answers` settles one, a
// part skipped as null.
/** @typedef {{text:string,choices:string[],multiple:boolean}} LivePart */
/** @typedef {{kind:'question',run:string,id:string,text:string,choices:string[],multiple:boolean,parts?:LivePart[]}|{kind:'permission',run:string,id:string,description:string,command:string,choices:PermissionChoice[]}} LiveAsking */
/** @typedef {{kind:'question',id:string,answer:string|string[]}|{kind:'question',id:string,answers:(string|string[]|null)[]}|{kind:'question',id:string,closed:true}|{kind:'permission',id:string,choice:PermissionChoice,expired?:true}|{kind:'permission',id:string,closed:true}} LiveSettled */
/** @typedef {{asking:LiveAsking}|{settled:LiveSettled}} LiveAskingLine */

// The choices a question's card draws, as the old record's card keeps them (lib/run-parts.mjs askedOf): none when
// they cannot all be drawn (more than four, or one longer than 1000 characters), so the person answers in words. A pick
// names one of these by its place, here and on the answer's route (lib/conversation-steer.ts).
/** @param {import('./engine.mjs').RunQuestion} question */
export const drawnChoices=question=>question.choices.length<=4&&question.choices.every(choice=>choice.trim()&&choice.length<=1000)?question.choices:[];

/** @param {string} run @param {{state:string,question?:import('./engine.mjs').RunQuestion|null,permission?:import('./engine.mjs').RunPermission|null}} state @param {PermissionChoice[]} may @returns {LiveAsking|null} */
function askingOf(run,state,may) {
 if(state.state!=='running') return null;
 if(state.question) return state.question.text.trim()?{kind:'question',run,id:state.question.id,text:state.question.text,choices:drawnChoices(state.question),multiple:state.question.multiple}:null;
 const asked=state.permission;
 if(!asked||!asked.description.trim()&&!asked.command.trim()) return null;
 return {kind:'permission',run,id:asked.id,description:asked.description,command:asked.command,choices:asked.choices.filter(choice=>may.includes(choice))};
}

// Null while an answer to it is still on its way to the Engine: the card stays open until that delivery's outcome. At
// the Run's end (`last`) it settles all the same, as none: the Run no longer takes anything.
/** @param {string} run @param {LiveAsking} open @param {boolean} last @returns {LiveSettled|null} */
function settledOf(run,open,last) {
 const kept=answerOf(run,open.id);
 if(kept==='claimed'&&!last) return null;
 const answer=kept==='claimed'?null:kept;
 if(open.kind==='question') return answer&&'answer' in answer?{kind:'question',id:open.id,answer:answer.answer}:{kind:'question',id:open.id,closed:true};
 return answer&&'choice' in answer?{kind:'permission',id:open.id,choice:answer.choice}:{kind:'permission',id:open.id,choice:'deny',expired:true};
}

/**
 * @template {{end:string}|object} Line
 * @param {string} run
 * @param {AsyncIterable<Line>} lines
 * @param {{read:()=>Promise<{state:string,question?:any,permission?:any}>,may:PermissionChoice[],every?:number,held?:{kind:'question'|'permission',id:string}|null,deliveryTime?:number}} options
 * @returns {AsyncGenerator<Line|LiveAskingLine>}
 */
// `held`: the open card a reader that comes back still draws (#878). The first record read settles it as any card open
// here would be, once the Engine no longer waits on it (answered in another tab, or its time limit passed while the
// reader was away); one it still waits on goes on as this read's own, drawn again by its `asking` line.
export async function* conversationLines(run,lines,{read,may,every=1000,held=null,deliveryTime=12000}) {
 const queue=/** @type {(Line|LiveAskingLine)[]} */([]);
 // The card it holds is drawn again once a read finds the Engine still waits on it, with that read's words.
 let redraw=!!held;
 let wake=/** @type {(()=>void)|null} */(null);
 let finished=false; let looking=false; let again=false;
 let open=/** @type {LiveAsking|null} */(held?/** @type {LiveAsking} */({...held,run}):null);
 let timer=/** @type {ReturnType<typeof setTimeout>|undefined} */(undefined);
 const put=(/** @type {Line|LiveAskingLine} */ line)=>{ queue.push(line); const woken=wake; wake=null; woken?.(); };
 // A Run that ended while an answer to its card is still on its way waits for that delivery's outcome (the Engine
 // answers a delivery within its own request time) before the card settles, so a choice the Engine took before the
 // Run ended never reads as not allowed.
 const delivered=async()=>{
  for(const until=Date.now()+deliveryTime;open&&answerOf(run,open.id)==='claimed'&&Date.now()<until;) await new Promise(resolve=>setTimeout(resolve,50));
 };
 const settle=(last=false)=>{
  if(!open) return;
  const settled=settledOf(run,open,last);
  if(settled) { put({settled}); open=null; }
 };
 const arm=()=>{ clearTimeout(timer); if(!finished) timer=setTimeout(()=>void look(),every); };
 const look=async()=>{
  if(finished) return;
  if(looking) { again=true; return; }
  looking=true; clearTimeout(timer);
  try {
   const state=await read();
   // An Engine not reached says nothing of the wait: the card stays as it is until a read answers.
   if(!finished&&state.state!=='unreachable') {
    const now=askingOf(run,state,may);
    if(open&&now?.id!==open.id) settle();
    else if(redraw&&now&&open?.id===now.id) { open=now; put({asking:now}); }
    redraw=false;
    if(now&&!open) { open=now; put({asking:now}); }
   }
  } catch { /* Read again on the next quiet stretch. */ }
  looking=false;
  if(again) { again=false; void look(); } else arm();
 };
 const events=lines[Symbol.asyncIterator]();
 const pump=(async()=>{
  try {
   for(;;) {
    const next=await events.next();
    if(finished) return;
    // Only a Run that ended, or one the Engine no longer knows, settles its card here: a stream cut short (closed,
    // unreachable) says nothing of the wait, so the card stays open for the reader's next read.
    if(next.done) { finished=true; put(/** @type {Line} */({end:'closed'})); return; }
    const line=next.value;
    if(line&&typeof line==='object'&&'end' in line) {
     finished=true; clearTimeout(timer);
     if(line.end==='ended'||line.end==='gone') { await delivered(); settle(true); }
     put(line); return;
    }
    put(line);
    if(open) void look(); else if(!looking) arm();
   }
  } catch { if(!finished) { finished=true; put(/** @type {Line} */({end:'unreachable'})); } }
 })();
 void look();
 try {
  for(;;) {
   const line=queue.shift();
   if(line===undefined) { await new Promise(resolve=>{ wake=()=>resolve(undefined); }); continue; }
   yield line;
   if(line&&typeof line==='object'&&'end' in line) return;
  }
 } finally {
  finished=true; clearTimeout(timer);
  await events.return?.(undefined);
  await pump.catch(()=>{});
 }
}

// The open Turn of a Conversation whose Turns run on the Engine's socket (#1473, ADR 0046), in the lines a Run's live read
// gives the page (lib/live-steps.mjs): its view (the Steps so far and the call made now) each time a call starts or ends,
// its thinking's words as they come with how long it has thought (#1487), the reply's words as they come, and its end, which names the Turn, and how it ended when it did not finish. A reader
// who comes in mid-Turn, in this tab or another, reads it from its start: the socket holder keeps its events
// (lib/engine/turns.mjs), whether or not any page was open. A Conversation with no Turn open ends at once (`none`).
// A Turn the Engine's restart cut says so (`restarted`, #1486): it did not finish, and that is why.
// A retry waiting for its rate limit's reset (#1493) is the open Turn: it opens with when it is sent (`retry`), not with a
// view, since nothing works on it yet, and its view comes once it begins. A Turn a rate limit ended says so at its end,
// with the reset and the retry scheduled then; a retry cancelled ends stopped with the same cause.
// The steers sent into it (#1499), where each is: waiting, landed after the Steps so far, the next Turn, or let go.
// The person's messages sent from another page of the Conversation (#1589): each as it was handed to the Engine, before the
// Agent's reply, with the Turn it starts and the Engine's row of it once written.
// Between them (#1484), what the Turn waits on its person for, asked by the Engine and kept by the holder whether or not a
// page was open: `{asking}` with the choices of a Permission request this person's Role may send (`may`), and
// `{settled}` with the answer or choice delivered, a Permission request past the Engine's limit as not allowed, as a
// Run's card settles, and a request closed by a stop or a failure as closed: its outcome is not known.
/** @param {string} conversation @param {AbortSignal} signal @param {PermissionChoice[]} [may]
 * @returns {AsyncGenerator<import('./live-steps.mjs').LiveLine|import('./live-steps.mjs').LiveDelta|import('./live-steps.mjs').LiveDetail|import('./live-steps.mjs').LiveThought|import('./live-steps.mjs').LiveRetry|import('./live-steps.mjs').LiveSteer|import('./live-steps.mjs').LiveSent|LiveAskingLine>} */
export async function* turnLines(conversation,signal,may=[]) {
 let turn=openTurn(conversation);
 // No Turn open: a steer let go with the Turn that ended is told first (#1837), as a page whose read was cut while Stop
 // ended that Turn reads again here and would never hear of it; only a page that held that steer gives its words back.
 if(!turn) {
  // So is a steer refused after its Turn's end carried it on (#1855): a page that drew it as the next Turn may have read
  // again before that Turn's end was told, and lets its message go here.
  const events=turnEvents(conversation,0);
  const refused=new Set(events.filter(event=>event.kind==='end'&&event.cause==='refused').map(event=>event.turn));
  for(const event of events) if(event.kind==='steer'&&(event.steer.state==='dropped'||event.steer.state==='next'&&refused.has(event.steer.id))) yield {steer:event.steer.state==='dropped'?event.steer:{id:event.steer.id,text:event.steer.text,state:/** @type {const} */('refused')}};
  yield {end:'none'}; return;
 }
 let calls=/** @type {import('./live-steps.mjs').LiveCall[]} */([]);
 // A /bg's task (#1502) runs on no session this socket holds: its view says so, and nothing stops it from here. A Turn
 // of the session's own that begins meanwhile (its person sent there) is followed instead, to its end: the page then reads
 // again, and follows the task again while it still runs.
 let background=backgroundOf(conversation)===turn;
 // A Turn begun after this read did is followed even when it already ended; one played back from before only while open.
 const from=turnEvents(conversation,0).at(-1)?.n??0;
 const waiting=scheduledRetry(conversation)?.turn===turn?scheduledRetry(conversation):null;
 if(background) yield {...liveView(turn,calls,{named:true}),background:true};
 else if(waiting) yield {retry:{run:turn,in:Math.max(0,waiting.at-Date.now())}};
 else yield liveView(turn,calls,{named:true});
 // The Turns that ended without beginning after this one began: messages queued behind it that the Engine let go with
 // it (a stop clears its queue). Its end names them, so the page lets their sends go too.
 const begun=new Set(); let open=false; const dropped=[];
 // A message whose Turn ended with no row on the Engine was never stored: no page draws it, as a send's page ends its
 // message (#1101, #1589).
 const unstored=new Set(turnEvents(conversation,0).flatMap(event=>event.kind==='end'&&event.row===undefined?[event.turn]:[]));
 for await(const event of followTurns(conversation,0,signal)) {
  if(event.kind==='sent') {
   if(!unstored.has(event.turn)) yield {sent:{turn:event.turn,text:event.text,...(event.files?.length?{files:event.files}:{}),row:turnRow(conversation,event.turn)}};
   continue;
  }
  if(event.kind==='turn') {
   begun.add(event.turn);
   if(background&&event.turn!==turn&&(event.n>from||event.turn===openTurn(conversation))) { turn=event.turn; background=false; calls=[]; open=true; yield liveView(turn,calls,{named:true}); continue; }
   if(event.turn===turn) { open=true; if(waiting) yield liveView(turn,calls); }
  }
  if(event.turn!==turn) { if(open&&event.kind==='end'&&!begun.has(event.turn)) dropped.push(event.turn); continue; }
  if(event.kind==='step') {
   const next=withStep(calls,event.step); if(next!==calls) { calls=next; yield liveView(turn,calls,{named:true}); }
   // What the call opens to now (#1475), once the view names it.
   const detail=detailLine(calls,event.step); if(detail) yield detail;
  }
  else if(event.kind==='delta') yield {delta:event.text};
  else if(event.kind==='thought') yield {thought:event.text,...(event.ms!==undefined?{ms:event.ms}:{})};
  else if(event.kind==='asking') { const asking=liveAskingOf(turn,event.ask,may); if(asking) yield {asking}; }
  else if(event.kind==='settled') yield {settled:liveSettledOf(event.settled)};
  // A steer (#1499): one that landed names how many of the view's Steps it came after, so the page draws it there.
  else if(event.kind==='steer') yield {steer:{...event.steer,...(event.steer.state==='landed'?{after:calls.filter(call=>call.state!=='started').length}:{})}};
  else if(event.kind==='end') {
   const limit=event.cause==='rateLimit'?{cause:/** @type {const} */('rateLimit'),...(event.resetsAt!==undefined?{resetsAt:new Date(event.resetsAt).toISOString()}:{}),
    ...(event.retry?{retry:{run:event.retry.turn,in:Math.max(0,event.retry.at-Date.now())}}:{})}:{};
   yield {end:'ended',run:turn,...(event.outcome==='done'?{}:{outcome:event.outcome}),...(event.cause==='restarted'?{restarted:true}:{}),...(event.cause==='refused'?{refused:/** @type {const} */(true)}:{}),...(event.row!==undefined?{row:event.row}:{}),...(dropped.length?{dropped}:{}),...limit}; return;
  }
 }
 yield {end:'closed'};
}

// A request the holder keeps (lib/engine/turns.mjs) as the card a Run's request draws: a question's words and choices
// without the Engine's hint and mark, as the session reads them back (#1328), and only the Permission choices this person
// may send. A question none of whose parts can be drawn is answered in words, as a Run's.
/** @param {string} turn @param {import('./engine/turns.mjs').TurnAsk} ask @param {PermissionChoice[]} may @returns {LiveAsking|null} */
export function liveAskingOf(turn,ask,may) {
 if(ask.kind==='permission') return {kind:'permission',run:turn,id:ask.id,description:ask.description,command:ask.command,choices:ask.choices.filter(choice=>may.includes(choice))};
 const parts=ask.parts.map(part=>{ const choices=askedChoices(part.choices); return {text:askedText(part.text),choices:drawnChoices({id:'',text:'',choices,multiple:part.multiple}),multiple:part.multiple&&choices.length>0}; });
 const [first]=parts;
 return first?{kind:'question',run:turn,id:ask.id,...first,...(parts.length>1?{parts}:{})}:null;
}
/** @param {import('./engine/turns.mjs').TurnSettled} settled @returns {LiveSettled} */
function liveSettledOf(settled) {
 // Past the Engine's limit a Permission request is not allowed, in today's words; one closed by a stop or a failure has
 // no known outcome (the Engine may have taken a choice whose answer was lost), so it is closed, not refused.
 if(settled.kind==='permission') return 'choice' in settled?{kind:'permission',id:settled.id,choice:settled.choice}:'expired' in settled?{kind:'permission',id:settled.id,choice:'deny',expired:true}:{kind:'permission',id:settled.id,closed:true};
 if(!('answers' in settled)) return {kind:'question',id:settled.id,closed:true};
 if(settled.answers.length>1) return {kind:'question',id:settled.id,answers:settled.answers};
 const [answer]=settled.answers;
 return answer===null||answer===undefined?{kind:'question',id:settled.id,closed:true}:{kind:'question',id:settled.id,answer};
}
