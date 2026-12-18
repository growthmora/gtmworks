// A page process sends each answer whole (#3687): its status line, headers and body go out together once the answer has
// ended, never part by part as Next streams a page. The gateway sends a page part on to A only while nothing of its answer
// has been sent (`proxy_next_upstream`, scripts/pair-routing.mjs), so a candidate that freezes part-way through a page
// must have sent nothing: then the route back's kill fails the request at once and A answers it, where a head already
// sent left the visitor a cut page. Nothing a page process serves stays open: an event stream or a socket is the
// owner's (scripts/pair-routing.mjs, lib/web-upgrades.mjs), and the owner keeps streaming as it does.
//   holdWhole(response)   once per request, before anything else wraps the response, so every wrapper writes through it

/** A written part as bytes. @param {unknown} data @param {unknown} encoding */
const bytes=(data,encoding)=>Buffer.isBuffer(data)?data
 :typeof data==='string'?Buffer.from(data,/** @type {BufferEncoding} */ (typeof encoding==='string'?encoding:'utf8'))
 :Buffer.from(/** @type {Uint8Array} */ (data));
/** Whether an answer of this status to this method carries a body (RFC 9110 §6.4.1). */
const hasBody=(/** @type {string|undefined} */ method,/** @type {number} */ status)=>method!=='HEAD'&&status>=200&&status!==204&&status!==304;

/**
 * Holds the response's head and body until it ends, then sends them in one piece, with its length when none was named.
 * @param {import('node:http').ServerResponse} response
 */
export function holdWhole(response) {
 const {writeHead,write,end,flushHeaders}=response;
 /** @type {Buffer[]} */
 const body=[];
 /** @type {any[]|null} */
 let head=null;
 let sending=false;
 /** @type {any} */
 const held=response;
 held.writeHead=function(/** @type {any[]} */ ...args) { if(sending) return writeHead.apply(this,/** @type {any} */ (args)); head=args; return this; };
 held.flushHeaders=function() { if(sending) flushHeaders.call(this); };
 held.write=function(/** @type {any} */ data,/** @type {any} */ encoding,/** @type {any} */ callback) {
  if(sending) return write.call(this,data,encoding,callback);
  if(typeof encoding==='function') { callback=encoding; encoding=undefined; }
  if(data!=null) body.push(bytes(data,encoding));
  if(callback) process.nextTick(callback);
  return true;
 };
 held.end=function(/** @type {any} */ data,/** @type {any} */ encoding,/** @type {any} */ callback) {
  if(sending) return end.call(this,data,encoding,callback);
  if(typeof data==='function') { callback=data; data=undefined; }
  else if(typeof encoding==='function') { callback=encoding; encoding=undefined; }
  if(data!=null) body.push(bytes(data,encoding));
  sending=true;
  const whole=Buffer.concat(body);
  // A head written by hand is sent as it was asked, with the body's length when it names none, so the answer goes out
  // in one piece rather than chunked; without one, Node's own end names the length. A head that brings headers of its
  // own keeps them as they are: it may name a length this response cannot see before it is written.
  if(head) {
   const status=typeof head[0]==='number'?head[0]:this.statusCode;
   const ownHeaders=head.some(part=>part&&typeof part==='object');
   if(!ownHeaders&&hasBody(this.req?.method,status)&&!this.hasHeader('content-length')&&!this.hasHeader('transfer-encoding')) this.setHeader('Content-Length',whole.length);
   writeHead.apply(this,/** @type {any} */ (head));
  }
  return end.call(this,whole,callback);
 };
}
