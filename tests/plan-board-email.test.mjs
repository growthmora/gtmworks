import { test } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes, randomUUID } from 'node:crypto';
import { connect } from 'node:net';
import { cardEmail, planBoardServer } from '../addons/plan-board/app.mjs';
import { largestMessage } from '../addons/plan-board/contract.mjs';
import { mailOut, notesMail } from '../addons/plan-board/mail-out.mjs';
import { Refused } from '../addons/plan-board/refused.mjs';
import { composeMail, emailAddress, mailSettings, sendMail } from '../addons/plan-board/smtp.mjs';
import { addressesOf, filesOf, headerWords, mostFiles, ownText, readMessage } from '../addons/plan-board/mail-in.mjs';
import { cardWords } from '../addons/plan-board/public/card-words.mjs';
import { planBoardEmailIn } from '../lib/plan-board-email.mjs';
import { smtpCatcher } from './smtp-catcher.mjs';

// The Plan board's email (#1396) as the Add-on's own modules write, send and read it, without a database: the install's
// sending service is read from its settings and is off until both are set; an email is sent over SMTP to a local catcher,
// never to a real person, in English, each line in its own words' direction (ADR 0070); and a message the install received is read for its
// sender, its addresses, its subject and what its sender wrote. Who is mailed of what, and what a message makes on a
// board, is proved on the real database through gtmworks's gate (tests/plan-board-email.spec.ts).

test('the sending service is off until its address and the sender are both set, and goes over TLS unless it is this machine',()=>{
 assert.equal(mailSettings({}),null);
 assert.equal(mailSettings({PLAN_BOARD_EMAIL_SMTP:'smtps://resend:re_key@smtp.resend.com'}),null);
 assert.equal(mailSettings({PLAN_BOARD_EMAIL_FROM:'plan@example.com'}),null);
 assert.equal(mailSettings({PLAN_BOARD_EMAIL_SMTP:'https://smtp.example.com',PLAN_BOARD_EMAIL_FROM:'plan@example.com'}),null);
 assert.equal(mailSettings({PLAN_BOARD_EMAIL_SMTP:'smtp://smtp.example.com',PLAN_BOARD_EMAIL_FROM:'not an address'}),null);
 assert.deepEqual(mailSettings({PLAN_BOARD_EMAIL_SMTP:'smtps://resend:re%2Fkey@smtp.resend.com',PLAN_BOARD_EMAIL_FROM:'"RS plan" <plan@example.com>'}),
  {secure:true,host:'smtp.resend.com',port:465,user:'resend',password:'re/key',from:{address:'plan@example.com',name:'RS plan'}});
 assert.deepEqual(mailSettings({PLAN_BOARD_EMAIL_SMTP:'smtp://127.0.0.1:2525',PLAN_BOARD_EMAIL_FROM:'plan@example.com'}),
  {secure:false,host:'127.0.0.1',port:2525,user:'',password:'',from:{address:'plan@example.com',name:''}});
 assert.equal(emailAddress('delivered@resend.dev'),'delivered@resend.dev');
 assert.equal(emailAddress('a b@example.com'),null);
 assert.equal(emailAddress('<x>@example.com'),null);
});

