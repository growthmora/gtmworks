// The steps of a Turn while it works (#646), as the page draws them: the Engine's tool calls, read as they happen on its
// chat socket (lib/engine/turns.mjs), folded into what the reader sees at each moment. A read opens with the whole view, so
// a reader who comes in late or reads again is drawn the same: the Turn, its calls that ended (done or
// failed) in the Engine's order, and the call it is making now (null between calls and after the last one, when the
// Agent writes the reply). From there each line tells only the call that started or ended (#5542), and the reader folds it
// into the view it holds (`viewFolder`), so a Turn's lines grow with its calls and never with their square. gtmworks keeps none of it (ADR 0017): once the reply is in, the session's turn is the record
// of the Turn's steps (#346).

// `label`: Hermes's own label of the call, when it sent one (#1329); the tool and its preview stay, as the raw detail.
// `error` (#1640): the first line of a failed call's error, as the live Turn sends it.
// `whiteboard` (#5051): the board a call made or changed, once it ended; `whiteboardThings` (#5242): what on it; `question` (#5559): the one it left for a person.
// `detail` (#1475): what the call opens to so far, its arguments and, once it ended, its answer (lib/step-detail.mjs).
// `at` (#1549): when a call of a Turn on the Engine's socket started, on the server's clock, when it is known; `endedAt` (#5660) when it ended.
/** @typedef {{call:string|null,tool:string,preview:string|null,state:'started'|'done'|'failed',label?:string,at?:number,endedAt?:number,error?:string,whiteboard?:string,whiteboardThings?:string[],question?:number,detail?:import('./step-detail.mjs').StepDetail}} StepEvent */
/** @typedef {{call:string,tool:string,preview:string|null,state:'started'|'done'|'failed',label?:string,at?:number,endedAt?:number,error?:string,whiteboard?:string,whiteboardThings?:string[],question?:number}} LiveCall */
// `background`: a /bg's task (#1502), which runs on no session the socket holds and which nothing here stops.
// Each call in a view names its `call`, which a `{detail}` line names too (#1475): the view stays as small as before, and
// what a call opens to is sent once each time it changes, beside it.
// `ran` (#1549): how long a Turn on the Engine's socket has run as the line is sent, in milliseconds, and the call made
// now's own `ran`; the page counts on from them on its own clock, so the server's and the browser's need not agree.
// `idle` (#5660): how long ago its last call ended, the same way, while none runs.
// `began`: the Turn's start on the server's clock, sent only to name which start it is (a retry begins the Turn again).
// `run`: the Turn's own name, kept under the field the page has always read.
/** @typedef {{run:string,steps:{call?:string,tool:string,preview:string|null,state:'done'|'failed',label?:string,error?:string,whiteboard?:string,whiteboardThings?:string[],question?:number}[],now:{call?:string,tool:string,preview:string|null,label?:string,ran?:number}|null,background?:true,ran?:number,idle?:number,began?:number}} LiveView */
// What one call starting or ending changed in the view (#5542): the call that ended, with its place among the ended ones (one of
// several open at once may end before an earlier one), and the call made now, with the times a view says.
/** @typedef {{change:Omit<LiveView,'steps'|'background'>&{ended?:{at:number,step:LiveView['steps'][number]}}}} LiveChange */
/** @typedef {{detail:{call:string}&import('./step-detail.mjs').StepDetail}} LiveDetail */
// A Conversation's Turn (#879, #1473) ends with how it went (lib/run-outcome.mjs): did not finish, and why, when it did not.
/** @typedef {LiveView|{end:'ended'|'closed'|'gone'|'unreachable'|'none',run?:string}|import('./run-outcome.mjs').RunEnd&{run?:string,row?:number,uid?:string,dropped?:string[],unsent?:string[],restarted?:true,refused?:true,lost?:true,unfollowed?:true}} LiveLine */
// `over` (#5660): the Turn went on after these words, to a call or more thinking, before this reader came.
/** @typedef {{delta:string,over?:true}} LiveDelta */
// A Conversation's Turn retried at its rate limit's reset (#1493) while it waits to be sent: its name and the milliseconds
// until it is sent, counted on the server, so a page's own clock never moves it.
/** @typedef {{retry:{run:string,in:number}}} LiveRetry */
// What a call opens to, as a line of its own (#1475), from an event that carries it: null when it carries none.
/** @param {LiveCall[]} calls @param {StepEvent} step @returns {LiveDetail|null} */
export function detailLine(calls,step) {
 if(!step.detail) return null;
 const call=step.call!==null&&calls.some(one=>one.call===step.call)?step.call:null;
 return call?{detail:{call,...step.detail}}:null;
}
// A socket Turn's thinking (#1487): its next words of thought, and how long the Turn has thought so far, in milliseconds,
// when that is known. `over` (#5220): the Turn went on after these words, to a Step or its reply, before this reader came.
// `after` (#5523): how many of the Turn's calls came before these words, which is where they are drawn among its Steps.
/** @typedef {{thought:string,ms?:number,over?:true,after?:number}} LiveThought */
/** The Turn's thinking so far with its next words (#5523), one piece for each place among the calls: words with no call since
 * the last ones go on in the same piece. `ms` counts the whole Turn's thinking, and each piece keeps its own part of it.
 * @param {readonly import('./conversations').Thought[]} thoughts @param {LiveThought} line @returns {import('./conversations').Thought[]} */
