import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cameThroughGate, isGateKey, uuid } from './contract.mjs';
import { frameReader } from './frames.mjs';
import { connectionPool } from './postgres.mjs';
import { Refused, boardStore, migrate } from './store.mjs';

// The Plan board Add-on (ADR 0045, spec #1365, #1366, #1368): a program of its own, built into its own image and run as
// its own container on the install's network with no published port. People reach it only through gtmworks's web server,
// under their Company's address (/c/<slug>/plan), behind gtmworks's sign-in; gtmworks draws its own frame around it and
// passes who the person is, the Company and their Role (contract.mjs). Anything that did not come through the gate, a
// page, an API route or a socket, gets the missing page, as gtmworks answers a Company that does not exist (ADR 0004).
//
// What the board holds is in gtmworks's database, in the schema gtmworks gives the Add-on, reached with the Add-on's own
// database role (store.mjs, postgres.mjs); its migrations run when it starts, and run again until the database answers.
// Its pages are drawn in the browser (public/app.js) from its API, which every write of the board goes through, each
// recorded in the board's activity.
//   PLAN_BOARD_KEY=<the install's gate key> PLAN_BOARD_DATABASE_URL=postgres://plan_board:…@db:5432/postgres node server.mjs
const here=dirname(fileURLToPath(import.meta.url));
const key=process.env.PLAN_BOARD_KEY??'';
if(!isGateKey(key)) { console.error('PLAN_BOARD_KEY must be the install\'s gate key: 64 hexadecimal characters.'); process.exit(1); }
const databaseAddress=process.env.PLAN_BOARD_DATABASE_URL??'';
if(!/^postgres(ql)?:\/\/[^/]+\/\w+$/.test(databaseAddress)) { console.error('PLAN_BOARD_DATABASE_URL must be the Add-on\'s address in the database: postgres://plan_board:<password>@<host>:<port>/<database>.'); process.exit(1); }
const port=Number.parseInt(process.env.PORT??'',10)||8080;
const host=process.env.HOST||'0.0.0.0';
const version=JSON.parse(readFileSync(join(here,'package.json'),'utf8')).version;

