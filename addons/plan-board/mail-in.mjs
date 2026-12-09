import { createHash } from 'node:crypto';
import { largestMessage } from './contract.mjs';
// Email in (#1396, spec #1365 story 98): a message the install received, as the install's mail service passed it on whole
// (RFC 5322 with MIME, RFC 2045 to 2047), read for what the Plan board takes from it: who sent it, the addresses it was
// sent to, its subject, its text and its files (#1834). Written here with Node's own decoders, as the Add-on's image has
// nothing beyond Node. gtmworks's gate reads the same files with it (lib/plan-board-email.mjs), to store them before the
// Add-on is handed the message: both read them in the same order, so the gate names each by its place.

/** The longest text a message gives a card's description or a comment. */
const longestText=16384;
/** The most files of one message that are read: the gate names each one it stored in a header of the handover. */
export const mostFiles=50;
/** The longest name a file keeps, as an attachment's (store/attachments.mjs). */
const longestName=256;

/**
 * A message's head and body: each header by its lower-case name (the first of each, unfolded) and the body after the
 * empty line. @param {string} raw the message as bytes read one to one (latin1)
 */
function split(raw) {
 const end=/\r?\n\r?\n/.exec(raw);
 const head=end?raw.slice(0,end.index):raw, body=end?raw.slice(end.index+end[0].length):'';
 /** @type {Map<string,string>} */
 const headers=new Map();
 for(const line of head.replace(/\r?\n[ \t]+/g,' ').split(/\r?\n/)) {
  const colon=line.indexOf(':');
  if(colon<=0) continue;
  const name=line.slice(0,colon).trim().toLowerCase();
  if(!headers.has(name)) headers.set(name,line.slice(colon+1).trim());
 }
 return {headers,body};
}
/** Bytes read one to one (latin1) as text in their charset; UTF-8 for a charset Node does not know. @param {string} bytes @param {string} [charset] */
function decoded(bytes,charset='utf-8') {
 const buffer=Buffer.from(bytes,'latin1');
 try { return new TextDecoder(charset.trim().toLowerCase()||'utf-8').decode(buffer); } catch { return new TextDecoder('utf-8').decode(buffer); }
}
/** A header's words as RFC 2047 encodes them, decoded. @param {string} value */
export function headerWords(value) {
 // The marks below are bytes a header's own text never needs: taken out of it first, none is read as a mark, and a header
 // of many would not be read again from each one (#1836).
 return decoded(value.replace(/[\u0000-\u0002]/g,'').replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?)/g,'$1').replace(/=\?([^?*]+)(?:\*[^?]*)?\?([BbQq])\?([^?]*)\?=/g,(_,charset,how,text)=>{
  const bytes=how.toUpperCase()==='B'?Buffer.from(text,'base64').toString('latin1'):text.replace(/_/g,' ').replace(/=([0-9A-Fa-f]{2})/g,(/** @type {string} */ __,hex)=>String.fromCharCode(parseInt(hex,16)));
  // Marked, to be decoded in its own charset below; the rest of the header is ASCII.
  return `\u0000${charset}\u0001${Buffer.from(bytes,'latin1').toString('base64')}\u0002`;
 }),'latin1').replace(/\u0000([^\u0001]+)\u0001([^\u0002]*)\u0002/g,(_,charset,bytes)=>decoded(Buffer.from(bytes,'base64').toString('latin1'),charset));
}
/**
 * A header's value and its parameters (Content-Type's charset, boundary and name; Content-Disposition's filename), each
 * parameter's name in lower case. A quoted value keeps its `;`. A value RFC 2231 writes in pieces (`filename*0*=`) or
 * in a charset (`filename*=utf-8''…`) is put together and decoded, and is the parameter's value.
 * @param {string} [value]
 */
