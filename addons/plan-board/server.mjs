import { createServer } from 'node:http';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cameThroughGate, isGateKey } from './contract.mjs';

// The Plan board Add-on (ADR 0045, spec #1365, #1366): a program of its own, built into its own image and run as its own
// container on the install's network with no published port. People reach it only through gtmworks's web server, under
// their Company's address (/c/<slug>/plan), behind gtmworks's sign-in; gtmworks draws its own frame around it and passes
// who the person is, the Company and their Role (contract.mjs). Anything that did not come through the gate, a page, an
// API route or a socket, gets the missing page, as gtmworks answers a Company that does not exist (ADR 0004).
//
// This first version proves the shape every later ticket builds on: a placeholder board in the person's language, one
// API route that answers who the gate said they are, one socket that stays open while the gate lets it, and one keyboard
// shortcut (?), which shows the shortcuts.
//   PLAN_BOARD_KEY=<the install's gate key> PORT=8080 node server.mjs
const here=dirname(fileURLToPath(import.meta.url));
const key=process.env.PLAN_BOARD_KEY??'';
if(!isGateKey(key)) { console.error('PLAN_BOARD_KEY must be the install\'s gate key: 64 hexadecimal characters.'); process.exit(1); }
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
// The placeholder board's one board and its three lists, until boards are made by people.
const sampleBoard='sample';
const sampleLists=['listIdeas','listDoing','listDone'];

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
/** @param {NonNullable<ReturnType<typeof cameThroughGate>>} at */
function homePage(at) {
 const t=wordsOf(at.language);
 return page(at,t('planBoards'),`<main class="home"><header><h1>${escape(t('planBoards'))}</h1><p class="note">${escape(t('placeholderNote'))}</p></header>`
  +`<ul class="boards"><li><a href="b/${sampleBoard}" aria-label="${escape(t('openBoard',t('sampleBoard')))}">${escape(t('sampleBoard'))}</a></li></ul></main>`);
}
/** @param {NonNullable<ReturnType<typeof cameThroughGate>>} at */
function boardPage(at) {
 const t=wordsOf(at.language);
 const lists=sampleLists.map(name=>`<section class="list" aria-labelledby="list-${name}"><h2 id="list-${name}">${escape(t(name))}</h2><p class="empty">${escape(t('listEmpty'))}</p></section>`).join('');
 return page(at,t('sampleBoard'),`<main class="board"><header><a class="back" href="./">${escape(t('allBoards'))}</a><h1>${escape(t('sampleBoard'))}</h1>`
  +`<p class="role">${escape(t('yourRole',t(roleWords[at.role])))}</p>`
  +`<p class="live" id="live" data-live="opening" data-open="${escape(t('live'))}" data-closed="${escape(t('liveClosed'))}" aria-live="polite"></p></header>`
  +`<div class="lists">${lists}</div></main>`);
}

/** @param {import('node:http').ServerResponse} response */
const missing=response=>{ response.writeHead(404,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}).end('Not found'); };
const pageHeaders={'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'};

const server=createServer((request,response)=>{
 const at=cameThroughGate(request.headers,key);
 if(!at) return missing(response);
 const path=new URL(request.url??'/','http://plan-board').pathname;
 const reading=request.method==='GET'||request.method==='HEAD';
 if(reading&&path==='/') return response.writeHead(200,pageHeaders).end(request.method==='HEAD'?undefined:homePage(at));
 if(reading&&path===`/b/${sampleBoard}`) return response.writeHead(200,pageHeaders).end(request.method==='HEAD'?undefined:boardPage(at));
 // Who the gate said the person is: the API every later route of the board reads people from.
 if(reading&&path==='/api/me') return response.writeHead(200,{'Content-Type':'application/json','Cache-Control':'no-store'}).end(JSON.stringify({person:at.person,company:at.company,role:at.role,language:at.language,version}));
 const file=reading?files[path]:undefined;
 if(file) return response.writeHead(200,{'Content-Type':file.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'}).end(request.method==='HEAD'?undefined:file.body);
 missing(response);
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
 // The browser's frames: a close is answered and ends the socket, a ping is answered; nothing else is read yet. A frame
 // larger than `largestFrame` is never kept: the socket is closed with 1009 (too big), so no one can hold the Add-on's
 // memory that every Company shares (RFC 6455, section 10.4).
 let held=Buffer.alloc(0);
 socket.on('data',chunk=>{
  // What is kept between reads is never more than one frame of the largest size and its head (14 bytes): a frame that
  // says it is larger is refused as soon as its length is read, below. One read (at most the socket's own buffer) is
  // added to it before the frames in it are taken.
  held=Buffer.concat([held,chunk]);
  while(held.length>=2) {
   const opcode=held[0]&15, masked=(held[1]&128)!==0;
   let length=held[1]&127, at=2;
   if(length===126) { if(held.length<4) return; length=held.readUInt16BE(2); at=4; }
   else if(length===127) { if(held.length<10) return; length=Number(held.readBigUInt64BE(2)); at=10; }
   if(length>largestFrame) { held=Buffer.alloc(0); socket.removeAllListeners('data'); socket.end(frame(8,Buffer.from([0x03,0xf1]))); return; }
   const mask=masked?held.subarray(at,at+4):null; if(masked) at+=4;
   if(held.length<at+length) return;
   const payload=Buffer.from(held.subarray(at,at+length));
   if(mask) for(let index=0;index<payload.length;index++) payload[index]^=mask[index%4];
   held=held.subarray(at+length);
   if(opcode===8) { socket.end(frame(8,payload.subarray(0,2))); return; }
   if(opcode===9) socket.write(frame(10,payload));
  }
 });
});

server.listen(port,host,()=>console.log(`The Plan board Add-on ${version} is listening on ${host}:${port}`));
for(const signal of ['SIGTERM','SIGINT']) process.once(signal,()=>{ server.close(); server.closeAllConnections(); process.exit(0); });
