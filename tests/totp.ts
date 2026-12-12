import { createHmac } from 'node:crypto';
// The six-digit code for an authenticator secret (RFC 6238, SHA-1, 30 seconds), of the window `at` falls in: now by default.
export function totp(secret:string,at=Date.now()) {
 const alphabet='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; let bits=''; for(const c of secret.replace(/=+$/,'').toUpperCase()) bits+=alphabet.indexOf(c).toString(2).padStart(5,'0');
 const key=Buffer.from(bits.match(/.{8}/g)?.map(b=>parseInt(b,2)) || []); const counter=Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(at/30000))); const hash=createHmac('sha1',key).update(counter).digest(); const offset=hash[19]&15; return String((hash.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');
}
// A code that is not the current one.
export const wrongCode=(secret:string)=>totp(secret)==='000000'?'111111':'000000';
// A code after the one a test used in `window` (a window's number, Date.now()/30000): the current one once its window is past,
// or else the next window's, which the auth service accepts a window early (its one window of clock skew, RFC 6238 5.2), so
// a test never waits for the next window to come (#2753).
export const codeAfter=(secret:string,window:number)=>totp(secret,Math.max(Date.now(),(window+1)*30000));
