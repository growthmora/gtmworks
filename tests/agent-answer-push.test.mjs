import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { pushAgentAnswer } from '../lib/agent-answer-push.mjs';
import { looks, lookingFor, forgetLooking, giveLooking, takeLooking } from '../lib/looking.mjs';
import { pushInstall } from '../lib/push-devices.mjs';
import { largestMessage } from '../addons/plan-board/push.mjs';

// #5081: a person's phone and computer are told that an Agent answered, waits for them, or could not finish. The database is
// a stand-in that answers as agent_answer_browsers does (supabase/tests/agent_answers_told.sql proves the real one: who is
// told, and the switch); the push service is a function that answers as one does.
const install=pushInstall({PLAN_BOARD_KEY:randomBytes(32).toString('hex'),APP_ORIGIN:'https://gtm.example'});
const company='10000000-0000-4000-8000-000000000001', sara='20000000-0000-4000-8000-000000000001', agent='30000000-0000-4000-8000-000000000001';
/** A browser the person turned on, with the keys that read what it is sent. */
const aBrowser=name=>{
 const ecdh=createECDH('prime256v1'), secret=randomBytes(16);
 return {person:sara,endpoint:`https://push.example.com/${name}`,p256dh:ecdh.generateKeys('base64url'),auth:secret.toString('base64url'),made:'1700000000000001',ecdh,secret};
};
/** What the browser reads in a push (RFC 8291). */
const read=(body,{ecdh,secret})=>{
 const salt=body.subarray(0,16), theirs=body.subarray(21,86);
 const shared=Buffer.from(hkdfSync('sha256',ecdh.computeSecret(theirs),secret,Buffer.concat([Buffer.from('WebPush: info\0'),ecdh.getPublicKey(),theirs]),32));
 const part=(info,length)=>Buffer.from(hkdfSync('sha256',shared,salt,Buffer.from(`Content-Encoding: ${info}\0`),length));
 const sealed=body.subarray(86), open=createDecipheriv('aes-128-gcm',part('aes128gcm',16),part('nonce',12));
 open.setAuthTag(sealed.subarray(-16));
 const text=Buffer.concat([open.update(sealed.subarray(0,-16)),open.final()]);
 return JSON.parse(text.subarray(0,text.lastIndexOf(2)).toString());
};
/** The database, as `told` answers it; null when nobody is to be told. */
const aDatabase=told=>{
 const asked=[], dropped=[];
 return {asked,dropped,rpc:async(name,values)=>{
  if(name==='agent_answer_browsers') { asked.push(values); return {data:told&&{...told,browsers:told.browsers.map(({ecdh:_e,secret:_s,...one})=>one)},error:null}; }
  if(name==='drop_push_subscription') { dropped.push(values); return {data:true,error:null}; }
  throw new Error(`not asked for: ${name}`);
 }};
};
const aService=(says=()=>201)=>{ const pushes=[]; return {pushes,send:async(url,message)=>{ pushes.push({url,message}); const said=says(url,pushes.filter(one=>one.url===url).length); if(said instanceof Error) throw said; return {status:said}; }}; };
const lead=browsers=>({slug:'acme',agent:'Lead',answers:true,browsers});
const errors=[];
beforeEach(t=>{ errors.length=0; t.mock?.method(console,'error',(...said)=>{ errors.push(said.join(' ')); }); forgetLooking(); });

test('an answer is told once on every browser the person turned on: the Agent\'s name and that it answered, and where to read it',async()=>{
 const conversation=randomUUID(), browsers=[aBrowser('phone'),aBrowser('laptop')];
 const db=aDatabase(lead(browsers)), {pushes,send}=aService();
 assert.equal(await pushAgentAnswer({company,person:sara,agent,conversation,what:'answered'},{db,install,send}),2);
 assert.deepEqual(db.asked,[{c:company,p:sara,agent,talk:conversation}]);
 assert.deepEqual(pushes.map(one=>one.url).sort(),browsers.map(one=>one.endpoint).sort());
 for(const {message} of pushes) assert.equal(message.headers.Urgency,'high','a phone asleep is reached now');
 // The whole of what a locked phone can show: the ticket's words, read here as they are written.
 const [phone]=browsers;
 assert.deepEqual(read(pushes[0].message.body,phone),{title:'Lead',body:'Answered you',open:`/c/acme/conversations/${conversation}`,tag:`chat-${conversation}`,lang:'en',
  for:sara,neutral:'An Agent has news for someone in gtmworks',endpoint:phone.endpoint,made:phone.made,mark:install.mark(company,sara,phone.endpoint,phone.made)});
});

test('it says that the Agent waits or could not finish, and a Team chat\'s opens the Team chat, each in the place of the chat\'s last',async()=>{
 const phone=aBrowser('phone'); const {pushes,send}=aService(); const db=aDatabase(lead([phone]));
 for(const what of ['waits','failed']) await pushAgentAnswer({company,person:sara,agent,what},{db,install,send});
 assert.deepEqual(pushes.map(one=>read(one.message.body,phone)).map(({title,body,open,tag})=>[title,body,open,tag]),[
  ['Lead','Waits for your answer',`/c/acme/team/${agent}`,`chat-${agent}`],['Lead','Could not finish',`/c/acme/team/${agent}`,`chat-${agent}`]]);
 assert.deepEqual(db.asked[0],{c:company,p:sara,agent,talk:null});
});

