import { engineRequest, bodyLimit, bothListeners } from './transport.mjs';
import { keptKey, noteWrite, readScope, revealRead, writeCount } from './read-scope.mjs';
import { writesEngine } from '../settings-part-kept.mjs';
import { isOlder, markOlder } from './older-plugin.mjs';

// One Agent is one Hermes profile (ADR 0011). Profiles are made and read on Hermes's management listener (its
// dashboard, port 9119 of the same host unless the connection names another address), authenticated with the same key
// as the Run API. A new profile has no Run API key of its own, so creating an Agent also gives it the connection's key;
// a create that stops part way is failed, and its profile reads as not ready rather than being changed by a retry.
export const agentName=/^[a-z0-9][a-z0-9_-]{0,63}$/;
// A model is "provider/model", split on the first slash (openrouter/anthropic/claude-opus-4.6); none keeps the default.
export const modelOf=model=>/^([^/\s]+)\/(\S+)$/.exec(model)?.slice(1)||null;
export const noAgent=state=>({state,agent:null});
// The state an answer that is not a success means: older for a route the running Engine's plugin does not have yet (#4491,
// older-plugin.mjs), refused for a refused key, unreachable for anything else.
export const refusal=response=>isOlder(response)?'older':[401,403].includes(response.status)?'refused':'unreachable';
/** One call to the management listener. An answer that says the running plugin lacks the route is marked as such.
 * @param {any} connection @param {string} path @param {{method?:string,body?:any,timeout?:number,signal?:AbortSignal,apart?:boolean,limit?:number}} [call] */
export async function manage(connection,path,call) {
 const step=await asked(connection,path,call);
 await markOlder(connection,path,step.response,step.result);
 return step;
}
// `apart`: a call whose time is not the listener's, an app's test (transport.mjs engineRequest, #3266).
async function asked(connection,path,{method='GET',body,timeout=method==='POST'?15000:5000,signal,apart=false,limit=bodyLimit}={}) {
 // A read the Settings part fetched together beforehand (read-scope.mjs) is answered from what the Engine said then; any
 // write drops every kept answer, so no read after one is the earlier one.
 const kept=readScope();
 // Showing a key's value (lib/engine/agents.mjs), asking a ticket for the board's socket (lib/engine/board.mjs) and an app's
 // connection test (lib/engine/apps.mjs) are POSTs that change nothing: no write to the answers kept (lib/settings-part-kept.mjs
 // writesEngine). The board's ticket is asked by every open board, and a Settings page starts a test for each app it shows,
 // so counting either dropped every Settings read's answers in this process each time one was asked (#3216, #3266).
 if(writesEngine(method,path)) {
  kept?.clear(); noteWrite();
  try {
   const response=await engineRequest(connection,{listener:'management',path,method,...(body?{body}:{}),deadline:timeout,...(signal?{signal}:{}),...(apart?{apart}:{}),limit});
   return {response,result:await boundedJson(response,limit)};
  } finally { noteWrite(); }
 }
 if(kept) {
  // A reveal is kept under the form a batch asks it in (#2499); a body without both names is never kept.
  const reveal=method==='POST'&&path==='/api/env/reveal'&&typeof body?.profile==='string'&&typeof body?.key==='string';
  const key=keptKey(connection.address,reveal?revealRead(body.profile,body.key):path);
  // A board's ticket is used once: never one kept.
  const found=method==='GET'||reveal?kept.get(key):undefined;
  if(found&&found.writes===writeCount()) return {response:{ok:found.status>=200&&found.status<300,status:found.status},result:structuredClone(found.body)};
  if(found) kept.delete(key);
 }
 const response=await engineRequest(connection,{listener:'management',path,method,...(body?{body}:{}),deadline:timeout,...(signal?{signal}:{}),...(apart?{apart}:{}),limit});
 return {response,result:await boundedJson(response,limit)};
}
export const reachable=bothListeners;
export const query=name=>`?profile=${encodeURIComponent(name)}`;
export const stepState=step=>isOlder(step.response)?'older':[401,403].includes(step.response.status)?'refused':'failed';
export const noProfile=state=>({state,toolsets:null});
// A run record holds at most a 200,000-character reply (4 bytes a character at most), well under this limit.
export const tooLarge=Symbol('tooLarge');
export async function boundedJson(response,limit=bodyLimit) {
 const reader=response.body?.getReader(); if(!reader) return null;
 const chunks=[]; let size=0;
 for(;;) {
  const {done,value}=await reader.read();
  if(done) break;
  size+=value.byteLength;
  if(size>limit) { await reader.cancel().catch(()=>{}); return tooLarge; }
  chunks.push(value);
 }
 const body=new Uint8Array(size); let at=0; for(const chunk of chunks) { body.set(chunk,at); at+=chunk.byteLength; }
 try { return JSON.parse(new TextDecoder().decode(body)); } catch { return null; }
}
// How long any one read of the Engine may take before it is unreachable.
export const requestTime=5000;
