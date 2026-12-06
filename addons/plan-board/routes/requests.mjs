import { longestComment } from '../comments.mjs';
import { uuid } from '../contract.mjs';
import { largestFile } from '../files.mjs';
import { Refused } from '../refused.mjs';

// What every route of the Add-on's API reads a request by (#1366, #1373, #1376, #1701): an id in its path, a JSON body or
// a file's bytes, at most so large, and the open page a write came from. Each area's routes are in the file of its name.
const largestBody=64*1024;

// A Plan card's change may carry its whole description: 16384 characters, each up to six bytes as JSON writes it (#1373).
export const largestCardBody=128*1024;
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
/**
 * A file's bytes as sent, at most `largestFile`, or a Refused (413) past it, answered at once as bodyOf answers.
 * @param {import('node:http').IncomingMessage} request @returns {Promise<Buffer>}
 */
export function bytesOf(request) {
 return new Promise((resolve,reject)=>{
  /** @type {Buffer[]} */
  const parts=[];
  let size=0;
  request.on('data',(/** @type {Buffer} */ part)=>{
   if(size>largestFile) return;
   size+=part.length;
   if(size>largestFile) { parts.length=0; reject(new Refused(413,'fileTooLarge')); } else parts.push(part);
  });
  request.on('end',()=>{ if(size<=largestFile) resolve(Buffer.concat(parts)); });
  request.on('error',reject);
 });
}

export const id=`(${uuid.source.slice(1,-1)})`;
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
export const pageOf=request=>pageNamed(request.headers['x-plan-board-page']);
/** A page's name as it gives it, or nothing. @param {unknown} page */
export const pageNamed=page=>typeof page==='string'&&/^[0-9a-f]{32}$/.test(page)?page:undefined;
