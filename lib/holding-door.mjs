import { request as httpRequest } from 'node:http';
import { changed, holderAddress, phase, settled, settling } from './holding.mjs';
import { asWrite } from './holding-wait.mjs';
import { ownerKey, ownerKeyHeader, ownerKeyMatches, privateHeader } from './open-turns-read.mjs';
import { PEER_HEADER } from './client-address.mjs';
import { holdingAnswer, holdingPath } from './takeover.mjs';
import { joinedSocket } from './joined-socket.mjs';
import { passedFrames, passedLines } from './passed-on.mjs';
import { rawStatus } from './raw-http.mjs';

// The web server's door to what one web process of the install holds (#4494, ADR 0081). In front of every request:
//
// - a write to a Conversation, a Team chat or an Agent's projects is counted while it is answered, and one that comes
//   while who holds is being settled waits, so it is done once, by the process that then holds;
// - a process that gave, or is about to take, passes each `/api/` and `/mcp` request and each socket on to the one that
//   holds. So neither the gateway's routing nor a page needs to change at the moment of a takeover: an answer comes from
//   the holder whichever of the two was reached. The live reads and sockets among them would stay as long as their pages,
//   so they are ended once the gateway's route is written (lib/passed-on.mjs).
//
// The Plan board Add-on's pages and API go to the holder too once this one gave: its live changes reach only the pages
// whose sockets are on the same Add-on (addons/plan-board/live.mjs), and every page's are on the holder's. Its files are
// each version's own.
//
// Pages, their files and their Server Actions stay with the process they reached: they belong to its build. So do a screen's
// read and an action of the Device app (`/api/screens/`, `/api/actions/`, #5783), which are its page and its Server Actions. With
// one web process, a request only goes through.

const passes=/^\/(api|mcp)(\/|$)/;
// What each process answers for itself.
const own=/^\/api\/(?:(?:holding|health|event-loop)$|(?:screens|actions)\/)/;
const planBoard=/^\/c\/[a-z0-9-]+\/plan\/addon\/(?!assets\/)/;
const counted=/^\/(?:(api\/(conversation[\w-]*|team-chat[\w-]*|projects|agent-stop)|mcp)(\/|$)|c\/[a-z0-9-]+\/plan\/addon\/)/;
/** Marks a request one web process passed to another, with the install's key: the visitor's address in it is believed. */
const passedHeader='x-gtmworks-passed';
const passedPeer='x-gtmworks-passed-peer';
/** Whether a path is the holder's to answer, for a process that knows one. @param {string} path */
const isHolders=path=>passes.test(path)&&!own.test(path)||phase()==='follower'&&planBoard.test(path);
/** How long a request waits for a holder that does not listen, before it is answered 503. */
const absent=2000;

/** The path and query asked of this server, as Node's own request carries them. @param {import('node:http').IncomingMessage} request */
const asked=({url:path='/'})=>path;
/** @param {import('node:http').IncomingMessage} request @param {string} path */
const writes=(request,path)=>!['GET','HEAD','OPTIONS'].includes(request.method??'')&&(counted.test(path)||'next-action' in request.headers);
/** @param {import('node:http').IncomingMessage} request */
async function bodyOf(request) { let text=''; for await(const part of request.setEncoding('utf8')) { text+=part; if(text.length>4096) throw new Error('too long'); } return JSON.parse(text); }

/** The same path at another process. Set on its address, never resolved against it: a target that opens with two slashes names
 * no other host. @param {string} to @param {import('node:http').IncomingMessage} request */
const there=(to,request)=>{ const [path,...query]=asked(request).split('?'); return Object.assign(new URL(to),{pathname:path,search:query.join('?')}); };

/** The request answered by the process at `to`: true once it is being answered, false when nothing listens there (the
 * request is untouched then). @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response @param {string} to @returns {Promise<boolean>} */
async function pass(request,response,to) {
 const {connection,...headers}=request.headers; void connection;
 const key=await ownerKey()??'';
 return new Promise(resolve=>{
  const outgoing=httpRequest(there(to,request),{method:request.method,headers:{...headers,[passedHeader]:key},agent:false});
  let sending=false;
  outgoing.once('socket',socket=>socket.once('connect',()=>{ sending=true; request.pipe(outgoing); }));
  outgoing.once('response',answer=>{
   response.writeHead(answer.statusCode??502,answer.statusMessage,answer.headers);
   response.flushHeaders();
   // A live read, the one answer that comes in lines, can be ended; any other answer is sent whole.
   const live=request.method==='GET'&&answer.statusCode===200&&/^application\/x-ndjson\b/.test(answer.headers['content-type']??'');
   (live?answer.pipe(passedLines(response)):answer).pipe(response); answer.once('error',()=>response.destroy()); answer.once('aborted',()=>response.destroy());
   resolve(true);
  });
  outgoing.once('error',()=>{
   if(!sending) { resolve(false); return; }
   // Sent, and not answered: it may have been done, so it is never sent again. The page asks again with its own key.
   if(response.headersSent) response.destroy(); else { response.writeHead(502); response.end(); }
   resolve(true);
  });
  response.once('close',()=>outgoing.destroy());
 });
}

