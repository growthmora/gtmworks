import { longestComment } from '../comments.mjs';
import { photoHeaders, uuid } from '../contract.mjs';
import { Refused } from '../refused.mjs';

// What every route of the Add-on's API reads a request by (#1366, #1373, #1376, #1701): an id in its path, a JSON body or
// a file's bytes, at most so large, a chosen photo the gate read from the library, and the open page a write came from.
// Each area's routes are in the file of its name.
const largestBody=64*1024;

// A Plan card's change may carry its whole description: 16384 characters, each up to six bytes as JSON writes it (#1373).
export const largestCardBody=128*1024;
/**
 * The largest body of a card's content submitted (#5555): every channel store/content.mjs takes at its longest text, each
 * character an escaped surrogate pair (12 bytes in JSON), and room for the names and the attachments' ids. What a channel
 * may hold is the store's to refuse. One channel's write (#5840) names its text and the one it opened, and is within it.
 */
export const largestContent=2*1024*1024;
/**
 * The largest body of a reviewer's answer (#5839): fifty comments at their longest, each quoting a whole text, every
 * character four bytes, and room for the rest. How many and how long they may be is the store's to refuse.
 */
export const largestAnswer=5*1024*1024;
/**
 * The largest body of a comment's write (#1376): its longest text with every character sent as an escaped surrogate pair
 * (12 bytes in JSON), and room for the rest of the JSON. Its length in characters is the store's to refuse.
 */
export const largestComment=longestComment*12+1024;
/**
 * A write's JSON body, at most 64 KiB (or `largest`), or a Refused.
 * @param {import('node:http').IncomingMessage} request @param {number} [largest] @returns {Promise<Record<string,unknown>>}
 */
export function bodyOf(request,largest=largestBody) {
 return new Promise((resolve,reject)=>{
  if(!/^application\/json\b/i.test(String(request.headers['content-type']??''))) { request.resume(); reject(new Refused(415,'notJson')); return; }
  /** @type {Buffer[]} */
  const parts=[];
  let size=0;
  // Past the limit nothing more is kept and the 413 is answered at once; the rest of the body is read and dropped (Node
  // closes the connection after the answer if too much of it is left), so the caller gets the answer, not a reset.
  request.on('data',(/** @type {Buffer} */ part)=>{
   if(size>largest) return;
   size+=part.length;
   if(size>largest) { parts.length=0; reject(new Refused(413,'tooLarge')); } else parts.push(part);
  });
  request.on('end',()=>{
   if(size>largest) return;
   try { const body=JSON.parse(Buffer.concat(parts).toString('utf8')); if(body&&typeof body==='object'&&!Array.isArray(body)) resolve(body); else reject(new Refused(400,'notJson')); }
   catch { reject(new Refused(400,'notJson')); }
  });
  request.on('error',reject);
 });
}
export const id=`(${uuid.source.slice(1,-1)})`;
/**
 * The photo gtmworks's gate read from the library for the request, as it wrote it (base64url JSON); undefined when the
 * request names none. The gate writes it alone: a page's own header of that name never reaches the Add-on.
 * @param {import('node:http').IncomingMessage} request
 */
export function photoOfRequest(request) {
 const written=request.headers[photoHeaders.photo];
 if(typeof written!=='string') return undefined;
 try { return JSON.parse(Buffer.from(written,'base64url').toString('utf8')); } catch { return null; }
}
/** @typedef {ReturnType<typeof import('../db.mjs').boardStore>} BoardStore */
/** @typedef {import('../db.mjs').Asker} Asker */
/**
 * A route of the API: its method, its path, what answers it, and whether a Company Viewer may take it though it writes.
 * @typedef {[string,RegExp,(store:BoardStore,by:Asker,ids:string[],request:import('node:http').IncomingMessage)=>Promise<[number,unknown,Record<string,string>?]>,boolean?]} Route
 */
/**
 * The open page a write came from, as it names itself (`x-plan-board-page`, a word it chose at random when it opened):
 * the page knows its own changes by it when they come back on its socket. @param {import('node:http').IncomingMessage} request
 */
/** The board a request names in its `?board=`, the board the page asked from; undefined when it names none. */
export const boardAsked=request=>new URL(request.url??'/','http://plan-board').searchParams.get('board')??undefined;
export const pageOf=request=>pageNamed(request.headers['x-plan-board-page']);
/** A page's name as it gives it, or nothing. @param {unknown} page */
export const pageNamed=page=>typeof page==='string'&&/^[0-9a-f]{32}$/.test(page)?page:undefined;

/**
 * The place in a list a cursor names, as the store writes one: a time to the microsecond, what else the list is ordered by
 * (`more`, a pattern that ends with its own `|`) and an id; undefined when it is no cursor. @param {string|null} value @param {string} [more]
 */
export const cursorOf=(value,more='')=>{
 const found=new RegExp(`^(\\d{4}-\\d{2}-\\d{2}T\\d{2}:\\d{2}:\\d{2}\\.\\d{6}Z)\\|${more}(${uuid.source.slice(1,-1)})$`,'i').exec(value??'');
 if(!found) return undefined;
 const at=found[1], read=new Date(at);
 // The store writes the time in UTC: one that does not read back as its own day is no cursor (24:00, a 30 February).
 return Number.isNaN(read.getTime())||read.toISOString().slice(0,19)!==at.slice(0,19)?undefined:{at,id:/** @type {string} */(found.at(-1)).toLowerCase(),more:found.slice(2,-1)};
};
