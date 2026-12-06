import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { cameThroughGate, cameWithMail, emailInPath, guest, largestMessage, visitor, visitorPath } from './contract.mjs';
import { liveSocket } from './live.mjs';
import { boardPage, guestsPage, here, homePage, invitationPage, makesBoards, privatePage, version, wordsOf, writes } from './pages.mjs';
import { Refused } from './refused.mjs';
import { activityRoutes } from './routes/activity.mjs';
import { attachmentsRoutes, fileAnswer } from './routes/attachments.mjs';
import { backgroundsRoutes } from './routes/backgrounds.mjs';
import { boardMenuRoutes } from './routes/board-menu.mjs';
import { boardExportRoutes } from './routes/board-export.mjs';
import { boardName, boardsRoutes } from './routes/boards.mjs';
import { bulkRoutes } from './routes/bulk.mjs';
import { calendarLinkOf, calendarLinkRoutes, calendarPath, calendarRoutes, calendarText } from './routes/calendar.mjs';
import { cardActionsRoutes, cardEmail, cardExport, idFromWords } from './routes/card-actions.mjs';
import { cardsRoutes } from './routes/cards.mjs';
import { checklistsRoutes } from './routes/checklists.mjs';
import { collectionsRoutes } from './routes/collections.mjs';
import { commentsRoutes } from './routes/comments.mjs';
import { descriptionFilesRoutes } from './routes/description-files.mjs';
import { emailRoutes } from './routes/email.mjs';
import { readMessage } from './mail-in.mjs';
import { guestsRoutes } from './routes/guests.mjs';
import { labelsRoutes } from './routes/labels.mjs';
import { listsRoutes } from './routes/lists.mjs';
import { membersRoutes } from './routes/members.mjs';
import { notificationsRoutes } from './routes/notifications.mjs';
import { pushKeys } from './push.mjs';
import { id, pageOf } from './routes/requests.mjs';
import { stickersRoutes } from './routes/stickers.mjs';
import { drawerRoutes } from './routes/drawer.mjs';
import { plannerRoutes } from './routes/planner.mjs';
import { splitRoutes } from './routes/split.mjs';
import { templatesRoutes } from './routes/templates.mjs';
import { ownStickers } from './stickers.mjs';


// The Plan board Add-on (ADR 0045, spec #1365, #1366): a program of its own, built into its own image and run as its own
// container on the install's network with no published port. People reach it only through gtmworks's web server, under
// their Company's address (/c/<slug>/plan), behind gtmworks's sign-in; gtmworks draws its own frame around it and passes
// who the person is, the Company and their Role (contract.mjs). Anything that did not come through the gate, a page, an
// API route or a socket, gets the missing page, as gtmworks answers a Company that does not exist (ADR 0004).
//
// It holds a Company's boards in its own schema of gtmworks's database (db.mjs, #1367): a Member sees them, a Member who
// may write makes one by its name, and each opens at its own address. A board's lists and Plan cards (#1368) are drawn in
// the browser (public/app.js) from the Add-on's API, which every write of the board goes through, each recorded in the
// board's activity. Beside them: one API route that answers who the gate said the person is, one socket per open board
// that stays open while the gate lets it and carries every change anyone makes to the board as it happens (#1369), and
// one keyboard shortcut (?), which shows the shortcuts.
// This file is the program; server.mjs starts it with the install's values and its database (db.mjs), and the Add-on's
// tests start it with a store of their own.
//
// The Add-on is a file per area of the board (#1701): this file keeps the frame, the gate's headers and the routing, and
// each area's routes are in routes/, its store in store/ and its page in public/page/. README.md says which area lives
// where: read it before you change the Add-on, and edit only your area's files.
// What the Add-on's server and its tests read from it.
export { boardName, cardEmail, version };
/** @typedef {import('./routes/requests.mjs').BoardStore} BoardStore */
/** @typedef {import('./routes/requests.mjs').Asker} Asker */

