import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { request } from 'node:http';
import { planBoardServer } from '../addons/plan-board/app.mjs';
import { browserKeys, encrypted, fittedMessage, publicHost, pushAddress, pushKeys, pushRequest, pushSend } from '../addons/plan-board/push.mjs';
import { pushOut } from '../addons/plan-board/push-out.mjs';
import { noteQuote, noteSaid, noteSentences } from '../addons/plan-board/public/page/note-words.js';
import { emailEventKinds, noteFilters, noteKinds, notifyOf } from '../addons/plan-board/store/notifications.mjs';
import { frameReader } from '../addons/plan-board/frames.mjs';
import { cataloguesOf } from '../addons/plan-board/messages.mjs';
import { modulesRun } from '../addons/plan-board/assets.mjs';
import { until } from './until.mjs';

const catalogues=cataloguesOf('addons/plan-board/messages');

// The Plan board's notifications (#1377) as the Add-on's own modules make and send them: every kind has its sentence in
// the catalogue; a desktop notification is the browser's own push, encrypted to the browser (RFC 8291) and signed with
// the install's key (RFC 8292), written in English (ADR 0070), and sent to a push service on the web
// alone; and the page's bell hears each notification on its socket. Who is told of what is proved on the real database
// through gtmworks's gate (tests/plan-board-notifications.spec.ts).
const en=catalogues.en;
const fill=catalogue=>(name,...values)=>{ const said=catalogue[name]; assert.ok(said!==undefined,`${name} is in the catalogue`); return said.replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??''); };
// The kinds the database checks now: the last migration that set them (0017_notifications.sql made the list).
const migrations=readdirSync('addons/plan-board/migrations').filter(name=>name.endsWith('.sql')).sort().map(name=>readFileSync(`addons/plan-board/migrations/${name}`,'utf8')).join('\n');
const kindsInMigration=[...[...migrations.matchAll(/(?:create table plan_board\.notifications|add constraint notifications_kind_check)[^;]*?kind in \(([^)]+)\)/gs)].at(-1)[1].matchAll(/'([A-Za-z]+)'/g)].map(match=>match[1]);
const card={id:'71000000-0000-4000-8000-000000000001',name:'Brief',number:3};
const board={id:'70000000-0000-4000-8000-000000000001',name:'Content plan'};
const noteOf=(kind,about={})=>({id:1,kind,at:'2026-12-06T10:00:00.000Z',read:false,board,card:kind==='addedToBoard'||kind==='boardRole'?null:card,
 actor:kind==='dueSoon'||kind==='itemDueSoon'?null:{id:'20000000-0000-0000-0000-000000000002',name:'Sara'},about});

test('every kind of notification is the database\'s list, has its sentence in the catalogue, and is in one filter of the bell',()=>{
 assert.deepEqual([...noteKinds].sort(),[...kindsInMigration].sort());
 assert.deepEqual(Object.keys(noteSentences).sort(),[...noteKinds].sort());
 for(const kind of noteKinds) {
  const {text}=noteSaid(noteOf(kind,{item:'Draft',list:'Doing',to:'Done',name:'brief.pdf',role:'admin'}),fill(en));
  assert.ok(text.includes('Brief')||text.includes('Content plan'),`${kind} names its card or board: ${text}`);
  assert.doesNotMatch(text,/\{\d\}/);
 }
 // Each filter's kinds are kinds, and every kind is in one of them.
 const filtered=Object.values(noteFilters).flat();
 assert.deepEqual([...filtered].sort(),[...noteKinds].sort());
 // Who did it, the card, and what else it says, as each sentence reads; a card's opens the card, a board's the board.
 assert.deepEqual(noteSaid(noteOf('mentioned'),fill(en)),{text:'Sara mentioned you on Brief',path:`c/${card.id}`});
 // One about a comment opens its card at that comment; one that names none, at the card.
 const comment='a0000000-0000-4000-8000-00000000000c';
 assert.equal(noteSaid(noteOf('commented',{comment,text:'Fine'}),fill(en)).path,`c/${card.id}?comment=${comment}`);
 assert.deepEqual(noteSaid(noteOf('cardMoved',{from:'Doing',to:'Done'}),fill(en)),{text:'Sara moved Brief to Done',path:`c/${card.id}`});
 assert.deepEqual(noteSaid(noteOf('addedToBoard',{role:'observer'}),fill(en)),{text:'Sara added you to the board Content plan as Observer',path:`b/${board.id}`});
 // A request to join opens its board at the requests, where it is answered (#5189).
 assert.deepEqual(noteSaid({...noteOf('joinAsked'),card:null},fill(en)),{text:'Sara asked to join the board Content plan',path:`b/${board.id}?requests`});
 // Content submitted for review opens the board's Review content at that piece, where it is answered (#5809).
 const submission='c0000000-0000-4000-8000-00000000000c';
 assert.deepEqual(noteSaid(noteOf('contentSubmitted',{submission}),fill(en)),{text:'Sara submitted Brief for your review',path:`b/${board.id}/content?piece=${submission}`});
 assert.equal(noteSaid(noteOf('contentSubmitted'),fill(en)).path,`b/${board.id}/content`);
 assert.equal(noteSaid(noteOf('itemDueSoon',{item:'Draft'}),fill(en)).text,'The item Draft on Brief is due soon');
 // An Arabic name is held apart in the sentence, so what shows it (a phone, a mail app) never lays it out from the right.
 const arabic={...noteOf('cardMoved',{from:'أفكار',to:'جاهز'}),actor:{id:'x',name:'منى'}};
 assert.equal(noteSaid({...arabic,card:{...card,name:'تقرير Q3'}},fill(en)).text,'\u2068منى\u2069 moved \u2068تقرير Q3\u2069 to \u2068جاهز\u2069');
 // Someone who left the Company is "Someone".
 assert.equal(noteSaid({...noteOf('commented'),actor:{id:'x',name:null}},fill(en)).text,'Someone commented on Brief');
});

