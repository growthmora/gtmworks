import { createHash } from 'node:crypto';
import { request as send } from 'node:http';
import { Readable } from 'node:stream';
import { createClient } from '@supabase/supabase-js';
import { supabaseSettings } from './supabase-settings.mjs';
import { byteRange } from './byte-range.mjs';
import { appUrl, crossSiteWrite, isAddressHeader } from './app-origin.mjs';
import { personOf, sessionOf } from './cookie-session.mjs';
import { permissionFor, requiredFor, routePermissions, standingIn } from './route-permissions.mjs';
import { rawStatus } from './raw-http.mjs';
import { heldSockets, roleStillOpen } from './held-sockets.mjs';
import { joinedSocket } from './joined-socket.mjs';
import { roleAtLeast } from './member-roles.mjs';
import { backgroundPath, coverPath, dictationPath, emailInPath, facePhotoPath, fileHeaders, gateHeaders, guest, imageTypes, importFilePath, importHeaders, isGateKey, largestFile, photoHeaders, profilePhotoName, photoSearchPath, placeSearchPath, pushDevicesPath, pushWorkerPath, uploadAskHeader, uploadHeader, uploadPath, uuid, visitor, visitorPath } from '../addons/plan-board/contract.mjs';
import { i18n } from './i18n.mjs';
import { sameContract, updatingRefusal } from './plan-board-contract.mjs';
import { repositoryUrl } from './repository.mjs';
import { credentialOf, importedFile, importHosts } from './plan-board-import.mjs';
import { frontFile, readFile, readProfilePhoto, settleUpload, storeUpload } from './plan-board-files.mjs';
import { zipStored } from './zip-stored.mjs';
import { planBoardDictation } from './plan-board-dictation.mjs';
import { photoById, photoLibrary, photoUsed, searchPhotos } from './plan-board-photos.mjs';
import { emailReceiving } from './plan-board-email.mjs';
import { pushDevices, pushInstall, pushWorker } from './push-devices.mjs';
import { mapHeader, placeSearch, searchPlaces } from './plan-board-map.mjs';
import { planBoardAddress } from './web-place.mjs';
import { lastBoardOf, lastBoardPath, lastBoardPatience } from './plan-board-last.mjs';

// The Plan board Add-on's gate (#1366, spec #1365, ADR 0045 item 1). The Add-on is a container of its own on the
// install's network with no published port (addons/plan-board); people reach it only here, under their Company's
// address, behind gtmworks's sign-in, as the Owner's Engine dashboard is reached (lib/engine-dashboard.mjs).
//
// - gtmworks draws its own frame at /c/<slug>/plan/<page> (app/c/[slug]/plan) and the Add-on's page inside it, served
//   from /c/<slug>/plan/addon/<page>. Every request and every socket upgrade under that path is asked about: the person
//   is signed in and an active Member of the Company the path names, by the route-to-permission table's entry for the
//   Add-on's route (lib/route-permissions.mjs), read from the database on each request. Anything else is the missing
//   page, the same answer as for a Company that does not exist (ADR 0004): signed out, another Company's Member, an
//   install that runs no Add-on, a Company it is not on for. An install that runs it while it does not answer gets 503,
//   as the Engine's dashboard does.
// - What goes to the Add-on is the browser's request without gtmworks's cookie, any authorization, any address a client
//   claims or any value of the gate's own a client wrote; the gate adds its key and who the person is, the Company and
//   their Role (addons/plan-board/contract.mjs). What comes back carries no
//   cookie of the Add-on's.
// - Its sockets are carried by gtmworks's own web server (scripts/web-server.mjs, ADR 0060) and held while the person is
//   what the Add-on was told (lib/held-sockets.mjs): within five seconds of their Role changing either way, their
//   membership ending or their session ending, every one of them on that Company is closed; a new one is refused, or,
//   for a Role changed, opened with the new Role.
//
// - A Guest of the Company (#1371, public.company_guests) is let in as a Member is, with the Role 'guest': the route
//   table's entry for the Add-on is the one entry a Guest passes (lib/route-permissions.mjs), and the Add-on serves them
//   the boards they are on alone. Their sockets are held while they are a Guest: within five seconds of an Administrator
//   ending their standing, every one is closed.
// - A public board is read by anyone with its address (#1370): a read the gate would answer with the missing page (signed
//   out, or no Member of the Company) of a board's page, a Plan card's on it (#1644), its read or the page's files is
//   passed on as a visitor's, with no person, when the Add-on is on for the Company (public.plan_board_visited). The
//   Add-on serves a visitor a public board alone, read only, and the missing page for anything else. A visitor has no socket. A Member the route table
//   refuses is passed on so too: they get no more than anyone signed out.
//
// The install names where the Add-on answers (PLAN_BOARD_ADDRESS, the container's name on the install's network) and
// the key it, gtmworks's web server and its worker alone hold (PLAN_BOARD_KEY). A Company reaches it only while it is on for that
// Company (#1367): an Administrator installed it from the Add-ons page, the updater has it running on the install, and
// nobody removed it since (public.addons_on). Removing it closes every open socket of that Company within five seconds.
//
// - The Plan board's files (#1375): the gate holds the storage key; the Add-on never reaches the storage. A file a page
//   sends is listed to be deleted and stored in the Company's folder before the Add-on is asked, which takes it off the
//   list with the row it makes for it, and deleted again at once when the Add-on refuses it; a file the Add-on answers
//   with is sent from the Company's folder (addons/plan-board/contract.mjs, fileHeaders; lib/plan-board-files.mjs). The
//   gate only ever reaches the folder of the Company it let the person in for.
// - The Plan board's photo library (#1382, #1775): the gate holds the install owner's key (lib/plan-board-photos.mjs),
//   tells the Add-on whether it is set, answers a search of it itself, and reads a photo chosen for a board's background
//   or a Plan card's cover from it before the Add-on is asked, passing on the photo as the library describes it
//   (contract.mjs photoHeaders).
// - The Plan board's map (#1389): the gate tells the Add-on the install's map layers (lib/plan-board-map.mjs), which the
//   browser draws from with their attribution, and answers a search of places itself, within the place search's usage
//   limits, so the Add-on and the browser never reach it.
// - A board brought in from another product's export (#1398): each attachment's file is fetched here, from the address
//   the Add-on gives the Company's Administrator, with the key and token their page sends with the request, which go to
//   that address alone and never to the Add-on, a log or the database (lib/plan-board-import.mjs); the file is stored as
//   an upload is and passed on as its id, size and type, or the Add-on is told why it did not come in.
// - The Plan board's email in (#1396): the gate holds the install owner's receiving secret (lib/plan-board-email.mjs),
//   tells the Add-on the receiving domain on each request, so it offers a board's and a card's addresses only then, and
//   passes on each message the install's mail service hands over.
// - The browsers a person allowed to show their notifications (#4439): the service worker and its route are gtmworks's own
//   answer (lib/push-devices.mjs), for a Member of the Company whether or not the Plan board is on for it, and for a Guest, who has the Company
//   only while it is.