export function withThought(thoughts,{thought,ms,after}) {
 const last=thoughts.at(-1); const place=after??last?.after??0;
 const same=last?.after===place?last:null; const before=same?thoughts.slice(0,-1):thoughts;
 const spent=before.reduce((sum,each)=>sum+(each.ms??NaN),0); const own=ms===undefined?NaN:ms-spent;
 return [...before,{text:same?same.text+thought:thought.replace(/^\n+/,''),after:place,...(Number.isNaN(own)?{}:{ms:Math.max(0,own)})}];
}
/** Whether what a read has told so far may be drawn over what the page shows: a read that tells the Turn again from its start waits
 * until it has reached that, so nothing drawn goes and comes back. @param {string} text @param {string} shown */
export const caughtUp=(text,shown)=>text.length>=shown.length||!shown.startsWith(text);
// The Engine's own words while a provider makes the Turn wait (#2520), drawn in the working line in place of "Thinking"; ''
// says the wait ended.
/** @typedef {{wait:string}} LiveWait */
// Whether the Engine sums up the session's earlier messages before it goes on (#5481), said in the working line in place of
// "Thinking" too.
/** @typedef {{summing:boolean}} LiveSumming */
// The Agent put its reaction on a person's message, or took it back (#4567): the session holds it on the message's row.
/** @typedef {{reacted:true}} LiveReacted */
// A steer sent into a socket Turn (#1499): waiting for its Step to end, landed after the first `after` Steps of the view, the
// next Turn of its own (named by its `id`), or let go with a Turn that was stopped. `files`: the names of what it carries (#5168).
/** @typedef {{steer:{id:string,text:string,files?:string[],carries?:import('./carried-boards.mjs').BoardCarried[],state:'waiting'|'landed'|'next'|'merged'|'dropped'|'refused',after?:number}}} LiveSteer */
// A person's message sent from another page of the Conversation (#1589), as this one draws it at once: its words, the
// names of the images staged with it, the Turn it starts, and the Engine's row of it once it wrote one,
// with the message's own uid once known, which stays its own when the Engine writes it on another row (#4477).
// `joined` (#5168): it waited with another, and the Turn that began answers both. `ago` (#5220): how long before this line it was
// handed over, in milliseconds, so the page counts back on its own clock, as it does a view's `ran`.
/** @typedef {{sent:{turn:string,text:string,files?:string[],carries?:import('./carried-boards.mjs').BoardCarried[],row?:number|null,uid?:string,via?:string,joined?:true,ago?:number}}} LiveSent */

// One call starting is added once (a replay sends it again); one ending marks the call of its id, or, when the Engine
// gave the call none, the oldest open call of its tool among those it gave none either (known by their start's number,
// `#<seq>`, which no id of the Engine's holds). An end with no call it belongs to changes nothing.
const cardOf=(/** @type {{whiteboard?:string,whiteboardThings?:string[],question?:number}} */ {whiteboard,whiteboardThings,question})=>({...(whiteboard?{whiteboard}:{}),...(whiteboardThings?{whiteboardThings}:{}),...(question?{question}:{})});
/** @param {LiveCall[]} calls @param {StepEvent} step @returns {LiveCall[]} */
export function withStep(calls,step) {
 if(step.state==='started') {
  if(step.call===null||calls.some(call=>call.call===step.call)) return calls;
  return [...calls,{call:step.call,tool:step.tool,preview:step.preview,state:'started',...(step.label?{label:step.label}:{}),...(step.at!==undefined?{at:step.at}:{})}];
 }
 const at=step.call!==null?calls.findIndex(call=>call.call===step.call&&call.state==='started'):calls.findIndex(call=>call.state==='started'&&call.tool===step.tool&&call.call.startsWith('#'));
 if(at<0) return calls;
 return calls.map((call,index)=>index===at?{...call,state:step.state,...(step.endedAt!==undefined?{endedAt:step.endedAt}:{}),...(step.error?{error:step.error}:{}),...cardOf(step)}:call);
}