test('a notification of what an Agent did names the Agent, for the Member it acted for; the Member it answered, by its name alone (#1846)',()=>{
 const nour={id:'a1384000-0000-4000-8000-000000000001',agent:true,name:'Nour',colour:'slate',for:'Sara'};
 assert.equal(noteSaid({...noteOf('commented'),actor:nour},fill(en)).text,'Nour (for Sara) commented on Brief');
 assert.equal(noteSaid({...noteOf('mentioned'),actor:nour},fill(en)).text,'Nour (for Sara) mentioned you on Brief');
 assert.equal(noteSaid({...noteOf('agentAnswered'),actor:nour},fill(en)).text,'Nour answered you on Brief');
 // An Agent no longer shown, or a Member who left, is said as one.
 assert.equal(noteSaid({...noteOf('commented'),actor:{...nour,name:null,for:null}},fill(en)).text,'An Agent (for Someone) commented on Brief');
 // An Agent's answer is a comment: under Comments in the bell and in the email's choices.
 assert.ok(noteFilters.comments.includes('agentAnswered'));
 assert.ok(emailEventKinds.comments.includes('agentAnswered'));
});

test('content submitted for review tells the board\'s reviewer alone: by a Member, a member Agent, or an Agent acting for the reviewer, never the reviewer who submitted by hand, nor anyone while nobody reviews (#5809)',async()=>{
 const submission='c0000000-0000-4000-8000-00000000000c', reviewer='20000000-0000-0000-0000-000000000003', member='20000000-0000-0000-0000-000000000002', nour='a1384000-0000-4000-8000-000000000001';
 /** Whom a submission by `by` tells, on a board whose reviewer is `named`: the rows its notifications are made of. */
 const toldBy=async(by,named=reviewer)=>{
  const made=[];
  const db={notes:[],mailing:false,query:async(sql,values)=>{
   if(sql.includes('plan_board.content_reviewers')) return named?[{id:named,name:'Sara'}]:[];
   if(sql.startsWith('select p.person_id from plan_board.people')) return values[2].map(person_id=>({person_id}));
   if(sql.startsWith('insert into plan_board.notifications')) { made.push(...JSON.parse(values[5])); return []; }
   throw new Error(`An unexpected read: ${sql}`);
  }};
  await notifyOf(db,{company:'10000000-0000-0000-0000-000000000001',role:'member',...by},{id:9,kind:'card.content_submitted',at:'2026-12-31T09:00:00.000Z',board:board.id,list:null,card:card.id,before:null,after:{submission,version:1},person:{id:by.person,name:null}});
  return made;
 };
 const told=[{person:reviewer,kind:'contentSubmitted',about:{submission}}];
 assert.deepEqual(await toldBy({person:member}),told);
 assert.deepEqual(await toldBy({person:nour,agent:nour,role:'agent'}),told);
 // Recorded as the reviewer's own act, which the reviewer did not make.
 assert.deepEqual(await toldBy({person:reviewer,agent:nour}),told);
 assert.deepEqual(await toldBy({person:reviewer}),[]);
 assert.deepEqual(await toldBy({person:member},null),[]);
 // A rule submits as its maker (#5841): the reviewer who made it is told, unless they moved the card themself.
 assert.deepEqual(await toldBy({person:reviewer,rule:'r',acted:member}),told);
 assert.deepEqual(await toldBy({person:member,rule:'r',acted:reviewer}),[]);
});

/** RFC 8291's receiving side: the browser's private key and auth secret read a message the Add-on sent. */
function decrypted(body,browser,auth) {
 const salt=body.subarray(0,16), size=body.readUInt32BE(16), idLength=body[20], theirs=body.subarray(21,21+idLength);
 assert.equal(size,4096);
 const shared=browser.computeSecret(theirs);
 const hkdf=(ikm,saltOf,info,length)=>Buffer.from(hkdfSync('sha256',ikm,saltOf,info,length));
 const ikm=hkdf(shared,auth,Buffer.concat([Buffer.from('WebPush: info\0'),browser.getPublicKey(),theirs]),32);
 const cek=hkdf(ikm,salt,Buffer.from('Content-Encoding: aes128gcm\0'),16), nonce=hkdf(ikm,salt,Buffer.from('Content-Encoding: nonce\0'),12);
 const sealed=body.subarray(21+idLength);
 const decipher=createDecipheriv('aes-128-gcm',cek,nonce);
 decipher.setAuthTag(sealed.subarray(sealed.length-16));
 const plain=Buffer.concat([decipher.update(sealed.subarray(0,sealed.length-16)),decipher.final()]);
 assert.equal(plain[plain.length-1],2,'the last record\'s delimiter');
 return plain.subarray(0,plain.length-1).toString('utf8');
}
/** A browser's subscription keys, as its push service gives them. */
function aBrowser() {
 const ecdh=createECDH('prime256v1');
 ecdh.generateKeys();
 const auth=randomBytes(16);
 return {ecdh,auth,keys:{p256dh:ecdh.getPublicKey().toString('base64url'),auth:auth.toString('base64url')}};
}

