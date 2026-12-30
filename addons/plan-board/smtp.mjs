import { randomBytes } from 'node:crypto';
import { connect as plainConnect, isIP } from 'node:net';
import { connect as tlsConnect } from 'node:tls';

// Email out (#1396, spec #1365 stories 90 and 97): the Plan board's notifications sent by email through the install
// owner's own sending service, over SMTP (RFC 5321), which every sending service answers (Resend, Postmark, Amazon SES,
// Mailgun, a mailbox of the owner's own). The owner sets it once on the server, in .env.install, as PLAN_BOARD_EMAIL_SMTP
// (the service's address with its user and password) and PLAN_BOARD_EMAIL_FROM (the address mail comes from)
// (docs/plan-board-email.md); only the Add-on's container is given them, no screen shows them, and until both are set no
// email is offered. Written here with Node's own modules, as the Add-on's image has nothing beyond Node.

/** Whether a host is this machine: the one place a password may go over SMTP without TLS (a test's local catcher). @param {string} host */
const loopback=host=>host==='localhost'||host==='::1'||/^127\.\d+\.\d+\.\d+$/.test(host);
/** An email address as the Plan board takes one: one line, one @, no spaces or angle brackets. @param {unknown} value */
export const emailAddress=value=>typeof value==='string'&&value.length<=254&&/^[^\s@<>"(),;:\\[\]]+@[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?(?:\.[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?)+$/.test(value)?value:null;

/**
 * The install's sending service, from its settings: where it answers (`smtps://` for TLS from the start, port 465 by
 * default; `smtp://` for STARTTLS, port 587 by default, which a service must offer unless it is this machine), its user
 * and password, and the address mail comes from with its name; null while either is not set or is not well formed,
 * and then no email is offered.
 * @returns {{secure:boolean,host:string,port:number,user:string,password:string,from:{address:string,name:string}}|null}
 */
export function mailSettings(env=process.env) {
 const server=env.PLAN_BOARD_EMAIL_SMTP?.trim(), sender=env.PLAN_BOARD_EMAIL_FROM?.trim();
 if(!server||!sender||/[\r\n]/.test(sender)) return null;
 let url;
 try { url=new URL(server); } catch { return null; }
 if((url.protocol!=='smtp:'&&url.protocol!=='smtps:')||!url.hostname||(url.pathname&&url.pathname!=='/')||url.search) return null;
 const named=/^(.*?)\s*<([^<>]+)>$/.exec(sender);
 const address=emailAddress(named?named[2].trim():sender);
 if(!address) return null;
 const name=named?named[1].replace(/^"|"$/g,'').trim().slice(0,100):'';
 const secure=url.protocol==='smtps:';
 // A user or password written with a broken escape is no setting at all: email stays off, and the Plan board runs (#1836).
 let user,password;
 try { user=decodeURIComponent(url.username); password=decodeURIComponent(url.password); } catch { return null; }
 return {secure,host:url.hostname.replace(/^\[|\]$/g,''),port:Number(url.port)||(secure?465:587),user,password,from:{address,name}};
}

/**
 * A header's text in UTF-8 as RFC 2047 writes it, when it is not plain ASCII: words of at most 75 characters, each on a line of
 * its own and holding whole letters. One word for a long Arabic subject was past that limit, and past the 998 characters a
 * mail server takes in a line. @param {string} text
 */
function headerText(text) {
 if(/^[\x20-\x7e]*$/.test(text)) return text;
 const parts=['']; const most=45;
 for(const letter of text) { if(Buffer.byteLength(parts[parts.length-1]+letter)>most) parts.push(''); parts[parts.length-1]+=letter; }
 return parts.map(part=>`=?UTF-8?B?${Buffer.from(part).toString('base64')}?=`).join('\r\n ');
}
/** Base64 in lines of 76, as MIME writes a body. @param {string} text */
const base64Lines=text=>Buffer.from(text).toString('base64').replace(/.{76}/g,'$&\r\n');
/** Whether a line is gtmworks's own sentence: English, but for the names it holds apart (public/page/note-words.js isolated). @param {string} line */
const ownSentence=line=>{ const said=line.replace(/\u2068[^\u2069]*\u2069/g,''); return !/^\s*>/.test(line)&&/[A-Za-z]/.test(said)&&!/[\u0590-\u08ff]/.test(said); };
/** @param {string} text */
const escaped=text=>text.replace(/[&<>"]/g,character=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'})[character]??character);

/**
 * One email as it is sent (RFC 5322, MIME): from the install's address with its name, to one person, its subject, and its
 * text both plain and as HTML, in English (ADR 0070), each line of the HTML its own paragraph: a sentence left to right,
 * whatever name it starts with, and a person's own words in theirs (a comment quoted in Arabic reads right to left) and each address in it a link.
 * @param {{from:{address:string,name:string},to:string,subject:string,text:string,date?:Date}} mail @returns {string}
 */
export function composeMail({from,to,subject,text,date=new Date()}) {
 const boundary=`plan-board-${randomBytes(12).toString('hex')}`;
 const lines=text.split('\n').map(line=>line?`<p dir="${ownSentence(line)?'ltr':'auto'}" style="margin:0 0 8px">${escaped(line).replace(/https?:\/\/[^\s<>"]+/g,address=>`<a href="${address}">${address}</a>`)}</p>`:'');
 const html=`<!doctype html><html lang="en"><body style="font-family:sans-serif">${lines.join('')}</body></html>`;
 return [
  `From: ${from.name?`${headerText(from.name)} `:''}<${from.address}>`,
  `To: <${to}>`,
  `Subject: ${headerText([...subject.replace(/[\r\n]+/g,' ')].slice(0,250).join(''))}`,
  `Date: ${date.toUTCString().replace('GMT','+0000')}`,
  `Message-ID: <${randomBytes(16).toString('hex')}@${from.address.split('@')[1]}>`,
  'MIME-Version: 1.0',
  // Told apart from a person's own mail: an automatic message, which a mailbox does not answer with its own.
  'Auto-Submitted: auto-generated',
  'Content-Language: en',
  `Content-Type: multipart/alternative; boundary="${boundary}"`,
  '',
  `--${boundary}`,'Content-Type: text/plain; charset=utf-8','Content-Transfer-Encoding: base64','',base64Lines(text),
  `--${boundary}`,'Content-Type: text/html; charset=utf-8','Content-Transfer-Encoding: base64','',base64Lines(html),
  `--${boundary}--`,'',
 ].join('\r\n');
}

/**
 * An SMTP conversation's replies (RFC 5321 section 4.2): each reply, its code and its lines, as they come.
 * @param {import('node:net').Socket} socket
 */
function replies(socket) {
 let held='';
 /** @type {string[]} */
 let lines=[];
 /** @type {Array<{code:number,lines:string[]}>} */
 const waiting=[];
 /** @type {Array<{resolve:(reply:{code:number,lines:string[]})=>void,reject:(error:Error)=>void}>} */
 const asked=[];
 /** @type {Error|null} */
 let failed=null;
 const onData=(/** @type {Buffer} */ chunk)=>{
  held+=chunk.toString('utf8');
  if(held.length>65536) return fail(new Error('The sending service\'s reply is too long.'));
  let end;
  while((end=held.indexOf('\n'))>=0) {
   const line=held.slice(0,end).replace(/\r$/,'');
   held=held.slice(end+1);
   const reply=/^(\d{3})([ -])(.*)$/.exec(line);
   if(!reply) return fail(new Error('The sending service answered what is not SMTP.'));
   lines.push(reply[3]);
   if(reply[2]===' ') {
    const done={code:Number(reply[1]),lines};
    lines=[];
    const next=asked.shift();
    if(next) next.resolve(done); else waiting.push(done);
   }
  }
 };
 const fail=(/** @type {Error} */ error)=>{ failed??=error; for(const next of asked.splice(0)) next.reject(failed); socket.destroy(); };
 const listen=(/** @type {import('node:net').Socket} */ on)=>{
  on.on('data',onData);
  on.on('error',fail);
  on.on('close',()=>fail(new Error('The sending service closed the connection.')));
 };
 listen(socket);
 return {
  /** @returns {Promise<{code:number,lines:string[]}>} */
  next:()=>{ const ready=waiting.shift(); if(ready) return Promise.resolve(ready); if(failed) return Promise.reject(failed); return new Promise((resolve,reject)=>asked.push({resolve,reject})); },
  /** The same conversation on another socket (after STARTTLS). @param {import('node:net').Socket} upgraded */
  move:upgraded=>{ socket.removeListener('data',onData); socket.removeAllListeners('close'); socket.removeAllListeners('error'); socket=upgraded; listen(upgraded); },
 };
}

/**
 * The sending service's refusal: its code, and at which step, the service's own (connecting, signing in, the sender), the
 * recipient's, or the message's. Only a lasting (5xx) refusal of the recipient or the message is the email's for good;
 * one of the service (a wrong password) is the install's to correct, and the email is sent once it is (#1836).
 */
export class Refusal extends Error {
 /** @param {number} code @param {'service'|'recipient'|'message'} stage @param {string} said */
 constructor(code,stage,said) { super(`The sending service refused at the ${stage} step: ${code} ${said}`); this.code=code; this.stage=stage; }
 get lasting() { return this.code>=500&&this.code<600&&this.stage!=='service'; }
}
/**
 * One email sent through the install's sending service: the conversation of RFC 5321, over TLS from the start
 * (`smtps://`) or after STARTTLS (RFC 3207), which is refused to go on without unless the service is this machine; signed
 * in with AUTH PLAIN (RFC 4616) when the settings name a user. It resolves once the service has taken the message, and
 * rejects with the service's own words otherwise.
 * @param {NonNullable<ReturnType<typeof mailSettings>>} settings @param {{to:string,message:string}} mail
 * @param {{timeout?:number,plain?:(to:{host:string,port:number})=>import('node:net').Socket}} [options] `plain`: how a connection
 * without TLS is opened, net's own unless a test reaches its catcher another way
 */
export async function sendMail(settings,{to,message},{timeout=30000,plain=plainConnect}={}) {
 if(!emailAddress(to)) throw new Error('Not an email address.');
 const servername=isIP(settings.host)?undefined:settings.host;
 /** @type {import('node:net').Socket} */
 let socket=settings.secure?tlsConnect({host:settings.host,port:settings.port,servername}):plain({host:settings.host,port:settings.port});
 socket.setTimeout(timeout,()=>socket.destroy(new Error('The sending service did not answer in time.')));
 const conversation=replies(socket);
 /** One command and its reply, which must have one of the codes. @param {string|null} line @param {number[]} codes */
 const say=async(line,codes,stage=/** @type {'service'|'recipient'|'message'} */('service'))=>{
  if(line!==null) socket.write(`${line}\r\n`);
  const reply=await conversation.next();
  if(!codes.includes(reply.code)) throw new Refusal(reply.code,stage,reply.lines.join(' ').slice(0,300));
  return reply;
 };
 try {
  await say(null,[220]);
  const helo=`EHLO ${settings.from.address.split('@')[1]}`;
  let offered=await say(helo,[250]);
  if(!settings.secure) {
   if(offered.lines.some(line=>/^STARTTLS\b/i.test(line))) {
    await say('STARTTLS',[220]);
    const upgraded=tlsConnect({socket,servername});
    upgraded.setTimeout(timeout,()=>upgraded.destroy(new Error('The sending service did not answer in time.')));
    conversation.move(upgraded);
    socket=upgraded;
    await new Promise((resolve,reject)=>{ upgraded.once('secureConnect',resolve); upgraded.once('error',reject); });
    offered=await say(helo,[250]);
   } else if(!loopback(settings.host)) throw new Error('The sending service offers no TLS.');
  }
  if(settings.user) await say(`AUTH PLAIN ${Buffer.from(`\0${settings.user}\0${settings.password}`).toString('base64')}`,[235]);
  await say(`MAIL FROM:<${settings.from.address}>`,[250]);
  await say(`RCPT TO:<${to}>`,[250,251],'recipient');
  await say('DATA',[354],'message');
  // Each line that starts with a dot gets another (section 4.5.2), and the message ends with a line of one dot.
  socket.write(`${message.replace(/\r?\n/g,'\r\n').replace(/^\./gm,'..')}${message.endsWith('\n')?'':'\r\n'}.\r\n`);
  await say(null,[250],'message');
  socket.write('QUIT\r\n');
 } finally {
  socket.end();
  socket.destroySoon?.();
 }
}