test('one who may not answer is not told that the Agent waits, and is told that it answered',async()=>{
 const phone=aBrowser('phone'); const {pushes,send}=aService(); const db=aDatabase({...lead([phone]),answers:false});
 assert.equal(await pushAgentAnswer({company,person:sara,agent,what:'waits'},{db,install,send}),0);
 assert.equal(await pushAgentAnswer({company,person:sara,agent,what:'answered'},{db,install,send}),1);
 assert.equal(pushes.length,1);
});

test('nobody is told when the database names no browser: removed, the Agent hidden, or the switch off',async()=>{
 const {pushes,send}=aService();
 assert.equal(await pushAgentAnswer({company,person:sara,agent,what:'answered'},{db:aDatabase(null),install,send}),0);
 // An install with no push key sends none, and asks nothing.
 const db=aDatabase(lead([aBrowser('phone')]));
 assert.equal(await pushAgentAnswer({company,person:sara,agent,what:'answered'},{db,install:null,send}),0);
 assert.deepEqual([pushes.length,db.asked.length],[0,0]);
});

test('with the chat open and visible in one browser nothing is sent to any; hidden, or gone without a word, it is sent',async()=>{
 const conversation=randomUUID(), browsers=[aBrowser('phone'),aBrowser('laptop')], db=aDatabase(lead(browsers));
 const {pushes,send}=aService(); const start=Date.now();
 const tell=(now=start)=>pushAgentAnswer({company,person:sara,agent,conversation,what:'answered'},{db,install,send,now:()=>now});
 looks({person:sara,chat:conversation,tab:'one',at:1,looking:true},start);
 assert.equal(await tell(),0);
 // Another chat, or another person looking at this one, keeps nothing back.
 looks({person:randomUUID(),chat:conversation,tab:'theirs',at:1,looking:true},start);
 looks({person:sara,chat:conversation,tab:'two',at:1,looking:true},start);
 looks({person:sara,chat:conversation,tab:'one',at:2,looking:false},start);
 assert.equal(await tell(),0,'a second tab still shows it');
 looks({person:sara,chat:conversation,tab:'two',at:2,looking:false},start);
 // A beat sent before the tab was hidden and heard after it changes nothing.
 looks({person:sara,chat:conversation,tab:'two',at:1,looking:true},start);
 assert.equal(await tell(),2);
 // A page that went without saying so (a browser killed, a computer asleep) is looked at no more after a while.
 looks({person:sara,chat:conversation,tab:'three',at:1,looking:true},start);
 assert.equal(await tell(start+lookingFor-1),0);
 assert.equal(await tell(start+lookingFor),2);
 assert.equal(pushes.length,4);
});

test('who is looking goes with the Turns to the process that takes over',async()=>{
 const chat=randomUUID(), now=Date.now();
 looks({person:sara,chat,tab:'one',at:5,looking:true},now);
 const given=structuredClone(giveLooking()); forgetLooking(); takeLooking(given);
 const db=aDatabase(lead([aBrowser('phone')])), {send}=aService();
 assert.equal(await pushAgentAnswer({company,person:sara,agent,conversation:chat,what:'answered'},{db,install,send}),0);
 takeLooking(undefined);
 assert.equal(await pushAgentAnswer({company,person:sara,agent,conversation:chat,what:'answered'},{db,install,send}),1,'a process of a build before this gives none');
});

test('a browser that is gone is forgotten, a busy push service is asked once more, and one failure holds back no other browser',async()=>{
 const [gone,busy,broken,phone]=['gone','busy','broken','phone'].map(aBrowser);
 const db=aDatabase(lead([gone,busy,broken,phone]));
 const {pushes,send}=aService((url,time)=>url===gone.endpoint?410:url===busy.endpoint?time===1?503:201:url===broken.endpoint?new Error('refused'):201);
 assert.equal(await pushAgentAnswer({company,person:sara,agent,what:'answered'},{db,install,send,pause:1}),2);
 assert.deepEqual(db.dropped,[{c:company,p:sara,address:gone.endpoint,browser_key:gone.p256dh}]);
 assert.deepEqual(pushes.map(one=>one.url.split('/').at(-1)).sort(),['broken','busy','busy','gone','phone']);
});

test('a long Arabic Agent name and a long English one are whole in it, each read in its own direction',async()=>{
 const phone=aBrowser('phone');
 for(const [name,title] of [['مديرة حملات التسويق '.repeat(5).trim(),`\u2068${'مديرة حملات التسويق '.repeat(5).trim()}\u2069`],['Marketing Campaigns '.repeat(5).trim(),'Marketing Campaigns '.repeat(5).trim()],
  ['ليلى Sales 2','\u2068ليلى Sales 2\u2069']]) {
  const {pushes,send}=aService();
  await pushAgentAnswer({company,person:sara,agent,what:'answered'},{db:aDatabase({...lead([phone]),agent:name}),install,send});
  const said=read(pushes[0].message.body,phone);
  assert.deepEqual([said.title,said.body],[title,'Answered you'],'what happened stands on its own line, so a long name cut by the phone never hides it');
  assert.ok(Buffer.byteLength(JSON.stringify(said))<=largestMessage);
 }
});
