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
 return decoded(value.replace(/(=\?[^?]+\?[BbQq]\?[^?]*\?=)\s+(?==\?)/g,'$1').replace(/=\?([^?*]+)(?:\*[^?]*)?\?([BbQq])\?([^?]*)\?=/g,(_,charset,how,text)=>{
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
/** HTML as plain text: its paragraphs and lines kept, its tags and scripts gone, its entities read. @param {string} html */
function htmlText(html) {
 return html.replace(/<(script|style|head)[\s\S]*?<\/\1\s*>/gi,'').replace(/<br\s*\/?>/gi,'\n').replace(/<\/(p|div|li|tr|h[1-6])\s*>/gi,'\n')
  .replace(/<[^>]*>/g,'').replace(/&nbsp;/g,' ').replace(/&lt;/g,'<').replace(/&gt;/g,'>').replace(/&quot;/g,'"').replace(/&#39;/g,"'")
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
 * The addresses of an address header (From, To, Cc), lower case: each one's address in angle brackets, or the bare
 * address, with names and comments left out. @param {string} [value]
 */
export function addressesOf(value='') {
 const cleaned=value.replace(/"(?:[^"\\]|\\.)*"/g,'""').replace(/\([^()]*\)/g,'');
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
 const cut=lines.findIndex((line,index)=>/^>/.test(line)||line==='-- '||(/\S.*:\s*$/.test(line)&&/^>/.test(lines[index+1]??''))||/^-{2,}\s*Original Message\s*-{2,}$/i.test(line.trim()));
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
