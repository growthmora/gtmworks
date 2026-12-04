import { Readable } from 'node:stream';
import { crossSiteWrite, isAddressHeader } from './app-origin.mjs';
import { personOf, sessionOf } from './cookie-session.mjs';
import { routePermission } from './route-permissions.mjs';
import { rawStatus } from './raw-http.mjs';
import { heldSockets, roleStillOpen } from './held-sockets.mjs';
import { gateHeaders, isGateKey } from '../addons/plan-board/contract.mjs';

// The Plan board Add-on's gate (#1366, spec #1365, ADR 0045 item 1). The Add-on is a container of its own on the
// install's network with no published port (addons/plan-board); people reach it only here, under their Company's
// address, behind gtmworks's sign-in, as the Owner's Engine dashboard is reached (lib/engine-dashboard.mjs).
//
// - gtmworks draws its own frame at /c/<slug>/plan/<page> (app/c/[slug]/plan) and the Add-on's page inside it, served
//   from /c/<slug>/plan/addon/<page>. Every request and every socket upgrade under that path is asked about: the person
//   is signed in and an active Member of the Company the path names, by the route-to-permission table's entry for the
//   Add-on's route (lib/route-permissions.mjs), read from the database on each request. Anything else is the missing
//   page, the same answer as for a Company that does not exist (ADR 0004): signed out, another Company's Member, an
//   install where the Add-on is not running.
// - What goes to the Add-on is the browser's request without gtmworks's cookie, any authorization, any address a client
//   claims or any value of the gate's own a client wrote; the gate adds its key and who the person is, the Company and
//   their Role, their language and their light or dark (addons/plan-board/contract.mjs). What comes back carries no
//   cookie of the Add-on's.
// - Its sockets are carried by gtmworks's own web server (scripts/web-server.mjs, ADR 0029) and held while the person is
//   what the Add-on was told (lib/held-sockets.mjs): within five seconds of their Role changing either way, their
//   membership ending or their session ending, every one of them on that Company is closed; a new one is refused, or,
//   for a Role changed, opened with the new Role.
//
// The install names where the Add-on answers (PLAN_BOARD_ADDRESS, the container's name on the install's network) and
// the key it and gtmworks's web server alone hold (PLAN_BOARD_KEY). Until an Administrator turns Add-ons on for a
// Company (the Add-ons page, a later ticket of spec #1365), every Company of an install that runs it reaches it.

/** The Add-on's route file, its entry in the route-to-permission table (lib/route-permissions.mjs). */
const addonRouteFile='app/c/[slug]/plan/addon/[[...path]]/route.ts';
/** The path a Company's Add-on is served under. @param {string} slug */
export const planBoardPrefix=slug=>`/c/${slug}/plan/addon`;
/** The Company whose Add-on a path is under, if any. @param {string|null|undefined} pathname */
export const planBoardSlug=pathname=>/^\/c\/([a-z0-9-]+)\/plan\/addon(?:\/|$)/.exec(pathname??'')?.[1]??null;

/** Where the install runs the Add-on and its gate key, or null when it runs none. @returns {{origin:string,key:string}|null} */
export function planBoardAt(env=process.env) {
 const address=env.PLAN_BOARD_ADDRESS?.trim(), key=env.PLAN_BOARD_KEY?.trim();
 if(!address||!isGateKey(key)) return null;
 try { const url=new URL(address); return url.protocol==='http:'&&url.pathname==='/'&&!url.search?{origin:url.origin,key:/** @type {string} */(key)}:null; } catch { return null; }
}
/** Whether this install runs the Add-on. */
export const planBoardRuns=()=>planBoardAt()!==null;

const missingPage=()=>new Response('Not found',{status:404,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});

// What a request may carry on to the Add-on: none of gtmworks's credentials, no address (the Host among them,
// lib/app-origin.mjs), none of the connection's own hop-by-hop headers, none of Next's own and none of the gate's, which
// the gate writes itself.
const dropped=new Set(['cookie','authorization','connection','keep-alive','proxy-authorization','proxy-connection','te','trailer','transfer-encoding','content-length','accept-encoding','rsc','upgrade','sec-websocket-extensions']);
const gateOwn=new Set(Object.values(gateHeaders));
/** @param {Iterable<[string,string]>} entries @returns {Record<string,string>} */
function addonBound(entries) {
 /** @type {Record<string,string>} */
 const kept={};
 for(const [raw,value] of entries) {
  const name=raw.toLowerCase();
  if(dropped.has(name)||gateOwn.has(name)||name.startsWith('x-gtmworks-')||isAddressHeader(name)||name.startsWith('x-middleware-')||name.startsWith('next-')) continue;
  kept[name]=value;
 }
 return kept;
}
const droppedBack=new Set(['set-cookie','connection','keep-alive','transfer-encoding','proxy-authenticate','trailer']);

