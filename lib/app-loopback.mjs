// The way back of last resort for a vendor that takes no public one (#4621, ADR 0084): some vendors let an App register
// itself only with an address on the person's own computer, as a program running there would have, and refuse gtmworks's
// own. The Engine is then told this address. Nothing of gtmworks listens there, so the vendor's last page does not open:
// the person copies its address and pastes it into gtmworks, which reads the sign-in's answer out of it.
//
// One fixed address, so a pasted one can be told from any other, and so the Engine's own settings say that an App needs it.
// The port is in the range no service is given (RFC 6335, 49152 and up are handed out at random; 47613 is unassigned), so
// a program of the person's own is not expected there.
export const loopbackBack='http://127.0.0.1:47613/callback';
const back=new URL(loopbackBack);
// The only values a sign-in's answer holds, as the vendor's way back to gtmworks reads them (app/api/apps/callback).
const answers=['code','state','error','iss'];

/** The answer in an address a person pasted, or null for one that is not this way back or holds no answer. The address and
 * the one-time code in it are never logged, kept or put in an address of gtmworks's: they go on to the Engine at once.
 * @param {unknown} pasted @returns {Record<string,string>|null} */
export function loopbackAnswer(pasted) {
 if(typeof pasted!=='string'||pasted.length>16384) return null;
 // A browser's address bar may leave out `http://` in what it copies.
 const typed=pasted.trim(); let url;
 try { url=new URL(typed.startsWith(`${back.host}/`)?`http://${typed}`:typed); } catch { return null; }
 if(url.origin!==back.origin||url.pathname!==back.pathname||url.username||url.password) return null;
 /** @type {Record<string,string>} */ const answer={};
 for(const name of answers) { const value=url.searchParams.get(name); if(value&&value.length<=4096) answer[name]=value; }
 return answer.state&&(answer.code||answer.error)?answer:null;
}
