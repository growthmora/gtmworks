import { Transform } from 'node:stream';
import { movedCode } from './holding.mjs';

// What this web process passes on to the one that holds and keeps open until its page leaves (#5906, ADR 0088): the live
// reads and the sockets that reached it between a takeover and the gateway's route (lib/holding-door.mjs). They would keep
// a version running that serves nobody. So once the route is written the Updater says so (`routed`, lib/takeover.mjs) and
// each is ended the way a takeover ends one (lib/holding.mjs): a live read with its `{moved:true}` line, a socket with
// `movedCode`. Its page opens it again at once, now at the process that serves.

/** @type {Set<()=>void>} */
const kept=new Set();
/** How long a page has to take its last word, in ms: one that reads nothing (a computer asleep) is cut. */
const lastWord=1000;
/** Ends everything passed on that stays open, and answers how much that was. */
export function endPassedOn() { const ending=[...kept]; for(const end of ending) end(); return ending.length; }

/**
 * The bytes of one connection on their way to its page, which can be ended between two whole pieces of it.
 * @param {import('node:stream').Duplex|import('node:http').ServerResponse} page what closes as the page leaves
 * @param {(chunk:Buffer)=>number} wholeTo how far into a chunk the last piece it completes goes, or -1 for none
 * @param {string|Buffer} last what the page is told at the end @returns {Transform}
 */
function endable(page,wholeTo,last) {
 let whole=true, asked=false, over=false;
 const finish=()=>{ over=true; bytes.push(last); bytes.push(null); };
 const bytes=new Transform({transform(chunk,_encoding,done) {
  if(over) { done(); return; }
  const to=wholeTo(chunk); whole=to===chunk.length;
  if(!asked||to<0) { done(null,chunk); return; }
  bytes.push(chunk.subarray(0,to)); finish(); done();
 },
 // It ended by itself: its page may still have to take the rest, and no word can follow.
 flush(done) { over=true; done(); }});
 const end=()=>{ kept.delete(end); asked=true; if(whole&&!over) finish(); setTimeout(()=>page.destroy(),lastWord).unref(); };
 kept.add(end); page.once('close',()=>{ kept.delete(end); });
 return bytes;
}
/** A live read's lines (app/api/conversation-live, app/api/team-chat-live). @param {import('node:http').ServerResponse} page */
export const passedLines=page=>endable(page,chunk=>chunk.lastIndexOf(10)+1||-1,'{"moved":true}\n');

/** A close frame that says `movedCode`, as a server sends it: unmasked (RFC 6455). */
const movedFrame=Buffer.from([0x88,2,movedCode>>8,movedCode&0xff]);
/** The frames a server sends on a WebSocket, passed on as they come: one is never held until it is whole.
 * @param {import('node:stream').Duplex} page */
export function passedFrames(page) {
 let left=0; /** @type {number[]} */ let head=[];
 return endable(page,chunk=>{
  let to=-1;
  for(let at=0;at<chunk.length;) {
   if(left) { const some=Math.min(left,chunk.length-at); left-=some; at+=some; }
   else {
    head.push(chunk[at++]);
    if(head.length<2) continue;
    const short=head[1]&0x7f, sizeEnds=short===126?4:short===127?10:2;
    if(head.length<sizeEnds+(head[1]&0x80?4:0)) continue;
    left=sizeEnds===2?short:head.slice(2,sizeEnds).reduce((size,byte)=>size*256+byte,0); head=[];
   }
   if(!left) to=at;
  }
  return to;
 },movedFrame);
}