/**
 * The person's way in: the Company the path names, their Role there, their language and theme, when they are an
 * active Member and the install runs the Add-on; null for the missing page.
 * @param {any} db the person's own client
 * @param {{slug:string|null,person:string|null|undefined,allowed:(company:string)=>Promise<'allowed'|'refused'|'failed'>}} asked
 */
async function admitted(db,{slug,person,allowed}) {
 if(!slug||!person||!planBoardRuns()) return null;
 const {data:company}=await db.from('companies').select('id,slug').eq('slug',slug).maybeSingle();
 if(!company||await allowed(company.id)!=='allowed') return null;
 const [{data:member},{data:own}]=await Promise.all([
  db.from('members').select('role').eq('company_id',company.id).eq('person_id',person).is('removed_at',null).maybeSingle(),
  db.from('people').select('language,theme').eq('id',person).maybeSingle(),
 ]);
 if(!member?.role) return null;
 return {company:/** @type {{id:string,slug:string}} */(company),role:String(member.role),language:own?.language==='ar'?'ar':'en',theme:['light','dark'].includes(own?.theme)?own.theme:'device'};
}
/** The gate's own headers for one person's request. @param {string} person @param {NonNullable<Awaited<ReturnType<typeof admitted>>>} at @param {string} key */
const gateWritten=(person,at,key)=>({[gateHeaders.key]:key,[gateHeaders.person]:person,[gateHeaders.company]:at.company.id,[gateHeaders.role]:at.role,
 [gateHeaders.language]:at.language,[gateHeaders.theme]:at.theme,[gateHeaders.prefix]:planBoardPrefix(at.company.slug)});
/** The Add-on's address for a path under the prefix, or null for one that names another address. @param {string} origin @param {string} path */
function addonUrl(origin,path) {
 if(!path.startsWith('/')||path.startsWith('//')||path.includes('\\')) return null;
 try { const url=new URL(path,origin); return url.origin===origin?url:null; } catch { return null; }
}

/**
 * One HTTP request of the Add-on, answered: the Add-on's answer, or the missing page. The route handler names the path
 * asked, the person and its own check of the table.
 * @param {Request} request
 * @param {{db:any,person:string|null|undefined,slug:string|null,pathname:string,search:string,allowed:(company:string)=>Promise<'allowed'|'refused'|'failed'>}} asked
 */
export async function planBoardAnswer(request,{db,person,slug,pathname,search,allowed}) {
 if(request.method!=='GET'&&request.method!=='HEAD'&&crossSiteWrite(request.headers)) return missingPage();
 const at=await admitted(db,{slug,person,allowed});
 const addon=planBoardAt();
 if(!at||!person||!addon) return missingPage();
 const url=addonUrl(addon.origin,`${pathname.slice(planBoardPrefix(at.company.slug).length)||'/'}${search}`);
 if(!url) return missingPage();
 const body=request.method==='GET'||request.method==='HEAD'?null:Buffer.from(await request.arrayBuffer());
 const {request:send}=await import('node:http');
 /** @type {import('node:http').IncomingMessage} */
 let answer;
 try {
  answer=await new Promise((resolve,reject)=>{
   const headers={...addonBound(request.headers),...gateWritten(person,at,addon.key),...(body?{'content-length':String(body.length)}:{})};
   const outgoing=send(url,{method:request.method,headers});
   outgoing.setTimeout(30000,()=>outgoing.destroy(new Error('timed out')));
   outgoing.on('response',got=>{ outgoing.setTimeout(0); resolve(got); });
   outgoing.on('error',reject);
   outgoing.end(body??undefined);
  });
 } catch { return new Response('Service unavailable',{status:503,headers:{'Cache-Control':'no-store'}}); }
 const back=new Headers();
 for(let index=0;index<answer.rawHeaders.length;index+=2) if(!droppedBack.has(answer.rawHeaders[index].toLowerCase())) back.append(answer.rawHeaders[index],answer.rawHeaders[index+1]);
 const status=answer.statusCode??502;
 if(request.method==='HEAD'||[204,304].includes(status)) { answer.resume(); return new Response(null,{status,headers:back}); }
 return new Response(/** @type {ReadableStream} */(Readable.toWeb(answer)),{status,headers:back});
}