test('a desktop notification is encrypted to the browser as RFC 8291 writes it, and signed with the install\'s own key for the push service\'s origin (RFC 8292)',()=>{
 // RFC 8291's own example, section 5: its keys and salt give its message, byte for byte.
 assert.equal(encrypted('When I grow up, I want to be a watermelon',{p256dh:'BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4',auth:'BTBZMqHH6r4Tts7J_aSIgg'},
  {privateKey:'yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw',salt:'DGv6ra1nlYgDCS1FRnbzlw'}).toString('base64url'),
 'DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN');
 // The install's key is drawn from its gate key: the same each time, another for another install.
 const gateKey=randomBytes(32).toString('hex');
 const install=pushKeys(gateKey,'https://gtmworks.example.com/');
 assert.equal(pushKeys(gateKey).publicKey,install.publicKey);
 assert.notEqual(pushKeys(randomBytes(32).toString('hex')).publicKey,install.publicKey);
 assert.equal(Buffer.from(install.publicKey,'base64url').length,65);
 const browser=aBrowser();
 const sent=pushRequest('https://push.example.com/send/abc',browser.keys,'{"title":"Łódź"}',install);
 assert.equal(sent.method,'POST');
 assert.equal(sent.headers['Content-Encoding'],'aes128gcm');
 assert.equal(sent.headers.TTL,'86400');
 // Only the browser reads it.
 assert.equal(decrypted(sent.body,browser.ecdh,browser.auth),'{"title":"Łódź"}');
 // The token names the push service's origin, the install as whom to ask, and is signed by the install's key, whose public
 // half is the one the browser subscribed with.
 const [, token, key]=/^vapid t=([^,]+), k=(.+)$/.exec(sent.headers.Authorization);
 assert.equal(key,install.publicKey);
 const [head,claims,signature]=token.split('.');
 assert.deepEqual(JSON.parse(Buffer.from(head,'base64url').toString()),{typ:'JWT',alg:'ES256'});
 const said=JSON.parse(Buffer.from(claims,'base64url').toString());
 assert.equal(said.aud,'https://push.example.com');
 assert.equal(said.sub,'https://gtmworks.example.com');
 // An install not on https names no one to ask: RFC 8292 leaves the contact out.
 for(const origin of [undefined,'','http://localhost:3000','not an address']) assert.equal(pushKeys(gateKey,origin).contact,undefined);
 assert.ok(said.exp>Date.now()/1000&&said.exp<=Date.now()/1000+24*3600);
 const point=Buffer.from(install.publicKey,'base64url');
 const publicKey=createPublicKey({key:{kty:'EC',crv:'P-256',x:point.subarray(1,33).toString('base64url'),y:point.subarray(33).toString('base64url')},format:'jwk'});
 assert.ok(verify('sha256',Buffer.from(`${head}.${claims}`),{key:publicKey,dsaEncoding:'ieee-p1363'},Buffer.from(signature,'base64url')));
});

test('a browser\'s push address is a push service\'s on the web alone, never this machine or the install\'s network, and its keys are a P-256 point and a 16-byte secret',()=>{
 for(const good of ['https://fcm.googleapis.com/fcm/send/abc:def','https://updates.push.services.mozilla.com/wpush/v2/gAAA','https://web.push.apple.com/QAbc']) assert.equal(pushAddress(good),good);
 for(const bad of ['http://fcm.googleapis.com/x','https://127.0.0.1/x','https://[::1]/x','https://localhost/x','https://db/x','https://supabase-kong:8000/x',
  'https://push.example.com:8443/x','https://user:pass@push.example.com/x','https://printer.local/x','https://hermes.internal/x','ftp://push.example.com/x','not a url',42,null,`https://push.example.com/${'a'.repeat(2048)}`]) {
  assert.equal(pushAddress(bad),null,String(bad).slice(0,60));
 }
 const browser=aBrowser();
 assert.deepEqual(browserKeys(browser.keys.p256dh,browser.keys.auth),browser.keys);
 assert.equal(browserKeys(browser.keys.p256dh.slice(1),browser.keys.auth),null);
 assert.equal(browserKeys(browser.keys.p256dh,randomBytes(8).toString('base64url')),null);
 assert.equal(browserKeys('not+base64/',browser.keys.auth),null);
});

