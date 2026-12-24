import { WebSocketServer } from 'ws';
import { agentEngine, wakeFeedLimit as feedLimit } from './engine/handle.mjs';
import { permission, permitted } from './route-permissions.mjs';
import { socketPerson } from './socket-person.mjs';
import { sessionEnded } from './cookie-session.mjs';
import { isUuid } from './uuid.mjs';
import { movedAway, movedCode } from './holding.mjs';

// The wake word "hey hermes" (#1506): a WebSocket gtmworks carries itself, at /api/wake/ws on its own address (beside the
// Screen's stream, lib/screen-stream.mjs). The browser never reaches the Engine (ADR 0011): gtmworks's web server takes the
// upgrade (scripts/web-server.mjs), checks the person as the page would, and holds the Engine's own wake listener for the
// Conversation's Agent (lib/engine/wake.mjs) for as long as the browser's socket is open. The socket is opened when the
// person turns the ear on and closed when they turn it off or the page goes, so it listens only then; nothing is kept.
//
// From the browser: binary frames, its microphone as 16 kHz mono 16-bit PCM (little-endian), and {resume:true} once the
// voice conversation the phrase started has ended. From gtmworks, one JSON object per text frame: {listening:phrase} once
// the Engine listens (again), {heard:phrase} when it heard it, and {refused:'unavailable'|'owned'|'failed'|'deaf'} when it
// will not listen: no detector on this Engine, another listener holds it, it did not answer, or it refused what was fed
// to it again and again. A refusal is followed by the socket's close.
//
// What the browser sends while the Engine does not listen (arming, or paused once it heard the phrase) is dropped. At
// most two seconds wait to be fed, the oldest dropped first, so the detector hears what was said last; one feed is in
// flight at a time, with up to a third of a second in it (Desktop's own batching, src/lib/wake-client-capture.ts).
//
// Who may: a person who may write in the Company, in their own Conversation with an Agent, as a live voice conversation
// is (app/api/live-voice). The person is read from the session cookie as the Screen's stream reads them
// (lib/socket-person.mjs), and asked again every minute: a token that ran out closes with 4401, a Conversation no longer
// theirs with 4404.
export const wakeStreamPath='/api/wake/ws';
const heartbeat=15000;
const recheckEvery=60000;
const textLimit=200;
// Up to a third of a second of PCM in one feed (four of the Engine's 80 ms frames).
const feedMost=4*2560;
// Feeds the Engine refuses, or does not answer, in a row before the ear is told it is deaf (Desktop's own limit).
const refusalsMost=5;
export const wakeCloseCodes={signedOut:4401,notFound:4404,unreachable:4503,refused:4000};

/** @typedef {{db:any,expiresAt:number,company:string,conversation:string,person:string,agent:string}} Seat */
/** @typedef {{admit:(request:import('node:http').IncomingMessage,query:URLSearchParams)=>Promise<Seat|{refused:number}>,listener:(at:any,hears:{heard:(phrase:string)=>void,ended:()=>void})=>Promise<import('./engine.mjs').WakeListenerOpen|null>,access:(at:any)=>Promise<'ok'|'none'|'signedOut'|null>}} People */

/** @param {any} db @param {string} company @param {string} person @param {string} conversation */
async function ownAgent(db,company,person,conversation) {
 const {data,error}=await db.from('conversations').select('agent_id,person_id').eq('id',conversation).eq('company_id',company).maybeSingle();
 if(error) return null;
 if(typeof data?.person_id==='string'&&data.person_id!==person) {
  const {data:admin,error:gate}=await db.rpc('is_company_owner',{c:company});
  if(gate||admin!==true) return '';
 }
 return typeof data?.agent_id==='string'?data.agent_id:'';
}

/** @type {People} */
export const signedInPeople={
 async admit(request,query) {
  const company=query.get('company')??'', conversation=query.get('conversation')??'';
  if(!isUuid(company)||!isUuid(conversation)) return {refused:400};
  const signedIn=await socketPerson(request);
  if('refused' in signedIn) return signedIn;
  const {db,person}=signedIn;
  if(!await permitted(db,'contributor',company,person)) return {refused:wakeCloseCodes.notFound};
  const agent=await ownAgent(db,company,person,conversation);
  if(agent===null) return {refused:wakeCloseCodes.unreachable};
  if(!agent) return {refused:wakeCloseCodes.notFound};
  return {db,expiresAt:signedIn.expiresAt,company,conversation,person,agent};
 },
 async listener(at,hears) {
  const found=await agentEngine(at.db,{company:at.company,agent:at.agent});
  return found.state==='found'?await found.engine.wake.listener(hears):null;
 },
 async access(at) {
  if(Date.now()>=at.expiresAt||await sessionEnded(at.db,at.person)) return 'signedOut';
  const may=await permission(at.db,'contributor',at.company,at.person);
  if(may!=='allowed') return may==='refused'?'none':null;
  const agent=await ownAgent(at.db,at.company,at.person,at.conversation);
  return agent===null?null:agent===at.agent?'ok':'none';
 },
};

