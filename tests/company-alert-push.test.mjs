import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { alertMessage, pushCompanyAlerts } from '../lib/company-alert-push.mjs';
import { alertKinds } from '../lib/company-alert-words.mjs';
import { pushInstall } from '../lib/push-devices.mjs';
import { largestMessage } from '../addons/plan-board/push.mjs';

// #4439: an alert reaches the Administrators' phones and computers with gtmworks closed, once. The database is a stand-in
// that keeps what company_alerts_to_send and company_alert_sent do (supabase/tests/push_subscriptions.sql proves the real
// ones, who is an Administrator included); the push service is a function that answers as one does.
const install=pushInstall({PLAN_BOARD_KEY:randomBytes(32).toString('hex'),APP_ORIGIN:'https://gtm.example'});
const company='10000000-0000-4000-8000-000000000001', sara='20000000-0000-4000-8000-000000000001', omar='20000000-0000-4000-8000-000000000002';
/** A browser a person turned on, with the keys that read what it is sent. */
const aBrowser=(person,name)=>{
 const ecdh=createECDH('prime256v1'), secret=randomBytes(16);
 return {person,endpoint:`https://push.example.com/${name}`,p256dh:ecdh.generateKeys('base64url'),auth:secret.toString('base64url'),made:'1700000000000001',ecdh,secret};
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
const raised=Date.parse('2026-12-20T03:00:00Z');
const anAlert=(browsers,more={})=>({id:'44390000-0000-4000-8000-000000000001',company_id:company,slug:'acme',company:'Acme',kind:'ai_account',subject:'openai-codex',reason:'signed_out',names:['ChatGPT'],raised_at:new Date(raised).toISOString(),browsers,...more});
/** The database: its open alerts, those already sent, and the browsers dropped. */
const aDatabase=alerts=>{
 const sent=[], dropped=[], asked=[];
 return {sent,dropped,asked,rpc:async(name,values)=>{
  asked.push(name);
  if(name==='company_alerts_to_send') return {data:structuredClone(alerts.filter(alert=>!sent.includes(alert.id)).map(alert=>({...alert,browsers:alert.browsers.map(({ecdh:_e,secret:_s,...one})=>one)}))),error:null};
  if(name==='company_alert_sent') { sent.push(values.alert); return {data:null,error:null}; }
  if(name==='drop_push_subscription') { dropped.push(values); return {data:true,error:null}; }
  throw new Error(`not asked for: ${name}`);
 }};
};
/** A push service, answering each address as `says` does. */
const aService=(says=()=>201)=>{ const pushes=[]; return {pushes,send:async(url,message)=>{ pushes.push({url,message}); const said=says(url,pushes.filter(one=>one.url===url).length); if(said instanceof Error) throw said; return {status:said}; }}; };
const errors=[];
beforeEach(t=>{ errors.length=0; t.mock?.method(console,'error',(...said)=>{ errors.push(said.join(' ')); }); });

test('an alert is sent once to every browser of every Administrator, at the first pass and at any hour, and not again while its fault lasts',async()=>{
 const browsers=[aBrowser(sara,'phone'),aBrowser(sara,'laptop'),aBrowser(omar,'phone-two')];
 const db=aDatabase([anAlert(browsers)]), {pushes,send}=aService();
 const sent=new Map(), pass=()=>pushCompanyAlerts(db,{sent,install,send,now:()=>raised});
 assert.equal(await pass(),3);
 assert.deepEqual(pushes.map(one=>one.url).sort(),browsers.map(one=>one.endpoint).sort());
 assert.deepEqual(db.sent,[anAlert([]).id]);
 for(const {message} of pushes) { assert.equal(message.headers.Urgency,'high','a phone asleep is reached now'); assert.ok(message.signal instanceof AbortSignal); }
 for(let again=0;again<3;again++) assert.equal(await pass(),0);
 // A worker started again knows nothing of what it sent, and the database does.
 assert.equal(await pushCompanyAlerts(db,{install,send,now:()=>raised+60000}),0);
 assert.equal(pushes.length,3);
 // Nothing but the push: no mail, and nothing else asked of the database.
 assert.deepEqual([...new Set(db.asked)].sort(),['company_alert_sent','company_alerts_to_send']);
});

test('it says what the bell says and opens the page that puts it right, with no key, token or word of the provider',async()=>{
 const phone=aBrowser(sara,'phone');
 const db=aDatabase([anAlert([phone],{error:'401 invalid_grant',token:'sk-secret'})]), {pushes,send}=aService();
 await pushCompanyAlerts(db,{install,send,now:()=>raised});
 const said=read(pushes[0].message.body,phone);
 assert.deepEqual(said,{title:'Acme',body:'Signed out: ChatGPT\nNo other account can take over, so Agents have stopped. Sign in again in Settings › Providers.',open:'/c/acme/settings?section=models#md-providers',tag:`alert-${anAlert([]).id}`,lang:'en',
  for:sara,neutral:'An alert for an Administrator is waiting in gtmworks',endpoint:phone.endpoint,made:phone.made,mark:install.mark(company,sara,phone.endpoint,phone.made)});
 // Every kind and reason has its words here, and a long name is cut to one push record.
 for(const [kind,{reasons}] of Object.entries(alertKinds)) for(const reason of Object.keys(reasons)) assert.ok(JSON.parse(alertMessage(anAlert([],{kind,reason}),phone,install)).body.includes('ChatGPT'),`${kind} ${reason}`);
 assert.ok(Buffer.byteLength(alertMessage(anAlert([],{names:['ح'.repeat(5000)]}),phone,install))<=largestMessage);
 // What #4440 raises is sent as the bell says it, each opening what failed (lib/company-work-faults.mjs names the subjects).
 const work=(kind,subject,reason,names)=>{ const {body,open}=JSON.parse(alertMessage(anAlert([],{kind,subject,reason,names}),phone,install)); return [body.split('\n')[0],open]; };
 assert.deepEqual(work('app','notion','disconnected',['Notion']),['Disconnected: Notion','/c/acme/settings?section=apps&app=notion']);
 assert.deepEqual(work('routine','a1/r1','failed',['Weekly report','Lead']),['Routine failed: Weekly report (Lead)','/c/acme/settings?section=routines&agent=a1&routine=r1']);
 assert.deepEqual(work('request','a1/new-leads/4f','failed',['new-leads','Lead']),['Request from outside failed: new-leads (Lead)','/c/acme/agents/a1/tools#ag-wh-new-leads']);
 // One this version has no words for is not sent as something else, and is not asked about for ever.
 const strange=aDatabase([anAlert([phone],{kind:'something_new'})]);
 assert.equal(await pushCompanyAlerts(strange,{install,send,now:()=>raised}),0);
 assert.equal(strange.sent.length,1);
 assert.equal(pushes.length,1);
});

test('a push service that does not take it is asked again each pass for an hour, and no browser is sent it twice',async()=>{
 const browsers=['good','busy','down','gone','no'].map(name=>aBrowser(sara,name));
 const db=aDatabase([anAlert(browsers)]);
 const {pushes,send}=aService((url,time)=>url.endsWith('/busy')?(time<3?429:201):url.endsWith('/down')?new Error('ECONNREFUSED'):url.endsWith('/gone')?410:url.endsWith('/no')?400:201);
 const sent=new Map(); let now=raised;
 const pass=()=>pushCompanyAlerts(db,{sent,install,send,now:()=>now});
 const times=name=>pushes.filter(one=>one.url.endsWith(`/${name}`)).length;
 assert.equal(await pass(),1);
 // Gone at its push service, a browser is forgotten; the alert is not done while one is still to be reached.
 assert.deepEqual(db.dropped,[{c:company,p:sara,address:browsers[3].endpoint,browser_key:browsers[3].p256dh}]);
 assert.deepEqual(db.sent,[]);
 now+=60000; assert.equal(await pass(),0);
 now+=60000; assert.equal(await pass(),1);
 assert.deepEqual(['good','busy','down','gone','no'].map(times),[1,3,3,1,1]);
 now=raised+60*60*1000; await pass();
 assert.deepEqual(db.sent,[anAlert([]).id],'given up after an hour');
 now+=60000; await pass();
 assert.equal(times('down'),4);
 assert.equal(sent.size,0,'and nothing of it is kept in memory');
});

test('a person who stopped being an Administrator between two passes is sent nothing more, and an alert with no browser to go to is done',async()=>{
 const alert=anAlert([aBrowser(sara,'phone'),aBrowser(omar,'other')]);
 const db=aDatabase([alert,anAlert([],{id:'44390000-0000-4000-8000-000000000002'})]), {pushes,send}=aService(()=>503);
 const sent=new Map();
 await pushCompanyAlerts(db,{sent,install,send,now:()=>raised});
 assert.deepEqual(db.sent,['44390000-0000-4000-8000-000000000002']);
 // The database answers with the Administrators of now.
 alert.browsers.pop();
 await pushCompanyAlerts(db,{sent,install,send,now:()=>raised});
 assert.deepEqual(pushes.map(one=>one.url.split('/').at(-1)).sort(),['other','phone','phone']);
});

test('an install with no key to sign with asks nothing, and a database that does not answer fails the pass',async()=>{
 const db=aDatabase([anAlert([aBrowser(sara,'phone')])]);
 assert.equal(await pushCompanyAlerts(db,{install:pushInstall({})}),0);
 assert.deepEqual(db.asked,[]);
 await assert.rejects(pushCompanyAlerts({rpc:async()=>({data:null,error:new Error('down')})},{install}),/down/);
});