/** @type {Record<'en'|'ar',Record<string,string>>} */
const catalogues={en:JSON.parse(readFileSync(join(here,'messages/en.json'),'utf8')),ar:JSON.parse(readFileSync(join(here,'messages/ar.json'),'utf8'))};
/** @param {'en'|'ar'} language */
const wordsOf=language=>(/** @type {string} */ name,/** @type {string[]} */ ...values)=>{
 const said=catalogues[language][name];
 if(said===undefined) throw new Error(`Missing message: ${name}`);
 return said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
};
const escape=(/** @type {string} */ text)=>text.replace(/[&<>"']/g,mark=>`&#${mark.charCodeAt(0)};`);

// The Add-on's own files, read once: its script, its look and gtmworks's design values (scripts/plan-board-tokens.mjs).
/** @type {Record<string,{type:string,body:Buffer}>} */
const files=Object.fromEntries([['/app.js','text/javascript; charset=utf-8'],['/app.css','text/css; charset=utf-8'],['/tokens.css','text/css; charset=utf-8']]
 .map(([path,type])=>[path,{type,body:readFileSync(join(here,'public',path.slice(1)))}]));

const roleWords=/** @type {const} */({owner:'roleOwner',manager:'roleManager',contributor:'roleContributor',viewer:'roleViewer'});

// The database: its migrations, then the store, once it answers. Until then every read and write of the board is 503.
const pool=connectionPool(databaseAddress);
/** @type {import('./store.mjs').BoardStore|null} */
let store=null;
(async()=>{
 for(let attempt=1;;attempt++) {
  try {
   const applied=await migrate(pool,join(here,'migrations'));
   console.log(applied.length?`The Plan board Add-on applied its migrations: ${applied.join(', ')}`:'The Plan board Add-on\'s migrations are all applied');
   store=boardStore(pool);
   return;
  } catch(error) {
   console.error(`The Plan board Add-on could not reach its database or apply its migrations (attempt ${attempt}): ${/** @type {Error} */(error).message}`);
   await new Promise(resolve=>setTimeout(resolve,Math.min(attempt,5)*1000).unref());
  }
 }
})();

/**
 * A page of the Add-on, in the person's language and direction and their light or dark, with the words its script
 * draws the page with.
 * @param {NonNullable<ReturnType<typeof cameThroughGate>>} at @param {string} title @param {string} body
 */
function page(at,title,body) {
 const t=wordsOf(at.language);
 const scheme=at.theme==='device'?'light dark':at.theme;
 const said=JSON.stringify(catalogues[at.language]).replace(/</g,'\\u003c');
 return `<!doctype html><html lang="${at.language}" dir="${at.language==='ar'?'rtl':'ltr'}" style="color-scheme:${scheme}"><head><meta charset="utf-8">`
  +`<meta name="viewport" content="width=device-width, initial-scale=1"><base href="${escape(at.prefix)}/"><title>${escape(title)}</title>`
  +`<link rel="stylesheet" href="tokens.css"><link rel="stylesheet" href="app.css"><script src="app.js" defer></script></head>`
  +`<body data-plan-board-version="${escape(version)}" data-can-change="${at.role==='viewer'?'false':'true'}">${body}`
  +`<script type="application/json" id="words">${said}</script>`
  +`<p class="status" id="status" role="status" aria-live="polite"></p>`
  +`<p class="hint" id="shortcuts-hint">${escape(t('shortcutsHint'))}</p>`
  +`<div class="shortcuts" id="shortcuts" role="dialog" aria-modal="false" aria-labelledby="shortcuts-title" hidden>`
  +`<h2 id="shortcuts-title">${escape(t('shortcutsTitle'))}</h2><dl><dt><kbd>?</kbd></dt><dd>${escape(t('shortcutHelp'))}</dd></dl>`
  +`<button type="button" id="shortcuts-close">${escape(t('close'))}</button></div></body></html>`;
}
/** The Company's Plan boards, and making one (public/app.js draws the list). @param {NonNullable<ReturnType<typeof cameThroughGate>>} at */
function homePage(at) {
 const t=wordsOf(at.language);
 return page(at,t('planBoards'),`<main class="home" id="home"><header><h1>${escape(t('planBoards'))}</h1></header>`
  +`<ul class="boards" id="boards" aria-label="${escape(t('planBoards'))}" aria-busy="true"></ul></main>`);
}
/** One board: its lists and Plan cards (public/app.js draws them). @param {NonNullable<ReturnType<typeof cameThroughGate>>} at @param {string} board */
function boardPage(at,board) {
 const t=wordsOf(at.language);
 return page(at,t('planBoards'),`<main class="board" id="board" data-board="${escape(board)}"><header class="board-head"><a class="back" href="./">${escape(t('allBoards'))}</a>`
  +`<h1 id="board-name"></h1><p class="role">${escape(t('yourRole',t(roleWords[at.role])))}</p>`
  +`<p class="live" id="live" data-live="opening" data-open="${escape(t('live'))}" data-closed="${escape(t('liveClosed'))}" aria-live="polite"></p></header>`
  +`<div class="canvas" id="canvas"></div></main>`);
}

/** @param {import('node:http').ServerResponse} response */
const missing=response=>{ response.writeHead(404,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}).end('Not found'); };
const pageHeaders={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};
/** @param {import('node:http').ServerResponse} response @param {number} status @param {unknown} body */
const json=(response,status,body)=>{ response.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(JSON.stringify(body)); };

const largestBody=64*1024;
/** A write's JSON body, at most 64 KiB, or a Refused. @param {import('node:http').IncomingMessage} request @returns {Promise<Record<string,unknown>>} */
function bodyOf(request) {
 return new Promise((resolve,reject)=>{
  if(!/^application\/json\b/i.test(String(request.headers['content-type']??''))) { request.resume(); reject(new Refused(415,'notJson')); return; }
  /** @type {Buffer[]} */
  const parts=[];
  let size=0;
  // Past the limit nothing more is kept and the 413 is answered at once; the rest of the body is read and dropped (Node
  // closes the connection after the answer if too much of it is left), so the caller gets the answer, not a reset.
  request.on('data',(/** @type {Buffer} */ part)=>{
   if(size>largestBody) return;
   size+=part.length;
   if(size>largestBody) { parts.length=0; reject(new Refused(413,'tooLarge')); } else parts.push(part);
  });
  request.on('end',()=>{
   if(size>largestBody) return;
   try { const body=JSON.parse(Buffer.concat(parts).toString('utf8')); if(body&&typeof body==='object'&&!Array.isArray(body)) resolve(body); else reject(new Refused(400,'notJson')); }
   catch { reject(new Refused(400,'notJson')); }
  });
  request.on('error',reject);
 });
}

// The board's API: a route by its method and its path, with the ids its path names. A write is refused to a Viewer,
// who reads the board as an Observer (spec #1365, "Board roles").
const id=`(${uuid.source.slice(1,-1)})`;
/** @typedef {{person:string,company:string}} Asker */
/** @type {Array<[string,RegExp,(store:import('./store.mjs').BoardStore,by:Asker,ids:string[],request:import('node:http').IncomingMessage)=>Promise<[number,unknown]>]>} */
const routes=[
 ['GET',/^\/api\/boards$/,async(store,by)=>[200,await store.boards(by)]],
 ['POST',/^\/api\/boards$/,async(store,by,_,request)=>[201,await store.makeBoard(by,await bodyOf(request))]],
 ['GET',new RegExp(`^/api/boards/${id}$`,'i'),async(store,by,[board])=>[200,await store.board(by,board)]],
 ['GET',new RegExp(`^/api/boards/${id}/activity$`,'i'),async(store,by,[board],request)=>{
  const asked=new URL(request.url??'/','http://plan-board').searchParams;
  const before=Number(asked.get('before'));
  return [200,await store.activity(by,board,{before:Number.isSafeInteger(before)&&before>0?before:undefined})];
 }],
 ['POST',new RegExp(`^/api/boards/${id}/lists$`,'i'),async(store,by,[board],request)=>[201,await store.addList(by,board,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/lists/${id}$`,'i'),async(store,by,[list],request)=>[200,await store.changeList(by,list,await bodyOf(request))]],
 ['POST',new RegExp(`^/api/lists/${id}/cards$`,'i'),async(store,by,[list],request)=>[201,await store.addCard(by,list,await bodyOf(request))]],
 ['PATCH',new RegExp(`^/api/cards/${id}$`,'i'),async(store,by,[card],request)=>[200,await store.moveCard(by,card,await bodyOf(request))]],
];

const server=createServer((request,response)=>{
 const at=cameThroughGate(request.headers,key);
 if(!at) return missing(response);
 const path=new URL(request.url??'/','http://plan-board').pathname;
 const reading=request.method==='GET'||request.method==='HEAD';
 if(reading&&path==='/') return response.writeHead(200,pageHeaders).end(request.method==='HEAD'?undefined:homePage(at));
 const board=new RegExp(`^/b/${id}$`,'i').exec(path)?.[1]?.toLowerCase();
 if(reading&&board) return response.writeHead(200,pageHeaders).end(request.method==='HEAD'?undefined:boardPage(at,board));
 // Who the gate said the person is.
 if(reading&&path==='/api/me') return json(response,200,{person:at.person,company:at.company,role:at.role,language:at.language,version});
 for(const [method,pattern,answer] of routes) {
  const matched=pattern.exec(path);
  if(!matched||method!==request.method) continue;
  if(method!=='GET'&&at.role==='viewer') { request.resume(); return json(response,403,{error:'readOnly'}); }
  if(!store) { request.resume(); return json(response,503,{error:'notReady'}); }
  answer(store,{person:at.person,company:at.company},matched.slice(1),request).then(([status,body])=>json(response,status,body),error=>{
   if(error instanceof Refused) return json(response,error.status,{error:error.reason});
   console.error(`The Plan board Add-on failed ${method} ${path}: ${error?.message}`);
   json(response,500,{error:'failed'});
  });
  return;
 }
 const file=reading?files[path]:undefined;
 if(file) return response.writeHead(200,{'Content-Type':file.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(request.method==='HEAD'?undefined:file.body);
 missing(response);
});

// The board's live socket, /live: open while gtmworks's gate lets it be (it closes it when the person's Role, membership
// or session ends). It says hello once; a later ticket of spec #1365 carries the board's changes on it. A WebSocket of the RFC 6455 shape,
// written here so the Add-on's image needs nothing beyond Node.
/** @param {number} opcode @param {Buffer} payload */
function frame(opcode,payload) {
 const length=payload.length;
 const head=length<126?Buffer.from([0x80|opcode,length]):length<65536?Buffer.from([0x80|opcode,126,length>>8,length&255]):Buffer.concat([Buffer.from([0x80|opcode,127]),(()=>{ const size=Buffer.alloc(8); size.writeBigUInt64BE(BigInt(length)); return size; })()]);
 return Buffer.concat([head,payload]);
}
const largestFrame=64*1024;
server.on('upgrade',(request,socket)=>{
 socket.on('error',()=>{});
 // An upgraded socket is half-open once its peer stops sending: when gtmworks's gate closes it, this side closes too.
 socket.on('end',()=>socket.end());
 const at=cameThroughGate(request.headers,key);
 const path=new URL(request.url??'/','http://plan-board').pathname;
 const offered=request.headers['sec-websocket-key'];
 if(!at||path!=='/live'||typeof offered!=='string'||String(request.headers.upgrade).toLowerCase()!=='websocket') {
  socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\nContent-Length: 0\r\n\r\n');
  return;
 }
 const accept=createHash('sha1').update(`${offered}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
 socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
 socket.write(frame(1,Buffer.from(JSON.stringify({kind:'hello',role:at.role}))));
 // The browser's frames (addons/plan-board/frames.mjs): a close is answered and ends the socket, a ping is answered;
 // nothing else is read yet. A frame larger than `largestFrame` closes the socket with 1009 (too big).
 const reader=frameReader(largestFrame);
 socket.on('data',chunk=>{
  const {frames,tooBig}=reader.read(chunk);
  for(const {opcode,payload} of frames) {
   if(opcode===8) { socket.removeAllListeners('data'); socket.end(frame(8,payload.subarray(0,2))); return; }
   if(opcode===9) socket.write(frame(10,payload));
  }
  if(tooBig) { socket.removeAllListeners('data'); socket.end(frame(8,Buffer.from([0x03,0xf1]))); }
 });
});

server.listen(port,host,()=>console.log(`The Plan board Add-on ${version} is listening on ${host}:${port}`));
for(const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>{ server.close(); server.closeAllConnections(); pool.close(); process.exit(0); });
