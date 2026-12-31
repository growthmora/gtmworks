import { createServer } from 'node:http';
import { areaRoutes } from './areas.mjs';
import { fileAt, keptHeaders, underAssets } from './assets.mjs';
import { refuseForeignFrames } from './frame-ancestors.mjs';
import { agentRole, cameThroughGate, cameWithKey, cameWithMail, contractPath, emailInPath, goneAddressTo, guest, largestMessage, uploadAskHeader, uploadPath, visitor, visitorPath } from './contract.mjs';
import { contractHash } from './contract-hash.mjs';
import { liveSocket } from './live.mjs';
import { disorderFromEnvironment } from './disorder.mjs';
import { abuseReportsPage } from './abuse-reports-page.mjs';
import { mePage } from './account-pages.mjs';
import { templateCategories } from './workspace-pages.mjs';
import { createBoardForm } from './create-board.mjs';
import { boardPage, cardEmbedPage, companyViewsPage, contentPage, guestsPage, homePage, importPage, invitationPage, makesBoards, missingPage, privatePage, version, wordsOf, writes } from './pages.mjs';
import { Refused } from './refused.mjs';
import { agentTools, memberAgentReaches, memberAgentTools } from './routes/agent.mjs';
import { actTools } from './routes/acts.mjs';
import { managingAgentTools } from './routes/managing.mjs';
import { fileAnswer } from './routes/attachments.mjs';
import { boardName } from './routes/boards.mjs';
import { backgroundColours } from './store/backgrounds.mjs';
import { visibilities } from './store/access.mjs';
import { builtInTemplate } from './store/templates.mjs';
import { calendarLinkOf, calendarLinkRoutes, calendarPath, calendarText } from './routes/calendar.mjs';
import { cardEmail, cardExport, idFromWords } from './routes/card-actions.mjs';
import { readMessage } from './mail-in.mjs';
import { boardAsked, id, pageOf } from './routes/requests.mjs';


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

// The Add-on's own files are read once by assets.mjs, which says where a page links them.