test('each notification goes to every browser its person allowed, in English; a browser its push service says is gone shows nothing more',async()=>{
 const install=pushKeys(randomBytes(32).toString('hex'));
 const first=aBrowser(), second=aBrowser(), gone=aBrowser();
 const browsers={'c1 p1':[{endpoint:'https://push.example.com/en',...first.keys,made:'1700000000000001'},{endpoint:'https://push.example.com/ar',...second.keys,made:'1700000000000002'},
  {endpoint:'https://push.example.com/gone',...gone.keys,made:'1700000000000003'}]};
 let told=null; const removed=[]; const sent=[];
 const asked=[];
 const store={noticeAll:fn=>{ told=fn; return ()=>{ told=null; }; },companyOn:async()=>true,browsersOf:async(company,person,board)=>{ asked.push(board); return browsers[`${company} ${person}`]??[]; },
  browserGone:async(company,browser)=>{ removed.push([company,browser.endpoint,browser.p256dh]); }};
 const stop=pushOut({store,install,send:async(url,init)=>{ sent.push({url,init}); return {status:url.endsWith('/gone')?410:201}; }});
 told({...noteOf('mentioned'),company:'c1',person:'p1'});
 // Someone else's notification reaches none of these browsers.
 told({...noteOf('commented'),company:'c1',person:'p2'});
 // The browser that is gone is forgotten last, once its push service has answered.
 await until(()=>removed.length,'the browser gone to be forgotten');
 assert.deepEqual(sent.map(one=>one.url),['https://push.example.com/en','https://push.example.com/ar','https://push.example.com/gone']);
 const read=(index,browser)=>JSON.parse(decrypted(sent[index].init.body,browser.ecdh,browser.auth));
 assert.deepEqual(read(0,first),{title:'Content plan',body:'Sara mentioned you on Brief',path:`c/${card.id}`,tag:`card-${card.id}`,id:1,lang:'en',for:'p1',neutral:en.pushNeutral,endpoint:'https://push.example.com/en',made:'1700000000000001',mark:install.mark('c1','p1','https://push.example.com/en','1700000000000001')});
 assert.deepEqual(read(1,second),{title:'Content plan',body:'Sara mentioned you on Brief',path:`c/${card.id}`,tag:`card-${card.id}`,id:1,lang:'en',for:'p1',neutral:en.pushNeutral,endpoint:'https://push.example.com/ar',made:'1700000000000002',mark:install.mark('c1','p1','https://push.example.com/ar','1700000000000002')});
 assert.ok(sent[0].init.signal instanceof AbortSignal);
 // Each names the person it is for, and carries the neutral line shown to anyone else signed in to the browser (#1799).
 // Its mark is the install's for that Company, person, address and registration alone, and no other install's (#1799).
 const at='https://push.example.com/en', made='1700000000000001';
 const mark=install.mark('c1','p1',at,made);
 assert.ok(install.marked('c1','p1',at,made,mark));
 assert.ok(install.marked('C1','P1',at,made,mark));
 for(const [company,person,endpoint,when,given] of [['c2','p1',at,made,mark],['c1','p2',at,made,mark],['c1','p1','https://push.example.com/ar',made,mark],['c1','p1',at,'1700000000000009',mark],
  ['c1','p1',at,made,pushKeys(randomBytes(32).toString('hex')).mark('c1','p1',at,made)],['c1','p1',at,made,mark.slice(1)],['c1','p1',at,made,undefined]]) {
  assert.equal(install.marked(company,person,endpoint,when,given),false);
 }
 // Only to the browsers of a person who still reads the notification's board (the store reads them by it), and a
 // browser gone is the one sent to, by its keys.
 assert.deepEqual(asked,[board.id,board.id]);
 assert.deepEqual(removed,[['c1','https://push.example.com/gone',gone.keys.p256dh]]);
 // A desktop notification of an Agent's comment names the Agent, for the Member it acted for (#1846).
 told({...noteOf('commented'),id:2,actor:{id:'a1',agent:true,name:'Nour',colour:'slate',for:'Sara'},company:'c1',person:'p1'});
 await until(()=>sent.length===6,'the second notification to go out');
 assert.equal(read(3,first).body,'Nour (for Sara) commented on Brief');
 assert.equal(read(4,second).body,'Nour (for Sara) commented on Brief');
 stop();
 assert.equal(told,null);
});

test('a push message always fits one push record: the text is cut first, then the board\'s name, then the subscription it names is left out (#1799)',()=>{
 const size=text=>Buffer.byteLength(text);
 const base={title:'Content plan',body:'Sara mentioned you on Brief',path:`c/${card.id}`,lang:'en',for:'p1',neutral:en.pushNeutral,endpoint:'https://push.example.com/send/x',made:'1',mark:'m'};
 // A message that fits is sent as it is.
 assert.equal(fittedMessage(base),JSON.stringify(base));
 // A long push address: the Arabic text is cut, by whole characters, until the record holds it.
 const long={...base,body:'ب'.repeat(500),endpoint:`https://push.example.com/${'a'.repeat(2000)}`,title:'ل'.repeat(500)};
 const cut=JSON.parse(fittedMessage(long));
 assert.ok(size(fittedMessage(long))<=3993);
 assert.ok(cut.body.length<500&&/^ب*$/.test(cut.body));
 assert.equal(cut.endpoint,long.endpoint);
 // So long that nothing else is left to cut: sent without the subscription and its mark, so it is still shown.
 const huge={...long,endpoint:`https://push.example.com/${'a'.repeat(3990)}`};
 const kept=JSON.parse(fittedMessage(huge));
 assert.ok(size(fittedMessage(huge))<=3993);
 assert.equal(kept.endpoint,undefined); assert.equal(kept.mark,undefined); assert.equal(kept.made,undefined);
 assert.equal(kept.for,'p1'); assert.equal(kept.neutral,en.pushNeutral);
});

/**
 * The Plan board's service worker run as the browser runs it, with who the gate says is signed in to the browser (`me`:
 * the person's id, null for nobody, or an Error for a question that failed), the browser's own subscription, and whether
 * the Add-on says it forgot the row a DELETE names (`forgotten`: false once the row is another person's), and how many
 * times the browser refuses to store a notification before it does (`refusals`). `held` is its subscription (null for none)
 * and `subscribe` how it makes one.
 */
