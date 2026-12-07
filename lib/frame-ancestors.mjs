// gtmworks refuses to be framed by another site (#1954): every response its web server writes (scripts/web-server.mjs),
// a page, an API route, a file or the Plan board Add-on's answer passed on by its gate, says only gtmworks's own pages may
// frame it, as a Content-Security-Policy's frame-ancestors and, for older browsers, X-Frame-Options. gtmworks frames
// itself (the Plan board's page inside its own frame) and nothing else; another site that frames a signed-in page to trick
// a person into pressing Allow, Approve or Delete gets an empty frame.
//
// It is added when the head is written, not set before the route runs: Next keeps a route's header only when none of that
// name is set yet, so a policy set first would drop a route's own (an attachment's sandbox, lib/attachments.mjs). A route's
// policy is kept and the refusal is a second one beside it, which a browser enforces too, whatever frame-ancestors that
// policy names: neither a route nor an answer passed on from the Add-on or the Engine's dashboard opens a frame. A path
// that must be framed by other sites (a card's embed, #1789) is allowed here, in this one place, when it is built.
// The Plan board Add-on's image is built from its folder alone, so it holds its own copy (addons/plan-board/frame-ancestors.mjs);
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
