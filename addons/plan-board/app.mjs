import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cameThroughGate } from './contract.mjs';
import { frameReader } from './frames.mjs';

// The Plan board Add-on (ADR 0045, spec #1365, #1366): a program of its own, built into its own image and run as its own
// container on the install's network with no published port. People reach it only through gtmworks's web server, under
// their Company's address (/c/<slug>/plan), behind gtmworks's sign-in; gtmworks draws its own frame around it and passes
// who the person is, the Company and their Role (contract.mjs). Anything that did not come through the gate, a page, an
// API route or a socket, gets the missing page, as gtmworks answers a Company that does not exist (ADR 0004).
//
// It holds a Company's boards in its own schema of gtmworks's database (db.mjs, #1367): a Member sees them, a Member who
// may write makes one by its name, and each opens at its own address. Lists and cards come with spec #1365's board core.
// Beside them: one API route that answers who the gate said the person is, one socket that stays open while the gate
// lets it, and one keyboard shortcut (?), which shows the shortcuts.
// This file is the program; server.mjs starts it with the install's values and its database (db.mjs), and the Add-on's
// tests start it with a store of their own.
const here=dirname(fileURLToPath(import.meta.url));
/** The Add-on's version, from its package. */
export const version=JSON.parse(readFileSync(join(here,'package.json'),'utf8')).version;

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
// A Company Viewer reads the boards and makes none (spec #1365: a Viewer is at most an Observer).
const writes=(/** @type {string} */ role)=>role!=='viewer';

/**
 * A page of the Add-on, in the person's language and direction and their light or dark.
 * @param {NonNullable<ReturnType<typeof cameThroughGate>>} at @param {string} title @param {string} body
 */
function page(at,title,body) {
 const t=wordsOf(at.language);
 const scheme=at.theme==='device'?'light dark':at.theme;
 return `<!doctype html><html lang="${at.language}" dir="${at.language==='ar'?'rtl':'ltr'}" style="color-scheme:${scheme}"><head><meta charset="utf-8">`
  +`<meta name="viewport" content="width=device-width, initial-scale=1"><base href="${escape(at.prefix)}/"><title>${escape(title)}</title>`
  +`<link rel="stylesheet" href="tokens.css"><link rel="stylesheet" href="app.css"><script src="app.js" defer></script></head>`
  +`<body data-plan-board-version="${escape(version)}">${body}`
  +`<p class="hint" id="shortcuts-hint">${escape(t('shortcutsHint'))}</p>`
  +`<div class="shortcuts" id="shortcuts" role="dialog" aria-modal="false" aria-labelledby="shortcuts-title" hidden>`
  +`<h2 id="shortcuts-title">${escape(t('shortcutsTitle'))}</h2><dl><dt><kbd>?</kbd></dt><dd>${escape(t('shortcutHelp'))}</dd></dl>`
  +`<button type="button" id="shortcuts-close">${escape(t('close'))}</button></div></body></html>`;
}
/**
 * The Company's boards, and the form that makes one for a Member who may write.
 * @param {NonNullable<ReturnType<typeof cameThroughGate>>} at @param {import('./db.mjs').Board[]} boards @param {boolean} refused
 */