function aWorker(me,{forgotten=true,deleted=Promise.resolve(),refusals=0,subscribe,...own}={}) {
 const listeners={}, shown=[], opened=[], asked=[], dropped=[];
 const held='held' in own?own.held:{endpoint:'https://push.example.com/send/sent',unsubscribe:async()=>{ dropped.push('browser'); return true; }};
 const answer=(status,body)=>({ok:status<300,status,headers:{get:name=>name.toLowerCase()==='content-type'?'application/json':null},json:async()=>body});
 const fetch=async(url,init={})=>{
  asked.push([init.method??'GET',String(url),init.credentials,init.body?JSON.parse(init.body):undefined,init.signal instanceof AbortSignal]);
  if(me instanceof Error) throw me;
  if(String(url).endsWith('/api/push')&&!init.method) return me===null?answer(404,{}):answer(200,{key:'the-key',person:me});
  if(init.method==='DELETE') { await deleted; if(forgotten) dropped.push('row'); return answer(200,{subscribed:false,forgotten}); }
  return answer(404,{});
 };
 const self={registration:{scope:'https://gtm.example/c/pq-learning/plan/addon/',showNotification:async(title,options)=>{ if(refusals>0) { refusals--; throw new Error('the browser did not store it'); } shown.push({title,options}); },
  pushManager:{getSubscription:async()=>held,subscribe}},
  clients:{matchAll:async()=>own.tabs??[],openWindow:async url=>{ opened.push(url); }},addEventListener:(name,fn)=>{ listeners[name]=fn; }};
 new Function('self','fetch',readFileSync('addons/plan-board/public/sw.js','utf8'))(self,fetch);
 /** A push brought, and everything it waits for. */
 const push=async data=>{ const waits=[]; listeners.push({data:data===undefined?null:{json:()=>data},waitUntil:promise=>waits.push(promise)}); await Promise.all(waits); };
 return {listeners,shown,opened,asked,dropped,push};
}
const sara='20000000-0000-0000-0000-000000000002', other='20000000-0000-0000-0000-000000000003';
const pushed={title:'Content plan',body:'Sara نقل Brief لـDone',path:`c/${card.id}`,tag:`card-${card.id}`,id:7,lang:'en',for:sara,neutral:en.pushNeutral,endpoint:'https://push.example.com/send/sent',made:'1700000000000001',mark:'the-mark'};

test('the service worker shows a pushed notification to the person it is for, signed in to the browser, and opens its Plan card under the Plan board\'s own address',async()=>{
 const worker=aWorker(sara);
 await worker.push(pushed);
 // A path that is not a card's or a board's opens the Plan board itself.
 await worker.push({...pushed,path:'https://elsewhere.example/'});
 // Who is signed in is asked of gtmworks (#4439), with the browser's own cookies.
 assert.deepEqual(worker.asked[0],['GET','https://gtm.example/c/pq-learning/plan/addon/api/push','same-origin',undefined,true]);
 assert.deepEqual(worker.shown[0],{title:'Content plan',options:{body:'Sara نقل Brief لـDone',tag:`card-${card.id}`,lang:'en',dir:'auto',data:{url:`https://gtm.example/c/pq-learning/plan/c/${card.id}`}}});
 assert.equal(worker.shown[1].options.data.url,'https://gtm.example/c/pq-learning/plan/');
 // A comment's own address keeps its place in the card, as it is given now and as a push on its way was given it (#5006).
 for(const place of ['?comment=','#comment-']) {
  const at=`c/${card.id}${place}a0000000-0000-4000-8000-00000000000c`;
  await worker.push({...pushed,path:at});
  assert.equal(worker.shown.at(-1).options.data.url,`https://gtm.example/c/pq-learning/plan/${at}`);
 }
 // A board's Review content at a piece (#5809), and a board at its requests to join, open there too.
 for(const at of [`b/${board.id}/content?piece=c0000000-0000-4000-8000-00000000000c`,`b/${board.id}/content`,`b/${board.id}?requests`]) {
  await worker.push({...pushed,path:at});
  assert.equal(worker.shown.at(-1).options.data.url,`https://gtm.example/c/pq-learning/plan/${at}`);
 }
 await worker.push({...pushed,path:`c/${card.id}/content`});
 assert.equal(worker.shown.at(-1).options.data.url,'https://gtm.example/c/pq-learning/plan/');
 assert.deepEqual(worker.dropped,[]);
 let closed=false;
 const waits=[];
 worker.listeners.notificationclick({notification:{close:()=>{ closed=true; },data:worker.shown[0].options.data},waitUntil:promise=>waits.push(promise)});
 await Promise.all(waits);
 assert.ok(closed);
 assert.deepEqual(worker.opened,[`https://gtm.example/c/pq-learning/plan/c/${card.id}`]);
});

test('an Agent\'s answer is told anew over the chat\'s last one, and its press goes to the tab that has the chat open, else to a new one (#5081)',async()=>{
 const chat='10000000-0000-4000-8000-00000000000c', page=`https://gtm.example/c/pq-learning/conversations/${chat}`;
 const told={title:'Lead',body:'Answered you',open:`/c/pq-learning/conversations/${chat}`,tag:`chat-${chat}`,lang:'en',for:sara,neutral:'An Agent has news'};
 const press=async tabs=>{
  const worker=aWorker(sara,{tabs}); await worker.push(told);
  assert.deepEqual(worker.shown,[{title:'Lead',options:{body:'Answered you',tag:`chat-${chat}`,renotify:true,lang:'en',dir:'auto',data:{url:page}}}]);
  const waits=[]; worker.listeners.notificationclick({notification:{close:()=>{},data:worker.shown[0].options.data},waitUntil:promise=>waits.push(promise)});
  await Promise.all(waits);
  return worker.opened;
 };
 const tab=url=>{ const seen={url,did:[],postMessage:message=>seen.did.push(message),focus:async()=>{ seen.did.push('focus'); }}; return seen; };
 const elsewhere=tab('https://gtm.example/c/pq-learning/home');
 assert.deepEqual(await press([elsewhere]),[page]);
 // A message's place in the address is the same chat still.
 for(const url of [page,`${page}?message=7#m7`]) {
  const open=tab(url);
  assert.deepEqual(await press([elsewhere,open]),[]);
  assert.deepEqual(open.did,[{gtmworks:'newest'},'focus']);
 }
 assert.deepEqual(elsewhere.did,[]);
 // On a browser someone else is signed in to: a line that names nobody.
 const locked=aWorker(other); await locked.push(told);
 assert.deepEqual(locked.shown,[{title:'An Agent has news',options:{body:'',tag:'agent',lang:'en',dir:'auto',data:{url:page}}}]);
});