// The Add-on's own files, read once: its script, its look and gtmworks's design values (scripts/plan-board-tokens.mjs).
/** @type {Record<string,{type:string,body:Buffer}>} */
// The QR code of a card's link is drawn by the Add-on's own module (#1379); a card's kind by its name by another, and a card front's look is its own stylesheet (#1378); a description's Markdown by its own (#1373);
// gtmworks's own stickers, drawn for it (stickers.mjs, #1375), are among them. The page's script is native ES modules:
// app.js, and a module for each area of the page under page/ (#1701), each a name of letters and hyphens (contract.mjs).
// The service worker that shows a person's desktop notifications (#1377), served at the Add-on's root so its scope is
// the whole Plan board.
const files=Object.fromEntries([['/app.js','text/javascript; charset=utf-8'],['/sw.js','text/javascript; charset=utf-8'],
 ...readdirSync(join(here,'public/page')).filter(name=>/^[a-z-]+\.js$/.test(name)).map(name=>[`/page/${name}`,'text/javascript; charset=utf-8']),['/qr.mjs','text/javascript; charset=utf-8'],['/card-role.mjs','text/javascript; charset=utf-8'],['/markdown.js','text/javascript; charset=utf-8'],['/app.css','text/css; charset=utf-8'],['/fronts.css','text/css; charset=utf-8'],['/backgrounds.css','text/css; charset=utf-8'],['/bell.css','text/css; charset=utf-8'],['/split.css','text/css; charset=utf-8'],['/tokens.css','text/css; charset=utf-8'],
 ...ownStickers.map(name=>[`/stickers/${name}.svg`,'image/svg+xml'])]
 .map(([path,type])=>[path,{type,body:readFileSync(join(here,'public',path.slice(1)))}]));