function homePage(at,boards,refused=false) {
 const t=wordsOf(at.language);
 const list=boards.length?`<ul class="boards">${boards.map(board=>`<li><a href="b/${escape(board.id)}" aria-label="${escape(t('openBoard',board.name))}"><bdi>${escape(board.name)}</bdi></a></li>`).join('')}</ul>`
  :`<p class="empty">${escape(t('noBoards'))}</p>`;
 const make=writes(at.role)?`<form class="make" method="post" action="boards"><label for="board-name">${escape(t('boardName'))}</label>`
  +`<input id="board-name" name="name" type="text" dir="auto" maxlength="200" required autocomplete="off">`
  +`<button type="submit">${escape(t('makeBoard'))}</button>${refused?`<p class="error" role="alert">${escape(t('boardNameNeeded'))}</p>`:''}</form>`:'';
 return page(at,t('planBoards'),`<main class="home"><header><h1>${escape(t('planBoards'))}</h1></header>${make}${list}</main>`);
}
/** @param {NonNullable<ReturnType<typeof cameThroughGate>>} at @param {import('./db.mjs').Board} board */
function boardPage(at,board) {
 const t=wordsOf(at.language);
 return page(at,board.name,`<main class="board"><header><a class="back" href="./">${escape(t('allBoards'))}</a><h1><bdi>${escape(board.name)}</bdi></h1>`
  +`<p class="role">${escape(t('yourRole',t(roleWords[at.role])))}</p>`
  +`<p class="live" id="live" data-live="opening" data-open="${escape(t('live'))}" data-closed="${escape(t('liveClosed'))}" aria-live="polite"></p></header>`
  +`<p class="note">${escape(t('boardComing'))}</p></main>`);
}

/** @param {import('node:http').ServerResponse} response */
const missing=response=>{ response.writeHead(404,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}).end('Not found'); };
const pageHeaders={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};

/** A board's name as typed: its spaces folded, 1 to 200 characters, or null. @param {unknown} value */
export function boardName(value) {
 const name=typeof value==='string'?value.replace(/\s+/g,' ').trim():'';
 return name.length>=1&&name.length<=200?name:null;
}

/**
 * The Add-on's server: its pages, API and socket, for what came through gtmworks's gate with the install's key.
 * @param {{key:string,store:Pick<ReturnType<typeof import('./db.mjs').boardStore>,'boards'|'board'|'make'>}} options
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

 /** @param {import('node:http').IncomingMessage} request @param {import('node:http').ServerResponse} response */
 async function answer(request,response) {
  const at=cameThroughGate(request.headers,key);
  if(!at) return missing(response);
  const path=new URL(request.url??'/','http://plan-board').pathname;
  const reading=request.method==='GET'||request.method==='HEAD';
  const send=(/** @type {string} */ html)=>response.writeHead(200,pageHeaders).end(request.method==='HEAD'?undefined:html);
  if(reading&&path==='/') return send(homePage(at,await store.boards(at.company)));
  const opened=reading&&/^\/b\/([^/]+)$/.exec(path);
  if(opened) {
   const board=await store.board(at.company,opened[1]);
   return board?send(boardPage(at,board)):missing(response);
  }
  // A new board: made by its name, then opened at its own address. A Viewer makes none.
  if(request.method==='POST'&&path==='/boards') {
   if(!writes(at.role)) return missing(response);
   const name=boardName((await formOf(request))?.get('name'));
   if(!name) return response.writeHead(400,pageHeaders).end(homePage(at,await store.boards(at.company),true));
   const board=await store.make(at.company,at.person,name);
   return response.writeHead(303,{Location:`${at.prefix}/b/${board.id}`,'Cache-Control':'no-store'}).end();
  }
  // Who the gate said the person is, and the Company's boards: the API every later route of the board reads people from.
  if(reading&&path==='/api/me') return response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({person:at.person,company:at.company,role:at.role,language:at.language,version}));
  if(reading&&path==='/api/boards') return response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify(await store.boards(at.company)));
  const file=reading?files[path]:undefined;
  if(file) return response.writeHead(200,{'Content-Type':file.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(request.method==='HEAD'?undefined:file.body);
  missing(response);
 }
 const server=createServer((request,response)=>{
  answer(request,response).catch(error=>{
   console.error(error);
   if(!response.headersSent) response.writeHead(503,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});
   response.end('Unavailable');
  });
 });

 // The board's live socket, /live: open while gtmworks's gate lets it be (it closes it when the person's Role, membership
 // or session ends). It says hello once; later tickets carry the board's changes on it. A WebSocket of the RFC 6455 shape,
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
 return server;
}