// The call made now is the latest one still open; several open at once show the one started last.
// `named` (#1475): each call names its `call`, for a read whose `{detail}` lines name it (a Turn on the socket's).
/** @param {string} run @param {LiveCall[]} calls @param {{named?:boolean}} [options] @returns {LiveView} */
export function liveView(run,calls,{named=false}={}) {
 return {run,steps:calls.flatMap(call=>endedStep(call,named)??[]),now:callNow(calls,named)};
}
const toldCall=(/** @type {LiveCall} */ call,/** @type {boolean} */ named)=>({tool:call.tool,preview:call.preview,...(named?{call:call.call}:{}),...(call.label?{label:call.label}:{}),...(call.error?{error:call.error}:{}),...cardOf(call)});
const endedStep=(/** @type {LiveCall} */ call,/** @type {boolean} */ named)=>call.state==='started'?null:{...toldCall(call,named),state:call.state};
const callNow=(/** @type {LiveCall[]} */ calls,/** @type {boolean} */ named)=>{ const open=calls.findLast(call=>call.state==='started'); return open?toldCall(open,named):null; };
/** What one step changed (#5542), each call named: `calls` is what `withStep` made of `before`, and not the same.
 * @param {LiveCall[]} before @param {LiveCall[]} calls @returns {Omit<LiveChange['change'],'run'>} */
export function liveChange(before,calls) {
 const index=calls.findIndex((call,at)=>call!==before[at]); const step=endedStep(calls[index],true);
 return {...(step?{ended:{at:calls.slice(0,index).filter(call=>call.state!=='started').length,step}}:{}),now:callNow(calls,true)};
}
/** How one read takes its lines (#5542): a change comes out as the whole view it makes of the last one this read told, or null when
 * the read told none of its Turn; any other line comes out as it is. Each read has its own, since it opens with its own view.
 * @returns {<L extends object>(line:L)=>Exclude<L,LiveChange>|LiveView|null} */
export function viewFolder() {
 let view=/** @type {LiveView|null} */(null);
 return line=>{
  if('change' in line) {
   const {ended,...rest}=/** @type {LiveChange} */(/** @type {unknown} */(line)).change;
   if(view?.run!==rest.run) return null;
   const {idle:_idle,...held}=view;
   view={...held,...rest,steps:ended?[...view.steps.slice(0,ended.at),ended.step,...view.steps.slice(ended.at)]:view.steps};
   return view;
  }
  if('steps' in line) view=/** @type {LiveView} */(/** @type {unknown} */(line));
  return /** @type {any} */(line);
 };
}

// The lines a Turn was told in before a reader came, as the fewest that leave them where a reader who followed it from the start
// stands (#5220): the person's messages in their order, one view with the Steps so far, what each call it names opens to, the
// reply's words, the thinking's in its places among the calls (#5523), where each steer is, what the Turn waits on, and its end. A Turn of 122 calls was played again from
// its first, view by view, before the person. Every card is told, a settled one too: the page counts the questions a Turn asked
// before the one it waits on (sessionAheadOfLive in app/conversation/engine-run.ts), and a Team chat draws them all.
/** @param {Iterable<any>} lines @returns {any[]} */
export function foldedLines(lines) {
 const sends=[]; let retry=null; let end=null; let reacted=null;
 const none=()=>({view:null,details:new Map(),said:'',wrote:false,thoughts:[],over:false,wait:'',summing:false,steers:new Map(),cards:[]});
 let now=/** @type {any} */(none());
 const fold=viewFolder();
 for(const rawLine of lines) {
  const line=/** @type {any} */(fold(rawLine)); if(!line) continue;
  if('sent' in line) sends.push(line);
  else if('end' in line) { end=line; break; }
  // A retry waiting for its reset, until its Turn's first view.
  else if('retry' in line) retry=line;
  else if('steps' in line) {
   retry=null;
   // Another Turn than the one told so far: what that one said and did goes with it, as on the page.
   if(now.view&&now.view.run!==line.run) now=none();
   now.view=line; now.wait=''; now.summing=false; if(line.steps.length||line.now) { now.over=true; now.wrote=false; }
  }
  else if('detail' in line) now.details.set(line.detail.call,line);
  else if('delta' in line) { now.said+=line.delta; now.over=true; now.wrote=true; now.wait=''; now.summing=false; }
  else if('thought' in line) { const last=now.thoughts.at(-1); if(last&&last.after===line.after) now.thoughts[now.thoughts.length-1]={...line,thought:last.thought+line.thought}; else now.thoughts.push(line); now.over=false; now.wrote=false; now.wait=''; now.summing=false; }
  else if('wait' in line) now.wait=line.wait;
  else if('summing' in line) now.summing=line.summing;
  else if('steer' in line) now.steers.set(line.steer.id,line);
  else if('reacted' in line) reacted=line;
  else now.cards.push(line);
 }
 return [...sends,...(retry?[retry]:[]),...(now.view?[now.view]:[]),...now.details.values(),...(now.said?[{delta:now.said,...(now.wrote?{}:{over:true})}]:[]),
  ...now.thoughts.map((/** @type {any} */ line,/** @type {number} */ at)=>now.over||at<now.thoughts.length-1?{...line,over:true}:line),...now.steers.values(),...now.cards,...(now.wait?[{wait:now.wait}]:[]),...(now.summing?[{summing:true}]:[]),...(reacted?[reacted]:[]),...(end?[end]:[])];
}
