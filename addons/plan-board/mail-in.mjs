import { largestMessage } from './contract.mjs';
// Email in (#1396, spec #1365 story 98): a message the install received, as the install's mail service passed it on whole
// (RFC 5322 with MIME, RFC 2045 to 2047), read for what the Plan board takes from it: who sent it, the addresses it was
// sent to, its subject and its text. Written here with Node's own decoders, as the Add-on's image has nothing beyond Node.
// Its attachments are not read.

/** The longest text a message gives a card's description or a comment. */
const longestText=16384;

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
/** A header's value and its parameters (Content-Type's charset and boundary). @param {string} [value] */
function withParameters(value='') {
 const [first,...rest]=value.split(';');
 /** @type {Record<string,string>} */
 const parameters={};
 for(const part of rest) {
  const equals=part.indexOf('=');
  if(equals>0) parameters[part.slice(0,equals).trim().toLowerCase()]=part.slice(equals+1).trim().replace(/^"(.*)"$/,'$1');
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
 * The text of a message's part: its plain text, or its HTML as plain text when it has none; in a multipart, the first
 * part that has text (of an alternative, the plain one). Null when it has none (an attachment alone).
 * @param {string} raw @param {number} depth
 * @returns {string|null}
 */
function textOf(raw,depth=0) {
 const {headers,body}=split(raw);
 const type=withParameters(headers.get('content-type')||'text/plain');
 const disposition=withParameters(headers.get('content-disposition')).value;
 if(type.value.startsWith('multipart/')) {
  const boundary=type.parameters.boundary;
  if(!boundary||depth>5) return null;
  const parts=body.split(new RegExp(`\\r?\\n?--${boundary.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')}(?:--)?[ \\t]*\\r?\\n?`)).slice(1,-1);
  const texts=parts.map(part=>({part,type:withParameters(split(part).headers.get('content-type')||'text/plain').value}));
  const ordered=type.value==='multipart/alternative'?[...texts.filter(one=>one.type==='text/plain'),...texts.filter(one=>one.type!=='text/plain')]:texts;
  for(const {part} of ordered) { const text=textOf(part,depth+1); if(text!==null) return text; }
  return null;
 }
 if(disposition==='attachment'||(type.value!=='text/plain'&&type.value!=='text/html')) return null;
 const text=decoded(transferDecoded(body,headers.get('content-transfer-encoding')),type.parameters.charset);
 return type.value==='text/html'?htmlText(text):text;
}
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
 * Cc), its subject on one line, and the text its sender wrote; null for what is not a message.
 * @param {Buffer|string} message
 * @returns {{from:string,to:string[],subject:string,text:string}|null}
 */
export function readMessage(message) {
 const raw=Buffer.isBuffer(message)?message.subarray(0,largestMessage).toString('latin1'):message.slice(0,largestMessage);
 const {headers}=split(raw);
 // Addresses are read from the headers as written: only a display name is ever encoded (RFC 2047), and one decoded
 // first could pass for an address (#1836).
 const [from]=addressesOf(headers.get('from')??'');
 if(!from) return null;
 const to=[...new Set([...addressesOf(headers.get('to')??''),...addressesOf(headers.get('cc')??'')])];
 const subject=headerWords(headers.get('subject')??'').replace(/\s+/g,' ').trim().slice(0,1000);
 return {from,to,subject,text:ownText(textOf(raw)??'')};
}