/** @param {import('ws').WebSocket} browser @param {any} at @param {{people:People,recheck:number}} options */
async function serve(browser,at,{people,recheck}) {
 const send=message=>{ if(browser.readyState===browser.OPEN) browser.send(JSON.stringify(message)); };
 // `listening` once the Engine listens and until it heard the phrase; `phrase`, what it listens for (empty when the
// Engine's label for it may not be shown, lib/engine/wake.mjs).
 let listening=false; let phrase=''; let ended=false; let feeding=false; let refusals=0; let armed=false;
 /** @type {Buffer[]} */ let waiting=[]; let waitingBytes=0;
 const drop=()=>{ waiting=[]; waitingBytes=0; };
 const opened=await people.listener(at,{
  heard:said=>{ if(ended) return; listening=false; drop(); send({heard:said||phrase}); },
  ended:()=>{ if(!ended) browser.close(wakeCloseCodes.unreachable,'engine gone'); },
 }).catch(()=>null);
 if(!opened||opened.state!=='open') { browser.close(wakeCloseCodes.unreachable,'unreachable'); return; }
 const listener=opened.listener;
 // The page went while the Engine was being reached.
 if(browser.readyState!==browser.OPEN) { listener.close(); return; }
 const refuse=reason=>{ send({refused:reason}); browser.close(wakeCloseCodes.refused,reason); };
 const end=()=>{
  if(ended) return; ended=true; listening=false; drop();
  clearInterval(beat); clearInterval(rechecking);
  // The listener this page armed is let go before its connection, as Desktop's off does (the close alone would release
  // it, but not write the Engine's switch back off). One refused or never armed lets nothing go: another page's is not
  // its to stop.
  if(armed) void listener.stop().catch(()=>{}).finally(()=>listener.close());
  else listener.close();
 };
 // One feed in flight; what waits goes in order, up to a third of a second each.
 const drain=async()=>{
  if(feeding) return; feeding=true;
  try {
   while(listening&&!ended&&waitingBytes) {
    const all=Buffer.concat(waiting); const chunk=all.subarray(0,feedMost); const rest=all.subarray(chunk.length);
    waiting=rest.length?[rest]:[]; waitingBytes=rest.length;
    const fed=await listener.feed(chunk);
    // A feed refused, or never answered (a timeout or an error, null), is one the Engine did not hear.
    if(fed===true) refusals=0;
    else if(++refusals>=refusalsMost) { refuse('deaf'); return; }
   }
  } finally { feeding=false; }
 };
 // Another process holds from here on (#4494): the Engine has one listener, so it is let go before the page asks there.
 const moved=movedAway();
 const away=async()=>{ listening=false; if(armed) { armed=false; await listener.stop().catch(()=>{}); } browser.close(movedCode,'moved'); listener.close(); };
 moved.addEventListener('abort',away,{once:true});
 browser.on('close',()=>{ moved.removeEventListener('abort',away); end(); });
 browser.on('error',end);
 let answered=true;
 browser.on('pong',()=>{ answered=true; });
 const beat=setInterval(()=>{ if(!answered) { browser.terminate(); return; } answered=false; browser.ping(); },heartbeat);
 const rechecking=setInterval(async()=>{
  const may=await people.access(at).catch(()=>null);
  if(may==='signedOut') browser.close(wakeCloseCodes.signedOut,'signed out');
  else if(may==='none') browser.close(wakeCloseCodes.notFound,'not yours');
 },recheck);
 browser.on('message',(data,binary)=>{
  if(binary) {
   if(!listening) return;
   const pcm=Buffer.isBuffer(data)?data:Buffer.concat(/** @type {Buffer[]} */(Array.isArray(data)?data:[Buffer.from(/** @type {ArrayBuffer} */(data))]));
   // Whole 16-bit samples only.
   const whole=pcm.subarray(0,pcm.length-pcm.length%2);
   if(!whole.length) return;
   waiting.push(whole); waitingBytes+=whole.length;
   // The oldest goes first past two seconds, a whole sample at a time.
   if(waitingBytes>feedLimit) { const all=Buffer.concat(waiting); const kept=all.subarray(all.length-feedLimit); waiting=[kept]; waitingBytes=kept.length; }
   void drain();
   return;
  }
  const text=String(data); if(text.length>textLimit) return;
  let message; try { message=JSON.parse(text); } catch { return; }
  if(message?.resume===true&&!listening&&armed&&!ended) {
   void listener.resume().then(resumed=>{
    if(ended) return;
    if(!resumed) { refuse('failed'); return; }
    listening=true; refusals=0; send({listening:phrase});
   });
  }
 });

 const started=await listener.start();
 if(ended) { if(started.state==='listening') void listener.stop().catch(()=>{}).finally(()=>listener.close()); return; }
 if(started.state!=='listening') { refuse(started.state); return; }
 phrase=started.phrase; listening=true; armed=true;
 send({listening:phrase});
}

/** @param {{people?:People,recheck?:number}} [options] */
export function wakeStreams({people=signedInPeople,recheck=recheckEvery}={}) {
 // A browser's frames are small (a few hundred milliseconds of PCM each); a larger one is refused by the socket.
 const sockets=new WebSocketServer({noServer:true,maxPayload:feedLimit});
 /** @param {import('node:http').IncomingMessage} request @param {import('node:stream').Duplex} socket @param {Buffer} head @param {URLSearchParams} query */
 return async(request,socket,head,query)=>{
  socket.on('error',()=>{});
  /** @type {any} */
  let at;
  try { at=await people.admit(request,query); } catch { at={refused:wakeCloseCodes.unreachable}; }
  if('refused' in at&&at.refused<1000) { socket.end(`HTTP/1.1 ${at.refused} ${at.refused===403?'Forbidden':'Bad Request'}\r\nConnection: close\r\n\r\n`); return; }
  sockets.handleUpgrade(request,socket,head,browser=>{
   // A bad frame before `serve` listens for errors (or on a refused socket) would otherwise throw in the web process;
   // terminated, the socket is no longer open, so a listener reached meanwhile is let go.
   browser.on('error',()=>browser.terminate());
   if('refused' in at) { browser.close(at.refused,'refused'); return; }
   serve(browser,at,{people,recheck}).catch(()=>browser.close(wakeCloseCodes.unreachable,'failed'));
  });
 };
}