/** The Add-on's route file, its entry in the route-to-permission table (lib/route-permissions.mjs). */
const addonRouteFile='app/c/[slug]/plan/addon/[[...path]]/route.ts';
/** The path a Company's Add-on is served under. @param {string} slug */
export const planBoardPrefix=slug=>`/c/${slug}/plan/addon`;
/** The Company whose Add-on a path is under, if any. @param {string|null|undefined} pathname */
export const planBoardSlug=pathname=>/^\/c\/([a-z0-9-]+)\/plan\/addon(?:\/|$)/.exec(pathname??'')?.[1]??null;

/** Where the install runs the Add-on and its gate key, or null when it runs none. @returns {{origin:string,key:string}|null} */
export function planBoardAt(env=process.env) {
 const address=planBoardAddress(env), key=env.PLAN_BOARD_KEY?.trim();
 if(!address||!isGateKey(key)) return null;
 try { const url=new URL(address); return url.protocol==='http:'&&url.pathname==='/'&&!url.search?{origin:url.origin,key:/** @type {string} */(key)}:null; } catch { return null; }
}
/** Whether this install can run the Add-on: it names where it answers and holds its gate key. */
export const planBoardRuns=()=>planBoardAt()!==null;
/** The Add-on's key in the catalogue (lib/addons.mjs). */
const addonKey='plan-board';
/**
 * Whether the Add-on is on for a Company, asked with the person's own client, which answers for an active Member only.
 * @param {any} db @param {string} company
 */
export async function planBoardOn(db,company) {
 const {data,error}=await db.rpc('addons_on',{c:company});
 // Unread is not "off" (#777): the page says it could not load, with Try again, and a held socket counts it as a refusal.
 if(error) throw new Error('the Add-ons on for the Company could not be read');
 return Array.isArray(data)&&data.includes(addonKey);
}