/**
 * The web server's Add-on sockets: an upgrade under a Company's Add-on path is asked about as a request is, from the
 * session cookie it came with, and joined to the Add-on's socket when the person may open it; anything else gets the
 * missing page's status. Each is held while the person's right lasts (lib/held-sockets.mjs). Returns the handler the web
 * server gives each such upgrade.
 */
export function planBoardSockets() {
 // Held with the Role the Add-on was told: any change of it closes the socket (#1366).
 const join=heldSockets(roleStillOpen(addonRouteFile));
 /** @param {import('node:stream').Duplex} socket @param {number} [status] */
 const refuse=(socket,status=404)=>{ socket.end(rawStatus(status)); };
 /** @param {import('node:http').IncomingMessage} request @param {import('node:stream').Duplex} socket @param {Buffer} head @param {URL} asked */
 return async(request,socket,head,asked)=>{
  socket.on('error',()=>{});
  try {
   const headers=new Headers(Object.entries(request.headers).flatMap(([name,value])=>typeof value==='string'?[[name,value]]:[]));
   if(crossSiteWrite(headers)) return refuse(socket);
   const signedIn=await sessionOf(request.headers.cookie??'');
   const signer=signedIn?await personOf(signedIn.token):null;
   if(!signedIn||!signer) return refuse(socket);
   const at=await admitted(signer.db,{slug:planBoardSlug(asked.pathname),person:signer.person,allowed:company=>routePermission(signer.db,addonRouteFile,'GET',company,signer.person)});
   const addon=planBoardAt();
   if(!at||!addon) return refuse(socket);
   const url=addonUrl(addon.origin,`${asked.pathname.slice(planBoardPrefix(at.company.slug).length)||'/'}${asked.search}`);
   if(!url) return refuse(socket);
   // Kept from before the Add-on is asked, so a change made while it answers still closes it.
   const joined=join(signedIn,at.company.id,at.role);
   /** @type {import('node:stream').Duplex|null} */
   let far=null;
   try { far=await joinedSocket(url,{...addonBound(headers),...gateWritten(signer.person,at,addon.key),connection:'Upgrade',upgrade:headers.get('upgrade')??'websocket'},socket,head); }
   finally { joined(far); }
  } catch { if(!socket.destroyed) refuse(socket); }
 };
}

/**
 * The browser's upgrade asked of the Add-on, and once it has switched protocols the two connections joined until either
 * closes, which closes the other. A refusal of the Add-on's goes back with its status. Resolves with the Add-on's side,
 * which closes both when destroyed, or null.
 * @param {URL} url @param {Record<string,string>} headers @param {import('node:stream').Duplex} browser @param {Buffer} early
 * @returns {Promise<import('node:stream').Duplex|null>}
 */
async function joinedSocket(url,headers,browser,early) {
 const {request:send}=await import('node:http');
 return new Promise(resolve=>{
  const outgoing=send(url,{method:'GET',headers});
  outgoing.setTimeout(10000,()=>outgoing.destroy());
  outgoing.on('upgrade',(answer,addon,addonEarly)=>{
   outgoing.setTimeout(0);
   const lines=[`HTTP/1.1 101 ${answer.statusMessage||'Switching Protocols'}`];
   for(let at=0;at<answer.rawHeaders.length;at+=2) if(!droppedBack.has(answer.rawHeaders[at].toLowerCase())||answer.rawHeaders[at].toLowerCase()==='connection') lines.push(`${answer.rawHeaders[at]}: ${answer.rawHeaders[at+1]}`);
   browser.write(`${lines.join('\r\n')}\r\n\r\n`);
   if(addonEarly?.length) browser.write(addonEarly);
   if(early?.length) addon.write(early);
   addon.pipe(browser); browser.pipe(addon);
   const end=()=>{ addon.destroy(); browser.destroy(); };
   addon.on('close',end); browser.on('close',end); addon.on('error',end); browser.on('error',end);
   resolve(addon);
  });
  outgoing.on('response',answer=>{ answer.resume(); browser.end(rawStatus(answer.statusCode??502)); resolve(null); });
  outgoing.on('error',()=>{ browser.end(rawStatus(502)); resolve(null); });
  outgoing.end();
 });
}