/** Whether this process passes a request on, whose answer then comes as the holder sends it. @param {import('node:http').IncomingMessage} request */
export const passesOn=request=>{ const [path]=asked(request).split('?'); return Boolean(holderAddress())&&isHolders(path); };

/** @typedef {(request:import('node:http').IncomingMessage,response:import('node:http').ServerResponse)=>unknown} Answer */
/** The request listener in front of `next`. @param {Answer} next @returns {Answer} */
export function holdingDoor(next) {
 /** @type {Answer} */
 const door=async(request,response)=>{
  const [path]=asked(request).split('?');
  if(path===holdingPath&&request.method==='POST') {
   const {status,text}=await holdingAnswer(String(request.headers[ownerKeyHeader]??''),()=>bodyOf(request));
   response.writeHead(status,{'content-type':'application/json; charset=utf-8','cache-control':'no-store'}); response.end(text);
   return;
  }
  const passed=request.headers[passedHeader]; delete request.headers[passedHeader];
  const fromProcess=typeof passed==='string'&&await ownerKeyMatches(passed);
  if(fromProcess) { const peer=request.headers[passedPeer]; if(typeof peer==='string') request.headers[PEER_HEADER]=peer; }
  delete request.headers[passedPeer];
  // The host's check of a new version before anyone is let to it: what it asks is this process's to show.
  const inPrivate=request.headers[privateHeader]; delete request.headers[privateHeader];
  if(typeof inPrivate==='string'&&phase()==='page'&&await ownerKeyMatches(inPrivate)) return next(request,response);
  const write=writes(request,path);
  // One passed here while this process claims is the holder's as soon as it holds.
  if(write||fromProcess&&phase()==='claiming') await settled();
  const passing=isHolders(path);
  for(const ends=Date.now()+absent;passing;) {
   const to=holderAddress(); if(!to) break;
   request.headers[passedPeer]=String(request.headers[PEER_HEADER]??'');
   if(await pass(request,response,to)) return;
   if(response.destroyed) return;
   delete request.headers[passedPeer];
   // Nothing listens there: this process may be about to hold again (lib/takeover.mjs).
   if(Date.now()>=ends) { response.writeHead(503,{'cache-control':'no-store'}); response.end(); return; }
   await changed(100);
   if(write) await settled();
  }
  return write?asWrite(response,()=>next(request,response)):next(request,response);
 };
 return (request,response)=>{
  const [path]=asked(request).split('?');
  // With nothing to settle, pass on or count, the request goes through in the same turn.
  if(path!==holdingPath&&!(passedHeader in request.headers)&&!settling()&&!holderAddress()&&!writes(request,path)) return next(request,response);
  return Promise.resolve(door(request,response)).catch(()=>{ if(!response.headersSent) response.writeHead(500); response.end(); });
 };
}

/** The upgrades' door: a socket asked of a process that does not hold is joined to the one that does; any other is `take`'s.
 * @param {(url:URL,request:import('node:http').IncomingMessage,socket:import('node:stream').Duplex,head:Buffer)=>unknown} take */
export const holdingUpgrades=take=>(/** @type {URL} */ url,/** @type {import('node:http').IncomingMessage} */ request,/** @type {import('node:stream').Duplex} */ socket,/** @type {Buffer} */ head)=>{
 for(const name of [passedHeader,passedPeer]) delete request.headers[name];
 if(!settling()&&!holderAddress()) return take(url,request,socket,head);
 socket.on('error',()=>socket.destroy());
 void (async()=>{
  await settled();
  const to=holderAddress();
  if(!to) { if(!take(url,request,socket,head)) socket.end(rawStatus(503)); return; }
  await joinedSocket(there(to,request),/** @type {Record<string,string>} */(request.headers),socket,head,{holds:()=>false,frames:passedFrames(socket)});
 })().catch(()=>socket.destroy());
 return true;
};