test('a mention is shown in the words it was sent with, and its press takes the tab that has the Team chat open to the message, else opens it there (#5084)',async()=>{
 const chat='https://gtm.example/c/pq-learning/team/10000000-0000-4000-8000-00000000000c', page=`${chat}?message=712`;
 const told={title:'Omar',body:'Mentioned you in Lead’s team chat',open:page.slice('https://gtm.example'.length),tag:'mention-10000000-0000-4000-8000-00000000000c-712',lang:'en',for:sara,neutral:'Someone was mentioned in gtmworks'};
 const press=async tabs=>{
  const worker=aWorker(sara,{tabs}); await worker.push(told);
  assert.deepEqual(worker.shown,[{title:'Omar',options:{body:told.body,tag:told.tag,lang:'en',dir:'auto',data:{url:page}}}]);
  const waits=[]; worker.listeners.notificationclick({notification:{close:()=>{},data:worker.shown[0].options.data},waitUntil:promise=>waits.push(promise)});
  await Promise.all(waits);
  return worker.opened;
 };
 assert.deepEqual(await press([]),[page]);
 const did=[]; assert.deepEqual(await press([{url:chat,postMessage:message=>did.push(message),focus:async()=>{ did.push('focus'); }}]),[]);
 assert.deepEqual(did,[{gtmworks:'newest',message:'712'},'focus']);
 // Someone else, or nobody, signed in: a line that names no one and no chat.
 for(const me of [null,other]) { const locked=aWorker(me); await locked.push(told); assert.deepEqual(locked.shown,[{title:told.neutral,options:{body:'',tag:'mention',lang:'en',dir:'auto',data:{url:page}}}]); }
});

test('an alert is shown as written to its Administrator alone, and opens the page of the Company that puts it right (#4439)',async()=>{
 const alert={title:'Acme',body:'Signed out: ChatGPT',open:'/c/pq-learning/settings?section=models#md-providers',tag:'alert-1',lang:'en',for:sara,neutral:'An alert is waiting',
  endpoint:'https://push.example.com/send/sent',made:'1700000000000001',mark:'the-mark'};
 const page='https://gtm.example/c/pq-learning/settings?section=models#md-providers';
 const worker=aWorker(sara);
 await worker.push(alert);
 assert.deepEqual(worker.shown,[{title:'Acme',options:{body:'Signed out: ChatGPT',tag:'alert-1',lang:'en',dir:'auto',data:{url:page}}}]);
 const waits=[];
 worker.listeners.notificationclick({notification:{close:()=>{},data:worker.shown[0].options.data},waitUntil:promise=>waits.push(promise)});
 await Promise.all(waits);
 assert.deepEqual(worker.opened,[page]);
 // Signed out, or someone else: a line that says nothing of what stopped, opening the same page, where gtmworks asks who they are.
 for(const me of [null,other]) {
  const locked=aWorker(me);
  await locked.push(alert);
  assert.deepEqual(locked.shown,[{title:'An alert is waiting',options:{body:'',tag:'alert',lang:'en',dir:'auto',data:{url:page}}}]);
 }
 // An address outside the Company is never opened.
 for(const open of ['https://elsewhere.example/','//elsewhere.example/','/c/another/settings','../../another/settings','javascript:alert(1)',7]) {
  const strange=aWorker(sara);
  await strange.push({...alert,open});
  assert.equal(strange.shown[0].options.data.url,'https://gtm.example/c/pq-learning/plan/',String(open));
 }
});

test('a browser given a new subscription by its push service has the Add-on send to the new one (#4372)',async()=>{
 const key=new Uint8Array([4,1,2]).buffer;
 const at=(endpoint,options={applicationServerKey:key})=>({endpoint,options,toJSON:()=>({endpoint,keys:{p256dh:'p',auth:'a'}})});
 const change=async(worker,event)=>{ const waits=[]; worker.listeners.pushsubscriptionchange({...event,waitUntil:promise=>waits.push(promise)}); await Promise.all(waits); };
 const told=endpoint=>[['PUT','https://gtm.example/c/pq-learning/plan/addon/api/push','same-origin',{endpoint,keys:{p256dh:'p',auth:'a'},refresh:true,previous:'https://push.example.com/send/old'},true]];
 // The browser names the new one itself.
 const named=aWorker(sara);
 await change(named,{oldSubscription:at('https://push.example.com/send/old'),newSubscription:at('https://push.example.com/send/new')});
 assert.deepEqual(named.asked,told('https://push.example.com/send/new'));
 // It ended the old one and made none: the worker asks for one with the same key.
 const wanted=[];
 const none=aWorker(sara,{held:null,subscribe:async options=>{ wanted.push(options); return at('https://push.example.com/send/made'); }});
 await change(none,{oldSubscription:at('https://push.example.com/send/old')});
 assert.deepEqual(wanted,[{userVisibleOnly:true,applicationServerKey:key}]);
 assert.deepEqual(none.asked,told('https://push.example.com/send/made'));
 // With no old one named, whose it was is not known: it is given to nobody.
 const unknown=aWorker(sara);
 await change(unknown,{newSubscription:at('https://push.example.com/send/new')});
 assert.deepEqual(unknown.asked,[]);
});

