// gtmworks refuses to be framed by another site (#1954): every response its web server writes (scripts/web-server.mjs),
// a page, an API route, a file or the Plan board Add-on's answer passed on by its gate, says only gtmworks's own pages may
// frame it, as a Content-Security-Policy's frame-ancestors and, for older browsers, X-Frame-Options. gtmworks frames
// itself (the Plan board's page inside its own frame) and nothing else; another site that frames a signed-in page to trick
// a person into pressing Allow, Approve or Delete gets an empty frame.
//
// It is added when the head is written, not set before the route runs: Next keeps a route's header only when none of that
// name is set yet, so a policy set first would drop a route's own (an attachment's sandbox, lib/attachments.mjs). A route's
// policy is kept and the refusal is a second one beside it, which a browser enforces too. A route that names its own
// frame-ancestors (an embed's allowed path, #1789) keeps them, with no X-Frame-Options added.
// The Plan board Add-on's image is built from its folder alone, so it holds its own copy (addons/plan-board/frame-ancestors.mjs);
// tests/frame-ancestors.test.mjs holds both to the same cases.

const refusal="frame-ancestors 'self'";
const namesAncestors=/(?:^|[;,])\s*frame-ancestors(?:\s|;|,|$)/i;

/**
 * Makes a response refuse frames from another site, whichever way its head is written.
 * @param {import('node:http').ServerResponse} response
 */
export function refuseForeignFrames(response) {
 const writeHead=response.writeHead;
 /** @type {any} */
 const refusing=function(/** @type {number} */ status,/** @type {any[]} */ ...rest) {
  if(response.headersSent) return writeHead.call(response,status,...rest);
  const reason=typeof rest[0]==='string'?rest[0]:undefined;
  const headers=typeof rest[0]==='string'?rest[1]:rest[0];
  // The head's own headers are taken first, as Node merges them, so the policy is read whole.
  if(Array.isArray(headers)) {
   const pairs=Array.isArray(headers[0])?headers:headers.flatMap((value,at)=>at%2?[]:[[value,headers[at+1]]]);
   for(const [name,value] of pairs) response.appendHeader(name,value);
  } else if(headers) for(const [name,value] of Object.entries(headers)) if(value!==undefined) response.setHeader(name,value);
  const policies=[response.getHeader('content-security-policy')??[]].flat().map(String);
  if(!policies.some(policy=>namesAncestors.test(policy))) {
   response.setHeader('Content-Security-Policy',[...policies,refusal]);
   if(!response.hasHeader('x-frame-options')) response.setHeader('X-Frame-Options','SAMEORIGIN');
  }
  return reason===undefined?writeHead.call(response,status):writeHead.call(response,status,reason);
 };
 response.writeHead=refusing;
}
