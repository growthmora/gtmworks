// The Plan board Add-on refuses to be framed by another site (#1954): every response it serves, through gtmworks's gate
// or not, says only gtmworks's own pages may frame it, as a Content-Security-Policy's frame-ancestors and, for older
// browsers, X-Frame-Options. gtmworks's own frame (app/c/[slug]/plan) is on gtmworks's address, so the board opens there,
// and another site that frames a board to trick a person into pressing Delete gets an empty frame. app.mjs makes every
// response refuse when it starts answering.
//
// It is added when the head is written, so a route's own policy (an attachment's sandbox, routes/attachments.mjs) is kept,
// and the refusal is a second one beside it, which a browser enforces too; a route that names its own frame-ancestors keeps
// them. The Add-on's image is built from this folder alone, so gtmworks's web server holds its own copy
// (lib/frame-ancestors.mjs); tests/frame-ancestors.test.mjs holds both to the same cases.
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