/** What a request made by an open page of the Add-on carries (addons/plan-board/public/page/shared.js requestOf). */
export const openPage='x-plan-board-open';
const missingPage=()=>new Response('Not found',{status:404,headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
/** @param {number} status @param {string} error */
const refusedWith=(status,error)=>Response.json({error},{status,headers:{'Cache-Control':'no-store'}});
// A page's answer while the Add-on is being updated (#3429, lib/plan-board-contract.mjs).
/** @param {string} text */
const escaped=text=>text.replace(/[&<>"']/g,character=>`&#${character.charCodeAt(0)};`);
/**
 * The answer while the Add-on is being updated (#3429): to a page the browser opens, the frame's page or a link, a page
 * in English and dark, as gtmworks is (ADR 0070), that loads again every ten seconds; to anything else, 503 with its
 * reason. @param {Request} request
 */
function updatingAnswer(request) {
 const page=(request.method==='GET'||request.method==='HEAD')&&(['document','iframe'].includes(request.headers.get('sec-fetch-dest')??'')||/text\/html/.test(request.headers.get('accept')??''));
 if(!page) return updatingRefusal();
 const {t}=i18n();
 const html=`<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="refresh" content="10"><title>${escaped(t('planBoardUpdatingTitle'))}</title>`
  +`<style>:root{color-scheme:dark}body{margin:0;min-height:100dvh;display:grid;place-content:center;padding:16px;background:Canvas;color:CanvasText;font:14px/1.5 system-ui,sans-serif;text-align:center}h1{font-size:16px;font-weight:600;margin:0 0 4px}p{margin:0;max-width:40ch}</style></head>`
  +`<body><main role="status"><h1>${escaped(t('planBoardUpdatingTitle'))}</h1><p>${escaped(t('planBoardUpdatingBody'))}</p></main></body></html>`;
 return new Response(request.method==='HEAD'?null:html,{status:503,headers:{'Cache-Control':'no-store','Retry-After':'10','Content-Type':'text/html; charset=utf-8','X-Content-Type-Options':'nosniff'}});
}
const tooLarge=()=>new Response(JSON.stringify({error:'fileTooLarge'}),{status:413,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});

// What a request may carry on to the Add-on: none of gtmworks's credentials, no address (the Host among them,
// lib/app-origin.mjs), none of the connection's own hop-by-hop headers, none of Next's own and none of the gate's, which
// the gate writes itself.
const dropped=new Set([importHeaders.key,importHeaders.token,'cookie','authorization','connection','keep-alive','proxy-authorization','proxy-connection','te','trailer','transfer-encoding','content-length','accept-encoding','rsc','upgrade','sec-websocket-extensions']);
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
const droppedBack=new Set(['set-cookie','connection','keep-alive','transfer-encoding','proxy-authenticate','trailer',fileHeaders.send,fileHeaders.photo,fileHeaders.archive]);

/**
 * The Company a signed-in person reaches by its address: one they are a Member of, read as any of its rows is, or one they
 * are a Guest of with the Plan board on (#1371), which only public.guest_companies answers them, as a Guest reads none of
 * the Company's own rows. Null for any other, undefined when it could not be read.
 * @param {any} db the person's own client @param {string} slug @returns {Promise<{id:string,slug:string,name?:string,ai:boolean,guest:boolean}|null|undefined>}
 */
export async function companyByAddress(db,slug) {
 const {data:company,error:unread}=await db.from('companies').select('id,slug,name,ai_enabled').eq('slug',slug).maybeSingle();
 if(company) return {id:company.id,slug:company.slug,name:company.name,ai:company.ai_enabled!==false,guest:false};
 const {data:guestOf,error}=await db.rpc('guest_companies');
 const found=!error&&Array.isArray(guestOf)?guestOf.find(one=>one?.slug===slug):null;
 if(!found) return unread||error?undefined:null;
 // A Guest reads none of the Company's rows, so whether its AI is on is asked of a function that answers them too (#3704).
 const {data:on}=await db.rpc('company_ai_on',{c:String(found.id)});
 return {id:String(found.id),slug:String(found.slug),name:String(found.name),ai:on!==false,guest:true};
}
/**
 * The Company the path names and the person's Role there ('guest' for a Guest of it, #1371), when they are an active Member, whether or not the Plan board is on for it, or a Guest; null for the missing page, undefined when that could not be read now.
 * @param {any} db the person's own client
 * @param {{slug:string|null,person:string|null|undefined,allowed?:(company:string)=>Promise<'allowed'|'refused'|'failed'>,required?:string}} asked
 */
async function standingAt(db,{slug,person,allowed,required}) {
 if(!slug||!person) return null;
 const company=await companyByAddress(db,slug);
 if(!company) return company;
 let standing;
 if(required) {
  const asked=await permissionFor(db,required,company.id,person);
  if(asked.permission==='failed') return undefined;
  if(asked.permission!=='allowed'||!asked.role) return null;
  standing=asked.role;
 } else {
  const may=await allowed(company.id);
  if(may!=='allowed') return may==='failed'?undefined:null;
  standing=await standingIn(db,company.id,person);
  if(!standing) return standing;
 }
 return {company,role:standing};
}
/**
 * The person's way in to the Add-on: their standing in the Company (standingAt), when the install runs the Add-on and it is on for the Company; null for the missing page, undefined when that could not be read now.
 * @param {any} db the person's own client @param {Parameters<typeof standingAt>[1]} asked
 */
async function admitted(db,asked) {
 if(!planBoardRuns()) return null;
 const at=await standingAt(db,asked);
 if(!at) return at;
 const {company,role:standing}=at;
 // On for the Company, and since when: the turn-on the Add-on is told it let the request through under (#1628), a
 // Guest's as a Member's (#1371).
 const {data:onSince,error}=await db.rpc('plan_board_turned_on',{c:company.id});
 if(error) return undefined;
 if(typeof onSince!=='string') return null;
 return {company:{id:company.id,slug:company.slug,name:company.name,ai:company.ai},role:standing,onSince};
}
// The server's own client, made on first use, for the one question no browser may ask (public.plan_board_visited);
// none while the server has no key (a unit test), and then no visitor is let in. The address is read at run time, as
// lib/company-engine.mjs reads it.
let service;
const serviceDb=()=>{
 if(service) return service;
 const url=supabaseSettings().url, key=process.env.SUPABASE_SERVICE_ROLE_KEY;
 service=url&&key?createClient(url,key,{auth:{persistSession:false,autoRefreshToken:false}}):undefined;
 return service??null;
};
// A visitor's page files (#1773): a board's page links about 21 of them on first load, each the same bytes for every
// Company, so plan_board_visited's answer is kept for a slug for a minute on these paths alone. A board's page, a card's
// address, the board read, its files and the calendar ask every time, so turning the Plan board off closes them within
// the minute.
const visitorFileLifetime=60_000;
const visitorFile=/^\/(?:assets\/[0-9a-f]{16}\/)?(?:[a-z-]+\.(?:css|js|mjs)|styles\/[a-z-]+\.css|page\/[a-z-]+\.js|built\/[a-z0-9-]+\.js|stickers\/[a-z-]+\.svg)$/;
/** @type {Map<string,{company:string,at:number}|{pending:Promise<string|null>}>} */
const visitorFiles=new Map();
/**
 * A visitor's way in to a public board's read (#1370): the Company the path names when the Add-on is on for it, as a
 * visitor; null for the missing page.
 * @param {any} db the person's own client, or a signed-out one @param {{slug:string|null,path:string,method:string}} asked
 */
async function visiting(db,{slug,path,method}) {
 if(!slug||!planBoardRuns()||(method!=='GET'&&method!=='HEAD')||!visitorPath.test(path)) return null;
 const file=visitorFile.test(path);
 /** @type {string|null} */
 let company=null;
 if(file) {
  // A board's page asks for its modules at once: a lookup already on its way is shared, not repeated.
  const kept=visitorFiles.get(slug);
  if(kept&&'pending' in kept) {
   const answered=await kept.pending;
   if(answered===null) return null;
   company=answered;
  } else if(kept&&Date.now()-kept.at<visitorFileLifetime) company=kept.company;
  else if(kept) visitorFiles.delete(slug);
 }
 if(company===null) {
  const server=serviceDb();
  /** @type {() => Promise<string|null>} */
  const ask=async()=>{
   try {
    const {data,error}=server?await server.rpc('plan_board_visited',{s:slug}):{data:null,error:null};
    return !error&&typeof data==='string'?data:null;
   } catch { return null; }
  };
  if(file) {
   const pending=ask();
   visitorFiles.set(slug,{pending});
   company=await pending;
   if(company===null) { if(visitorFiles.get(slug)?.pending===pending) visitorFiles.delete(slug); }
   else visitorFiles.set(slug,{company,at:Date.now()});
  } else company=await ask();
  if(company===null) return null;
 }
 return {company:{id:company,slug},role:visitor};
}
// A Member's page files (#2801, ADR 0056): a board's page opened cold asked for about a hundred of them under the assets
// name, a handful since its modules are bundled (#3452: its script and its chunks under built/), each the same code for every person and Company and holding no Company's data, and each admitted the person
// again with five round trips (their session, the route's permission, the Company, its turn-on, their standing). A granted admission (of the page, or of a file) is kept for a minute and answers those paths alone, by the person's session (a hash of its
// token, never the token) and the Company's address, so it is never shared between sessions or Companies; a refusal is
// never kept. A removed Member, or a Plan board turned off, reads them for at most that minute more, while every page,
// read, write and file of a Company's data still asks every time and is shut at once.
const memberFileLifetime=60_000, mostMemberFiles=2000;
const memberFile=/^\/assets\/[0-9a-f]{16}\/(?:[a-z-]+\.(?:css|js|mjs)|styles\/[a-z-]+\.css|page\/[a-z-]+\.js|built\/[a-z0-9-]+\.js|stickers\/[a-z-]+\.svg)$/;
/** @type {Map<string,{at:NonNullable<Awaited<ReturnType<typeof admitted>>>,person:string,kept:number}>} */
const memberFiles=new Map();
/**
 * The key a Member's kept admission is found by: their session (a hash of its token) and the Company's address, or null
 * for a request that writes or comes with no session. @param {Request} request @param {string|null} slug
 */
async function memberKey(request,slug) {
 if(!slug||(request.method!=='GET'&&request.method!=='HEAD')) return null;
 const session=await sessionOf(request.headers.get('cookie')??'');
 return session?`${createHash('sha256').update(session.token).digest('hex')} ${slug}`:null;
}
/** Whether a path is one of the page's files a kept admission answers. @param {string|null} slug @param {string} pathname */
const isMemberFile=(slug,pathname)=>Boolean(slug)&&memberFile.test(pathname.slice(planBoardPrefix(/** @type {string} */(slug)).length));
/**
 * A Member's granted admission kept for the files that follow it: the page they opened, or a file, admitted in full,
 * warms the minute for the hundred files its page asks for at once (a cold load's files would otherwise all leave before
 * the first is admitted). The oldest goes once the cap is reached.
 * @param {Request} request @param {string|null} slug @param {string} person @param {NonNullable<Awaited<ReturnType<typeof admitted>>>} at @param {number} now
 */
async function keepAdmission(request,slug,person,at,now) {
 const key=await memberKey(request,slug);
 if(!key) return;
 if(memberFiles.size>=mostMemberFiles) {
  for(const [old,entry] of memberFiles) if(now-entry.kept>=memberFileLifetime) memberFiles.delete(old);
  if(memberFiles.size>=mostMemberFiles) memberFiles.delete(/** @type {string} */(memberFiles.keys().next().value));
 }
 memberFiles.delete(key);
 memberFiles.set(key,{at,person,kept:now});
}
/**
 * A Member's request for one of the page's files (#2801), answered under the admission kept for their session and the
 * Company within the last minute, with no question of the database; null when none is kept, and the request is then
 * asked about in full (planBoardAnswer). @param {Request} request
 * @param {{slug:string|null,pathname:string,search:string,now?:()=>number}} asked `now` is the clock, a test's own
 */
export async function planBoardKeptFile(request,{slug,pathname,search,now=Date.now}) {
 const key=isMemberFile(slug,pathname)?await memberKey(request,slug):null;
 const kept=key?memberFiles.get(key):undefined;
 if(!kept) return null;
 if(now()-kept.kept>=memberFileLifetime) { memberFiles.delete(/** @type {string} */(key)); return null; }
 return planBoardAnswer(request,{db:null,person:kept.person,slug,pathname,search,allowed:async()=>'failed',now,keptAt:kept.at});
}
/** Every kept admission to a Member's page files forgotten: a test's fresh start. */
export const forgetKeptFiles=()=>memberFiles.clear();
/** The receiving domain the Add-on is told while the install receives email (#1396), or nothing. */
const receivingHeaders=()=>{ const receiving=emailReceiving(); return receiving?{[gateHeaders.receiving]:receiving.domain}:{}; };
/**
 * The gate's own headers for one person's request, with the turn-on a Member's was let through under (#1628); a
 * visitor's names none. @param {string} person @param {NonNullable<Awaited<ReturnType<typeof admitted>>>|NonNullable<Awaited<ReturnType<typeof visiting>>>} at @param {string} key
 */
const gateWritten=(person,at,key)=>({[gateHeaders.key]:key,[gateHeaders.person]:person,[gateHeaders.company]:at.company.id,[gateHeaders.role]:at.role,
 ...(at.company.name?{[gateHeaders.companyName]:Buffer.from(at.company.name,'utf8').toString('base64url')}:{}),
 [gateHeaders.prefix]:planBoardPrefix(at.company.slug),
 // Company-wide AI turned off (#3704, Settings › Company): the Add-on offers no AI act and no suggestion (contract.mjs companyAi).
 ...('ai' in at.company&&at.company.ai===false?{[gateHeaders.companyAi]:'off'}:{}),
 [gateHeaders.origin]:appUrl('/').origin,[gateHeaders.map]:mapHeader(),[gateHeaders.docs]:repositoryUrl,...(photoLibrary()?{[gateHeaders.photos]:'on'}:{}),
 ...(importHosts().length?{[gateHeaders.importHosts]:importHosts().join(',')}:{}),
 ...receivingHeaders(),
 ...('onSince' in at&&at.onSince?{[gateHeaders.onSince]:at.onSince}:{})});
/**
 * Whether the Add-on answers a page of the Plan board with 200 for whom `at` names: a board's own address, b/<board>, or
 * a Plan card's, c/<card> (#1644); null when the Add-on could not tell. The page itself is asked for, with a HEAD, as a card
 * has no read of its own that a visitor may ask for. @param {NonNullable<Awaited<ReturnType<typeof admitted>>>} at
 * @param {string} person the person, or '' for a visitor @param {string} page the page's path under the frame, with no leading slash
 */
async function pageAnswers(at,person,page) {
 const addon=planBoardAt();
 const path=`/${page}`;
 if(!addon||!/^\/[bc]\/[^/]+$/.test(path)) return false;
 // An Add-on built with another contract is not asked (#3429): the frame is drawn, and the page inside it, which the gate
 // answers, says the Plan board is being updated and shows nothing of any board.
 if(await sameContract(addon)===false) return true;
 try {
  const answer=await fetch(new URL(path,addon.origin),{method:'HEAD',headers:gateWritten(person,at,addon.key),redirect:'manual',signal:AbortSignal.timeout(10000)});
  await answer.body?.cancel();
  return answer.status>=500?null:answer.status===200;
 } catch { return null; }
}
/**
 * Whether a page of the Plan board is a public board's (#1370): its board's own address or a Plan card's on it (#1644),
 * asked of the Add-on as a visitor would ask for it. gtmworks's frame shows it to someone who is no Member of the
 * Company, signed in or not, and otherwise sends them to sign in or answers the missing page, as for any other address of
 * the Plan board (app/c/[slug]/plan). Null when the Add-on could not tell.
 * @param {any} db a client of the person, or a signed-out one @param {string} slug @param {string} page the page's path under the frame, with no leading slash
 */
export async function planBoardPublic(db,slug,page) {
 if(!planBoardAt()||!/^[bc]\//.test(page)) return false;
 const at=await visiting(db,{slug,path:`/${page}`,method:'HEAD'});
 return at?pageAnswers(at,'',page):false;
}
/**
 * Whether a page of the Plan board is one of a Guest's boards (#1371): a board they are on, or a Plan card of one, asked
 * of the Add-on as the Guest. gtmworks's frame answers a Guest the missing page for any other board's or card's address,
 * as the Add-on does inside it. Null when it could not be told: a read that failed (#5789), never the missing page.
 * @param {any} db the Guest's own client @param {string} slug @param {string} person @param {string} page the page's path under the frame, with no leading slash
 */
export async function planBoardGuestReads(db,slug,person,page) {
 const at=await admitted(db,{slug,person,required:requiredFor(routePermissions,addonRouteFile,'GET')});
 return at===undefined?null:at?.role===guest?pageAnswers(at,person,page):false;
}
/**
 * The board the person viewed last in this Company and may still open, asked of the Add-on as them, for the Work page's
 * address (#4547, app/c/[slug]/[[...section]]: /work); null when they have none, and when it cannot be told in time (the
 * Add-on off, down, slow or being updated), so Work then opens the Plan board's Home and shows no error of its own.
 * @param {any} db the person's own client @param {{slug:string,person:string,patience?:number}} asked `patience`: how long the Add-on may take
 * @returns {Promise<string|null>}
 */
export async function planBoardLast(db,{slug,person,patience=lastBoardPatience}) {
 try {
  const at=await admitted(db,{slug,person,required:requiredFor(routePermissions,addonRouteFile,'GET')}), addon=planBoardAt();
  if(!at||!addon) return null;
  // The whole of it is held to `patience`, the question whether the Add-on is of this version included.
  const signal=AbortSignal.timeout(patience), late=new Promise(done=>signal.addEventListener('abort',()=>done(null),{once:true}));
  if(!await Promise.race([sameContract(addon),late])) return null;
  const answer=await fetch(new URL(lastBoardPath,addon.origin),{headers:gateWritten(person,at,addon.key),redirect:'manual',signal});
  return lastBoardOf(answer.status===200?await answer.json():(await answer.body?.cancel(),null));
 } catch { return null; }
}
/**
 * One question gtmworks itself asks the Add-on as a person (#5053, lib/whiteboards/works.mjs): `off` when the Plan board is off
 * for the Company, `failed` when it did not answer, else its answer. Who the person is, and their Role, is the caller's to have read.
 * @param {any} db a client that reads for them @param {{company:{id:string,slug:string,name?:string},role:string,person:string}} at
 * @param {{path:string,body?:object,patience?:number}} asked @returns {Promise<{state:'off'|'failed'}|{state:'answered',status:number,answer:any}>}
 */
export async function planBoardAsked(db,{company,role,person},{path,body,patience=5000}) {
 if(!planBoardRuns()) return {state:'off'};
 try {
  const {data:onSince,error}=await db.rpc('plan_board_turned_on',{c:company.id}); const addon=planBoardAt();
  if(error||!addon) return {state:'failed'};
  if(typeof onSince!=='string') return {state:'off'};
  if(await sameContract(addon)===false) return {state:'failed'};
  const answer=await fetch(new URL(path,addon.origin),{method:body?'POST':'GET',redirect:'manual',signal:AbortSignal.timeout(patience),
   headers:{...gateWritten(person,{company,role,onSince},addon.key),...body?{'content-type':'application/json'}:{}},...body?{body:JSON.stringify(body)}:{}});
  return {state:'answered',status:answer.status,answer:await answer.json().catch(()=>null)};
 } catch { return {state:'failed'}; }
}
/** The Add-on's address for a path under the prefix, or null for one that names another address. @param {string} origin @param {string} path */
function addonUrl(origin,path) {
 if(!path.startsWith('/')||path.startsWith('//')||path.includes('\\')) return null;
 try { const url=new URL(path,origin); return url.origin===origin?url:null; } catch { return null; }
}

/** The id of the file a request at a path asks for, in the two paths answered from the Company's folder, or null. @param {string} path */
export function fileInPath(path) {
 const found=/^\/(?:api\/)?files\/([^/]+)$/.exec(path);
 return found&&uuid.test(found[1])?found[1].toLowerCase():null;
}

/** An answer's body as text. @param {import('node:http').IncomingMessage} answer @returns {Promise<string>} */
async function textOfAnswer(answer) {
 const chunks=[];
 for await(const chunk of answer) chunks.push(chunk);
 return Buffer.concat(chunks).toString('utf8');
}
/**
 * The entries of an archive an Add-on's answer names (#3704): `{texts:[{name,text}],files:[{name,file}]}`, each text as
 * written and each file the Company's stored file of that id, read when its turn comes; a name that would leave the
 * archive's folder, or a file id of another shape, is left out. @param {string} company
 * @param {{texts?:Array<{name:string,text:string}>,files?:Array<{name:string,file:string}>}} named
 * @param {{reading?:typeof readFile}} [how]
 */
export function* archiveOf(company,named,{reading=readFile}={}) {
 const safe=(/** @type {unknown} */ name)=>typeof name==='string'&&name.length<=512&&!name.startsWith('/')&&!name.split('/').some(part=>part===''||part==='.'||part==='..');
 for(const one of named.texts??[]) if(safe(one.name)&&typeof one.text==='string') yield {name:one.name,read:async()=>Buffer.from(one.text,'utf8')};
 for(const one of named.files??[]) if(safe(one.name)&&typeof one.file==='string'&&uuid.test(one.file)) yield {name:one.name,read:async()=>{
  const file=await reading(company,one.file.toLowerCase());
  return file?Buffer.from(await file.arrayBuffer()):null;
 }};
}

/**
 * The file an Add-on's answer names, read from the Company's folder; `asked` when the named file is missing, as a copy's
 * source is once the worker has written the copy and may reclaim it between the Add-on naming it and this read (#1655).
 * @param {string} company @param {string} sent @param {string|null} asked
 * @param {{reading?:typeof readFile,range?:string|null}} [how] `range`, the `Range` of it asked for (readFile)
 */
export async function sentFile(company,sent,asked,{reading=readFile,range=null}={}) {
 const file=await reading(company,sent,{range});
 return file??(asked&&asked!==sent?reading(company,asked,{range}):null);
}

/**
 * The profile photo an Add-on's answer names (#3514), read from the install's `profile-photos` bucket: only when the path
 * asked is a face's photo (facePhotoPath) and the name is a photo of that same person (profilePhotoName); null otherwise.
 * @param {string} named @param {string} path the Add-on path asked @param {{reading?:typeof readProfilePhoto}} [how]
 */
export async function sentPhoto(named,path,{reading=readProfilePhoto}={}) {
 const asked=facePhotoPath.exec(path)?.[1]?.toLowerCase(), name=profilePhotoName.exec(named);
 if(!asked||!name||name[1].toLowerCase()!==asked) return null;
 return reading(named);
}

/**
 * A request about the browsers that show a person's notifications (#4439, lib/push-devices.mjs), for a Member of
 * the Company, its Plan board on or off, or a Guest; the missing page for anyone else, and on an install with no key to sign with.
 * @param {Request} request @param {Parameters<typeof standingAt>[1]&{db:any}} asked @param {string} path the path under the prefix
 */
async function pushAnswer(request,{db,...asked},path) {
 const install=pushInstall();
 const at=install&&await standingAt(db,asked);
 if(at===undefined) return refusedWith(503,'checkFailed');
 if(!at||!install) return missingPage();
 if(path===pushWorkerPath) return request.method==='GET'||request.method==='HEAD'?pushWorker(request.method):missingPage();
 const server=serviceDb();
 if(!server) return refusedWith(503,'checkFailed');
 try { return await pushDevices(request,{db:server,company:at.company.id,person:/** @type {string} */(asked.person),install}); }
 catch(error) { console.error('A person\'s browsers not kept:',/** @type {any} */(error)?.message||'unknown error'); return refusedWith(503,'checkFailed'); }
}

/**
 * One HTTP request of the Add-on, answered: the Add-on's answer, or the missing page. The route handler names the path
 * asked, the person and its own check of the table.
 * @param {Request} request
 * A Member admitted in full has the admission kept for a minute by their session (#2801), which answers the page's files
 * that follow (planBoardKeptFile) as `keptAt` with no question of the database.
 * @param {{db:any,person:string|null|undefined,slug:string|null,pathname:string,search:string,allowed?:(company:string)=>Promise<'allowed'|'refused'|'failed'>,required?:string,now?:()=>number,keptAt?:NonNullable<Awaited<ReturnType<typeof admitted>>>}} asked
 */
export async function planBoardAnswer(request,{db,person,slug,pathname,search,allowed,required,now=Date.now,keptAt}) {
 if(request.method!=='GET'&&request.method!=='HEAD'&&crossSiteWrite(request.headers)) return missingPage();
 const own=slug?pathname.slice(planBoardPrefix(slug).length):'';
 if(own===pushWorkerPath||own===pushDevicesPath) return pushAnswer(request,{db,person,slug,allowed,required},own);
 const member=keptAt??await admitted(db,{slug,person,allowed,required});
 if(member&&person&&!keptAt) await keepAdmission(request,slug,person,member,now());
 const at=member&&person?member:slug?await visiting(db,{slug,path:pathname.slice(planBoardPrefix(slug).length)||'/',method:request.method}):null;
 const addon=planBoardAt();
 // An open page reads the missing page as its board gone, and takes the open card and what is being written in it away. So
 // its own requests, which say so, hear "signed out" and "could not be checked" as what they are, and it keeps all of it and asks again.
 if(!at&&request.headers.has(openPage)) {
  if(!person) return refusedWith(401,'signedOut');
  if(member===undefined) return refusedWith(503,'checkFailed');
 }
 if(!at||!addon) return missingPage();
 const url=addonUrl(addon.origin,`${pathname.slice(planBoardPrefix(at.company.slug).length)||'/'}${search}`);
 // A message emailed in reaches the Add-on only from the install's mail service, with its secret (lib/plan-board-email.mjs),
 // never through a person's way in (#1836).
 if(!url||url.pathname===emailInPath) return missingPage();
 // An Add-on built with another contract is asked nothing (#3429).
 if(await sameContract(addon,{now})===false) return updatingAnswer(request);
 // A file a page sends (#1375) is listed to be deleted and stored in the Company's folder first, and passed on as its
 // id, size and type alone; the Add-on takes it off the list with the row it makes for it.
 /** @type {{id:string,size:number,type:string}|null} */
 let stored=null;
 if(request.method==='POST'&&request.headers.has(uploadHeader)&&at.role!==visitor) {
  // Only where the Add-on takes a file, and never from a Company Viewer, who changes nothing: what it would refuse is not
  // kept even for a moment. A Guest changes the boards they are on as a Member does (#1371). (A board's Observer is the
  // Add-on's to refuse; the gate then deletes the file again.)
  const where=pathname.slice(planBoardPrefix(at.company.slug).length);
  if(!uploadPath.test(where)) return Response.json({error:'noFileHere'},{status:400,headers:{'Cache-Control':'no-store'}});
  if(at.role!==guest&&!roleAtLeast(at.role,'contributor')) return Response.json({error:'readOnly'},{status:403,headers:{'Cache-Control':'no-store'}});
  const declared=Number(request.headers.get('content-length'));
  if(declared>largestFile) return tooLarge();
  // The Add-on is asked first whether the person may send a file there (#1674): one it would refuse (a card they may not
  // change, or one on another board than the page's) is refused before any of it is read.
  const asked=await fetch(url,{method:'POST',headers:{...gateWritten(/** @type {string} */(person),at,addon.key),[uploadAskHeader]:'1'},redirect:'manual',signal:AbortSignal.timeout(10000)}).catch(()=>null);
  if(!asked) return new Response('Service unavailable',{status:503,headers:{'Cache-Control':'no-store'}});
  if(asked.status!==204) return new Response(asked.body,{status:asked.status,headers:{'Content-Type':asked.headers.get('content-type')??'application/json','Cache-Control':'no-store'}});
  // Listed once the body is read, then written and checked: a file that is no file stays listed for the worker, and the
  // Add-on is not asked.
  const kept=await storeUpload(at.company.id,request.body,request.headers.get('content-type'));
  if(kept&&'tooLarge' in kept) return tooLarge();
  if(!kept) return new Response('Service unavailable',{status:503,headers:{'Cache-Control':'no-store'}});
  stored=kept;
 }
 // An imported attachment's file (#1398), for a Company Administrator alone: where it is asked of the Add-on, then it is
 // fetched with the key the page sent and stored, and the POST is passed on with the stored file or why there is none.
 /** @type {string|null} */
 let notImported=null;
 const importing=request.method==='POST'&&at.role!==visitor?importFilePath.exec(pathname.slice(planBoardPrefix(at.company.slug).length)):null;
 if(importing) {
  if(!roleAtLeast(at.role,'owner')) return refusedWith(403,'adminOnly');
  const credential={key:credentialOf(request.headers.get(importHeaders.key)),token:credentialOf(request.headers.get(importHeaders.token))};
  if(!credential.key||!credential.token) return refusedWith(400,'importKeyInvalid');
  const located=await fetch(url,{headers:gateWritten(/** @type {string} */(person),at,addon.key),redirect:'manual',signal:AbortSignal.timeout(10000)}).catch(()=>null);
  if(!located) return new Response('Service unavailable',{status:503,headers:{'Cache-Control':'no-store'}});
  if(located.status!==200) return new Response(located.body,{status:located.status,headers:{'Content-Type':located.headers.get('content-type')??'application/json','Cache-Control':'no-store'}});
  const {source}=await located.json().catch(()=>({source:null}));
  const brought=await importedFile(at.company.id,String(source??''),/** @type {{key:string,token:string}} */(credential));
  // A host the install does not list gets no key: refused, the file still waiting.
  if('notAllowed' in brought) return refusedWith(403,'importHostNotAllowed');
  if('stored' in brought) stored=brought.stored; else notImported=brought.failed;
 }
 // The photo library (#1382, #1775): a search is the gate's own answer, and a photo chosen for a board's background or a
 // Plan card's cover is read from the library first. Neither is offered to a visitor, who reaches neither path.
 const where=pathname.slice(planBoardPrefix(at.company.slug).length)||'/';
 const library=photoLibrary();
 if(where===photoSearchPath) {
  if(request.method!=='GET'||at.role===visitor) return missingPage();
  if(!library) return refusedWith(404,'noPhotoLibrary');
  // The install owner's library is searched only for one who may set a background with what it finds.
  if(at.role!==guest&&!roleAtLeast(at.role,'contributor')) return refusedWith(403,'readOnly');
  const asked=new URLSearchParams(search);
  const found=await searchPhotos(library,asked.get('q')??'',Number(asked.get('page')??'1'));
  return found?Response.json(found,{headers:{'Cache-Control':'no-store'}}):refusedWith(502,'photosUnavailable');
 }
 // The place search (#1389): the gate's own answer, for one who may set a card's location with what it finds.
 if(where===placeSearchPath) {
  if(request.method!=='GET'||at.role===visitor) return missingPage();
  const places=placeSearch();
  if(!places) return refusedWith(404,'noPlaceSearch');
  if(at.role!==guest&&!roleAtLeast(at.role,'contributor')) return refusedWith(403,'readOnly');
  const asked=new URLSearchParams(search);
  // Words, or a point on the earth: a latitude and a longitude that are numbers within it.
  const point=['lat','lng'].map(name=>asked.get(name)).filter(value=>value!==null).map(value=>value.trim()?Number(value):NaN);
  const onEarth=point.length===2&&Math.abs(point[0])<=90&&Math.abs(point[1])<=180;
  if(point.length?!onEarth:!asked.get('q')?.trim()) return refusedWith(400,'placeInvalid');
  const found=await searchPlaces(places,{q:asked.get('q'),lat:asked.get('lat'),lng:asked.get('lng'),language:'en'});
  if(found&&'busy' in found) return refusedWith(503,'placesBusy');
  return found?Response.json(found,{headers:{'Cache-Control':'no-store'}}):refusedWith(502,'placesUnavailable');
 }
 // Dictation (#3421): the gate's own answer, once the Add-on says the person may write in the box.
 const dictating=at.role!==visitor?dictationPath.exec(where):null;
 if(dictating) {
  const asked=new URLSearchParams(search);
  return planBoardDictation(request,{company:at.company.id,slug:at.company.slug,owner:roleAtLeast(at.role,'owner'),box:asked.get('box'),
   mayWrite:async box=>{
    const may=addonUrl(addon.origin,`/api/boards/${dictating[1].toLowerCase()}/writes?box=${encodeURIComponent(box)}`);
    const answer=may&&await fetch(may,{headers:gateWritten(/** @type {string} */(person),at,addon.key),redirect:'manual',signal:AbortSignal.timeout(10000)}).catch(()=>null);
    if(!answer) return new Response('Service unavailable',{status:503,headers:{'Cache-Control':'no-store'}});
    if(answer.status===204) return null;
    return new Response(answer.body,{status:answer.status,headers:{'Content-Type':answer.headers.get('content-type')??'application/json','Cache-Control':'no-store'}});
   }});
 }
 /** @type {Awaited<ReturnType<typeof photoById>>} */
 let chosen=null;
 if(request.method==='PUT'&&(backgroundPath.test(where)||coverPath.test(where))&&request.headers.has(photoHeaders.chosen)&&at.role!==visitor) {
  if(!library) return refusedWith(404,'noPhotoLibrary');
  // A Company Viewer changes nothing: the library is not asked for them.
  if(at.role!==guest&&!roleAtLeast(at.role,'contributor')) return refusedWith(403,'readOnly');
  chosen=await photoById(library,String(request.headers.get(photoHeaders.chosen)));
  if(!chosen) return refusedWith(400,'photoInvalid');
 }
 // Whether the person may make a Company (#2458): only the install owner does, from the server (`gtmworks company add`).
 // Asked on the boards home's pages alone (its left navigation is theirs), which offer Create Workspace, so no other request pays for the question.
 const makesCompanies=at.role!==visitor&&request.method==='GET'&&/^\/(?:home|templates|export|guests|abuse-reports|import)?$/.test(where)&&await db.rpc('is_install_owner').then((/** @type {any} */ {data,error})=>!error&&data===true,()=>false);
 // A body is streamed on as it comes, never held whole by the web server; one the browser declared the length of keeps it.
 const body=request.method==='GET'||request.method==='HEAD'||stored||chosen||importing?null:request.body;
 const length=body?request.headers.get('content-length'):stored||chosen||importing?'0':null;
 /** @type {import('node:http').IncomingMessage} */
 let answer;
 try {
  answer=await new Promise((resolve,reject)=>{
   const headers={...addonBound(request.headers),...gateWritten(at.role===visitor?'':/** @type {string} */(person),at,addon.key),...(makesCompanies?{[gateHeaders.makesCompanies]:'on'}:{}),...(length&&/^\d+$/.test(length)?{'content-length':length}:{}),
    ...(stored?{[fileHeaders.stored]:stored.id,[fileHeaders.size]:String(stored.size),[fileHeaders.type]:stored.type}:{}),
    ...(chosen?{[photoHeaders.photo]:Buffer.from(JSON.stringify(chosen.photo)).toString('base64url')}:{}),
    ...(notImported?{[importHeaders.failed]:notImported}:{})};
   const outgoing=send(url,{method:request.method,headers});
   outgoing.setTimeout(30000,()=>outgoing.destroy(new Error('timed out')));
   outgoing.on('response',got=>{ outgoing.setTimeout(0); resolve(got); });
   outgoing.on('error',reject);
   if(body) Readable.fromWeb(/** @type {import('node:stream/web').ReadableStream} */(body)).on('error',error=>outgoing.destroy(error)).pipe(outgoing);
   else outgoing.end();
  });
 } catch {
  // The Add-on's answer did not come back: it may yet take the file (a transaction that commits after the timeout), so it
  // is left on the list. The worker deletes it ten minutes on if no row took it, and once taken it is no longer the Add-on's.
  return new Response('Service unavailable',{status:503,headers:{'Cache-Control':'no-store'}});
 }
 const back=new Headers();
 for(let index=0;index<answer.rawHeaders.length;index+=2) if(!droppedBack.has(answer.rawHeaders[index].toLowerCase())) back.append(answer.rawHeaders[index],answer.rawHeaders[index+1]);
 const status=answer.statusCode??502;
 if(stored) await settleUpload(at.company.id,stored.id,status).catch(()=>{});
 // A photo the board now shows is reported to the library as used, as its guidelines ask.
 if(chosen&&library&&status===200) await photoUsed(library,chosen.used);
 // An answer that names a file is that file, from the Company's folder, with the type and disposition the Add-on wrote.
 const sent=answer.headers[fileHeaders.send];
 // A face's photo (#3514) is the person's own photo, from the install's profile photos: only to the path that asks for
 // that person, and only a file in that person's own folder.
 const photo=answer.headers[fileHeaders.photo];
 if(typeof photo==='string'&&status===200) {
  answer.resume();
  const file=await sentPhoto(photo,url.pathname);
  if(!file) return missingPage();
  back.delete('content-length');
  const size=file.headers.get('content-length');
  if(size&&/^\d+$/.test(size)) back.set('content-length',size);
  if(request.method==='HEAD') { await file.body?.cancel(); return new Response(null,{status,headers:back}); }
  return new Response(file.body,{status,headers:back});
 }
 if(typeof sent==='string'&&status===200) {
  answer.resume();
  // A video the page plays is asked for a part at a time, so it starts at once and is sought in (#5555): the bytes one
  // `Range` names, from the storage, after the Add-on said the person may read the file, as for the whole of it.
  const plays=back.get('content-type')==='video/mp4', asked=request.headers.get('range');
  const file=await sentFile(at.company.id,sent,fileInPath(url.pathname),{range:plays&&request.method==='GET'&&byteRange(asked,largestFile)!=='whole'?asked:null});
  if(!file) return missingPage();
  if(plays) back.set('accept-ranges','bytes');
  if(file.status===206||file.status===416) {
   const part=file.headers.get('content-range'), long=file.headers.get('content-length');
   back.delete('content-length');
   if(part) back.set('content-range',part);
   if(file.status===416) { await file.body?.cancel(); back.set('cache-control','no-store'); return new Response(null,{status:416,headers:back}); }
   if(long&&/^\d+$/.test(long)) back.set('content-length',long);
   return new Response(file.body,{status:206,headers:back});
  }
  // A card front's cover asks for its ~480 px WebP copy (#3916), made on its first ask and kept beside the original; the
  // original is sent while no copy is there yet.
  const frontAsked=url.searchParams.has('front')&&!url.searchParams.has('download')&&/^\/api\/files\//.test(url.pathname)&&imageTypes.includes(back.get('content-type')??'');
  if(frontAsked) {
   const front=await frontFile(at.company.id,sent);
   if(front) {
    await file.body?.cancel();
    back.set('content-type','image/webp');
    back.delete('content-length');
    const frontSize=front.headers.get('content-length');
    if(frontSize&&/^\d+$/.test(frontSize)) back.set('content-length',frontSize);
    if(request.method==='HEAD') { await front.body?.cancel(); return new Response(null,{status,headers:back}); }
    return new Response(front.body,{status,headers:back});
   }
  }
  back.delete('content-length');
  const size=file.headers.get('content-length');
  if(size&&/^\d+$/.test(size)) back.set('content-length',size);
  if(request.method==='HEAD') { await file.body?.cancel(); return new Response(null,{status,headers:back}); }
  return new Response(file.body,{status,headers:back});
 }
 // An answer that names an archive's entries is that archive (#3704): its JSON files as written, and each stored file of
 // the Company it names, read from the Company's folder one at a time, a file gone left out.
 if(answer.headers[fileHeaders.archive]==='1'&&status===200&&request.method!=='HEAD') {
  const archive=archiveOf(at.company.id,JSON.parse(await textOfAnswer(answer)));
  back.delete('content-length');
  back.set('content-type','application/zip');
  return new Response(/** @type {ReadableStream} */(Readable.toWeb(Readable.from(zipStored(archive)))),{status,headers:back});
 }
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
 // Held with the Role the Add-on was told: any change of it closes the socket (#1366), and so does the Add-on turned off
 // for the Company (#1367).
 const join=heldSockets(roleStillOpen(addonRouteFile,planBoardOn));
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
   const at=await admitted(signer.db,{slug:planBoardSlug(asked.pathname),person:signer.person,required:requiredFor(routePermissions,addonRouteFile,'GET')});
   const addon=planBoardAt();
   if(!at||!addon) return refuse(socket);
   const url=addonUrl(addon.origin,`${asked.pathname.slice(planBoardPrefix(at.company.slug).length)||'/'}${asked.search}`);
   if(!url) return refuse(socket);
   if(await sameContract(addon)===false) return refuse(socket,503);
   // Kept from before the Add-on is asked, so a change made while it answers still closes it.
   const joined=join(signedIn,at.company.id,socket,at.role);
   /** @type {import('node:stream').Duplex|null} */
   let far=null;
   try { far=await joinedSocket(url,{...addonBound(headers),...gateWritten(signer.person,at,addon.key),connection:'Upgrade',upgrade:headers.get('upgrade')??'websocket'},socket,head); }
   finally { joined(far); }
  } catch { if(!socket.destroyed) refuse(socket); }
 };
}