test('an email is sent over SMTP to the catcher, signed in, in English, and read back as it was written',async()=>{
 const catcher=await smtpCatcher();
 try {
  const settings=mailSettings({PLAN_BOARD_EMAIL_SMTP:`smtp://plan:p%40ss@127.0.0.1:${catcher.port}`,PLAN_BOARD_EMAIL_FROM:'خطة RS <plan@example.com>'});
  assert.ok(settings);
  const text='سارة علّقت على Brief\nhttps://gtm.example.com/c/rs/plan/c/1\n.a line that starts with a dot';
  const message=composeMail({from:settings.from,to:'delivered@resend.dev',subject:'إشعار جديد',text,date:new Date('2026-12-06T10:00:00Z')});
  await sendMail(settings,{to:'delivered@resend.dev',message});
  assert.equal(catcher.mails.length,1);
  const [mail]=catcher.mails;
  assert.deepEqual({user:mail.user,password:mail.password,from:mail.from,to:mail.to},{user:'plan',password:'p@ss',from:'plan@example.com',to:['delivered@resend.dev']});
  assert.match(mail.message,/^Date: Sun, 06 Dec 2026 10:00:00 \+0000$/m);
  assert.match(mail.message,/^Auto-Submitted: auto-generated$/m);
  // The catcher's copy reads back as it was written: its subject and sender's name in UTF-8, its text whole, its
  // Message-ID its key (#1840).
  const {key,...read}=readMessage(mail.message);
  assert.match(key,/^[0-9a-f]{32}@example\.com$/);
  assert.deepEqual(read,{from:'plan@example.com',to:['delivered@resend.dev'],subject:'إشعار جديد',text,files:[]});
  // Its HTML is English, each line in its own words' direction (an Arabic comment reads right to left), each address a link.
  const html=Buffer.from(mail.message.split('Content-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split('\r\n--')[0].replace(/\r\n/g,''),'base64').toString('utf8');
  assert.match(html,/<html lang="en"><body style="font-family:sans-serif"><p dir="auto"/);
  assert.match(mail.message,/^Content-Language: en$/m);
  assert.match(html,/<a href="https:\/\/gtm.example.com\/c\/rs\/plan\/c\/1">/);
  assert.match(headerWords(/^From: (.*)$/m.exec(mail.message)?.[1]??''),/^خطة RS <plan@example.com>$/);
  // A recipient the service refuses is a refusal, in its words.
  catcher.refuse(550);
  await assert.rejects(sendMail(settings,{to:'delivered@resend.dev',message}),{name:'Error',code:550,stage:'recipient',message:'The sending service refused at the recipient step: 550 no such mailbox'});
 } finally { await catcher.close(); }
});

test('a sending service written with a broken escape is no setting, and email stays off',()=>{
 assert.equal(mailSettings({PLAN_BOARD_EMAIL_SMTP:'smtps://user:pa%ZZss@smtp.example.com',PLAN_BOARD_EMAIL_FROM:'plan@example.com'}),null);
 assert.equal(mailSettings({PLAN_BOARD_EMAIL_SMTP:'smtps://resend:re%2Fkey@smtp.example.com',PLAN_BOARD_EMAIL_FROM:'plan@example.com'})?.password,'re/key');
});

test('a password never goes without TLS to a sending service that is not this machine',async()=>{
 // A service named as another host, which offers no STARTTLS: the connection reaches this test's catcher, as a network
 // between would, and the password is not sent.
 const catcher=await smtpCatcher();
 try {
  const settings=mailSettings({PLAN_BOARD_EMAIL_SMTP:'smtp://plan:secret@mail.example.invalid:2525',PLAN_BOARD_EMAIL_FROM:'plan@example.com'});
  assert.ok(settings);
  /** @type {string[]} */
  const asked=[];
  const plain=(/** @type {{host:string,port:number}} */ to)=>{ asked.push(`${to.host}:${to.port}`); return connect({host:'127.0.0.1',port:catcher.port}); };
  await assert.rejects(sendMail(settings,{to:'delivered@resend.dev',message:'Subject: x\r\n\r\nx'},{plain}),/offers no TLS/);
  assert.deepEqual(asked,['mail.example.invalid:2525']);
  assert.equal(catcher.mails.length,0);
 } finally { await catcher.close(); }
});

test('a message received is read for its sender, its addresses, its subject and what its sender wrote',()=>{
 assert.deepEqual(addressesOf('"Lee, Sara" <Sara@Example.com>, omar@example.com (Omar), Team: ;'),['sara@example.com','omar@example.com']);
 // An encoded display name is never an address: the sender is the mailbox written in angle brackets.
 assert.equal(readMessage('From: =?UTF-8?Q?=3Cvictim=40example.com=3E?= <stranger@example.com>\r\nTo: abc@in.example.com\r\n\r\nx')?.from,'stranger@example.com');
 assert.equal(readMessage('From: =?UTF-8?Q?victim=40example.com?=\r\nTo: abc@in.example.com\r\n\r\nx'),null);
 // A plain message, with no Message-ID: its key is the digest of its bytes (#1840).
 const plain='From: Sara <sara@example.com>\r\nTo: abc@in.example.com\r\nSubject: New idea\r\n\r\nWrite the brief.\r\n';
 const {key:plainKey,...plainSaid}=readMessage(plain);
 assert.match(plainKey,/^[0-9a-f]{64}$/);
 assert.deepEqual(plainSaid,{from:'sara@example.com',to:['abc@in.example.com'],subject:'New idea',text:'Write the brief.',files:[]});
 // A multipart one, alternative plain and HTML in quoted-printable, with an attachment, its subject in encoded words over
 // two lines, Cc'd: the plain text, its quoted answer and signature left out.
 const multipart=[
  'From: =?UTF-8?B?2LPYp9ix2Kk=?= <sara@example.com>','To: one@in.example.com','Cc: "Two" <two@in.example.com>',
  'Subject: =?UTF-8?Q?=D9=81=D9=83=D8=B1=D8=A9?=','  =?UTF-8?Q?_=D8=AC=D8=AF=D9=8A=D8=AF=D8=A9?=',
  'Content-Type: multipart/mixed; boundary="outer"','','--outer','Content-Type: multipart/alternative; boundary=inner','',
  '--inner','Content-Type: text/html; charset=utf-8','','<p>HTML</p>','--inner','Content-Type: text/plain; charset=utf-8',
  'Content-Transfer-Encoding: quoted-printable','','=D8=A7=D9=83=D8=AA=D8=A8 the brief, it is a long line that goes =','on.','',
  'On Sun, Dec 6, 2026, Omar wrote:','> Earlier','--inner--','--outer','Content-Type: application/pdf','Content-Disposition: attachment; filename=a.pdf',
  'Content-Transfer-Encoding: base64','','JVBERi0=','--outer--',''].join('\r\n');
 const {key:multipartKey,...multipartSaid}=readMessage(multipart);
 assert.match(multipartKey,/^[0-9a-f]{64}$/);
 assert.deepEqual(multipartSaid,{from:'sara@example.com',to:['one@in.example.com','two@in.example.com'],subject:'فكرة جديدة',
  text:'اكتب the brief, it is a long line that goes on.',files:[{name:'a.pdf',type:'application/pdf',size:5}]});
 // HTML alone is read as its text; a body in another charset is decoded in it.
 assert.equal(readMessage('From: a@example.com\r\nContent-Type: text/html\r\n\r\n<p>One &amp; two</p><script>x()</script><p>Three</p>')?.text,'One & two\nThree');
 assert.equal(readMessage(Buffer.from('From: a@example.com\r\nContent-Type: text/plain; charset=iso-8859-1\r\n\r\ncaf\xe9','latin1'))?.text,'café');
 // A numbered character beyond Unicode is left as it was written, not a reason to fail the message (#1836).
 assert.equal(readMessage('From: a@example.com\r\nContent-Type: text/html\r\n\r\n<p>A &#9999999; and &#233;</p>')?.text,'A &#9999999; and é');
 // No sender, no message.
 assert.equal(readMessage('Subject: nobody\r\n\r\nx'),null);
 assert.equal(ownText('Mine\n-- \nSara\nPhone'),'Mine');
});

test('a message\'s key is its Message-ID, angle brackets and spaces trimmed, or else the digest of its bytes (#1840)',()=>{
 const head='From: sara@example.com\r\nTo: abc@in.example.com\r\n';
 const key=message=>readMessage(message)?.key;
 assert.equal(key(`${head}Message-ID: <one@example.com>\r\n\r\nx`),'one@example.com');
 assert.equal(key(`${head}Message-ID: < a b >\r\n\r\nx`),'ab');
 // A control character, a NUL among them, is no key: the database refuses a NUL, and a message would then retry forever.
 assert.equal(key(`${head}Message-ID: <a\u0000b\u0001c\u007f@example.com>\r\n\r\nx`),'abc@example.com');
 assert.match(key(`${head}Message-ID: <\u0000\u0001>\r\n\r\nx`)??'',/^[0-9a-f]{64}$/);
 // At most 998 characters.
 assert.equal(key(`${head}Message-ID: <${'a'.repeat(1200)}@example.com>\r\n\r\nx`)?.length,998);
 // No Message-ID: the SHA-256 of the message's bytes as they came; the same bytes are the same key, one byte more another.
 assert.match(key(`${head}\r\nx`)??'',/^[0-9a-f]{64}$/);
 assert.equal(key(`${head}\r\nx`),key(`${head}\r\nx`));
 assert.notEqual(key(`${head}\r\nx`),key(`${head}\r\nx!`));
 assert.notEqual(key(`${head}Message-ID: <one@example.com>\r\n\r\nx`),key(`${head}Message-ID: <two@example.com>\r\n\r\nx`));
});

test('a message\'s files are each named part but its text, inline images too, their names decoded (#1834)',()=>{
 const png=Buffer.from('89504e470d0a1a0a0000000d49484452','hex');
 const message=[
  'From: sara@example.com','To: one@in.example.com','Subject: Files','Content-Type: multipart/mixed; boundary="b"','',
  '--b','Content-Type: multipart/related; boundary="r"','',
  '--r','Content-Type: text/html; charset=utf-8','','<p>See <img src="cid:logo"></p>',
  // An inline image, named by its type's `name`.
  '--r','Content-Type: image/png; name="logo.png"','Content-Disposition: inline','Content-ID: <logo>','Content-Transfer-Encoding: base64','',png.toString('base64'),'--r--',
  // A name in RFC 2231 pieces, in UTF-8, with a `;` in a quoted parameter before it.
  '--b','Content-Type: application/pdf; x-note="a; b"',"Content-Disposition: attachment; filename*0*=utf-8''%D8%AE%D8%B7%D8%A9; filename*1=\"-v2.pdf\"",'Content-Transfer-Encoding: base64','',Buffer.from('%PDF-1').toString('base64'),
  // A name in encoded words (RFC 2047), behind a folder the sender's machine wrote.
  '--b','Content-Type: text/plain; name="=?UTF-8?B?2YXZhNin2K3YuNin2Kou?= notes.txt"','Content-Disposition: attachment','','Notes, as a file',
  // A part with no name is no file, and the text is not one.
  '--b','Content-Type: application/octet-stream','Content-Transfer-Encoding: base64','',Buffer.from('nameless').toString('base64'),
  '--b','Content-Type: application/zip','Content-Disposition: attachment; filename="C:\\\\Users\\\\sara\\\\brief.zip"','','PK',
  '--b--',''].join('\r\n');
 const files=filesOf(message);
 assert.deepEqual(files.map(({name,type})=>({name,type})),[{name:'logo.png',type:'image/png'},{name:'خطة-v2.pdf',type:'application/pdf'},
  {name:'ملاحظات. notes.txt',type:'text/plain'},{name:'brief.zip',type:'application/zip'}]);
 assert.deepEqual(files[0].bytes,png);
 assert.equal(files[1].bytes.toString(),'%PDF-1');
 assert.equal(files[2].bytes.toString(),'Notes, as a file');
 // The reader says the same files, by their names, types and sizes, and the HTML is the text.
 const read=readMessage(message);
 assert.equal(read?.text,'See');
 assert.deepEqual(read?.files,files.map(({name,type,bytes})=>({name,type,size:bytes.length})));
 // At most `mostFiles` of one message are read.
 const many=['From: a@example.com','Content-Type: multipart/mixed; boundary=m','','--m','','text',
  ...Array.from({length:mostFiles+5},(_,index)=>['--m',`Content-Disposition: attachment; filename=f${index}.txt`,'',`${index}`]).flat(),'--m--',''].join('\r\n');
 assert.equal(filesOf(many).length,mostFiles);
 assert.equal(filesOf(many).at(-1)?.name,`f${mostFiles-1}.txt`);
});

test('an emailed subject\'s @ names one person of the board and # its labels, taken out of the name; a word that names nobody stays (#1834)',()=>{
 const sara='20000000-0000-4000-8000-000000000001', omar='20000000-0000-4000-8000-000000000002', sam='20000000-0000-4000-8000-000000000003';
 const board={
  people:[{id:sara,email:'Sara@example.com',name:'Sara Ali'},{id:omar,email:'omar@example.com',name:'Omar'},{id:sam,email:'sam@other.example.com',name:'Omar'}],
  labels:[{id:'l1',name:'Urgent',colour:'red'},{id:'l2',name:'Needs review',colour:'blue'},{id:'l3',name:'',colour:'green_subtle'}],
 };
 assert.deepEqual(cardWords('Launch plan @sara #urgent',board),{name:'Launch plan',people:[sara],labels:['l1']});
 assert.deepEqual(cardWords('Launch plan @nobody #nothing',board),{name:'Launch plan @nobody #nothing',people:[],labels:[]});
 // By a name with its spaces out, a label's name with `_` for its spaces, an unnamed label's colour; any case.
 assert.deepEqual(cardWords('@SARAALI Brief #needs_review #Green_Subtle',board),{name:'Brief',people:[sara],labels:['l2','l3']});
 // `@omar` is one person's address and another's name: more than one, so it stays. A bare `@` or `#` stays too, and an
 // address in the subject is no `@` word.
 assert.deepEqual(cardWords('Ask @omar about # and sara@example.com',board),{name:'Ask @omar about # and sara@example.com',people:[],labels:[]});
 // A subject of words alone leaves an empty name, which the text's first line takes (store/email.mjs).
 assert.deepEqual(cardWords('@sara #urgent',board),{name:'',people:[sara],labels:['l1']});
});

test('a first name that is one person\'s of the board names them, only when no address and no whole name does (#5456)',()=>{
 const jonah='20000000-0000-4000-8000-000000000011', other='20000000-0000-4000-8000-000000000012', mona='20000000-0000-4000-8000-000000000013';
 const people=[{id:jonah,email:'jr@example.com',name:' Jonah Reed'},{id:mona,email:'mona@example.com',name:'Mona Said'}];
 assert.deepEqual(cardWords('@JONAH Brief the printer',{people,labels:[]}),{name:'Brief the printer',people:[jonah],labels:[]});
 // Two of that first name: it stays as written, and the whole name or the address still names one.
 const two={people:[...people,{id:other,email:'jk@example.com',name:'Jonah Kale'}],labels:[]};
 assert.deepEqual(cardWords('@jonah Brief',two),{name:'@jonah Brief',people:[],labels:[]});
 assert.deepEqual(cardWords('@jonahkale @jr Brief',two),{name:'Brief',people:[other,jonah],labels:[]});
 // A word that is one person's address is theirs, not the one whose first name it is.
 assert.deepEqual(cardWords('@mona Brief',{people:[...people,{id:other,email:'mona.k@example.com',name:'Kale'},{id:jonah,email:'kale@example.com',name:'Jonah'}],labels:[]}).people,[mona]);
 assert.deepEqual(cardWords('@jonah Brief',{people:[{id:jonah,email:'x@example.com',name:'Jonah Reed'},{id:other,email:'jonah@example.com',name:'Sam Poe'}],labels:[]}).people,[other]);
 // One that is several people's addresses stays, though one of them alone has it as a first name.
 assert.deepEqual(cardWords('@sam Brief',{people:[{id:jonah,email:'sam@one.example.com',name:'Sam Reed'},{id:other,email:'sam@two.example.com',name:'Poe'}],labels:[]}),{name:'@sam Brief',people:[],labels:[]});
 // A person with no name is named by their address alone.
 assert.deepEqual(cardWords('@nobody Brief',{people:[{id:jonah,email:'x@example.com',name:null}],labels:[]}).people,[]);
});

test('a message of 1 MiB written to be slow to read is read in well under a second (#1836)',()=>{
 const head='From: a@example.com\r\nTo: nobody@in.example.com\r\n';
 const html=`${head}Content-Type: text/html\r\n\r\n`;
 for(const body of [html+'<script'.repeat(150000),html+'<'.repeat(1000000),`${head}\r\n`+'a:'.repeat(500000),
  // A quoted name left open, its quotes escaped, in each address header; a Subject of NUL bytes (round 3).
  `From: "${'\\"'.repeat(170000)}\r\nTo: "${'\\"'.repeat(170000)}\r\nCc: "${'\\"'.repeat(150000)}\r\n\r\nx`,
  // 75,000 repeated continuation parameters: appended in place and bounded, never copied n² (#1834 review).
  `From: a@example.com\r\nContent-Type: text/plain; ${'filename*0*=x; '.repeat(75000)}charset=utf-8\r\n\r\nx`,
  `From: a@example.com\r\nSubject: =?utf-8?q?a?= ${'\u0000'.repeat(1000000)}\r\n\r\nx`]) {
  // This process's own processor time: what else runs on the machine meanwhile is no part of what the message costs.
  const began=process.cpuUsage();
  readMessage(body);
  const spent=process.cpuUsage(began),took=(spent.user+spent.system)/1000;
  assert.ok(took<1000,`read in ${Math.round(took)} ms`);
 }
});

test('a message received reaches the Add-on only through the gate, at a board\'s or a card\'s address of the receiving domain',async()=>{
 const key=randomBytes(32).toString('hex');
 const card='70000000-0000-4000-8000-0000000000aa', person='20000000-0000-4000-8000-000000000002';
 /** @type {Array<[unknown,unknown]>} */
 const asked=[];
 const store={boards:async()=>[],board:async()=>null,make:async()=>null,emailIn:async(to,message)=>{
  asked.push([to,message]);
  if(to.token==='aaaaaaaaaaaaaaaaaaaaaaaa') throw new Refused(422,'unknownSender');
  return to.token?{card}:{comment:'c',card:to.card};
 }};
 const server=planBoardServer({key,store});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const port=/** @type {import('node:net').AddressInfo} */(server.address()).port;
 const post=(body,headers={})=>fetch(`http://127.0.0.1:${port}/email-in`,{method:'POST',body,headers:{'x-gtmworks-gate':key,'x-gtmworks-receiving':'in.example.com',...headers}});
 const message=to=>`From: Sara <SARA@example.com>\r\nTo: ${to}\r\nSubject: Idea\r\n\r\nWrite it.`;
 try {
  // Without the gate's key, or with no receiving domain, it is the missing page and the store is not asked.
  assert.equal((await post(message('x@in.example.com'),{'x-gtmworks-gate':randomBytes(32).toString('hex')})).status,404);
  assert.equal((await post(message('x@in.example.com'),{'x-gtmworks-receiving':''})).status,404);
  // A request the gate passes on for a person names their Company and their Role: never a message handed over (#1836).
  for(const named of [{'x-gtmworks-company':'10000000-0000-0000-0000-000000000001'},{'x-gtmworks-person':person},{'x-gtmworks-role':'contributor'}])
   assert.equal((await post(message('bbbbbbbbbbbbbbbbbbbbbbbb@in.example.com'),named)).status,404);
  assert.equal(asked.length,0);
  // A board's address: the store is asked with its token and the message as read, with its key (#1840).
  const board=await post(message('bbbbbbbbbbbbbbbbbbbbbbbb@in.example.com'));
  assert.equal(board.status,201);
  const [boardTo,boardMessage]=asked.pop();
  assert.deepEqual(boardTo,{token:'bbbbbbbbbbbbbbbbbbbbbbbb'});
  const {key:boardKey,...boardSaid}=boardMessage;
  assert.match(boardKey,/^[0-9a-f]{64}$/);
  assert.deepEqual(boardSaid,{from:'sara@example.com',to:['bbbbbbbbbbbbbbbbbbbbbbbb@in.example.com'],subject:'Idea',text:'Write it.',files:[]});
  // A person's address for a card, with the install key's mark, here delivered by the envelope alone (Bcc): the store is
  // asked with the card's id and the person's. One with another mark, or at another domain, is nobody's.
  const address=cardEmail(key,'in.example.com',card,person);
  assert.equal(address.split('@')[0].length,64);
  assert.equal((await post(message('someone@example.com'),{'x-gtmworks-mail-to':address})).status,201);
  assert.deepEqual(asked.pop()?.[0],{card,person});
  assert.equal((await post(message(cardEmail(randomBytes(32).toString('hex'),'in.example.com',card,person)))).status,404);
  assert.equal((await post(message(address.replace('in.example.com','other.example.com')))).status,404);
  assert.equal(asked.length,0);
  // A sender the address does not take is dropped: answered as taken (202), so the mail service sends nothing back.
  const refused=await post(message('aaaaaaaaaaaaaaaaaaaaaaaa@in.example.com'));
  assert.deepEqual([refused.status,await refused.json()],[202,{dropped:'unknownSender'}]);
  // What is not a message.
  assert.equal((await post('no head at all')).status,400);
 } finally { server.closeAllConnections(); server.close(); }
});

test('a message\'s files are stored in the Company it would be written in, handed over by their places, and deleted on a refusal; a 9 MiB file passes, a message over the limit is 413 (#1834)',async()=>{
 const key=randomBytes(32).toString('hex'), secret=randomBytes(32).toString('hex');
 const company='10000000-0000-4000-8000-000000000001', address='bbbbbbbbbbbbbbbbbbbbbbbb@in.example.com';
 const png=Buffer.from('89504e470d0a1a0a0000000d49484452','hex');
 /** @type {Array<{company:string,id:string,size:number,type:string}>} */
 const stored=[], forgotten=[];
 /** @type {Array<[string,unknown,any]>} */
 const asked=[];
 const store={
  boards:async()=>[],board:async()=>null,make:async()=>null,
  emailWhere:async(to,message)=>{ asked.push(['where',to,message]); return {company,to}; },
  emailIn:async(to,message)=>{
   asked.push(['in',to,message]);
   if(message.subject==='Refuse') throw new Refused(404,'noSuchAddress');
   return {card:'70000000-0000-4000-8000-0000000000aa'};
  },
 };
 const server=planBoardServer({key,store});
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
 const port=/** @type {import('node:net').AddressInfo} */(server.address()).port;
 const env={PLAN_BOARD_RECEIVING_DOMAIN:'in.example.com',PLAN_BOARD_RECEIVING_SECRET:secret,
  PLAN_BOARD_ADDRESS:`http://127.0.0.1:${port}`,PLAN_BOARD_KEY:key};
 // The storage as the gate takes it: each stream read whole, a new id, nothing in a bucket; a refusal deletes by id.
 const keep=async(/** @type {string} */ company,/** @type {ReadableStream<Uint8Array>|null} */ body,/** @type {string} */ type)=>{
  const parts=[];
  let size=0;
  if(body) for await (const part of body) { parts.push(Buffer.from(part)); size+=part.length; }
  const one={company,id:randomUUID(),size,type};
  stored.push(one);
  return /** @type {const} */({id:one.id,size,type});
 };
 const forget=async(/** @type {string} */ _company,/** @type {string[]} */ ids)=>{ forgotten.push(...ids); };
 const deliver=(raw)=>planBoardEmailIn(new Request('http://install/api/plan-board-email',{method:'POST',
  headers:{authorization:`Bearer ${secret}`,'content-type':'message/rfc822'},body:raw}),{env,store:keep,forget});
 const message=(subject,...files)=>['From: Sara <sara@example.com>',`To: ${address}`,`Subject: ${subject}`,'Content-Type: multipart/mixed; boundary="b"','',
  '--b','Content-Type: text/plain; charset=utf-8','','Two files.',...files.flat(),'--b--',''].join('\r\n');
 const named=(name,type,bytes)=>['--b',`Content-Type: ${type}; name="${name}"`,`Content-Disposition: attachment; filename="${name}"`,
  'Content-Transfer-Encoding: base64','',Buffer.from(bytes).toString('base64')];
 try {
  // The gate asks the Add-on with the message's head alone, then stores each file in the Company it answered, and hands
  // the whole message over naming each by its place among the message's files.
  const saidOf=(/** @type {any} */ handed)=>{ const said={...handed}; delete said.key; return said; };
  const two=await deliver(message('Files',named('notes.txt','text/plain','hello'),named('logo.png','image/png',png)));
  assert.equal(two.status,201);
  assert.deepEqual(asked[0].slice(0,2),['where',{token:'bbbbbbbbbbbbbbbbbbbbbbbb'}]);
  assert.deepEqual(saidOf(asked[0][2]),{from:'sara@example.com',to:[address],subject:'Files',text:'',files:[]});
  assert.match(asked[0][2].key,/^[0-9a-f]{64}$/);
  assert.deepEqual(stored.map(({company,type,size})=>({company,type,size})),[{company,type:'text/plain',size:5},{company,type:'image/png',size:png.length}]);
  assert.deepEqual(asked[1].slice(0,2),['in',{token:'bbbbbbbbbbbbbbbbbbbbbbbb'}]);
  assert.deepEqual(saidOf(asked[1][2]),{from:'sara@example.com',to:[address],subject:'Files',text:'Two files.',files:[
   {stored:{id:stored[0].id,size:5,type:'text/plain'},name:'notes.txt'},
   {stored:{id:stored[1].id,size:png.length,type:'image/png'},name:'logo.png'}]});
  assert.deepEqual(forgotten,[]);
  // A message below 500 is not taken: its files, stored for it, are deleted at once.
  assert.equal((await deliver(message('Refuse',named('notes.txt','text/plain','hello')))).status,404);
  assert.deepEqual(forgotten,[stored[2].id]);
  // It keeps to the address the ask accepted: another board's address of the same message is never tried, since the
  // files are in the first address's Company folder (#1834 review).
  const second='cccccccccccccccccccccccc@in.example.com';
  const tried=asked.filter(([what])=>what==='in').length;
  const pinned=await deliver(['From: sara@example.com',`To: ${address}, ${second}`,'Subject: Refuse','Content-Type: multipart/mixed; boundary="p"','',
   '--p','Content-Type: text/plain','','x','--p','Content-Type: text/plain; name="one.txt"','Content-Disposition: attachment; filename="one.txt"','','file','--p--',''].join('\r\n'));
  assert.equal(pinned.status,404);
  assert.equal(asked.filter(([what])=>what==='in').length,tried+1);
  assert.deepEqual(asked.at(-1)?.[1],{token:'bbbbbbbbbbbbbbbbbbbbbbbb'});
  assert.deepEqual(forgotten,[stored[2].id,stored[3].id]);
  // One 9 MiB file is under `largestFile`: it passes the gate and the Add-on whole, and is stored as sent.
  const nine=Buffer.alloc(9*1024*1024,0x61);
  assert.equal((await deliver(message('Large',named('big.bin','application/octet-stream',nine)))).status,201);
  assert.equal(stored.at(-1)?.size,nine.length);
  // A message over `largestMessage` is refused at the gate before any file is stored.
  const was=stored.length;
  assert.equal((await deliver('From: sara@example.com\r\nSubject: Huge\r\n\r\n'+'x'.repeat(largestMessage))).status,413);
  assert.equal(stored.length,was);
 } finally { server.closeAllConnections(); server.close(); }
});

// #3429: a message emailed in is handed to no Add-on built with another contract, one an update left running: the mail
// service is answered 503 `planBoardUpdating`, so it sends the message again later, and no file of it is stored.
test('a message is handed to no Add-on built with another contract, and the mail service is told to send it again (#3429)',async()=>{
 const key=randomBytes(32).toString('hex'), secret=randomBytes(32).toString('hex');
 const { forgetContractAnswer }=await import('../lib/plan-board-contract.mjs');
 const env={PLAN_BOARD_RECEIVING_DOMAIN:'in.example.com',PLAN_BOARD_RECEIVING_SECRET:secret,PLAN_BOARD_ADDRESS:'http://plan-board-email.test',PLAN_BOARD_KEY:key};
 /** @type {string[]} */
 const fetched=[];
 let stored=0;
 const fetching=async(/** @type {any} */ url)=>{ fetched.push(new URL(url).pathname); return new Response('0'.repeat(64)); };
 const raw=['From: sara@example.com','To: bbbbbbbbbbbbbbbbbbbbbbbb@in.example.com','Subject: Files','Content-Type: multipart/mixed; boundary="b"','',
  '--b','Content-Type: text/plain','','x','--b','Content-Type: text/plain; name="one.txt"','Content-Disposition: attachment; filename="one.txt"','','file','--b--',''].join('\r\n');
 try {
  forgetContractAnswer();
  const answer=await planBoardEmailIn(new Request('http://install/api/plan-board-email',{method:'POST',headers:{authorization:`Bearer ${secret}`,'content-type':'message/rfc822'},body:raw}),
   {env,fetching,store:async()=>{ stored+=1; return null; }});
  assert.equal(answer.status,503);
  assert.deepEqual(await answer.json(),{error:'planBoardUpdating'});
  assert.deepEqual(fetched,['/contract']);
  assert.equal(stored,0);
 } finally { forgetContractAnswer(); }
});

test('each person\'s due notifications are one email in English, grouped by board with links; one refused for good is not sent again',async()=>{
 const card={id:'71000000-0000-4000-8000-000000000001',name:'Brief',number:3};
 const note=(id,kind,boardName='Content plan')=>({id,kind,at:'2026-12-06T10:00:00.000Z',read:false,board:{id:boardName==='Ads'?'70000000-0000-4000-8000-000000000002':'70000000-0000-4000-8000-000000000001',name:boardName},card,
  actor:{id:'20000000-0000-0000-0000-000000000002',name:'Sara'},about:{},company:'c',person:'p'});
 const one=notesMail({slug:'rs-learning',notes:[note(1,'commented')]},'https://gtm.example.com');
 assert.deepEqual(one,{subject:'Sara commented on Brief',text:['Board: Content plan','- Sara commented on Brief',`  https://gtm.example.com/c/rs-learning/plan/c/${card.id}`,'',
  'Change how often you get these emails in Settings › Your account.','https://gtm.example.com/c/rs-learning/settings?section=account'].join('\n')});
 // A comment's own words come with it, its mentions by name.
 const quoted=notesMail({slug:'rs-learning',notes:[{...note(1,'commented'),about:{comment:'x',text:'Ask [@Omar](mention:20000000-0000-0000-0000-000000000001)\nby Friday'}}]},'');
 assert.equal(quoted.text.split('\n').slice(1,4).join('\n'),'- Sara commented on Brief\n  > Ask @Omar\n  > by Friday');
 const many=notesMail({slug:'rs-learning',notes:[note(1,'commented'),note(2,'mentioned','Ads')]},'');
 assert.equal(many.subject,'2 new notifications on the Plan board');
 assert.equal(many.text,'Board: Content plan\n- Sara commented on Brief\n\nBoard: Ads\n- Sara mentioned you on Brief\n\nChange how often you get these emails in Settings › Your account.');
 // An Agent's comment is emailed under the Agent's name, for the Member it acted for; the Member it answered is told it did (#1846).
 const nour={id:'a1384000-0000-4000-8000-000000000001',agent:true,name:'Nour',colour:'slate',for:'Sara'};
 // A Guest has no Settings (#1371): theirs are in the bell over their board, so the email leads there (#4151).
 const guests=notesMail({slug:'rs-learning',guest:true,notes:[note(1,'commented')]},'https://gtm.example.com').text;
 assert.match(guests,/in Preferences, in the Plan board’s notifications\.\nhttps:\/\/gtm\.example\.com\/c\/rs-learning\/plan\/$/);
 assert.doesNotMatch(guests,/ettings/);
 assert.equal(notesMail({slug:'rs-learning',notes:[{...note(1,'commented'),actor:nour}]},'').subject,'Nour (for Sara) commented on Brief');
 assert.equal(notesMail({slug:'rs-learning',notes:[{...note(1,'agentAnswered'),actor:nour}]},'').subject,'Nour answered you on Brief');
 const catcher=await smtpCatcher();
 try {
  const settings=mailSettings({PLAN_BOARD_EMAIL_SMTP:`smtp://127.0.0.1:${catcher.port}`,PLAN_BOARD_EMAIL_FROM:'plan@example.com'});
  /** @type {Array<[string,number[]]>} */
  const mailed=[];
  const due=[{company:'c',slug:'rs-learning',person:'p',email:'delivered@resend.dev',notes:[note(1,'commented'),note(4,'mentioned')]},
   {company:'c',slug:'rs-learning',person:'q',email:'delivered+gone@resend.dev',notes:[note(2,'commented')]},
   {company:'c',slug:'rs-learning',person:'r',email:'delivered+left@resend.dev',notes:[note(3,'commented')]}];
  catcher.refuse(0);
  // Read again just before each is sent: the first person read notification 4 meanwhile, and the third was taken off the
  // board, so nothing of theirs is still due.
  const stillDue=async(company,person,ids)=>ids.filter(id=>id!==4&&person!=='r');
  const store={mailDue:async()=>due,stillDue,mailed:async(company,ids)=>{ mailed.push([company,ids]); }};
  // The second recipient's mailbox does not exist: refused for good, not tried again; the first is sent, without 4.
  const sendAs=async(on,mail)=>{ if(mail.to.includes('gone')) catcher.refuse(550); return sendMail(on,mail); };
  assert.equal(await mailOut({store,settings,origin:'https://gtm.example.com',period:3600000,send:sendAs}),1);
  assert.deepEqual(catcher.mails.map(mail=>mail.to),[['delivered@resend.dev']]);
  assert.doesNotMatch(readMessage(Buffer.from(catcher.mails[0].message))?.text??'',/mentioned/);
  assert.deepEqual(mailed,[['c',[1]],['c',[2]]]);
  // The service refuses to sign in (a wrong password): the install's to correct, so nothing is marked sent.
  const signedIn=mailSettings({PLAN_BOARD_EMAIL_SMTP:`smtp://plan:wrong@127.0.0.1:${catcher.port}`,PLAN_BOARD_EMAIL_FROM:'plan@example.com'});
  assert.ok(signedIn);
  mailed.length=0;
  catcher.refuse(535,'auth');
  assert.equal(await mailOut({store:{...store,mailDue:async()=>[due[0]]},settings:signedIn,origin:'',period:3600000}),0);
  assert.deepEqual(mailed,[]);
 } finally { await catcher.close(); }
});

test('a long Arabic subject is written in words a mail server and a mail app take, and reads back whole',()=>{
 const subject='إسراء الشاذلي moved تصميم بوست خصم رمضان لمنتج Cold Brew 🚀 '.repeat(5).trim();
 const message=composeMail({from:{address:'plan@example.com',name:''},to:'delivered@resend.dev',subject,text:'x'});
 const lines=message.split('\r\n'), at=lines.findIndex(line=>line.startsWith('Subject: '));
 const words=[lines[at].slice('Subject: '.length)]; for(let next=at+1;lines[next].startsWith(' ');next++) words.push(lines[next].trim());
 for(const word of words) assert.ok(/^=\?UTF-8\?B\?[A-Za-z0-9+/=]+\?=$/.test(word)&&word.length<=75,word);
 // Each word holds whole letters: none is cut between two of its bytes.
 assert.equal(words.map(word=>Buffer.from(word.slice(10,-2),'base64').toString('utf8')).join(''),[...subject].slice(0,250).join(''));
});

test('a sentence that starts with an Arabic name is laid out as English in the subject and the HTML, and a quoted comment as it is written',()=>{
 const said='\u2068منى\u2069 moved \u2068تقرير\u2069 to \u2068جاهز\u2069';
 const message=composeMail({from:{address:'plan@example.com',name:''},to:'delivered@resend.dev',subject:said,text:`- ${said}\n  > تمام يا منى، راجعي Q3\nراجعي Q3`});
 const html=Buffer.from(message.split('Content-Type: text/html; charset=utf-8\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split('\r\n--')[0].replace(/\r\n/g,''),'base64').toString('utf8');
 assert.deepEqual([...html.matchAll(/<p dir="(\w+)"/g)].map(([,dir])=>dir),['ltr','auto','auto']);
});
