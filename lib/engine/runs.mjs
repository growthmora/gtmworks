import { engineRequest, EngineFailure, isHermesAddressAllowed, onProfile, withCause } from './transport.mjs';
import { sessionIdLike } from './sessions.mjs';
import { boundedJson, tooLarge, requestTime } from './wire.mjs';
import { noProvider, refusalOf, resetOf } from '../model-failure.mjs';
import { modelCause } from '../run-cause.mjs';

// One conversation is one Hermes session; the same idempotency key replays the same run. Instructions are Hermes's
// per-run system prompt (v0.23.0 /v1/runs `instructions`, an ephemeral prompt that is not stored in the session).
const runPath=(profile,rest='')=>onProfile(profile,`/v1/runs${rest}`);
// A start has four outcomes. A run id: Hermes started it (or replayed it for the same key). null: Hermes refused it: the
// address is not allowed, or on the first attempt Hermes answered with a refusal. startNotReached: on the first attempt
// nothing could connect (#413), so the request never reached Hermes and the start may be made again as a first one.
// startUnknown: the request may have reached Hermes but no usable answer came back (a timeout, a connection
// closed mid-answer, a gateway's 502, 503 or 504, an accepted answer without a run id), so the run may exist; the caller keeps its reservation and asks again with the same
// idempotency key and the same body (`retry`), and every outcome but a run id stays unknown, until Hermes says which.
export const startUnknown=Object.freeze({state:'unknown'});
export const startNotReached=Object.freeze({state:'notReached'});
// A start whose key Hermes already holds for a different body; never an answer of the engine contract.
const keyConflict=Object.freeze({state:'keyConflict'});
// A start the Engine had no room for (#877, docs/engine-probes/conversation-read.md answer 3), so no Run was made for it:
// `busy`, the Engine already runs as many Runs at once as it takes (429 rate_limit_exceeded, gateway.api_server
// .max_concurrent_runs, 10 as shipped) and says when to ask again (Retry-After, in seconds); `queueFull`, the session
// already holds as many waiting Runs as it keeps (409 queue_full, 32 in the pinned release).
const startQueueFull=Object.freeze({state:'queueFull'});
/** @param {Response} response */
const busyOf=response=>{ const after=Number(response.headers.get('retry-after')); return {state:/** @type {const} */('busy'),retryAfter:Number.isFinite(after)&&after>0?Math.min(after,30):1}; };
// A Run on a chosen model (#158) names its provider and model, as the Engine takes them for that Run alone
// (gateway/platforms/api_server.py 269-291, _request_agent_overrides); the profile's own model is left as it is.
// A Run on a session whose id gtmworks chose (#876) names it in the body (`session_id`, as the probe measured: the
// session takes that id from its first Run, docs/engine-probes/conversation-read.md answer 1) and sends no session key.
export async function startRun({address,profile,key,input,instructions,history,model,sessionKey,sessionId,idempotencyKey,author,retry=false}) {
 if(!isHermesAddressAllowed(address)) return retry?startUnknown:null;
 const body={input,...(instructions?{instructions}:{}),...(history?.length?{conversation_history:history}:{}),...(model?{provider:model.provider,model:model.model}:{}),...(sessionId?{session_id:sessionId}:{}),...(author?{author}:{})};
 const request={method:'POST',path:runPath(profile),headers:{...(sessionKey?{'X-Hermes-Session-Key':sessionKey}:{}),'Idempotency-Key':idempotencyKey},body,deadline:10000,now:true};
 // A request that got no answer is sent once more at once: the same key and body make it the same run, and a
 // connection closed under a reused socket is answered by the second attempt. Only the first attempt can prove the run
 // did not start (nothing connected, or Hermes itself refused it); once an answer was lost, or a gateway answered
 // 502, 503 or 504, every later failure leaves the outcome unknown.
 // A retry of a start that was once unknown (`retry`) begins lost: no answer can prove that start did not happen.
 let lost=retry;
 for(let attempt=1;attempt<=2;attempt++) {
  let response;
  try { response=await engineRequest({address,key},request); }
  catch(failure) { if(!lost&&failure instanceof EngineFailure&&!failure.sent) return startNotReached; lost=true; continue; }
  if([502,503,504].includes(response.status)) { lost=true; continue; }
  // The key names a Run Hermes admitted with another body (`idempotency_key_conflict`, api_server_runs.py
  // _replay_or_conflict): the caller decides whether it knows that other body (#708).
  if(response.status===409||response.status===429) {
   const code=(await response.json().catch(()=>null))?.error?.code;
   if(response.status===409&&code==='idempotency_key_conflict') return keyConflict;
   // Once an answer was lost, a refusal for room proves nothing: the Engine asks for room before it replays a key, so
   // the lost start may be the very Run that filled it.
   if(response.status===409&&code==='queue_full') return lost?startUnknown:startQueueFull;
   if(response.status===429&&code==='rate_limit_exceeded') return lost?startUnknown:busyOf(response);
  }
  if(response.status!==202&&response.status!==200) return lost?startUnknown:null;
  try {
   const run=(await response.json())?.run_id;
   return typeof run==='string'&&/^[\w.:-]{1,200}$/.test(run)?run:startUnknown;
  } catch { return startUnknown; }
 }
 return startUnknown;
}
// A person's message as one Run on their Conversation's own session (#876, ADR 0033): its words as the input, the
// Member's own note as the Run's instructions and nothing else, and the send key as the Run's idempotency key, so the
// same send replays the same Run. The Engine queues it behind a Run already working on the session.
// A start whose answer was lost (`startUnknown`) may have made the Run: it is asked again with the same key and body,
// which replays that Run, as `retry` (#876).
// A Conversation's Runs name no model (#1095): startSessionRun takes none, so every Run on a session runs on its Agent's
// profile's own model. The Conversation the main Agent opened gives its first Run the opening as the Run's history
// (`history`), which the Engine reads for that turn and does not write into the session
// (agent/session_persistence.py _db_flush_collect).
/** @param {{address:string,profile:string,key:string,session:string,input:unknown,instructions?:string,history?:import('../engine.mjs').HistoryEntry[],idempotencyKey:string,author?:{id:string},retry?:boolean}} start `author`: who wrote it, in Hermes's own field, which it hands to the turn this message starts and to no other (#4607) */
export function startSessionRun({address,profile,key,session,input,instructions,history,idempotencyKey,author,retry=false}) {
 if(typeof session!=='string'||!sessionIdLike.test(session)) return Promise.resolve(null);
 return startRun({address,profile,key,input,instructions,history,sessionId:session,idempotencyKey,author,retry});
}
// A Run the Engine queued by delivery (a Bot Chat turn's, #1027) records the provider's answer alone, `HTTP 401: …`, and
// no output, so none of the Engine's sentences is there to read: the status in it names the cause, as in a Routine's error
// (lib/run-cause.mjs). A rate limit is none of these, as a send again can work.
const refusedAs={credit:'credit',signIn:'key',model:'model'};
/** @param {string} text @returns {'credit'|'key'|'model'|null} */
const answerRefused=text=>/^HTTP \d{3}\b/.test(text)?refusedAs[modelCause(text)??'']??null:null;
/** A Run ended by the Engine's own stop (#5938): `ended` when it had ended by itself already, `gone` when the Engine no longer holds it.
 * @param {{address:string,profile:string,key:string,run:string}} asked @returns {Promise<{state:'stopped'|'ended'|'gone'|'unreachable'}>} */
