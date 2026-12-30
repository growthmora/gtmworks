import { test, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { agentProfiles, engineServing } from './engine-records.mjs';
import { companyEngine } from '../lib/engine/handle.mjs';
import { enter } from '../lib/holding.mjs';
import { forgetLooking, looks } from '../lib/looking.mjs';
import { pushInstall } from '../lib/push-devices.mjs';
import { followTeamRun, following, giveTeamRuns, mentionWith, takeTeamRuns, tellWith } from '../lib/team-chat-told.mjs';
import { keepMentions, pushMention } from '../lib/team-chat-mentions.mjs';
import { idOf } from '../lib/team-chat-message.mjs';

// #5084: the Members a Team chat's message mentions are told once it is in the chat, each once. On the Hermes wire fake; the database is
// a stand-in that keeps a row for a message and a person as write_team_chat_mentions does (supabase/tests/team_chat_mentions.sql proves
// the real one: who may still be told, and what is read already), and the push service a function that answers as one does.
const company='10000000-0000-4000-8000-000000005084', agent=randomUUID(), sara=randomUUID(), omar=randomUUID(), nour=randomUUID(), profile='ag-mentions';
/** @type {Awaited<ReturnType<typeof engineServing>>} */
let fake; let session='';
/** @type {any} */
let engine;
/** @type {any[]} */ let told=[]; /** @type {any[]} */ let asked=[]; /** @type {Set<string>} */ let rows=new Set(); let down=0;
const db={rpc:async(/** @type {string} */ name,/** @type {any} */ values)=>{
 assert.equal(name,'write_team_chat_mentions'); asked.push(values);
 if(down-->0) return {data:null,error:{message:'down'}};
 const fresh=values.people.filter((/** @type {string} */ one)=>!rows.has(`${values.message} ${one}`)); for(const one of fresh) rows.add(`${values.message} ${one}`);
 return {data:fresh.filter((/** @type {string} */ one)=>one!==values.writer&&!values.looking.includes(one)),error:null};
}};
following.every=10; following.soon=10;
before(async()=>{
 agentProfiles.set(agent,profile);
 fake=await engineServing(company);
 fake.settings.profiles.set(profile,{soul:'',provider:'custom',model:'fake-model',key:fake.settings.key,config:{},credentials:{}});
 engine=/** @type {any} */((await companyEngine(company))?.on(profile));
 session=(await engine.botChat.open({name:'Lead'})).session;
});
after(()=>{ enter('page'); return fake.close(); });
beforeEach(t=>{ enter('holder'); told=[]; asked=[]; rows=new Set(); down=0; forgetLooking(); takeTeamRuns(undefined); tellWith(async()=>1); mentionWith((one,sent)=>keepMentions(one,sent,{db,tell:async mention=>{ told.push(mention); return 1; }}));
 /** @type {any} */(t).mock?.method(console,'error',()=>{}); });
async function until(/** @type {()=>any} */ check,/** @type {string} */ what) { for(const ends=Date.now()+5000;;) { const got=await check(); if(got) return got; if(Date.now()>ends) assert.fail(`waited for ${what}`); await new Promise(resolve=>setTimeout(resolve,5)); } }
const quiet=()=>new Promise(resolve=>setTimeout(resolve,120));
const send=async(/** @type {string[]} */ mentions,words='hello')=>{ const run=await engine.botChat.send({session,input:`Message from Sara: ${randomUUID()} ${words}`,idempotencyKey:`team-chat:${randomUUID()}`}); followTeamRun({run,company,agent,profile,person:sara,mentions}); return run; };

test('each Member a message mentions is told once, by who and at that message, also when it is sent again',async()=>{
 const run=await send([omar,nour]);
 await until(()=>told.length===2,'both to be told');
 followTeamRun({run,company,agent,profile,person:sara,mentions:[omar,nour]});
 await quiet();
 const stored=(await engine.botChat.read(session,{limit:50})).messages.findLast((/** @type {any} */ one)=>one.role==='user');
 assert.deepEqual(told,[omar,nour].map(person=>({company,person,agent,message:idOf(stored),by:sara})));
 assert.equal(asked.length,1); assert.equal(asked[0].at,new Date(stored.timestamp*1000).toISOString());
 assert.equal(giveTeamRuns().runs.size,0,'nothing is read once nothing is awaited');
 // A second process, or a page whose answer was lost after a restart, asks again: the rows are there.
 takeTeamRuns(undefined); followTeamRun({run,company,agent,profile,person:sara,mentions:[omar,nour]});
 await until(()=>asked.length===2,'the second time'); await quiet();
 assert.equal(told.length,2);
});

test('one whose chat is open and visible is not told, nor is who names themselves',async()=>{
 looks({person:omar,chat:agent,tab:'one',at:1,looking:true}); looks({person:nour,chat:randomUUID(),tab:'one',at:1,looking:true});
 await send([omar,sara,nour]);
 await until(()=>told.length,'the one who is away'); await quiet();
 assert.deepEqual(told.map(one=>one.person),[nour]); assert.deepEqual(asked[0].looking,[omar]);
});

test('a message behind another Turn tells once its own begins, and a database that does not answer delays it and loses nobody',async()=>{
 const {questions}=fake.settings;
 fake.settings.questions=(/** @type {string} */ text)=>text.includes('ask me')?[{question:'Which plan?',choices:['Starter','Team']}]:[];
 try {
  const first=await send([],'ask me'); down=3; await send([omar],'behind');
  await quiet(); assert.deepEqual([told,asked],[[],[]],'the chat does not hold it yet');
  Object.assign(/** @type {any} */(fake.settings.runs.find((/** @type {any} */ run)=>run.id===first)).asked[0],{settled:'answered',answer:'Team'});
  await until(()=>told.length,'the mention'); await quiet();
  assert.equal(asked.length,4); assert.equal(told.length,1); assert.equal(giveTeamRuns().runs.size,0);
 } finally { fake.settings.questions=questions; }
});

test('a database away for longer than the message is looked for loses nobody',async()=>{
 down=60; await send([omar]);
 await until(()=>told.length,'the mention'); assert.equal(asked.length,61); assert.equal(told.length,1);
 await until(()=>giveTeamRuns().runs.size===0,'nothing left to follow');
});

test('a push service that is slow to take a mention holds up no other answer',async()=>{
 /** @type {string[]} */ const answered=[]; tellWith(async one=>{ answered.push(one.person); return 1; });
 let taking=false; mentionWith((one,sent)=>keepMentions(one,sent,{db,tell:()=>{ taking=true; return new Promise(()=>{}); }}));
 await send([omar]); await until(()=>taking,'the push to begin');
 answered.length=0; const run=await engine.botChat.send({session,input:`Message from Nour: ${randomUUID()} hello`,idempotencyKey:`team-chat:${randomUUID()}`}); followTeamRun({run,company,agent,profile,person:nour});
 await until(()=>answered.includes(nour),'the other answer');
});

test('a message still to be told goes with the Turns to the process that takes over',async()=>{
 enter('lent'); await send([omar]); await quiet(); assert.deepEqual(told,[]);
 const given=structuredClone(giveTeamRuns()); enter('follower'); await until(()=>giveTeamRuns().runs.size===0,'the one that gave to follow no more');
 takeTeamRuns(given); enter('holder');
 await until(()=>told.length,'the mention'); await quiet(); assert.equal(told.length,1);
});

test('the notification says who and in which Agent\'s Team chat, opens the chat at the message, and holds no word of it',async()=>{
 const install=/** @type {NonNullable<ReturnType<typeof pushInstall>>} */(pushInstall(/** @type {any} */({PLAN_BOARD_KEY:randomBytes(32).toString('hex'),APP_ORIGIN:'https://gtm.example'})));
 const ecdh=createECDH('prime256v1'), secret=randomBytes(16);
 const browser={person:omar,endpoint:'https://push.example.com/phone',p256dh:ecdh.generateKeys('base64url'),auth:secret.toString('base64url'),made:'1700000000000001'};
 const read=(/** @type {Buffer} */ body)=>{
  const salt=body.subarray(0,16), theirs=body.subarray(21,86);
  const shared=Buffer.from(hkdfSync('sha256',ecdh.computeSecret(theirs),secret,Buffer.concat([Buffer.from('WebPush: info\0'),ecdh.getPublicKey(),theirs]),32));
  const part=(/** @type {string} */ info,/** @type {number} */ length)=>Buffer.from(hkdfSync('sha256',shared,salt,Buffer.from(`Content-Encoding: ${info}\0`),length));
  const open=createDecipheriv('aes-128-gcm',part('aes128gcm',16),part('nonce',12)), sealed=body.subarray(86); open.setAuthTag(sealed.subarray(-16));
  const text=Buffer.concat([open.update(sealed.subarray(0,-16)),open.final()]); return JSON.parse(text.subarray(0,text.lastIndexOf(2)).toString());
 };
 /** @type {any[]} */ const pushes=[]; /** @type {any[]} */ const calls=[];
 const asks=(/** @type {any} */ data)=>({rpc:async(/** @type {string} */ name,/** @type {any} */ values)=>{ calls.push([name,values]); return {data,error:null}; }});
 const tell=(/** @type {any} */ data)=>pushMention({company,person:omar,agent,message:77,by:sara},{db:asks(data),install,send:async(_url,message)=>{ pushes.push(message); return {status:201}; }});
 assert.equal(await tell({slug:'acme',agent:'Lead',by:'سارة محمود',browsers:[browser]}),1);
 assert.deepEqual(calls,[['team_chat_mention_browsers',{c:company,p:omar,agent,writer:sara}]]);
 const {mark:_mark,...said}=read(pushes[0].body);
 assert.deepEqual(said,{title:'\u2068سارة محمود\u2069',body:'Mentioned you in Lead’s team chat',open:`/c/acme/team/${agent}?message=77`,tag:`mention-${agent}-77`,lang:'en',
  for:omar,neutral:'Someone was mentioned in gtmworks',endpoint:browser.endpoint,made:browser.made});
 assert.equal(await tell(null),0,'nobody the database names no browser for');
 assert.equal(pushes.length,1);
});