test('a notification the browser did not store is asked for once more, and what failed is in the worker\'s console (#2101)',async()=>{
 const logged=[];
 const was=console.error;
 console.error=(...line)=>{ logged.push(line.join(' ')); };
 try {
  const once=aWorker(sara,{refusals:1});
  await once.push(pushed);
  assert.equal(once.shown.length,1);
  assert.equal(once.shown[0].title,'Content plan');
  assert.deepEqual(logged,['showNotification failed Error: the browser did not store it']);
  // A second refusal is the browser's: the push's wait fails, as it did before.
  const twice=aWorker(sara,{refusals:2});
  await assert.rejects(twice.push(pushed),/did not store it/);
 } finally { console.error=was; }
});

test('a push for a person who is not signed in to the browser shows only the neutral line; another person signed in there has the Add-on forget the first person\'s subscription (#1799)',async()=>{
 // The neutral line names no board, card or person.
 assert.ok(en.pushNeutral); assert.doesNotMatch(en.pushNeutral,/\{\d\}/);
 const neutral={title:en.pushNeutral,options:{body:'',tag:'plan-board',lang:'en',dir:'auto',data:{url:'https://gtm.example/c/pq-learning/plan/'}}};
 // Nobody signed in (the session ended): the neutral line, and the subscription is kept for when they sign back in.
 const ended=aWorker(null);
 await ended.push(pushed);
 assert.deepEqual(ended.shown,[neutral]);
 assert.deepEqual(ended.dropped,[]);
 // The question failed (offline): the neutral line.
 const offline=aWorker(new TypeError('Failed to fetch'));
 await offline.push(pushed);
 assert.deepEqual(offline.shown,[neutral]);
 assert.deepEqual(offline.dropped,[]);
 // A push that names nobody is shown to nobody's eyes alone.
 const nameless=aWorker(sara);
 await nameless.push({...pushed,for:undefined});
 assert.deepEqual(nameless.shown,[neutral]);
 // Another person signed in: the neutral line; the Add-on forgets the first person's subscription, by the push's mark
 // and when the browser was given to them. The browser's own subscription is left alone: with no row nothing is sent to
 // it, and one the bell has given since to whoever is signed in now, even at the same address, stays theirs.
 const changed=aWorker(other);
 await changed.push(pushed);
 assert.deepEqual(changed.shown,[neutral]);
 assert.deepEqual(changed.dropped,['row']);
 assert.deepEqual(changed.asked.at(-1).slice(0,4),['DELETE','https://gtm.example/c/pq-learning/plan/addon/api/push','same-origin',{endpoint:'https://push.example.com/send/sent',person:sara,made:'1700000000000001',mark:'the-mark'}]);
 // Both questions have a deadline, so a network that stalls never holds the push back for long.
 assert.ok(changed.asked.every(one=>one[4]));
 // The row is the person's signed in now (the bell gave the subscription to them, at the same address): it stays.
 const reassigned=aWorker(other,{forgotten:false});
 await reassigned.push(pushed);
 assert.deepEqual(reassigned.shown,[neutral]);
 assert.deepEqual(reassigned.dropped,[]);
 // The neutral line is shown before the Add-on answers: a cleanup that stalls never holds it back.
 let answerNow;
 const slow=aWorker(other,{deleted:new Promise(resolve=>{ answerNow=resolve; })});
 const pushing=slow.push(pushed);
 await until(()=>slow.shown.length,'the neutral line');
 assert.deepEqual(slow.shown,[neutral]);
 assert.deepEqual(slow.dropped,[]);
 answerNow();
 await pushing;
 assert.deepEqual(slow.dropped,['row']);
 // A push that names no subscription, no registration or no mark (one sent before #1799) asks nothing.
 for(const missing of [{endpoint:undefined},{made:undefined},{mark:undefined}]) {
  const old=aWorker(other);
  await old.push({...pushed,...missing});
  assert.deepEqual(old.shown,[neutral]);
  assert.deepEqual(old.dropped,[]);
  assert.ok(old.asked.every(([method])=>method==='GET'));
 }
 // A push sent before #1799 carries no neutral line: the worker's own, which is the catalogue's, whatever language the
 // push was written in.
 for(const lang of ['en','ar']) {
  const before=aWorker(null);
  await before.push({title:'Content plan',body:'Sara نقل Brief لـDone',path:`c/${card.id}`,lang});
  assert.equal(before.shown[0].title,en.pushNeutral);
  assert.equal(before.shown[0].options.body,'');
 }
 // A push that cannot be read is still shown: a push must always show something.
 const unread=aWorker(sara);
 await unread.push(undefined);
 assert.equal(unread.shown.length,1);
 assert.equal(unread.shown[0].options.body,'');
});

// ---------- the bell's socket, through the gate ----------
const key=randomBytes(32).toString('hex');
// The port the OS hands the server (#2150), so files running at once never take each other's.
let port;
const person='20000000-0000-0000-0000-000000000002', company='10000000-0000-0000-0000-000000000001';
const noticed=new Map();
const store={
 boards:async()=>[],board:async()=>null,make:async()=>{ throw new Error('no'); },
 noticed:(by,told)=>{ noticed.set(`${by.company} ${by.person}`,told); return ()=>noticed.delete(`${by.company} ${by.person}`); },
};
let addon;
before(async()=>{ addon=planBoardServer({key,store}); await new Promise(resolve=>addon.listen(0,'127.0.0.1',resolve)); port=addon.address().port; });
after(()=>{ addon?.closeAllConnections(); addon?.close(); });
const gate=(over={})=>({'x-gtmworks-gate':key,'x-gtmworks-person':person,'x-gtmworks-company':company,'x-gtmworks-role':'contributor',
 'x-forwarded-prefix':'/c/pq-learning/plan/addon',...over});

