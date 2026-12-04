import { rawStatus } from './raw-http.mjs';

// A browser's WebSocket upgrade carried on to a server behind one of gtmworks's gates (#869, #1366): the Owner's Engine
// dashboard (lib/engine/transport.mjs) and the Plan board Add-on (lib/plan-board-gate.mjs). The upgrade is asked of the
// far side, and once it has switched protocols the two connections are joined until either side closes, which closes
// the other: the browser's bytes pass through as they are, and the far side's pass through the caller's `guard` when it
// gives one (its switch is read by `guard.holds`, its frames by the stream), which ends the socket where it would let
// something through it must not. The far side's switch reaches the browser without any cookie of its own. A refusal of
// the far side's goes back to the browser with its status.
// A browser that goes away while the far side is still asked stops the ask, and a switch that comes after it is closed.
// Resolves with the far side of the joined socket, which closes both when destroyed, or null when the far side refused,
// could not be reached, or its switch was refused, or the browser went away first.

const notPassed=new Set(['set-cookie','keep-alive','transfer-encoding','proxy-authenticate','trailer']);
/**
 * @param {URL} url @param {Record<string,string>} headers what the far side is asked with
 * @param {import('node:stream').Duplex} browser @param {Buffer} early what the browser sent after its upgrade's head
 * @param {{holds:(bytes:Buffer)=>boolean,frames:import('node:stream').Transform}} [guard]
 * @returns {Promise<import('node:stream').Duplex|null>}
 */
export async function joinedSocket(url,headers,browser,early,guard) {
 const {request}=url.protocol==='https:'?await import('node:https'):await import('node:http');
 return new Promise(resolve=>{
  const outgoing=request(url,{method:'GET',headers});
  const gone=()=>outgoing.destroy();
  browser.once('close',gone);
  browser.on('error',()=>{});
  /** @param {import('node:stream').Duplex|null} far */
  const settle=far=>{ browser.off('close',gone); resolve(far); };
  outgoing.setTimeout(10000,()=>outgoing.destroy());
  outgoing.on('upgrade',(answer,far,farEarly)=>{
   outgoing.setTimeout(0);
   if(browser.destroyed) { far.destroy(); settle(null); return; }
   const lines=[`HTTP/1.1 101 ${answer.statusMessage||'Switching Protocols'}`];
   for(let at=0;at<answer.rawHeaders.length;at+=2) if(!notPassed.has(answer.rawHeaders[at].toLowerCase())) lines.push(`${answer.rawHeaders[at]}: ${answer.rawHeaders[at+1]}`);
   const opened=`${lines.join('\r\n')}\r\n\r\n`;
   if(guard?.holds(Buffer.from(opened))) { far.destroy(); browser.end(rawStatus(403)); settle(null); return; }
   browser.write(opened);
   const out=guard?.frames??browser;
   if(farEarly?.length) out.write(farEarly);
   if(early?.length) far.write(early);
   if(guard) far.pipe(guard.frames).pipe(browser); else far.pipe(browser);
   browser.pipe(far);
   const end=()=>{ far.destroy(); guard?.frames.destroy(); browser.destroy(); };
   far.on('close',end); browser.on('close',end); far.on('error',end); browser.on('error',end); guard?.frames.on('error',end);
   settle(far);
  });
  outgoing.on('response',answer=>{ answer.resume(); if(!browser.destroyed) browser.end(rawStatus(answer.statusCode??502)); settle(null); });
  outgoing.on('error',()=>{ if(!browser.destroyed) browser.end(rawStatus(502)); settle(null); });
  outgoing.end();
 });
}
