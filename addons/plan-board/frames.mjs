// The Plan board Add-on's reading of a browser's WebSocket frames (RFC 6455, section 5.2), as they arrive in reads of any
// size (#1366). A frame that says it is larger than `largest` is refused as soon as its length is read, so what is kept
// between reads is never more than one frame of the largest size and its head (14 bytes) (RFC 6455, section 10.4): no
// one can hold the Add-on's memory that every Company shares.

/** A frame read whole: its opcode and its payload, unmasked. @typedef {{opcode:number,payload:Buffer}} Frame */

/**
 * A reader of one socket's frames. `read` takes the next bytes the socket gave and answers the frames they complete, in
 * order, and whether a frame was refused as too big (after which nothing more is read).
 * @param {number} largest
 * @returns {{read:(chunk:Buffer)=>{frames:Frame[],tooBig:boolean},kept:()=>number}}
 */
export function frameReader(largest) {
 let held=Buffer.alloc(0), refused=false;
 return {
  kept:()=>held.length,
  read(chunk) {
   /** @type {Frame[]} */
   const frames=[];
   if(refused) return {frames,tooBig:true};
   held=held.length?Buffer.concat([held,chunk]):chunk;
   while(held.length>=2) {
    const opcode=held[0]&15, masked=(held[1]&128)!==0;
    let length=held[1]&127, at=2;
    if(length===126) { if(held.length<4) break; length=held.readUInt16BE(2); at=4; }
    else if(length===127) { if(held.length<10) break; length=Number(held.readBigUInt64BE(2)); at=10; }
    if(length>largest) { held=Buffer.alloc(0); refused=true; return {frames,tooBig:true}; }
    if(masked) at+=4;
    if(held.length<at+length) break;
    const payload=Buffer.from(held.subarray(at,at+length));
    if(masked) { const mask=held.subarray(at-4,at); for(let index=0;index<payload.length;index++) payload[index]^=mask[index%4]; }
    frames.push({opcode,payload});
    held=held.subarray(at+length);
   }
   // Kept bytes are copied out of the read they came in, so a large read is not held whole for a few bytes of it.
   if(held.length&&held.buffer===chunk.buffer) held=Buffer.from(held);
   return {frames,tooBig:false};
  },
 };
}
