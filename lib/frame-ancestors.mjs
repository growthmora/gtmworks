// gtmworks refuses to be framed by another site (#1954): every response its web server writes (scripts/web-server.mjs),
// a page, an API route, a file or the Plan board Add-on's answer passed on by its gate, says only gtmworks's own pages may
// frame it, as a Content-Security-Policy's frame-ancestors and, for older browsers, X-Frame-Options. gtmworks frames
// itself (the Plan board's page inside its own frame) and nothing else; another site that frames a signed-in page to trick
// a person into pressing Allow, Approve or Delete gets an empty frame.
//
// It is added when the head is written, not set before the route runs: Next keeps a route's header only when none of that
// name is set yet, so a policy set first would drop a route's own (an attachment's sandbox, lib/attachments.mjs). A route's
// policy is kept and the refusal is a second one beside it, which a browser enforces too, whatever frame-ancestors that
// policy names: neither a route nor an answer passed on from the Add-on or the Engine's dashboard opens a frame.
//
// A Plan card's embed view (#1789) is the one address another site may frame: its own page at `c/<id>?embed` says so for
// every ancestor of the frame, as a browser checks a nested frame against all of them. The Plan board Add-on's image is
// built from its folder alone, so it holds its own copy (addons/plan-board/frame-ancestors.mjs);
// tests/frame-ancestors.test.mjs holds both to the same cases and to the same code.

const refusal="frame-ancestors 'self'";
/**
 * Whether a response is a Plan card's embed view, the one a site other than gtmworks's may frame: the path is the card's
 * own address, `c/<id>`, with `embed` in its query. The Add-on's is `/c/<id>?embed` and gtmworks's
 * `/c/<slug>/plan/c/<id>?embed`; both end alike.
 * @param {string|undefined} path the request's path and query
 */
const framable=path=>{ const asked=new URL(String(path??'/'),'http://plan-board'); return asked.searchParams.has('embed')&&/(?:^|\/)c\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(asked.pathname); };

/**
 * Makes a response refuse frames from another site, whichever way its head is written, but for a Plan card's embed view.
 * @param {import('node:http').ServerResponse} response @param {string} [path] the request's path and query
 */
export function refuseForeignFrames(response,path) {
 const allowed=framable(path);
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
  // anything else is refused to every site but gtmworks's own, but a card's embed view, which another site may frame.
  const denied=String(response.getHeader('x-frame-options')??'').trim().toUpperCase()==='DENY';
  const policy=denied?"frame-ancestors 'none'":allowed?'frame-ancestors *':refusal;
  // An answer passed on (the Add-on's, through the gate) may already carry the refusal, as one of the policies its one
  // header lists apart by commas: it is not added twice.
  const policies=[response.getHeader('content-security-policy')??[]].flat().map(String);
  if(!policies.flatMap(value=>value.split(',')).map(value=>value.trim()).includes(policy)) response.setHeader('Content-Security-Policy',[...policies,policy]);
  if(!denied&&!allowed) response.setHeader('X-Frame-Options','SAMEORIGIN');
  return reason===undefined?writeHead.call(response,status):writeHead.call(response,status,reason);
 };
 response.writeHead=withRefusal;
}