test('a person\'s page hears each of their notifications on its socket, and stops when it closes; a visitor\'s page opens none',{timeout:10000},async()=>{
 const socket=await new Promise((resolve,reject)=>{
  const asked=request({host:'127.0.0.1',port,path:'/live',headers:{...gate(),connection:'Upgrade',upgrade:'websocket','sec-websocket-version':'13','sec-websocket-key':randomBytes(16).toString('base64')}});
  asked.on('upgrade',(_,upgraded,head)=>resolve(Object.assign(upgraded,{head})));
  asked.on('response',answer=>reject(new Error(`answered ${answer.statusCode}`)));
  asked.on('error',reject);
  asked.end();
 });
 const reader=frameReader(1<<20);
 const messages=[];
 const take=chunk=>{ for(const {payload} of reader.read(chunk).frames) messages.push(JSON.parse(payload.toString())); };
 if(socket.head?.length) take(socket.head);
 socket.on('data',take);
 try {
  const heard=count=>until(()=>messages.length>=count,`${count} messages`);
  await heard(1);
  assert.equal(messages[0].kind,'hello');
  assert.ok(messages[0].beat>0);
  noticed.get(`${company} ${person}`)({...noteOf('commented'),company,person});
  await heard(2);
  // Who it is for is the socket's own person, and not said again.
  assert.deepEqual(messages[1],{kind:'notification',notification:noteOf('commented')});
 } finally { socket.destroy(); }
 await until(()=>noticed.size===0,'the socket gone to be told nothing more');
 // A person's page carries the notification socket; the Plan board's own bell is gone, and a visitor's page opens none.
 const page=await (await fetch(`http://127.0.0.1:${port}/`,{headers:gate()})).text();
 assert.doesNotMatch(page,/id="bell"/);
 assert.match(page,/src="assets\/[0-9a-f]{16}\/built\/home\.js"/);
 assert.ok(modulesRun('home',false).includes('/page/notes-live.js'));
 assert.ok(!modulesRun('start',true).includes('/page/notes-live.js'));
 // The browsers a person allowed are gtmworks's own answer (#4439, tests/push-devices.test.mjs), not the Add-on's.
 for(const method of ['GET','PUT','DELETE']) assert.equal((await fetch(`http://127.0.0.1:${port}/api/push`,{method,headers:gate()})).status,404,method);
});

test('a comment quoted in a notification shows each person it mentions by name, as the comment does', () => {
 assert.equal(noteQuote('Look [@Marta](mention:20000000-0000-0000-0000-000000000002), and [@Sam Lee](mention:20000000-0000-0000-0000-000000000003).'),
  'Look @Marta, and @Sam Lee.');
 assert.equal(noteQuote('A [link](https://example.com) stays as written'), 'A [link](https://example.com) stays as written');
});

test('a push is sent only to a push service on the public internet: the address its host is checked at is the one connected to', async () => {
 const resolving=addresses=>async()=>addresses.map(address=>({address,family:address.includes(':')?6:4}));
 assert.equal(await publicHost('https://push.example.com/x',resolving(['142.250.1.1'])),true);
 assert.equal(await publicHost('https://push.example.com/x',resolving(['2607:f8b0::1'])),true);
 for(const inside of ['127.0.0.1','10.1.2.3','172.16.0.9','192.168.1.1','169.254.169.254','100.64.0.1','0.0.0.0','::1','fd00::1','fe80::1','::ffff:10.0.0.1'])
  assert.equal(await publicHost('https://push.example.com/x',resolving(['142.250.1.1',inside])),false,inside);
 assert.equal(await publicHost('https://push.example.com/x',async()=>{ throw new Error('ENOTFOUND'); }),false);
 // The connection's own lookup checks: a host that resolved to the public internet before and to the install's network
 // when the message is sent is not connected to.
 let asked=0;
 const rebinding=async()=>{ asked+=1; return asked===1?[{address:'142.250.1.1',family:4}]:[{address:'10.0.0.5',family:4}]; };
 assert.equal(await publicHost('https://push.example.com/x',rebinding),true);
 const message={method:'POST',headers:{TTL:'60'},body:Buffer.from('x'),signal:AbortSignal.timeout(5000)};
 await assert.rejects(pushSend('https://push.test/x',message,rebinding),{code:'ENOTPUBLIC'});
 assert.equal(asked,2);
});

test('a mirror is said as one, and a rename by the name it was given then', () => {
 const t=(name,...values)=>en[name].replace(/\{(\d+)\}/g,(_,index)=>values[Number(index)]??'');
 assert.equal(noteSaid({...noteOf('commented'),card:{...card,name:null}},t).text,'Sara commented on A mirror of a card');
 assert.equal(noteSaid({...noteOf('cardRenamed',{from:'Draft',into:'Review'}),card:{...card,name:'Published'}},t).text,'Sara renamed Draft to Review');
 assert.equal(noteSaid({...noteOf('cardRenamed',{from:'Draft'}),card:{...card,name:'Published'}},t).text,'Sara renamed Draft to Published');
});
