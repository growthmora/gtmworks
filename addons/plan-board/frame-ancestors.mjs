// The Plan board Add-on refuses to be framed by another site (#1954): every response it serves, through gtmworks's gate
// or not, says only gtmworks's own pages may frame it, as a Content-Security-Policy's frame-ancestors and, for older
// browsers, X-Frame-Options. gtmworks's own frame (app/c/[slug]/plan) is on gtmworks's address, so the board opens there,
// and another site that frames a board to trick a person into pressing Delete gets an empty frame. app.mjs makes every
// response refuse when it starts answering.
//
// It is added when the head is written, so a route's own policy (an attachment's sandbox, routes/attachments.mjs) is kept,
// and the refusal is a second one beside it, which a browser enforces too, whatever frame-ancestors that policy names.
// The Add-on's image is built from this folder alone, so gtmworks's web server holds its own copy (lib/frame-ancestors.mjs);
// tests/frame-ancestors.test.mjs holds both to the same cases and to the same code.
const refusal="frame-ancestors 'self'";

/**
 * Makes a response refuse frames from another site, whichever way its head is written.
 * @param {import('node:http').ServerResponse} response
 */
export function refuseForeignFrames(response) {
 const writeHead=response.writeHead;
 /** @type {any} */
 const withRefusal=function(/** @type {number} */ status,/** @type {any} */ reason,/** @type {any} */ headers) {
  if(response.headersSent) return writeHead.call(response,status,reason,headers);
  if(typeof reason!=='string') { headers??=reason; reason=undefined; }
  // The head's own headers are taken first, as Node merges them: each name it gives replaces an earlier value, and a
  // name a list gives twice (two cookies) is sent twice.
  if(Array.isArray(headers)) {
   for(let at=0;at<headers.length;at+=2) response.removeHeader(headers[at]);
   for(let at=0;at<headers.length;at+=2) response.appendHeader(headers[at],headers[at+1]);
  } else if(headers) for(const [name,value] of Object.entries(headers)) response.setHeader(name,value);
  // A route's DENY is stricter and kept, as frame-ancestors 'none', which newer browsers read over X-Frame-Options;
  // anything else is refused to every site but gtmworks's own.
  const denied=String(response.getHeader('x-frame-options')??'').trim().toUpperCase()==='DENY';
  const policy=denied?"frame-ancestors 'none'":refusal;
  // An answer passed on (the Add-on's, through the gate) may already carry the refusal, as one of the policies its one
  // header lists apart by commas: it is not added twice.
  const policies=[response.getHeader('content-security-policy')??[]].flat().map(String);
  if(!policies.flatMap(value=>value.split(',')).map(value=>value.trim()).includes(policy)) response.setHeader('Content-Security-Policy',[...policies,policy]);
  if(!denied) response.setHeader('X-Frame-Options','SAMEORIGIN');
  return reason===undefined?writeHead.call(response,status):writeHead.call(response,status,reason);
 };
 response.writeHead=withRefusal;
}
