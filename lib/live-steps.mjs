// The steps of a Run while it works (#646), as the page draws them: the Engine's tool calls, read as they happen through
// the engine contract (`steps`), folded into what the reader sees at each moment. A line is the whole view, never a
// change to one, so a reader who comes in late or reads again is drawn the same: the Run, its calls that ended (done or
// failed) in the Engine's order, and the call it is making now (null between calls and after the last one, when the
// Agent writes the reply). The last line says how the read ended. gtmworks keeps none of it (ADR 0017): once the reply
// is in, the session's turn is the record of the Run's steps (#346).

// shortcut: a Run past 200 calls shows its first 200 live; upgrade if Runs grow so long.
export const mostLiveSteps=200;

// `label`: Hermes's own label of the call, when it sent one (#1329); the tool and its preview stay, as the raw detail.
// `error` (#1640): the first line of a failed call's error, as the live Turn sends it.
// `detail` (#1475): what the call opens to so far, its arguments and, once it ended, its answer (lib/step-detail.mjs).
// `at` (#1549): when a call of a Turn on the Engine's socket started, on the server's clock, when it is known.
/** @typedef {{call:string|null,tool:string,preview:string|null,state:'started'|'done'|'failed',label?:string,at?:number,error?:string,detail?:import('./step-detail.mjs').StepDetail}} StepEvent */
/** @typedef {{call:string,tool:string,preview:string|null,state:'started'|'done'|'failed',label?:string,at?:number,error?:string}} LiveCall */
// `background`: a /bg's task (#1502), which runs on no session the socket holds and which nothing here stops.
// Each call in a view names its `call`, which a `{detail}` line names too (#1475): the view stays as small as before, and
// what a call opens to is sent once each time it changes, beside it.
// `ran` (#1549): how long a Turn on the Engine's socket has run as the line is sent, in milliseconds, and the call made
// now's own `ran`; the page counts on from them on its own clock, so the server's and the browser's need not agree.
// `began`: the Turn's start on the server's clock, sent only to name which start it is (a retry begins the Turn again).
/** @typedef {{run:string,steps:{call?:string,tool:string,preview:string|null,state:'done'|'failed',label?:string,error?:string}[],now:{call?:string,tool:string,preview:string|null,label?:string,ran?:number}|null,background?:true,ran?:number,began?:number}} LiveView */
/** @typedef {{detail:{call:string}&import('./step-detail.mjs').StepDetail}} LiveDetail */
// A Conversation's Turn (#879, #1473) ends with how it went (lib/run-outcome.mjs): did not finish, and why, when it did not.
/** @typedef {LiveView|{end:'ended'|'closed'|'gone'|'unreachable'|'none',run?:string}|import('./run-outcome.mjs').RunEnd&{run?:string,row?:number,dropped?:string[],restarted?:true,refused?:true,lost?:true}} LiveLine */
/** @typedef {{delta:string}} LiveDelta */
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
// when that is known.
/** @typedef {{thought:string,ms?:number}} LiveThought */
// A steer sent into a socket Turn (#1499): waiting for its Step to end, landed after the first `after` Steps of the view, the
// next Turn of its own (named by its `id`), or let go with a Turn that was stopped.
/** @typedef {{steer:{id:string,text:string,state:'waiting'|'landed'|'next'|'dropped'|'refused',after?:number}}} LiveSteer */
// A person's message sent from another page of the Conversation (#1589), as this one draws it at once: its words, the
// names of the images staged with it, the Turn it starts, and the Engine's row of it once it wrote one.
/** @typedef {{sent:{turn:string,text:string,files?:string[],row?:number|null}}} LiveSent */

// One call starting is added once (a replay sends it again); one ending marks the call of its id, or, when the Engine
// gave the call none, the oldest open call of its tool among those it gave none either (known by their start's number,
// `#<seq>`, which no id of the Engine's holds). An end with no call it belongs to changes nothing.
/** @param {LiveCall[]} calls @param {StepEvent} step @returns {LiveCall[]} */
export function withStep(calls,step) {
 if(step.state==='started') {
  if(step.call===null||calls.some(call=>call.call===step.call)||calls.length>=mostLiveSteps) return calls;
  return [...calls,{call:step.call,tool:step.tool,preview:step.preview,state:'started',...(step.label?{label:step.label}:{}),...(step.at!==undefined?{at:step.at}:{})}];
 }
 const at=step.call!==null?calls.findIndex(call=>call.call===step.call&&call.state==='started'):calls.findIndex(call=>call.state==='started'&&call.tool===step.tool&&call.call.startsWith('#'));
 if(at<0) return calls;
 return calls.map((call,index)=>index===at?{...call,state:step.state,...(step.error?{error:step.error}:{})}:call);
}

// The call made now is the latest one still open; several open at once show the one started last.
// `named` (#1475): each call names its `call`, for a read whose `{detail}` lines name it (a Turn on the socket's).
/** @param {string} run @param {LiveCall[]} calls @param {{named?:boolean}} [options] @returns {LiveView} */
export function liveView(run,calls,{named=false}={}) {
 const open=calls.findLast(call=>call.state==='started');
 const labelled=(/** @type {{call:string,label?:string,error?:string}} */ call)=>({...(named?{call:call.call}:{}),...(call.label?{label:call.label}:{}),...(call.error?{error:call.error}:{})});
 return {run,steps:calls.flatMap(call=>call.state==='started'?[]:[{tool:call.tool,preview:call.preview,state:call.state,...labelled(call)}]),
  now:open?{tool:open.tool,preview:open.preview,...labelled(open)}:null};
}

// The lines for one Run: its view at once (nothing made yet), then again each time a call starts or ends, and its end.
// Older calls the Engine no longer has are gone from the view; the rest is still drawn.
// With `reply` (#876, a Conversation whose messages are the Engine's), each piece of the reply as it is written is a line
// of its own between them, `{delta}`, which the reader adds to the words it shows; gtmworks keeps none of it.
/** @param {string} run @param {AsyncIterable<import('./engine.mjs').RunEvent>} events @param {{reply?:boolean}} [options] @returns {AsyncGenerator<LiveLine|LiveDelta>} */
export async function* liveLines(run,events,{reply=false}={}) {
 let calls=/** @type {LiveCall[]} */([]);
 yield liveView(run,calls);
 for await(const event of events) {
  if('end' in event) { yield {end:event.end,...('paused' in event&&event.paused?{paused:/** @type {const} */(true)}:{})}; return; }
  if(reply&&'delta' in event) { yield {delta:event.delta}; continue; }
  if(!('step' in event)) continue;
  const next=withStep(calls,event.step);
  if(next!==calls) { calls=next; yield liveView(run,calls); }
 }
 yield {end:'closed'};
}
