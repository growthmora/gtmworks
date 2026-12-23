import { dashboardSlug } from './engine-dashboard.mjs';
import { planBoardSlug } from './plan-board-gate.mjs';

// The web server's upgrades (ADR 0060), by the path asked (scripts/web-server.mjs reads it): the WebSockets gtmworks
// carries itself, the Screen's stream (lib/screen-stream.mjs) and the board's (lib/board-stream.mjs), each taken by its
// own handler, a socket of a Company's Hermes dashboard, which goes to its gate (lib/engine-dashboard.mjs, #869), and one
// of a Company's Plan board Add-on, which goes to the Add-on's gate (lib/plan-board-gate.mjs, #1366). In
// development every other upgrade (the hot reload) is Next's, which attaches its own handler; in production nothing else
// upgrades, so any other is ended. Answers whether it took the upgrade: Next's own handler must never see one taken
// here, since it ends any upgrade on a path an app route matches, as the dashboard's are.
/** @typedef {(request:import('node:http').IncomingMessage,socket:import('node:stream').Duplex,head:Buffer,query:URLSearchParams)=>unknown} Upgrade */
/** @typedef {(request:import('node:http').IncomingMessage,socket:import('node:stream').Duplex,head:Buffer,asked:URL)=>unknown} Gate */
// A page process (#3523, lib/web-role.mjs) takes none: every upgrade is answered 421 Misdirected Request, so a socket
// sent to it by mistake is refused at once and never held by a second process.
// Whether it is one now is asked at each upgrade: one that took over from the owner takes them all (#4494).
/** @param {{dev:boolean,page?:boolean|(()=>boolean),streams:Record<string,Upgrade>,dashboard?:Gate,planBoard?:Gate}} options */
export function webUpgrades({dev,page=false,streams,dashboard,planBoard}) {
 const taken=new Map(Object.entries(streams));
 /** @param {URL} asked @param {import('node:http').IncomingMessage} request @param {import('node:stream').Duplex} socket @param {Buffer} head */
 return (asked,request,socket,head)=>{
  // The connection is destroyed once the answer is written, or at once if it cannot be: a client that keeps its sending
  // side open must not keep a refused connection held here.
  if(typeof page==='function'?page():page) { socket.on('error',()=>socket.destroy()); socket.end('HTTP/1.1 421 Misdirected Request\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',()=>socket.destroy()); return true; }
  const stream=taken.get(asked.pathname);
  if(stream) void stream(request,socket,head,asked.searchParams);
  else if(dashboard&&dashboardSlug(asked.pathname)) void dashboard(request,socket,head,asked);
  else if(planBoard&&planBoardSlug(asked.pathname)) void planBoard(request,socket,head,asked);
  else if(!dev) socket.destroy();
  else return false;
  return true;
 };
}
