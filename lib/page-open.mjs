import { WebSocketServer } from 'ws';
import { socketPerson } from './socket-person.mjs';

// The one socket every signed-in page keeps to the web process of its own build (#4495, ADR 0088), at /api/page-open: an
// open page asks that build for its files and Server Actions until it is closed or loaded again, and nothing else it holds
// says which build drew it, as its live reads and sockets go to the process that holds. While two versions run, the
// gateway takes this one socket by the build it names (`?dpl=`, lib/pages-route.mjs), so the Updater stops the version
// before only once no page of it is open (scripts/pages-switch.sh), however quiet that page is.
//
// It carries nothing, either way. Only a signed-in person's page may open one, so nobody else can keep a version running.
// It answers for its own process alone: a takeover (lib/holding.mjs) moves it to no other.
export const pageOpenPath='/api/page-open';
/** Every half minute, until the answer is called. @param {()=>void} beat @returns {()=>void} */
const halfMinutes=beat=>{ const beating=setInterval(beat,30000); return ()=>clearInterval(beating); };

/** @param {{person?:typeof socketPerson,beats?:typeof halfMinutes}} [options] */
export function pagesOpen({person=socketPerson,beats=halfMinutes}={}) {
 const sockets=new WebSocketServer({noServer:true,maxPayload:16});
 /** @param {import('node:http').IncomingMessage} request @param {import('node:stream').Duplex} socket @param {Buffer} head */
 return async(request,socket,head)=>{
  socket.on('error',()=>socket.destroy());
  /** @type {Awaited<ReturnType<typeof socketPerson>>|{refused:number}} */
  const asked=await person(request).catch(()=>({refused:503}));
  if('refused' in asked) { socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\nContent-Length: 0\r\n\r\n',()=>socket.destroy()); return; }
  sockets.handleUpgrade(request,socket,head,page=>{
   let answered=true;
   page.on('error',()=>page.terminate());
   page.on('pong',()=>{ answered=true; });
   page.once('close',beats(()=>{ if(!answered) { page.terminate(); return; } answered=false; page.ping(); }));
  });
 };
}
