import { WebSocketServer } from 'ws';
import { holds, phase } from './holding.mjs';
import { socketPerson } from './socket-person.mjs';
import { webPlace } from './web-place.mjs';

// The one socket every signed-in page keeps to the web process of its own build (#4495, ADR 0088), at /api/page-open: an
// open page asks that build for its files and Server Actions until it is closed or loaded again, and nothing else it holds
// says which build drew it, as its live reads and sockets go to the process that holds. While two versions run, the
// gateway takes this one socket by the build it names (`?dpl=`, lib/pages-route.mjs), so the Updater stops the version
// before only once no page of it is open (scripts/pages-switch.sh), however quiet that page is.
//
// One word goes down it, and nothing comes up: the build that serves now, for a page that is of another one, which then loads
// itself at a quiet moment (#5814, app/page-open.tsx). It is said only of a build that cannot go back by itself any more:
// by the Updater's word (`pagesServed`), which names the version before once the pages went back to it (#5906), or by a process that is the only one there is. Only a signed-in person's page may
// open one, so nobody else can keep a version running. It answers for its own process alone: a takeover (lib/holding.mjs)
// moves it to no other.
export const pageOpenPath='/api/page-open';
/** Every half minute, until the answer is called. @param {()=>void} beat @returns {()=>void} */
const halfMinutes=beat=>{ const beating=setInterval(beat,30000); return ()=>clearInterval(beating); };

/** What serves, by the Updater's word; this process's own build; and each open page's build with what it was told.
 * @type {{named:string|null,own:string|null,pages:Map<import('ws').WebSocket,{build:string|null,told?:string}>}} */
const said={named:null,own:null,pages:new Map()};
/** The build every page is to be of, or null while that is not settled. The word is of this process's own build, or of the one
 * that took over from it, so it is void once this one holds again, or is about to. With nobody's word it is the build of the one process there
 * is: one that holds, with no other beside it (lib/web-place.mjs). */
function serves() {
 if(said.named&&(said.named===said.own||['follower','page'].includes(phase()))) return said.named;
 const {from,beside}=webPlace();
 return holds()&&!from&&!beside?said.own:null;
}
/** @param {import('ws').WebSocket} page */
function tell(page) {
 const of=said.pages.get(page), build=serves();
 if(!build||!of?.build||of.build===build||of.told===build) return;
 of.told=build; page.send(build);
}
/** The build that serves for good from here on, told to every open page of another; null as the switch is over.
 * @param {string|null} build */
export function pagesServed(build) { said.named=build; for(const page of said.pages.keys()) tell(page); }

/** `build`: this process's own (lib/build-identity.mjs); a development server has none, and tells nobody anything.
 * @param {{person?:typeof socketPerson,beats?:typeof halfMinutes,build?:string|null}} [options] */
export function pagesOpen({person=socketPerson,beats=halfMinutes,build=null}={}) {
 said.own=build;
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
   const {url=''}=request; said.pages.set(page,{build:new URLSearchParams(url.split('?')[1]).get('dpl')});
   page.once('close',()=>{ said.pages.delete(page); });
   tell(page);
   page.once('close',beats(()=>{ if(!answered) { page.terminate(); return; } answered=false; page.ping(); }));
  });
 };
}