/** @param {import('node:http').ServerResponse} response */
const missing=response=>{ response.writeHead(404,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}).end('Not found'); };
/** Whether a person's browser opens this address as a page, as the gate tells it too. @param {import('node:http').IncomingMessage} request */
const opensPage=request=>['document','iframe'].includes(String(request.headers['sec-fetch-dest']??''))||/text\/html/.test(request.headers.accept??'');
const pageHeaders={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
/** @param {import('node:http').ServerResponse} response @param {number} status @param {unknown} body */
/** The header a 201 names what it made by (#3618), read by the page's `api` (public/page/shared.js `madeOf`). */
const madeHeader='X-Plan-Board-Made';
const json=(response,status,body)=>{ response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(body===undefined?undefined:JSON.stringify(body)); };

// The board's API: a route by its method and its path, with the ids its path names. Who may make each change is the
// store's to say, from the person's role on the board (db.mjs, #1370): an Observer is refused every change (403), a
// Member changes lists and Plan cards, an Admin also the board's visibility, members, invite link and requests to join.
// A Company Viewer is at most an Observer on every board: their every change is refused before the board is asked, but
// asking to join a board and leaving one, which a Viewer may (the last element, true). Each area's routes are found in its
// own file of routes/ (areas.mjs, #1821): a new area's are answered with no line here.
/** @type {Array<[string,RegExp,(store:BoardStore,by:Asker,ids:string[],request:import('node:http').IncomingMessage)=>Promise<[number,unknown,Record<string,string>?]>,boolean?]>} */
const routes=(await areaRoutes()).flatMap(area=>area.value);
/** What a member Agent reaches (#3421): its own routes, and the board Member's routes routes/agent.mjs names. */
const memberAgentRoutes=[...memberAgentTools,...managingAgentTools,...routes.filter(([method,pattern])=>memberAgentReaches.some(([asked,path])=>asked===method&&pattern.test(path)))];

/** A person's address for a card's local part: the card's id, the person's and the mark the install's key makes of them (cardEmail). */
const cardAddress=/^([a-z2-7]{26})\.([a-z2-7]{26})\.[a-z2-7]{10}$/;
/** A board address's local part (store/email.mjs). */
const boardAddress=/^[a-z2-7]{24}$/;

/**
 * The Add-on's server: its pages, API and socket, for what came through gtmworks's gate with the install's key. While
 * the gate names the domain the install receives email at (#1396), a card's export carries its own email address and a
 * board's address for emailing cards in is offered.
 * @param {{key:string,store:Pick<BoardStore,'boards'|'board'|'make'>&Partial<BoardStore>}} options
 */
export function planBoardServer({key,store}) {
 const largestForm=8*1024;
 /** A posted form's fields, or null when it is not a form or is too large. @param {import('node:http').IncomingMessage} request */
 async function formOf(request) {
  if(!String(request.headers['content-type']??'').startsWith('application/x-www-form-urlencoded')) return null;
  let size=0; const parts=[];
  for await (const part of request) { size+=part.length; if(size>largestForm) return null; parts.push(part); }
  return new URLSearchParams(Buffer.concat(parts).toString('utf8'));
 }

 // A board opened, or a card on it, is the latest of the person's recently viewed boards (#1395). Only a note for Home:
 // a failure to write it is logged and the board still opens.
 const viewed=(by,board)=>store.viewed?.(by,board).catch(error=>console.error(error));
 /** The person's own choices, colour-blind mode and their keyboard shortcuts (#1841), as a page starts with them. @param {import('./contract.mjs').GateAt} at */
 const settingsOf=async at=>at.person&&store.settings?await store.settings({person:at.person,company:at.company,role:at.role,onSince:at.onSince}):{colourBlind:false,shortcuts:true,aiActs:true,aiAgent:null};
 /**
  * A message the install received (#1396), passed on by the gate with no person (contract.mjs emailInPath): a card in a
  * board or a comment on a card, by the first of its addresses at the receiving domain that is a board's or a card's,
  * with the files the gate stored of it (#1834), each by its name in the message. The gate's first ask of a message with
  * files is answered with the Company and the one address it would be written at (200), or as the message would be; the
  * handover is taken at that address alone, since the files are in its Company's folder.
  * @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response
  * @param {NonNullable<ReturnType<typeof cameWithMail>>} came
  */
 async function received(request,response,came) {
  let size=0; const parts=[];
  for await (const part of request) { size+=part.length; if(size>largestMessage) return json(response,413,{error:'messageTooLarge'}); parts.push(part); }
  const read=readMessage(Buffer.concat(parts));
  if(!read) return json(response,400,{error:'notAMessage'});
  if(!store.emailIn||(came.ask&&!store.emailWhere)) return missing(response);
  const {files:named,...said}=read;
  const accepted=came.files.length?came.at:null;
  const message={...said,files:accepted?came.files.flatMap(({part,...stored})=>named[part]?[{stored,name:named[part].name}]:[]):[]};
  // The files the gate stored are in the Company of the address its ask accepted: the message is taken there, and only
  // there, as no other Company can take them (#1834).
  if(accepted) {
   try { return json(response,201,await store.emailIn(accepted,message)); }
   catch(error) { if(!(error instanceof Refused)) throw error; return refusalAnswer(response,error); }
  }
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
   if(came.ask) {
    try { return json(response,200,await store.emailWhere(to,message)); }
    catch(error) { if(!(error instanceof Refused)) throw error; refused??=error; continue; }
   }
   try { return json(response,201,await store.emailIn(to,message)); }
   catch(error) { if(!(error instanceof Refused)) throw error; refused??=error; }
  }
  refused??=new Refused(404,'noSuchAddress');
  return refusalAnswer(response,refused);
 }
 /**
  * The answer for a message the Add-on refused: a sender the address does not take is dropped (202, with no answer to
  * the sender, which would tell whoever sent it the address is one), else its status and reason.
  * @param {import('node:http').ServerResponse} response @param {Refused} refused
  */
 function refusalAnswer(response,refused) {
  if(refused.status===422) {
   console.log(`A message emailed into the Plan board was dropped: ${refused.reason}.`);
   return json(response,202,{dropped:refused.reason});
  }
  return json(response,refused.status,{error:refused.reason});
 }
 /**
  * One of the routes of `table` answered, when one matches the request; false when none does, and with `agent`, the missing
  * page then (an Agent reaches nothing else). A Viewer's change is refused before the store is asked but where a route says
  * a Viewer may (its last element) and for an Agent, whose right to comment the store reads from the person it acts for.
  * @param {typeof routes} table @param {Asker} by @param {string} path @param {import('node:http').IncomingMessage} request
  * @param {import('node:http').ServerResponse} response @param {{agent?:boolean,receiving?:string}} [options] `receiving`: the domain the install receives email at,
  * or '' while it receives none (#1396)
  */
 async function routed(table,by,path,request,response,{agent=false,receiving=''}={}) {
  for(const [method,pattern,route,viewerMay] of table) {
   const matched=pattern.exec(path);
   // A HEAD is answered as its GET is, with no body.
   if(!matched||method!==(request.method==='HEAD'?'GET':request.method)) continue;
   if(method!=='GET'&&!viewerMay&&!agent&&!writes(by.role)) { request.resume(); json(response,403,{error:'readOnly'}); return true; }
   try {
    const [status,answered,headers]=await route(/** @type {BoardStore} */(store),{...by,page:pageOf(request)},matched.slice(1).map(one=>one.toLowerCase()),request);
    for(const [name,value] of Object.entries(headers??{})) response.setHeader(name,value);
    let body=answered;
    // A card's export: its email address only once the install receives email, to someone who may change the card (a
    // Member or Admin of its board, as the store says).
    if(route===cardExport) {
     const {changes,...exported}=/** @type {{id:string,changes?:boolean}} */(body);
     body=receiving&&changes&&by.person?{...exported,email:cardEmail(key,receiving,exported.id,by.person)}:exported;
    }
    // A calendar link (#1383) is answered as its path under the gate key, never as its row's id alone.
    if(calendarLinkRoutes.has(route)) {
     const {link}=/** @type {{link:string|null}} */(body);
     body={link:link?calendarPath(key,link):null};
    }
    // What a 201 made, by its id (an import's, its board), named in a header too (#3618): headers come before the body,
    // so a page whose answer the network cuts after them still knows what it made, never guessing it by a name.
    const made=status===201&&body&&typeof body==='object'?[body.id,body.board].find(one=>typeof one==='string'):undefined;
    if(made) response.setHeader(madeHeader,made);
    // A file the route made (a board's CSV export, #1382) is sent as it is, with the type the route wrote.
    if(Buffer.isBuffer(body)) response.writeHead(status,{'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...headers}).end(request.method==='HEAD'?undefined:body);
    else json(response,status,request.method==='HEAD'?undefined:body);
    return true;
   } catch(error) {
    if(error instanceof Refused) {
     request.resume();
     // A visitor is told nothing of why: what they may not read is the missing page, as the gate's own.
     if(by.role===visitor) missing(response);
     else json(response,error.status,{...error.detail,error:error.reason});
     return true;
    }
    throw error;
   }
  }
  if(agent) { request.resume(); missing(response); return true; }
  return false;
 }
 /** @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response */
 async function answer(request,response) {
  if(request.method==='POST'&&new URL(request.url??'/','http://plan-board').pathname===emailInPath) {
   const came=cameWithMail(request.headers,key);
   if(!came) { request.resume(); return missing(response); }
   return received(request,response,came);
  }
  // The contract this Add-on was built with (#3429), asked by the gate with its key alone before it passes anything on.
  if(request.method==='GET'&&new URL(request.url??'/','http://plan-board').pathname===contractPath) {
   if(!cameWithKey(request.headers,key)) return missing(response);
   return response.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}).end(contractHash);
  }
  const at=cameThroughGate(request.headers,key);
  if(!at) return missing(response);
  const path=new URL(request.url??'/','http://plan-board').pathname;
  const reading=request.method==='GET'||request.method==='HEAD';
  // A visitor reaches a public board's page, its cards' addresses and its read alone (contract.mjs); the gate passes them for nothing else.
  if(at.role===visitor&&(!reading||!visitorPath.test(path))) return missing(response);
  /** @type {Asker} */
  const by={person:at.person,company:at.company,role:at.role,onSince:at.onSince,importHosts:at.importHosts,...at.companyAi===false?{companyAiOff:true}:{},
   ...(at.role===agentRole?{agent:at.agent,session:at.session,...at.mention?{mention:at.mention}:{}}:at.agent?{agent:at.agent,...(at.act?{act:at.act}:{mention:at.mention})}:{})};
  // A member Agent (#3421, ADR 0068) reaches its own routes and a board Member's acts alone, as itself; who may do what
  // there is the store's to say, from its member row and Board role.
  // In the Run a rule another Agent made asked of it (#5563), its grant's tools are a mention's (below), as itself.
  if(at.role===agentRole&&!at.mention) return routed(memberAgentRoutes,by,path,request,response,{agent:true});
  // An Agent acting for the person in a mention's Run (#1384), or the main Agent in an AI act's Run (#1385), reaches its
  // own routes alone; who may do what there is the store's to say, from the person it acts for and their right to
  // comment.
  if(at.agent&&at.act) return routed(actTools,by,path,request,response,{agent:true});
  if(at.agent) return routed(agentTools,by,path,request,response,{agent:true});
  // The page's own files (assets.mjs), at their own address and under the assets name, are answered before a Guest's
  // arrival: a board's page asks for each of its modules, and each would take the Guest's lock again (#1772).
  const found=reading?fileAt(path):null;
  if(found) return response.writeHead(200,{'Content-Type':found.file.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',...found.kept?keptHeaders:{}})
   .end(request.method==='HEAD'?undefined:found.file.body);
  // A file under an assets name that is not the Add-on's, an old page's or one no page links, is not found at once: the
  // gate may have let it through on a kept admission (ADR 0056), so nothing else of the Add-on answers it (#2801).
  if(reading&&underAssets(path)) return missing(response);
  // A page a person opens that is not there (a board or a card deleted since, an old link) says so in the Plan board's own
  // look, with the way back (#4137); a script, a file and a visitor get the bare answer.
  const notThere=()=>{
   if(!reading||at.role===visitor||!opensPage(request)) return missing(response);
   response.writeHead(404,pageHeaders).end(request.method==='HEAD'?undefined:missingPage(at));
  };
  // A Guest lands on the boards the Guest links they claimed were made for (#1371) before anything else is answered them:
  // a page or the API, so a Guest's first board request still settles their boards.
  if(at.role===guest&&store.arrived) await store.arrived(by);
  // What a board brought in holds of whoever claimed its Guest link (#1398) becomes theirs, a Guest's or, made a Member
  // before they came, a Member's.
  if(by.person&&store.importedArrived) await store.importedArrived(by);
  // The gate's ask whether a file may be sent where the page sends it, before it reads the file (#1674): 204, or refused as
  // the upload itself would be.
  if(request.method==='POST'&&request.headers[uploadAskHeader]==='1'&&store.mayUpload) {
   request.resume();
   if(!uploadPath.test(path)) return json(response,400,{error:'noFileHere'});
   if(!writes(by.role)) return json(response,403,{error:'readOnly'});
   try {
    await store.mayUpload(by,path,{onBoard:boardAsked(request)});
    return response.writeHead(204,{'Cache-Control':'no-store'}).end();
   } catch(error) { if(error instanceof Refused) return json(response,error.status,{error:error.reason}); throw error; }
  }
  const send=(/** @type {string} */ html,status=200)=>response.writeHead(status,pageHeaders).end(request.method==='HEAD'?undefined:html);
  const seeOther=(/** @type {string} */ to)=>response.writeHead(303,{Location:`${at.prefix}/${to}`,'Cache-Control':'no-store'}).end();
  // A person's calendar link to a board (#1383): the board's dated cards and items, for a calendar that asks with no
  // sign-in, while its mark is the gate key's and the store still answers it.
  const linked=reading&&calendarLinkOf(key,path);
  if(linked&&store.calendarFeed) {
   const feed=await store.calendarFeed(at.company,linked);
   if(!feed) return notThere();
   return response.writeHead(200,{'Content-Type':'text/calendar; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
    'Content-Disposition':'inline; filename="plan-board.ics"'}).end(request.method==='HEAD'?undefined:calendarText(feed));
  }
  /**
   * The Company's boards page: its boards (in one collection when one is chosen, #1383), its gallery of templates, its
   * closed boards and its collections. @param {number} [status] @param {string} [said] what went wrong, in the person's words
   */
  const home=async(status=200,said='',view=/** @type {'boards'|'home'|'templates'|'export'} */('boards'))=>{
   const asked=new URL(request.url??'/','http://plan-board').searchParams;
   const chosen=asked.get('collection')||null;
   const all=await store.boards(by), collections=store.collections?await store.collections(by):[];
   const collection=collections.find(one=>one.id===chosen?.toLowerCase())??null;
   const shown=collection?await store.boards(by,{collection:collection.id}):all;
   const recent=store.recent?await store.recent(by):[];
   const {shortcuts}=await settingsOf(at);
   // Its own states (#2458): Home's feed, the gallery in one category, the workspace's past exports, and whether the
   // person put Most popular templates away.
   const dismissed=store.templatesDismissed?await store.templatesDismissed(by):false;
   const upNext=(view==='home'||view==='boards')&&!collection&&store.upNext?await store.upNext(by):[];
   const category=view==='templates'&&templateCategories.includes(asked.get('category')??'')?asked.get('category'):null;
   const exports=view==='export'&&store.workspaceExports?await store.workspaceExports(by):[];
   return send(homePage(at,shown,said,await store.boards(by,{closed:true}),{collections,collection,templates:all.filter(board=>board.template),shortcuts,recent,view,upNext,dismissed,category,exports}),status);
  };
  if(reading&&path==='/') return home();
  // Home's feed and the full gallery of templates (#2458), for anyone signed in with a standing in the Company; the
  // workspace's Export for a Company Administrator alone, the missing page to anyone else.
  const homeView=reading&&/^\/(home|templates|export)$/.exec(path);
  if(homeView&&at.person&&(homeView[1]!=='export'||at.role==='owner')) return home(200,'',/** @type {'home'|'templates'|'export'} */(homeView[1]));
  if(homeView) return notThere();
  // A person's own pages (#1395): their cards and their activity, for anyone with a standing in the Company.
  const mine=reading&&/^\/(cards|activity)$/.exec(path);
  if(mine&&at.person&&store.myCards) return send(mePage(at,/** @type {import('./account-pages.mjs').MePage} */(mine[1]),await settingsOf(at)));
  // A page that left the Plan board (#3420): a Personal Settings page leads to gtmworks's Settings, the Drawer, the
  // Planner and the split screen to the board's Home, so an old link never shows an error.
  const gone=reading&&/^\/([a-z]+)$/.exec(path);
  const goneTo=gone?goneAddressTo(at.prefix.split('/')[2]??'',/** @type {string} */(gone[1]),{guest:at.role===guest}):null;
  if(goneTo) return response.writeHead(303,{Location:goneTo,'Cache-Control':'no-store'}).end();
  // Company views (#1389): page/company-views.js reads the boards picked and their cards from the API.
  if(reading&&path==='/views'&&at.person&&store.companyViews) return send(companyViewsPage(at,await settingsOf(at)));
  // The search page (#1390), drawn in the account frame (#2582): page/search.js reads what it finds from the API.
  if(reading&&path==='/search'&&at.person&&store.search) return send(mePage(at,'search',await settingsOf(at),{q:[...(new URL(request.url??'/','http://plan-board').searchParams.get('q')??'')].slice(0,500).join('')}));
  // A board's content reviewed one piece at a time (#5555), for whoever reads the board: the feed itself says who may answer.
  const content=reading&&at.person&&/^\/b\/([^/]+)\/content$/.exec(path);
  if(content) {
   const board=await store.board(by,content[1]);
   if(!board) return notThere();
   const {shortcuts}=await settingsOf(at);
   return send(board.reads?contentPage(at,board,shortcuts):privatePage(at,board,shortcuts));
  }
  const opened=reading&&/^\/b\/([^/]+)$/.exec(path);
  if(opened) {
   const board=await store.board(by,opened[1]);
   // A visitor gets the missing page for anything but a public board, as for any other address.
   if(!board||(at.role===visitor&&!board.reads)) return notThere();
   if(board.reads) await viewed(by,board.id);
   const settings=await settingsOf(at);
   return send(board.reads?boardPage(at,board,null,settings):privatePage(at,board,settings.shortcuts));
  }
  // A Plan card's own address (#1372): its board, with the card open on it, for anyone who reads the board. With `embed`
  // it is the card's embed view (#1789): its front and its description alone, read-only, a page another site may frame,
  // and the missing page to whoever may not read its board.
  const card=reading&&/^\/c\/([^/]+)$/.exec(path);
  if(card) {
   const board=await store.cardBoard?.(by,card[1]);
   if(!board||(at.role===visitor&&!board.reads)) return notThere();
   const embed=new URL(request.url??'/','http://plan-board').searchParams.has('embed');
   if(!board.reads) return embed?missing(response):send(privatePage(at,board,(await settingsOf(at)).shortcuts));
   await viewed(by,board.id);
   // The card opened by its own address is the latest of the person's recent cards (#2451): a note, as the board's is.
   if(!embed) await store.cardViewed?.(by,card[1]).catch(error=>console.error(error));
   if(!embed) return send(boardPage(at,board,card[1].toLowerCase(),await settingsOf(at)));
   if(!store.card) return missing(response);
   try { return send(cardEmbedPage(at,await store.card(by,card[1]))); }
   catch(error) { if(error instanceof Refused) return missing(response); throw error; }
  }
  // A Member of the Company asks to join a private board from its address.
  const asking=request.method==='POST'&&/^\/b\/([^/]+)\/ask$/.exec(path);
  if(asking&&store.ask) {
   try { await store.ask(by,asking[1]); }
   catch(error) { if(!(error instanceof Refused)) throw error; if(error.status===404) return notThere(); }
   return seeOther(`b/${asking[1].toLowerCase()}`);
  }
  // An invite link: what it leads to, and joining by it.
  const invited=/^\/join\/([A-Za-z0-9_-]{32,})$/.exec(path);
  if(invited&&store.invitation&&store.join) {
   try {
    if(reading) return send(invitationPage(at,invited[1],await store.invitation(by,invited[1]),(await settingsOf(at)).shortcuts));
    if(request.method==='POST') return seeOther(`b/${(await store.join(by,invited[1])).board}`);
   } catch(error) {
    if(error instanceof Refused&&error.status===404) return notThere();
    // Closed while its link was open: the link's page says so.
    if(error instanceof Refused&&error.reason==='boardClosed') return seeOther(`join/${invited[1]}`);
    throw error;
   }
  }
  // The Company's Guests, for a Company Administrator alone (#1371); anyone else gets the missing page.
  if(path==='/guests'&&reading&&store.guests) {
   if(at.role!=='owner') return notThere();
   const removed=new URL(request.url??'/','http://plan-board').searchParams.get('removed');
   return send(guestsPage(at,await store.guests(by),removed?wordsOf()('guestRemoved',removed.slice(0,120)):'',(await settingsOf(at)).shortcuts));
  }
  // The Company's report queue (#2450), for a Company Administrator alone, as the Guests page is: anyone else gets the
  // missing page. A report marked handled comes back to the queue, which says so.
  if(path==='/abuse-reports'&&reading&&store.abuseReports) {
   if(at.role!=='owner') return notThere();
   const asked=new URL(request.url??'/','http://plan-board').searchParams;
   const before=asked.get('before');
   // A `before` that names no report is the missing page, as a wrong id is anywhere here.
   const absent=(/** @type {unknown} */ error)=>{ if(error instanceof Refused&&error.status===404) return null; throw error; };
   const reports=await store.abuseReports(by,{before}).catch(absent);
   if(!reports) return notThere();
   return send(abuseReportsPage(at,{reports,before},asked.has('handled')?wordsOf()('reportMarkedHandled'):'',(await settingsOf(at)).shortcuts));
  }
  const handling=request.method==='POST'&&/^\/abuse-reports\/([^/]+)\/handled$/.exec(path);
  if(handling&&store.handleAbuseReport) {
   if(at.role!=='owner') return notThere();
   request.resume();
   try { await store.handleAbuseReport(by,handling[1]); }
   catch(error) { if(error instanceof Refused&&error.status===404) return notThere(); throw error; }
   return seeOther('abuse-reports?handled=1');
  }
  // Bringing a board in from another product's export (#1398), for a Company Administrator alone, as the Guests page is.
  if(path==='/import'&&reading&&store.importBoard) return at.role==='owner'?send(importPage(at,(await settingsOf(at)).shortcuts)):notThere();
  const removing=request.method==='POST'&&/^\/guests\/([^/]+)\/remove$/.exec(path);
  if(removing&&store.removeGuest&&store.guests) {
   if(at.role!=='owner') return notThere();
   const named=(await store.guests(by)).find(one=>one.id===removing[1].toLowerCase())?.name??'';
   try { await store.removeGuest(by,removing[1]); }
   catch(error) { if(error instanceof Refused&&error.status===404) return notThere(); throw error; }
   return seeOther(`guests?removed=${encodeURIComponent(named)}`);
  }
  // The Create board form alone (#4547), which a page other than the boards home asks for and draws over itself. Opened as
  // a page (typed by hand) it would be a blank one: it leads to the boards home, which opens the form (page/home.js).
  if(reading&&path==='/create-board') {
   if(!makesBoards(at.role)) return notThere();
   return opensPage(request)?seeOther('#board-name'):send(createBoardForm(at,(await store.boards(by)).filter(board=>board.template)));
  }
  // A new board: made by its name, then opened at its own address; from a template of the gallery when one is chosen
  // (#1383), with its cards unless they were left out. A Viewer makes none, nor does a Guest.
  if(request.method==='POST'&&path==='/boards') {
   if(!makesBoards(at.role)) return notThere();
   const form=await formOf(request);
   const name=boardName(form?.get('name'));
   const t=wordsOf();
   if(!name) return home(400,t('boardNameNeeded'));
   const template=form?.get('template');
   // A background picked in Trello's Create board popover (#2360): the colour the form named, painted as a change of its own.
   const ground=form?.get('background');
   const paint=async(/** @type {string} */ id)=>{ if(typeof ground==='string'&&backgroundColours.includes(ground)) await store.setBackground(by,id,{colour:ground}); return id; };
   // A built-in template (#3074): its lists named in its words.
   const builtIn=builtInTemplate(template);
   // Who sees it is one of the three the form offers: any other, only a changed request's, is said, never a 503.
   const visibility=form?.get('visibility')??undefined;
   if(visibility!==undefined&&!visibilities.includes(/** @type {any} */(visibility))) return home(400,t('boardVisibilityNeeded'));
   if(builtIn&&store.fromBuiltIn) {
    const made=await store.fromBuiltIn(by,builtIn.id,{name,visibility,lists:builtIn.lists.map(list=>t(list))});
    return seeOther(`b/${await paint(made.id)}`);
   }
   if(template&&store.fromTemplate) {
    try { const made=await store.fromTemplate(by,template,{name,visibility,cards:form?.get('cards')==='1'}); return seeOther(`b/${await paint(made.id)}`); }
    catch(error) { if(!(error instanceof Refused)||error.status>404) throw error; return home(400,t('templateGone')); }
   }
   const board=await store.make(by,name,visibility);
   return seeOther(`b/${await paint(board.id)}`);
  }
  // The Company's collections (#1383), from its boards page: made, renamed and deleted by a Member who makes boards,
  // back on the page, in the collection made or renamed.
  const collected=request.method==='POST'&&/^\/collections(?:\/([^/]+)(\/delete)?)?$/.exec(path);
  if(collected&&store.makeCollection&&store.renameCollection&&store.deleteCollection) {
   if(!makesBoards(at.role)) return notThere();
   const form=await formOf(request);
   try {
    if(!collected[1]) return seeOther(`?collection=${(await store.makeCollection(by,{name:form?.get('name')})).id}`);
    if(collected[2]) { await store.deleteCollection(by,collected[1]); return seeOther(''); }
    return seeOther(`?collection=${(await store.renameCollection(by,collected[1],{name:form?.get('name')})).id}`);
   } catch(error) {
    if(!(error instanceof Refused)) throw error;
    if(error.status===404) return notThere();
    return home(400,wordsOf()(error.reason==='nameTooLong'?'collectionNameTooLong':'collectionNameNeeded'));
   }
  }
  // Who the gate said the person is, and the Company's boards: the API every later route of the board reads people from.
  if(reading&&path==='/api/me') return response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({person:at.person,company:at.company,role:at.role,version}));
  if(reading&&path==='/api/boards') {
   const asked=new URL(request.url??'/','http://plan-board').searchParams;
   // The boards the person opened lately, latest first, for the search page's board picker (#1866): five of them.
   // Read before the answer starts, so a refusal is still the missing page.
   const boards=asked.get('recent')==='1'&&store.recent?await store.recent(by,{limit:5}):await store.boards(by,{closed:asked.get('closed')==='1'});
   return response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(boards));
  }
  // A file (#1375): read by whoever may read it (db.mjs fileOf), and sent by the gate from storage in this answer's
  // place, or from the file a copied background is still copied from (#1774); `?download` saves it rather than showing it, and `?play` plays an MP4 video (#5555).
  const fileAsked=reading&&new RegExp(`^/api/files/${id}$`,'i').exec(path);
  if(fileAsked&&store.fileOf) {
   try {
    const file=await store.fileOf(by,fileAsked[1]);
    const how=new URL(request.url??'/','http://plan-board').searchParams;
    return response.writeHead(200,fileAnswer(file,file.send??fileAsked[1].toLowerCase(),how.has('download'),how.has('play'))).end();
   } catch(error) {
    if(!(error instanceof Refused)) throw error;
    return at.role===visitor?notThere():json(response,error.status,{error:error.reason});
   }
  }
  // A Plan card's file (#1373), shown in its description: for anyone who reads its board, a visitor a public board's. Only
  // an image the gate read from its own bytes is ever kept, and it is answered as nothing but that image: sent by the gate
  // from storage in this answer's place (#1719), or while one carried from before is not written there yet, its bytes.
  const filed=reading&&/^\/files\/([^/]+)$/.exec(path);
  if(filed&&store.file) {
   const file=await store.file(by,filed[1]);
   if(!file) return notThere();
   if('send' in file) return response.writeHead(200,fileAnswer(file,file.send,false)).end();
   return response.writeHead(200,{...fileAnswer(file,null,false),'Content-Length':file.bytes.length}).end(request.method==='HEAD'?undefined:file.bytes);
  }
  if(await routed(routes,by,path,request,response,{receiving:at.receiving})) return;
  notThere();
 }
 // The test stack's seeded disorder (disorder.mjs, #3082): off unless PLAN_BOARD_DISORDER holds a seed.
 const disorderly=disorderFromEnvironment();
 const server=createServer((request,response)=>{
  // No other site frames any of it but a Plan card's embed view (frame-ancestors.mjs, #1954, #1789).
  refuseForeignFrames(response,request.url,true);
  disorderly?.hold(request,response);
  answer(request,response).catch(error=>{
   // The store's missing page from anywhere a route does not answer it itself: a page or a read made while the Plan board
   // was being turned off for the Company is refused as the gate now refuses it (db.mjs inCompany, #1628).
   if(error instanceof Refused&&error.status===404&&!response.headersSent) { request.resume(); return missing(response); }
   console.error(error);
   if(!response.headersSent) response.writeHead(503,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});
   response.end('Unavailable');
  });
 });

 liveSocket(server,{key,store:disorderly?disorderly.watched(store):store});
 return server;
}