function withParameters(value='') {
 /** @type {string[]} */
 const pieces=[];
 let piece='',quoted=false;
 for(let at=0;at<value.length;at++) {
  const character=value[at];
  if(quoted&&character==='\\') { piece+=character+(value[at+1]??''); at++; continue; }
  if(character==='"') quoted=!quoted;
  if(character===';'&&!quoted) { pieces.push(piece); piece=''; continue; }
  piece+=character;
 }
 pieces.push(piece);
 const [first,...rest]=pieces;
 /** @type {Record<string,string>} */
 const parameters={};
 /** @type {Map<string,Array<{index:number,encoded:boolean,text:string}>>} */
 const extended=new Map();
 for(const part of rest) {
  const equals=part.indexOf('=');
  if(equals<=0) continue;
  const name=part.slice(0,equals).trim().toLowerCase();
  const said=part.slice(equals+1).trim();
  const text=/^".*"$/s.test(said)?said.slice(1,-1).replace(/\\(.)/g,'$1'):said;
  const pieced=/^([^*]+)\*(?:(\d{1,3})(\*)?)?$/.exec(name);
  if(!pieced) { parameters[name]=text; continue; }
  const [,base,index,star]=pieced;
  const one={index:index===undefined?0:Number(index),encoded:index===undefined||star==='*',text};
  // Appended in place, never copied: at most 100 pieces, more than a 256-character name can need, so a header of
  // repeated continuation parameters costs one pass and not n² (#1834 review).
  const all=extended.get(base);
  if(!all) extended.set(base,[one]);
  else if(all.length<100) all.push(one);
 }
 for(const [base,all] of extended) {
  const ordered=[...all].sort((one,other)=>one.index-other.index);
  let charset='utf-8',bytes='';
  for(const [place,{encoded,text}] of ordered.entries()) {
   let said=text;
   // The first piece written in a charset names it, and its language, before two quotes.
   if(place===0&&encoded) { const quotes=/^([^']*)'[^']*'/.exec(said); if(quotes) { charset=quotes[1]||charset; said=said.slice(quotes[0].length); } }
   bytes+=encoded?said.replace(/%([0-9A-Fa-f]{2})/g,(_,hex)=>String.fromCharCode(parseInt(hex,16))):said;
  }
  parameters[base]=decoded(bytes,charset);
 }
 return {value:first.trim().toLowerCase(),parameters};
}
/** A part's body in its transfer encoding, as bytes read one to one. @param {string} body @param {string} [encoding] */
function transferDecoded(body,encoding='') {
 const how=encoding.trim().toLowerCase();
 if(how==='base64') return Buffer.from(body.replace(/[^A-Za-z0-9+/=]/g,''),'base64').toString('latin1');
 if(how==='quoted-printable') return body.replace(/=\r?\n/g,'').replace(/=([0-9A-Fa-f]{2})/g,(_,hex)=>String.fromCharCode(parseInt(hex,16)));
 return body;
}
/**
 * HTML without its scripts, styles and head, each from its opening tag to its closing one; one left open stays. Read in
 * one pass: a pattern for it would scan to the message's end from every opening tag, and a message written with many
 * of them would hold the Add-on for minutes (#1836). @param {string} html
 */
function withoutBlocks(html) {
 const lower=html.toLowerCase();
 /** Where each kind's next opening tag is (-1: none left, or one left open; -2: not looked for yet). */
 const opens=new Map(['script','style','head'].map(name=>[name,-2]));
 /** @param {string} name @param {number} from */
 const openingAt=(name,from)=>{
  for(let at=lower.indexOf(`<${name}`,from);at>=0;at=lower.indexOf(`<${name}`,at+1)) if(!/[a-z0-9-]/.test(lower[at+name.length+1]??'')) return at;
  return -1;
 };
 /** The end of a block's closing tag, `</name` and spaces then `>`, or -1. @param {string} name @param {number} from */
 const closedAt=(name,from)=>{
  for(let at=lower.indexOf(`</${name}`,from);at>=0;at=lower.indexOf(`</${name}`,at+1)) {
   let end=at+name.length+2;
   while(end<lower.length&&/\s/.test(lower[end])) end++;
   if(lower[end]==='>') return end+1;
  }
  return -1;
 };
 let kept='',at=0;
 for(;;) {
  let next=-1,name='';
  for(const [one,known] of opens) {
   if(known===-1) continue;
   const found=known<at?openingAt(one,at):known;
   opens.set(one,found);
   if(found>=0&&(next<0||found<next)) { next=found; name=one; }
  }
  if(next<0) return kept+html.slice(at);
  const end=closedAt(name,next);
  // Left open: no block of its kind is closed after it, so none is taken out, as before.
  if(end<0) { opens.set(name,-1); continue; }
  kept+=html.slice(at,next);
  at=end;
 }
}
/** HTML as plain text: its paragraphs and lines kept, its tags and scripts gone, its entities read. @param {string} html */
function htmlText(html) {
 // A tag ends at its `>`, or where the next one begins: `<` after `<` is not a tag, read again from each one.
 return withoutBlocks(html).replace(/<br\s*\/?>/gi,'\n').replace(/<\/(p|div|li|tr|h[1-6])\s*>/gi,'\n')
  .replace(/<[^<>]*>/g,'').replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'")
  .replace(/&#(\d+);/g,(entity,code)=>Number(code)<=0x10ffff?String.fromCodePoint(Number(code)):entity).replace(/&amp;/g,'&');
}
/**
 * A message's part read: its headers, body, type and disposition, and its own parts when it is a multipart (at most
 * five deep). @typedef {{headers:Map<string,string>,body:string,type:{value:string,parameters:Record<string,string>},disposition:{value:string,parameters:Record<string,string>},parts:Part[]|null}} Part
 * @param {string} raw @param {number} [depth] @returns {Part}
 */
function partOf(raw,depth=0) {
 const {headers,body}=split(raw);
 const type=withParameters(headers.get('content-type')||'text/plain');
 const disposition=withParameters(headers.get('content-disposition'));
 /** @type {Part[]|null} */
 let parts=null;
 if(type.value.startsWith('multipart/')) {
  const boundary=type.parameters.boundary;
  parts=!boundary||depth>5?[]:body.split(new RegExp(`\\r?\\n?--${boundary.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?:--)?[ \\t]*\\r?\\n?`)).slice(1,-1).map(part=>partOf(part,depth+1));
 }
 return {headers,body,type,disposition,parts};
}
/**
 * The part a message's text is read from: its plain text, or its HTML when it has none; in a multipart, the first part
 * that has text (of an alternative, the plain one). Null when it has none (an attachment alone).
 * @param {Part} part @returns {Part|null}
 */
function textPart(part) {
 if(part.parts) {
  const ordered=part.type.value==='multipart/alternative'?[...part.parts.filter(one=>one.type.value==='text/plain'),...part.parts.filter(one=>one.type.value!=='text/plain')]:part.parts;
  for(const one of ordered) { const found=textPart(one); if(found) return found; }
  return null;
 }
 if(part.disposition.value==='attachment'||(part.type.value!=='text/plain'&&part.type.value!=='text/html')) return null;
 return part;
}
/** A part's text, its HTML read as plain text. @param {Part} part */
function textOf(part) {
 const text=decoded(transferDecoded(part.body,part.headers.get('content-transfer-encoding')),part.type.parameters.charset);
 return part.type.value==='text/html'?htmlText(text):text;
}
/** A message's parts that are no multipart, in the order they are written. @param {Part} part @returns {Part[]} */
const leavesOf=part=>part.parts?part.parts.flatMap(leavesOf):[part];
/**
 * A part's file name: Content-Disposition's `filename`, or Content-Type's `name`, decoded (RFC 2231, RFC 2047), its
 * folders and its lines left out, at most 256 characters; '' for a part that names none. @param {Part} part
 */
function fileName(part) {
 const named=part.disposition.parameters.filename??part.type.parameters.name??'';
 // A name with no RFC 2231 pieces may still hold encoded words, which a sender's mail app writes in quotes.
 const said=/[^\u0000-\u00ff]/.test(named)?named:headerWords(named);
 const name=said.replace(/\s+/g,' ').split(/[\\/]/).pop()?.trim()??'';
 return [...name].slice(0,longestName).join('');
}
/**
 * A message's files (#1834): each part that is no multipart, is not the text the card or comment takes, and has a file
 * name, inline images among them, in the order they are written, at most `mostFiles`; each with its name, its type (as
 * its sender wrote it) and its bytes. A part with no name is not a file. @param {Buffer|string} message
 * @returns {Array<{name:string,type:string,bytes:Buffer}>}
 */
export function filesOf(message) {
 return filesIn(partOf(rawOf(message)));
}
/** @param {Part} root */
function filesIn(root) {
 const text=textPart(root);
 /** @type {Array<{name:string,type:string,bytes:Buffer}>} */
 const files=[];
 for(const part of leavesOf(root)) {
  if(part===text) continue;
  const name=fileName(part);
  if(!name) continue;
  files.push({name,type:part.type.value,bytes:Buffer.from(transferDecoded(part.body,part.headers.get('content-transfer-encoding')),'latin1')});
  if(files.length>=mostFiles) break;
 }
 return files;
}
/** A message as bytes read one to one (latin1), at most the largest message. @param {Buffer|string} message */
const rawOf=message=>Buffer.isBuffer(message)?message.subarray(0,largestMessage).toString('latin1'):message.slice(0,largestMessage);
/**
 * A header with each quoted string (a display name) emptied to `""`, read in one pass: a pattern for it would read to the
 * header's end from every quote of one left open, and a header written with many would hold the Add-on (#1836). A quote
 * left open is kept with what follows it, as written. @param {string} value
 */
function withoutQuoted(value) {
 let kept='',at=0;
 for(;;) {
  const open=value.indexOf('"',at);
  if(open<0) return kept+value.slice(at);
  let end=open+1;
  while(end<value.length&&value[end]!=='"') end+=value[end]==='\\'?2:1;
  if(end>=value.length) return kept+value.slice(at);
  kept+=`${value.slice(at,open)}""`;
  at=end+1;
 }
}
/**
 * The addresses of an address header (From, To, Cc), lower case: each one's address in angle brackets, or the bare
 * address, with names and comments left out. @param {string} [value]
 */
export function addressesOf(value='') {
 const cleaned=withoutQuoted(value).replace(/\([^()]*\)/g,'');
 return cleaned.split(',').map(one=>{
  const angled=/<([^<>]+)>/.exec(one);
  return (angled?angled[1]:one).trim().toLowerCase();
 }).filter(one=>/^[^\s@<>]+@[^\s@<>]+$/.test(one));
}
/**
 * What a person wrote above what they answer: the text cut at the first quoted line or the line that introduces it
 * ("On … wrote:"), at a signature's mark (`-- `), and trimmed. @param {string} text
 */
export function ownText(text) {
 const lines=text.replace(/\r\n?/g,'\n').split('\n');
 // The line that introduces what is quoted ends in a colon, and is told by the quoted line after it: no pattern runs
 // over a long line from each of its characters (#1836).
 const introduces=(/** @type {string} */ line)=>{ const end=line.trimEnd(); return end.endsWith(':')&&end.trimStart().length>1; };
 const cut=lines.findIndex((line,index)=>/^>/.test(line)||line==='-- '||(/^>/.test(lines[index+1]??'')&&introduces(line))||/^-{2,}\s*Original Message\s*-{2,}$/i.test(line.trim()));
 return (cut<0?lines:lines.slice(0,cut)).join('\n').replace(/\n{3,}/g,'\n\n').trim().slice(0,longestText);
}

/**
 * A message as the Plan board reads it: who it is from (the address of its From), the addresses it was sent to (To and
 * Cc), its subject on one line, the text its sender wrote, its files' names, types and sizes (`filesOf`, in its
 * order), and its key (#1840): null for what is not a message.
 * @param {Buffer|string} message
 * @returns {{from:string,to:string[],subject:string,text:string,files:Array<{name:string,type:string,size:number}>,key:string}|null}
 */
export function readMessage(message) {
 const raw=rawOf(message);
 const {headers}=split(raw);
 // Addresses are read from the headers as written: only a display name is ever encoded (RFC 2047), and one decoded
 // first could pass for an address (#1836).
 const [from]=addressesOf(headers.get('from')??'');
 if(!from) return null;
 const to=[...new Set([...addressesOf(headers.get('to')??''),...addressesOf(headers.get('cc')??'')])];
 const subject=headerWords(headers.get('subject')??'').replace(/\s+/g,' ').trim().slice(0,1000);
 const root=partOf(raw);
 const text=textPart(root);
 // The message's identity (#1840): its Message-ID, angle brackets, spaces and control characters trimmed (a NUL would
 // be refused by the database and retried forever), at most 998 characters; else the SHA-256 of its bytes as they came,
 // so a handover the mail service tries again is the same message.
 const said=(headers.get('message-id')??'').replace(/[<>\s\u0000-\u001f\u007f]/g,'').slice(0,998);
 const key=said||createHash('sha256').update(Buffer.from(raw,'latin1')).digest('hex');
 return {from,to,subject,text:ownText(text?textOf(text):''),files:filesIn(root).map(({name,type,bytes})=>({name,type,size:bytes.length})),key};
}

/**
 * An emailed subject's `@` and `#` words (#1834), read for a card emailed into a board. `@word` is the one person of
 * `people` whose email address's part before its `@`, or whose name with its spaces taken out, is `word`, ignoring
 * case; `#word` each label of `labels` whose name, with `_` read as a space, is `word`, ignoring case, or, for a label
 * with no name, whose colour's name is. Each word that names them is taken out of the name; one that names nobody (or,
 * with `@`, more than one person) stays as written.
 * @param {string} subject
 * @param {{people:Array<{id:string,email:string|null,name:string|null}>,labels:Array<{id:string,name:string,colour:string}>}} board
 * @returns {{name:string,people:string[],labels:string[]}}
 */
export function subjectWords(subject,{people,labels}) {
 /** @type {Set<string>} */
 const named=new Set(), labelled=new Set();
 const kept=subject.split(/\s+/).filter(word=>{
  const said=word.slice(1).toLowerCase();
  if(!said) return true;
  if(word[0]==='@') {
   const found=people.filter(person=>(person.email??'').toLowerCase().split('@')[0]===said||(person.name??'').replace(/\s+/g,'').toLowerCase()===said);
   if(found.length!==1) return true;
   named.add(found[0].id);
   return false;
  }
  if(word[0]==='#') {
   const spaced=said.replace(/_/g,' ');
   const found=labels.filter(label=>label.name?label.name.toLowerCase()===spaced:label.colour===said);
   if(!found.length) return true;
   for(const label of found) labelled.add(label.id);
   return false;
  }
  return true;
 });
 return {name:kept.join(' ').trim(),people:[...named],labels:[...labelled]};
}