/** @param {import('node:http').ServerResponse} response */
const missing=response=>{ response.writeHead(404,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}).end('Not found'); };
const pageHeaders={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
/** @param {import('node:http').ServerResponse} response @param {number} status @param {unknown} body */
const json=(response,status,body)=>{ response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(body===undefined?undefined:JSON.stringify(body)); };

// The board's API: a route by its method and its path, with the ids its path names. Who may make each change is the
// store's to say, from the person's role on the board (db.mjs, #1370): an Observer is refused every change (403), a
// Member changes lists and Plan cards, an Admin also the board's visibility, members, invite link and requests to join.
// A Company Viewer is at most an Observer on every board: their every change is refused before the board is asked, but
// asking to join a board and leaving one, which a Viewer may (the last element, true).
/** @type {Array<[string,RegExp,(store:BoardStore,by:Asker,ids:string[],request:import('node:http').IncomingMessage)=>Promise<[number,unknown,Record<string,string>?]>,boolean?]>} */
const apiRoutes=[
 ...boardsRoutes,
 ...boardMenuRoutes,
 ...membersRoutes,
 ...guestsRoutes,
 ...activityRoutes,
 ...listsRoutes,
 ...cardsRoutes,
 ...labelsRoutes,
 ...cardActionsRoutes,
 ...bulkRoutes,
 ...descriptionFilesRoutes,
 ...checklistsRoutes,
 ...commentsRoutes,
 ...attachmentsRoutes,
 ...stickersRoutes,
 ...drawerRoutes,
 ...plannerRoutes,
 ...splitRoutes,
 ...backgroundsRoutes,
 ...boardExportRoutes,
 ...templatesRoutes,
 ...collectionsRoutes,
 ...calendarRoutes,
 ...notificationsRoutes,
];

/** A person's address for a card's local part: the card's id, the person's and the mark the install's key makes of them (cardEmail). */
const cardAddress=/^([a-z2-7]{26})\.([a-z2-7]{26})\.[a-z2-7]{10}$/;
/** A board address's local part (store/email.mjs). */
const boardAddress=/^[a-z2-7]{24}$/;

/**
 * The Add-on's server: its pages, API and socket, for what came through gtmworks's gate with the install's key. While
 * the gate names the domain the install receives email at (#1396), a card's export carries its own email address and a
 * board's address for emailing cards in is offered; `mail` sends one email, while the install sends email.
 * @param {{key:string,store:Pick<BoardStore,'boards'|'board'|'make'>&Partial<BoardStore>,mail?:import('./routes/email.mjs').Mail}} options
 */
export function planBoardServer({key,store,mail}) {
 const routes=[...apiRoutes,...emailRoutes(mail)];
 const largestForm=8*1024;
 // The install's push key's public half, which a browser subscribes with (#1377); its private half signs every message.
 const pushKey=pushKeys(key).publicKey;
 /** A posted form's fields, or null when it is not a form or is too large. @param {import('node:http').IncomingMessage} request */
 async function formOf(request) {
  if(!String(request.headers['content-type']??'').startsWith('application/x-www-form-urlencoded')) return null;
  let size=0; const parts=[];
  for await (const part of request) { size+=part.length; if(size>largestForm) return null; parts.push(part); }
  return new URLSearchParams(Buffer.concat(parts).toString('utf8'));
 }

 /** The person's own choices, colour-blind mode and the split screen they left (#1394), as a page starts with them. @param {NonNullable<ReturnType<typeof cameThroughGate>>} at */
 const settingsOf=async at=>at.person&&store.settings?await store.settings({person:at.person,company:at.company,role:at.role,onSince:at.onSince}):{colourBlind:false,layout:null};
 /**
  * A message the install received (#1396), passed on by the gate with no person (contract.mjs emailInPath): a card in a
  * board or a comment on a card, by the first of its addresses at the receiving domain that is a board's or a card's.
  * @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response
  * @param {{domain:string,to:string[]}} came
  */
 async function received(request,response,came) {
  let size=0; const parts=[];
  for await (const part of request) { size+=part.length; if(size>largestMessage) return json(response,413,{error:'messageTooLarge'}); parts.push(part); }
  const message=readMessage(Buffer.concat(parts));
  if(!message) return json(response,400,{error:'notAMessage'});
  if(!store.emailIn) return missing(response);
  /** @type {Refused|null} */
  let refused=null;
  // At most 50 addresses of a message are looked up, whoever it was sent to (#1836).
  for(const address of [...new Set([...came.to,...message.to])].slice(0,50)) {
   const at=address.lastIndexOf('@');
   if(at<0||address.slice(at+1)!==came.domain) continue;
   const local=address.slice(0,at);
   // A card's id and its person's are its address's first parts, written as uuids again; its mark is the install key's,
   // or it is nobody's.
   const [,card,person]=(cardAddress.exec(local)??[]).map(words=>idFromWords(words));
   const to=boardAddress.test(local)?{token:local}:card&&person&&cardEmail(key,came.domain,card,person)===address?{card,person}:null;
   if(!to) continue;
   try { return json(response,201,await store.emailIn(to,message)); }
   catch(error) { if(!(error instanceof Refused)) throw error; refused??=error; }
  }
  refused??=new Refused(404,'noSuchAddress');
  // A sender the address does not take: dropped with a line in the log, and no answer to the sender, which would tell
  // whoever sent it the address is one (Hermes's default on #1396, the reading being silent). Nothing is written.
  if(refused.status===422) {
   console.log(`A message emailed into the Plan board was dropped: ${refused.reason}.`);
   return json(response,202,{dropped:refused.reason});
  }
  return json(response,refused.status,{error:refused.reason});
 }
 /** @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response */
 async function answer(request,response) {
  if(request.method==='POST'&&new URL(request.url??'/','http://plan-board').pathname===emailInPath) {
   const came=cameWithMail(request.headers,key);
   if(!came) { request.resume(); return missing(response); }
   return received(request,response,came);
  }
  const at=cameThroughGate(request.headers,key);
  if(!at) return missing(response);
  const path=new URL(request.url??'/','http://plan-board').pathname;
  const reading=request.method==='GET'||request.method==='HEAD';
  // A visitor reaches a public board's page, its cards' addresses and its read alone (contract.mjs); the gate passes them for nothing else.
  if(at.role===visitor&&(!reading||!visitorPath.test(path))) return missing(response);
  /** @type {Asker} */
  const by={person:at.person,company:at.company,role:at.role,onSince:at.onSince};
  // A Guest lands on the boards the Guest links they claimed were made for (#1371) before anything is answered them.
  if(at.role===guest&&store.arrived) await store.arrived(by);
  const send=(/** @type {string} */ html,status=200)=>response.writeHead(status,pageHeaders).end(request.method==='HEAD'?undefined:html);
  const seeOther=(/** @type {string} */ to)=>response.writeHead(303,{Location:`${at.prefix}/${to}`,'Cache-Control':'no-store'}).end();
  // A person's calendar link to a board (#1383): the board's dated cards and items, for a calendar that asks with no
  // sign-in, while its mark is the gate key's and the store still answers it.
  const linked=reading&&calendarLinkOf(key,path);
  if(linked&&store.calendarFeed) {
   const feed=await store.calendarFeed(at.company,linked);
   if(!feed) return missing(response);
   return response.writeHead(200,{'Content-Type':'text/calendar; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Content-Disposition':'inline; filename="plan-board.ics"'}).end(request.method==='HEAD'?undefined:calendarText(feed));
  }
  /**
   * The Company's boards page: its boards (in one collection when one is chosen, #1383), its gallery of templates, its
   * closed boards and its collections. @param {number} [status] @param {string} [said] what went wrong, in the person's words
   */
  const home=async(status=200,said='')=>{
   const chosen=new URL(request.url??'/','http://plan-board').searchParams.get('collection')||null;
   const all=await store.boards(by), collections=store.collections?await store.collections(by):[];
   const collection=collections.find(one=>one.id===chosen?.toLowerCase())??null;
   const shown=collection?await store.boards(by,{collection:collection.id}):all;
   return send(homePage(at,shown,said,await store.boards(by,{closed:true}),{collections,collection,templates:all.filter(board=>board.template),layout:(await settingsOf(at)).layout}),status);
  };
  if(reading&&path==='/') return home();
  const opened=reading&&/^\/b\/([^/]+)$/.exec(path);
  if(opened) {
   const board=await store.board(by,opened[1]);
   // A visitor gets the missing page for anything but a public board, as for any other address.
   if(!board||(at.role===visitor&&!board.reads)) return missing(response);
   return send(board.reads?boardPage(at,board,null,await settingsOf(at)):privatePage(at,board));
  }
  // A Plan card's own address (#1372): its board, with the card open on it, for anyone who reads the board.
  const card=reading&&/^\/c\/([^/]+)$/.exec(path);
  if(card) {
   const board=await store.cardBoard?.(by,card[1]);
   if(!board||(at.role===visitor&&!board.reads)) return missing(response);
   return send(board.reads?boardPage(at,board,card[1].toLowerCase(),await settingsOf(at)):privatePage(at,board));
  }
  // A Member of the Company asks to join a private board from its address.
  const asking=request.method==='POST'&&/^\/b\/([^/]+)\/ask$/.exec(path);
  if(asking&&store.ask) {
   try { await store.ask(by,asking[1]); }
   catch(error) { if(!(error instanceof Refused)) throw error; if(error.status===404) return missing(response); }
   return seeOther(`b/${asking[1].toLowerCase()}`);
  }
  // An invite link: what it leads to, and joining by it.
  const invited=/^\/join\/([A-Za-z0-9_-]{32,})$/.exec(path);
  if(invited&&store.invitation&&store.join) {
   try {
    if(reading) return send(invitationPage(at,invited[1],await store.invitation(by,invited[1])));
    if(request.method==='POST') return seeOther(`b/${(await store.join(by,invited[1])).board}`);
   } catch(error) {
    if(error instanceof Refused&&error.status===404) return missing(response);
    // Closed while its link was open: the link's page says so.
    if(error instanceof Refused&&error.reason==='boardClosed') return seeOther(`join/${invited[1]}`);
    throw error;
   }
  }
  // The Company's Guests, for a Company Administrator alone (#1371); anyone else gets the missing page.
  if(path==='/guests'&&reading&&store.guests) {
   if(at.role!=='owner') return missing(response);
   const removed=new URL(request.url??'/','http://plan-board').searchParams.get('removed');
   return send(guestsPage(at,await store.guests(by),removed?wordsOf(at.language)('guestRemoved',removed.slice(0,120)):''));
  }
  const removing=request.method==='POST'&&/^\/guests\/([^/]+)\/remove$/.exec(path);
  if(removing&&store.removeGuest&&store.guests) {
   if(at.role!=='owner') return missing(response);
   const named=(await store.guests(by)).find(one=>one.id===removing[1].toLowerCase())?.name??'';
   try { await store.removeGuest(by,removing[1]); }
   catch(error) { if(error instanceof Refused&&error.status===404) return missing(response); throw error; }
   return seeOther(`guests?removed=${encodeURIComponent(named)}`);
  }
  // A new board: made by its name, then opened at its own address; from a template of the gallery when one is chosen
  // (#1383), with its cards unless they were left out. A Viewer makes none, nor does a Guest.
  if(request.method==='POST'&&path==='/boards') {
   if(!makesBoards(at.role)) return missing(response);
   const form=await formOf(request);
   const name=boardName(form?.get('name'));
   const t=wordsOf(at.language);
   if(!name) return home(400,t('boardNameNeeded'));
   const template=form?.get('template');
   if(template&&store.fromTemplate) {
    try { return seeOther(`b/${(await store.fromTemplate(by,template,{name,visibility:form?.get('visibility')??undefined,cards:form?.get('cards')==='1'})).id}`); }
    catch(error) { if(!(error instanceof Refused)||error.status>404) throw error; return home(400,t('templateGone')); }
   }
   const board=await store.make(by,name,form?.get('visibility')??undefined);
   return seeOther(`b/${board.id}`);
  }
  // The Company's collections (#1383), from its boards page: made, renamed and deleted by a Member who makes boards,
  // back on the page, in the collection made or renamed.
  const collected=request.method==='POST'&&/^\/collections(?:\/([^/]+)(\/delete)?)?$/.exec(path);
  if(collected&&store.makeCollection&&store.renameCollection&&store.deleteCollection) {
   if(!makesBoards(at.role)) return missing(response);
   const form=await formOf(request);
   try {
    if(!collected[1]) return seeOther(`?collection=${(await store.makeCollection(by,{name:form?.get('name')})).id}`);
    if(collected[2]) { await store.deleteCollection(by,collected[1]); return seeOther(''); }
    return seeOther(`?collection=${(await store.renameCollection(by,collected[1],{name:form?.get('name')})).id}`);
   } catch(error) {
    if(!(error instanceof Refused)) throw error;
    if(error.status===404) return missing(response);
    return home(400,wordsOf(at.language)(error.reason==='nameTooLong'?'collectionNameTooLong':'collectionNameNeeded'));
   }
  }
  // Who the gate said the person is, and the Company's boards: the API every later route of the board reads people from.
  if(reading&&path==='/api/me') return response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({person:at.person,company:at.company,role:at.role,language:at.language,version}));
  if(reading&&path==='/api/push'&&at.person) return json(response,200,{key:pushKey});
  if(reading&&path==='/api/boards') {
   const closed=new URL(request.url??'/','http://plan-board').searchParams.get('closed')==='1';
   // Read before the answer starts, so a refusal is still the missing page.
   const boards=await store.boards(by,{closed});
   return response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(boards));
  }
  // A file (#1375): read by whoever may read it (db.mjs fileOf), and sent by the gate from storage in this answer's
  // place; `?download` saves it rather than showing it.
  const fileAsked=reading&&new RegExp(`^/api/files/${id}$`,'i').exec(path);
  if(fileAsked&&store.fileOf) {
   try {
    const file=await store.fileOf(by,fileAsked[1]);
    const save=new URL(request.url??'/','http://plan-board').searchParams.has('download');
    return response.writeHead(200,fileAnswer(file,fileAsked[1].toLowerCase(),save)).end();
   } catch(error) {
    if(!(error instanceof Refused)) throw error;
    return at.role===visitor?missing(response):json(response,error.status,{error:error.reason});
   }
  }
  // A Plan card's file (#1373), shown in its description: for anyone who reads its board, a visitor a public board's. Only
  // an image the store read from its own bytes is ever served, and as nothing but that image.
  const filed=reading&&/^\/files\/([^/]+)$/.exec(path);
  if(filed&&store.file) {
   const file=await store.file(by,filed[1]);
   if(!file) return missing(response);
   return response.writeHead(200,{'Content-Type':file.type,'Content-Length':file.bytes.length,'Cache-Control':'private, no-cache','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; sandbox",'Content-Disposition':`inline; filename*=UTF-8''${encodeURIComponent(file.name)}`})
    .end(request.method==='HEAD'?undefined:file.bytes);
  }
  for(const [method,pattern,route,viewerMay] of routes) {
   const matched=pattern.exec(path);
   // A HEAD is answered as its GET is, with no body.
   if(!matched||method!==(request.method==='HEAD'?'GET':request.method)) continue;
   if(method!=='GET'&&!viewerMay&&!writes(at.role)) { request.resume(); return json(response,403,{error:'readOnly'}); }
   try {
    const [status,routed,headers]=await route(/** @type {BoardStore} */(store),{...by,page:pageOf(request)},matched.slice(1).map(one=>one.toLowerCase()),request);
    for(const [name,value] of Object.entries(headers??{})) response.setHeader(name,value);
    let body=routed;
    // A card's export: its email address only once the install receives email, to someone who may change the card (a
    // Member or Admin of its board, as the store says).
    if(route===cardExport) {
     const {changes,...exported}=/** @type {{id:string,changes?:boolean}} */(body);
     body=at.receiving&&changes&&at.person?{...exported,email:cardEmail(key,at.receiving,exported.id,at.person)}:exported;
    }
    // A calendar link (#1383) is answered as its path under the gate key, never as its row's id alone.
    if(calendarLinkRoutes.has(route)) {
     const {link}=/** @type {{link:string|null}} */(body);
     body={link:link?calendarPath(key,link):null};
    }
    // A file the route made (a board's CSV export, #1382) is sent as it is, with the type the route wrote.
    if(Buffer.isBuffer(body)) return response.writeHead(status,{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}).end(request.method==='HEAD'?undefined:body);
    return json(response,status,request.method==='HEAD'?undefined:body);
   } catch(error) {
    if(error instanceof Refused) {
     request.resume();
     // A visitor is told nothing of why: what they may not read is the missing page, as the gate's own.
     if(at.role===visitor) return missing(response);
     return json(response,error.status,{error:error.reason});
    }
    throw error;
   }
  }
  const file=reading?files[path]:undefined;
  if(file) return response.writeHead(200,{'Content-Type':file.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(request.method==='HEAD'?undefined:file.body);
  missing(response);
 }
 const server=createServer((request,response)=>{
  answer(request,response).catch(error=>{
   // The store's missing page from anywhere a route does not answer it itself: a page or a read made while the Plan board
   // was being turned off for the Company is refused as the gate now refuses it (db.mjs inCompany, #1628).
   if(error instanceof Refused&&error.status===404&&!response.headersSent) { request.resume(); return missing(response); }
   console.error(error);
   if(!response.headersSent) response.writeHead(503,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});
   response.end('Unavailable');
  });
 });

 liveSocket(server,{key,store});
 return server;
}