export async function stopRun({address,profile,key,run}) {
 if(!isHermesAddressAllowed(address)) return {state:'unreachable'};
 try {
  const response=await engineRequest({address,key},{path:runPath(profile,`/${encodeURIComponent(run)}/stop`),method:'POST',body:{},now:true});
  const result=await boundedJson(response);
  if(response.ok) return {state:['completed','failed'].includes(result?.status)?'ended':'stopped'};
  return {state:response.status===404&&result?.error?.code==='run_not_found'||response.status===409&&result?.error?.code==='run_not_active'?'gone':'unreachable'};
 } catch { return {state:'unreachable'}; }
}
export async function readRun({address,profile,key,run}) {
 const unreachable={status:'unreachable',output:null,session:null,usage:null};
 if(!isHermesAddressAllowed(address)) return unreachable;
 try {
  const response=await engineRequest({address,key},{path:runPath(profile,`/${encodeURIComponent(run)}`),now:true});
  const result=await boundedJson(response);
  // An answer too large to be a run record is never read to its end: the worker calls Hermes on its own, so one
  // endless body must not exhaust it, and that run is failed rather than asked again forever.
  if(result===tooLarge) return {...unreachable,status:'failed'};
  // Hermes answers 404 run_not_found for a run it no longer knows (after a restart, say): that run will never finish.
  // Any other failure (a wrong address, a proxy) may pass, so the run stays open.
  if(!response.ok) return response.status===404&&result?.error?.code==='run_not_found'?{...unreachable,status:'lost'}:unreachable;
  // A turn that was running when the Engine restarted (#1407, docs/engine-probes/lost-turn.md) is `unknown`: it will
  // never finish, and every Run sent on its session after it waits behind it.
  if(result?.status==='unknown') return {...unreachable,status:'unknown',session:typeof result.session_id==='string'?result.session_id.slice(0,200):null};
  const status=['completed','failed','cancelled','interrupted'].includes(result?.status)?result.status:'running';
  const question=status==='running'?questionOf(result?.pending_controls):null;
  const permission=status==='running'?permissionOf(result?.pending_controls):null;
  // A failed Run names its cause only in words: a model refusal in the record's output (#457), no provider in error (#422).
  const failure=status==='failed'?failureText(result):null;
  // A Run that failed before its model call names no cause in the record: the pinned release puts a plain "couldn't
  // connect" line in its output (gateway/run_turn_runner.py _resolution_failure_reply), and the AuthError's own words
  // with no_provider_configured only on the run.failed event's error (api_server_runs.py _finish). The event is read
  // once for such a Run, so every caller names the cause: the live read, the worker's held Runs, and a person who comes
  // back after the Run ended.
  const cause=status==='failed'&&!noProvider(failure)&&!refusalOf(failure??'')?await eventFailure({address,profile,key,run})??failure:failure;
  // The provider's answer alone is read by the fuller reader first: one past its plan's free tier names a model too.
  const modelRefused=answerRefused(cause??'')??refusalOf(cause??'');
  const secondsToReset=modelRefused==='access'?resetOf(/** @type {string} */(cause)):null;
  const served=status==='completed'?modelPair(result?.runtime):null;
  const chosen=served?modelPair(result.runtime.requested):null;
  // A Bot Chat turn's record names the delivery the Engine queued it by (#1027): the id the stored message carries as
  // `bot:<delivery_id>`, which is what gtmworks's row for the message's writer is keyed by.
  const delivery=typeof result?.delivery_id==='string'&&/^[a-z0-9]{16,80}$/.test(result.delivery_id)?result.delivery_id:null;
  return {status,output:status==='completed'&&typeof result.output==='string'?result.output:null,session:typeof result.session_id==='string'?result.session_id.slice(0,200):null,usage:usageOf(result.usage),...(delivery?{delivery}:{}),
   ...(question?{question}:{}),...(permission?{permission}:{}),...(cause&&noProvider(cause)?{noModel:true}:{}),...(modelRefused?{modelRefused}:{}),
   ...(secondsToReset?{resetsAt:new Date(Date.now()+secondsToReset*1000).toISOString()}:{}),...(served?{served}:{}),...(chosen?{chosen}:{})};
 } catch(error) { return withCause({...unreachable},error); }
}
// The words a failed Run's end names, read from its own event stream: the run.failed event's error (the Engine's cause)
// or output. Bounded by the request's time: a failed Run has ended and its stream closes at once, and one that stalls
// after its head names no cause rather than holding the read.
/** @param {{address:string,profile:string,key:string,run:string}} read @returns {Promise<string|null>} */
async function eventFailure({address,profile,key,run}) {
 if(!isHermesAddressAllowed(address)) return null;
 let response;
 try { response=await engineRequest({address,key},{path:runPath(profile,`/${encodeURIComponent(run)}/events`),headers:{Accept:'text/event-stream'},deadline:requestTime,stream:true,now:true,signal:AbortSignal.timeout(requestTime)}); }
 catch { return null; }
 if(!response.ok||!response.body) { await response.body?.cancel().catch(()=>{}); return null; }
 const reader=response.body.pipeThrough(new TextDecoderStream()).getReader();
 let buffer=''; /** @type {string|null} */ let failure=null;
 try {
  reading: for(;;) {
   const {done,value}=await reader.read();
   if(done) break;
   buffer=withChunk(buffer,value);
   for(let at=buffer.indexOf('\n\n');at>=0;at=buffer.indexOf('\n\n')) {
    const {closed,event}=frameOf(buffer.slice(0,at)); buffer=buffer.slice(at+2);
    if(closed) break reading;
    if(terminalEvents.has(event?.event)) failure=[event.error,event.output].filter(text=>typeof text==='string'&&text).join('\n')||null;
   }
   if(buffer.length>frameLimit) break;
  }
 } catch { /* the stream broke: no cause is named */ }
 finally { await reader.cancel().catch(()=>{}); }
 return failure;
}
// The model a completed Run's record names (#644): `runtime` is the provider and model that answered it, which after a
// move to the Fallback model is that model (api_server_runs.py _served_runtime; the record's own `model` only echoes the
// request), and `runtime.requested` the pair the Run named, absent when it ran on its profile's own model. Both are ids
// the Engine cleaned (api_server.py _sanitize_runtime_metadata); a blank or odd one is none.
/** @param {any} value @returns {{provider:string,model:string}|null} */
const modelPair=value=>{
 const id=text=>typeof text==='string'&&/^[^\s\u0000-\u001f]{1,200}$/.test(text);
 return id(value?.provider)&&id(value?.model)?{provider:value.provider,model:value.model}:null;
};
/** @param {any} result */
const failureText=result=>[result?.output,result?.error].filter(text=>typeof text==='string').join('\n')||null;
// A Run waiting on its person (#138; v0.23.0 clarify, measured): still `running`, with the question in pending_controls,
// one at a time. Hermes appends a skip hint to the text the person never types, and marks the first of two or more
// choices recommended; both are its words, not the Agent's. Its id carries what the answer must name (prompt_id and
// execution_generation); only this driver reads it.
const skipHint=/\n+Reply "skip" to skip this question\.\s*$/;
// What a Run waits on in its pending_controls, of one kind (a question or a request to act), with the id gtmworks gives
// it: the prompt_id and the turn's execution_generation, as `<prompt_id>@<generation>`.
/** @param {unknown} controls @param {'clarify'|'approval'} kind @returns {{id:string,control:any}|null} */
function pendingControl(controls,kind) {
 const control=Array.isArray(controls)?controls.find(each=>each?.kind===kind):null;
 if(!control||typeof control.prompt_id!=='string'||!/^[\w-]{1,100}$/.test(control.prompt_id)||!Number.isSafeInteger(control.execution_generation)||control.execution_generation<0) return null;
 return {id:`${control.prompt_id}@${control.execution_generation}`,control};
}
const recommended=' (Recommended)';
// A question's words and choices as the Agent wrote them, without the Engine's hint and mark: the live card's, and the
// one the Conversation reads back from its session (#1328, lib/conversation-questions.ts).
/** @param {string} text */
export const askedText=text=>text.replace(skipHint,'');
/** @param {unknown} given @returns {string[]} */
export function askedChoices(given) {
 const choices=Array.isArray(given)&&given.every(choice=>typeof choice==='string')?[...given]:[];
 if(choices.length>=2&&choices[0].endsWith(recommended)) choices[0]=choices[0].slice(0,-recommended.length);
 return choices;
}
/** @param {unknown} controls @returns {import('../engine.mjs').RunQuestion|null} */
function questionOf(controls) {
 const pending=pendingControl(controls,'clarify');
 const asked=pending?.control;
 if(!pending||typeof asked.question!=='string') return null;
 return {id:pending.id,text:askedText(asked.question),choices:askedChoices(asked.choices),multiple:asked.multi_select===true};
}
// A Run parked for its person's consent (#163; #1139, measured on v0.23.0: gateway/session_pending_controls.py register,
// api_server_authority_runs.py run_projection): status waiting_for_approval, still running, with the request in
// pending_controls (kind approval), its command and description already redacted by Hermes. Of its choices, session has
// no button and is never offered. A request without once and deny is not one gtmworks can answer.
/** @type {import('../engine.mjs').PermissionChoice[]} */
const permissionChoices=['once','always','deny'];
// What an "always" answer keeps in the profile's command_allowlist (#166): for an app's tool the one key the trust gate
// remembers, mcp:<server>/<tool> (tools/mcp_tool_handlers.py _trust_approval_key 60-64), read from the gate's own first
// sentence (_ask_for_call). A flagged command's pattern keys (tools/approval.py _persist_choice) are not in the request
// the pinned release lists, so the request names none.
const appToolAsked=/^MCP tool '([^'\n]{1,200})' on UNTRUSTED server '([^'\n]{1,200})' wants to run\./;
/** @param {string} command @returns {string[]} */
function allowsOf(command) {
 const tool=appToolAsked.exec(command);
 return tool?[`mcp:${tool[2]}/${tool[1]}`]:[];
}
/** @param {unknown} controls @returns {import('../engine.mjs').RunPermission|null} */
function permissionOf(controls) {
 const pending=pendingControl(controls,'approval');
 const request=pending?.control;
 if(!pending||!Array.isArray(request.choices)) return null;
 const offered=/** @type {unknown[]} */(request.choices);
 const choices=permissionChoices.filter(choice=>offered.includes(choice));
 if(!choices.includes('once')||!choices.includes('deny')) return null;
 const text=(/** @type {unknown} */ value)=>typeof value==='string'?value:'';
 const allows=choices.includes('always')?allowsOf(text(request.command)):[];
 return {id:pending.id,description:text(request.description),command:text(request.command),choices,allows};
}
/** @param {string} text */
const json=text=>{ try { return JSON.parse(text); } catch { return null; } };

// A failed Run's event stream, server-sent frames numbered from 0 (v0.23.0 GET /v1/runs/<run>/events,
// gateway/platforms/api_server_runs.py _handle_run_events; the same key and permission as its record), whose terminal
// event names the failure's words.
const terminalEvents=new Set(['run.completed','run.failed','run.cancelled','run.interrupted']);
const frameLimit=1024*1024;
/** @param {string} frame */
function frameOf(frame) {
 const data=[]; let closed=false;
 for(const line of frame.split('\n')) {
  const colon=line.indexOf(':'); const field=colon<0?line:line.slice(0,colon); const value=colon<0?'':line.slice(colon+1).replace(/^ /,'');
  if(field==='data') data.push(value); else if(field===''&&value.trim()==='stream closed') closed=true;
 }
 return {closed,event:data.length?json(data.join('\n')):null};
}
// A stream's text so far with the next chunk added, every line end as \n. A \r\n split between two chunks is one line
// end: a \r last in the text waits for what follows it.
/** @param {string} buffer @param {string} chunk */
function withChunk(buffer,chunk) {
 const text=buffer+chunk; const pending=text.endsWith('\r')?1:0;
 return text.slice(0,text.length-pending).replace(/\r\n?/g,'\n')+(pending?'\r':'');
}
// The tokens Hermes reported for a run; anything missing or malformed is unknown (null), never zero. `input` is every
// token the Agent read (#2143): what the provider counted as input, what it served from its cache and what it wrote to
// it. `cached` is the part read from the cache, left out when Hermes does not count it, so a cached read is not taken
// for a full-price one.
export const count=value=>Number.isSafeInteger(value)&&value>=0;
export function usageOf(usage) {
 if(!(count(usage?.input_tokens)&&count(usage?.output_tokens))) return null;
 const cached=count(usage?.cache_read_tokens)?usage.cache_read_tokens:0;
 const written=count(usage?.cache_write_tokens)?usage.cache_write_tokens:0;
 return {input:usage.input_tokens+cached+written,output:usage.output_tokens,...(count(usage?.cache_read_tokens)?{cached}:{})};
}
