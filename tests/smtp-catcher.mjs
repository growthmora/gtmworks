import { createServer } from 'node:net';

// A local SMTP catcher for the Plan board's email tests (#1396): it takes every message sent to it, as a sending service
// would, and keeps it here, so no test ever sends mail to a real person. It answers the conversation of RFC 5321 on this
// machine, without TLS (smtp.mjs sends without it to this machine alone), and records each message's sign-in, envelope
// and text. `refuse` makes it refuse the next message's recipient, or (`at` 'auth') its sign-in.

/**
 * @param {{host?:string,port?:number}} [where]
 * @returns {Promise<{port:number,host:string,mails:Array<{user:string,password:string,from:string,to:string[],message:string}>,refuse:(code:number,at?:'recipient'|'auth')=>void,close:()=>Promise<void>}>}
 */
export async function smtpCatcher({host='127.0.0.1',port=0}={}) {
 /** @type {Array<{user:string,password:string,from:string,to:string[],message:string}>} */
 const mails=[];
 let refusing=0, refusingAt='recipient';
 /** @type {Set<import('node:net').Socket>} */
 const open=new Set();
 const server=createServer(socket=>{
  open.add(socket);
  socket.on('close',()=>open.delete(socket));
  socket.on('error',()=>{});
  let held='', inData=false, data=[], user='', password='', from='';
  /** @type {string[]} */
  let to=[];
  const say=(/** @type {string} */ line)=>socket.write(`${line}\r\n`);
  say('220 catcher ESMTP');
  socket.on('data',chunk=>{
   held+=chunk.toString('utf8');
   let end;
   while((end=held.indexOf('\r\n'))>=0) {
    const line=held.slice(0,end);
    held=held.slice(end+2);
    if(inData) {
     if(line==='.') {
      inData=false;
      mails.push({user,password,from,to,message:data.join('\r\n')});
      data=[]; to=[]; from='';
      say('250 taken');
     } else data.push(line.startsWith('..')?line.slice(1):line);
     continue;
    }
    const [verb]=line.split(' ');
    switch(verb.toUpperCase()) {
     case 'EHLO': socket.write('250-catcher\r\n250-AUTH PLAIN\r\n250 8BITMIME\r\n'); break;
     case 'AUTH': {
      const [,,user64='']=line.split(' ');
      [,user='',password='']=Buffer.from(user64,'base64').toString('utf8').split('\0');
      if(refusing&&refusingAt==='auth') { say(`${refusing} wrong password`); refusing=0; } else say('235 signed in');
      break;
     }
     case 'MAIL': from=/<([^>]*)>/.exec(line)?.[1]??''; say('250 ok'); break;
     case 'RCPT': if(refusing&&refusingAt==='recipient') { say(`${refusing} no such mailbox`); refusing=0; } else { to.push(/<([^>]*)>/.exec(line)?.[1]??''); say('250 ok'); } break;
     case 'DATA': inData=true; say('354 go on'); break;
     case 'QUIT': say('221 bye'); socket.end(); break;
     default: say('502 not here');
    }
   }
  });
 });
 await new Promise(resolve=>server.listen(port,host,()=>resolve(undefined)));
 const address=/** @type {import('node:net').AddressInfo} */(server.address());
 return {port:address.port,host,mails,refuse:(code,at='recipient')=>{ refusing=code; refusingAt=at; },close:()=>new Promise(resolve=>{ for(const socket of open) socket.destroy(); server.close(()=>resolve(undefined)); })};
}
