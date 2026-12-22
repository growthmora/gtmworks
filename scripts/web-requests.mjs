// The web server's request paths (#3652): a request target that does not parse (`//` throws ERR_INVALID_URL in
// `new URL`) must not end the process. A path that starts with open turns is parsed and answered by it; any other
// request, including one that does not parse, goes to Next. An upgrade whose path does not parse is refused with 400
// and never throws.

/** Parses a request target, or null when it does not parse. @param {string|undefined} raw */
export const requestUrl=(raw)=>{
 // `//` is a network-path reference with no host: new URL throws on it.
 try { return new URL(raw??'/', 'http://gtmworks'); } catch { return null; }
};

/**
 * The request listener before Next: open turns answers only a path that starts with `openTurnsPath` and parses; every
 * other request, including one that does not parse, is Next's.
 * @param {{openTurnsPath:string, openTurns:(request:import('node:http').IncomingMessage, response:import('node:http').ServerResponse, url:URL)=>boolean, next:(request:import('node:http').IncomingMessage, response:import('node:http').ServerResponse)=>unknown}} options
 */
export const webRequests=({openTurnsPath,openTurns,next})=>(request,response)=>{
 const raw=request.url??'/';
 if(raw.startsWith(openTurnsPath)) {
  const url=requestUrl(raw);
  if(url&&openTurns(request,response,url)) return undefined;
 }
 return next(request,response);
};

/**
 * The upgrade guard: parses the target safely and refuses one that does not parse with 400, closing the connection.
 * @param {{upgrade:(url:URL, request:import('node:http').IncomingMessage, socket:import('node:stream').Duplex, head:Buffer)=>unknown}} options
 */
export const webUpgrade=({upgrade})=>(request,socket,head)=>{
 const url=requestUrl(request.url);
 if(!url) {
  socket.on('error',()=>socket.destroy());
  socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',()=>socket.destroy());
  return true;
 }
 return upgrade(url,request,socket,head);
};

/**
 * Takes upgrades through `take` before the server's own listeners see them.
 * @param {import('node:http').Server} server @param {(request:import('node:http').IncomingMessage, socket:import('node:stream').Duplex, head:Buffer)=>unknown} take
 */
export function guardUpgrades(server,take) {
 const emit=server.emit;
 server.emit=function(event,...rest) {
  if(event==='upgrade'&&take(rest[0],rest[1],rest[2])) return true;
  return emit.call(this,event,...rest);
 };
}
