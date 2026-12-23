import { test, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

// #4439: the browsers a person allowed to show their notifications, a computer or a phone, are gtmworks's own. The gate
// answers their two addresses itself, for a Member of the Company, on an install that has no Plan board and in a Company
// whose Plan board is off (a Guest has a Company only while it is on), and asks the Add-on nothing. The database is a stand-in here; what its functions keep
// is supabase/tests/push_subscriptions.sql's.
const company='10000000-0000-4000-8000-000000000001', person='20000000-0000-4000-8000-000000000001', other='20000000-0000-4000-8000-000000000002';
const asked=[];
let answers=true;
const supabase=createServer(async(request,answer)=>{
 let body=''; for await(const chunk of request) body+=chunk;
 asked.push([request.url.replace('/rest/v1/rpc/',''),JSON.parse(body||'null')]);
 if(answers===null) { answer.writeHead(500,{'content-type':'application/json'}); answer.end('{"message":"down"}'); return; }
 answer.writeHead(200,{'content-type':'application/json'});
 answer.end(JSON.stringify(answers));
});
await new Promise(resolve=>supabase.listen(0,'127.0.0.1',resolve));
after(()=>{ supabase.closeAllConnections(); supabase.close(); });
process.env.NEXT_PUBLIC_SUPABASE_URL=`http://127.0.0.1:${supabase.address().port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY='service-role-test';
// No Add-on on this install: only its key, which every install has.
delete process.env.PLAN_BOARD_ADDRESS;
const key=randomBytes(32).toString('hex');
process.env.PLAN_BOARD_KEY=key;
const { planBoardAnswer }=await import('../lib/plan-board-gate.mjs');
const { pushInstall }=await import('../lib/push-devices.mjs');
beforeEach(()=>{ asked.length=0; answers=true; process.env.PLAN_BOARD_KEY=key; });

/** The person's own client: the Company by its address, and their standing in it. @param {'contributor'|'viewer'|'guest'|null} standing */
const client=standing=>{
 const row=table=>table==='companies'?(standing&&standing!=='guest'?{id:company,slug:'acme',name:'Acme'}:null)
  :standing&&standing!=='guest'?{role:standing}:null;
 const chain=table=>{ const made={select:()=>made,eq:()=>made,is:()=>made,maybeSingle:async()=>({data:row(table),error:null})}; return made; };
 return {from:chain,rpc:async name=>{
  assert.notEqual(name,'plan_board_turned_on','whether the Plan board is on is not asked');
  return {data:standing==='guest'&&(name==='guest_companies'?[{id:company,slug:'acme',name:'Acme'}]:name==='is_company_guest'),error:null};
 }};
};
const root='http://app.test/c/acme/plan/addon';
/** @param {string} path @param {{method?:string,body?:unknown,standing?:any,signedIn?:boolean,headers?:Record<string,string>}} [how] */
const ask=(path,{method='GET',body,standing='contributor',signedIn=true,headers={}}={})=>planBoardAnswer(
 new Request(root+path,{method,headers:{host:'app.test',origin:'http://app.test',...headers},...(body===undefined?{}:{body:typeof body==='string'?body:JSON.stringify(body)})}),
 {db:client(standing),person:signedIn?person:null,slug:'acme',pathname:`/c/acme/plan/addon${path}`,search:'',allowed:async()=>standing?'allowed':'refused'});
const browser=()=>{ const ecdh=createECDH('prime256v1'); return {p256dh:ecdh.generateKeys('base64url'),auth:randomBytes(16).toString('base64url')}; };
const endpoint='https://push.example.com/send/one';

test('a Contributor, a Viewer and a Guest are given the service worker and the key with no Plan board on the install; anyone else gets the missing page',async()=>{
 for(const standing of ['contributor','viewer','guest']) {
  const worker=await ask('/sw.js',{standing});
  assert.equal(worker.status,200,standing);
  assert.match(worker.headers.get('content-type'),/^text\/javascript/);
  assert.match(await worker.text(),/addEventListener\('push'/);
  const keyed=await ask('/api/push',{standing});
  assert.equal(keyed.headers.get('cache-control'),'no-store');
  // The public half alone, and who is signed in, which the service worker asks before it shows a push.
  assert.deepEqual(await keyed.json(),{key:pushInstall().publicKey,person},standing);
 }
 for(const how of [{standing:null},{signedIn:false}]) for(const path of ['/sw.js','/api/push']) assert.equal((await ask(path,how)).status,404,`${path} ${JSON.stringify(how)}`);
 // The Add-on's other pages are not here with it.
 assert.equal((await ask('/')).status,404);
 // An install with no key signs nothing, and has neither.
 for(const none of [undefined,'','short']) {
  if(none===undefined) delete process.env.PLAN_BOARD_KEY; else process.env.PLAN_BOARD_KEY=none;
  for(const path of ['/sw.js','/api/push']) assert.equal((await ask(path)).status,404,path);
 }
 assert.deepEqual(asked,[]);
});

test('a browser turned on, renewed and turned off is kept for the person signed in, and for nobody a request names',async()=>{
 const keys=browser();
 const on=await ask('/api/push',{method:'PUT',body:{endpoint,keys,person:other}});
 assert.deepEqual([on.status,await on.json()],[200,{subscribed:true}]);
 assert.deepEqual(asked.pop(),['keep_push_subscription',{c:company,p:person,address:endpoint,browser_key:keys.p256dh,browser_auth:keys.auth,renewing:false,previous:null}]);
 answers=false;
 const renewed=await ask('/api/push',{method:'PUT',body:{endpoint,keys,refresh:true,previous:'https://push.example.com/send/old'}});
 assert.deepEqual(await renewed.json(),{subscribed:false},'one that is another person\'s is said not to be theirs');
 assert.deepEqual(asked.pop()[1],{c:company,p:person,address:endpoint,browser_key:keys.p256dh,browser_auth:keys.auth,renewing:true,previous:'https://push.example.com/send/old'});
 answers=true;
 assert.deepEqual(await (await ask('/api/push',{method:'DELETE',body:{endpoint}})).json(),{subscribed:false});
 assert.deepEqual(asked.pop(),['drop_push_subscription',{c:company,p:person,address:endpoint}]);
 // Not from another site, not to an address inside the network, not with keys that are none, not a body too large.
 const bad=[[{method:'PUT',body:{endpoint,keys},headers:{origin:'https://elsewhere.example'}},404],[{method:'PUT',body:{endpoint:'https://10.0.0.5/x',keys}},400],
  [{method:'PUT',body:{endpoint,keys:{p256dh:'x',auth:'y'}}},400],[{method:'PUT',body:'not json'},400],[{method:'PUT',body:JSON.stringify({endpoint,keys,more:'x'.repeat(9000)})},400],[{method:'DELETE',body:{}},400],[{method:'POST',body:{}},404]];
 for(const [how,status] of bad) assert.equal((await ask('/api/push',how)).status,status,JSON.stringify(how).slice(0,80));
 assert.deepEqual(asked,[]);
 // A database that does not answer is said as that, so the switch does not show what was not kept.
 answers=null;
 assert.equal((await ask('/api/push',{method:'PUT',body:{endpoint,keys}})).status,503);
});

test('another person\'s browser is forgotten only by the mark of the push that reached it (#1799)',async()=>{
 const made='1700000000000001', mark=pushInstall().mark(company,other,endpoint,made);
 const forgotten=await ask('/api/push',{method:'DELETE',body:{endpoint,person:other,made,mark}});
 assert.deepEqual(await forgotten.json(),{subscribed:false,forgotten:true});
 assert.deepEqual(asked.pop(),['drop_push_subscription',{c:company,p:other,address:endpoint,made}]);
 for(const [body,status] of [[{endpoint,person:other,made,mark:'guess'},403],[{endpoint,person:other,made:'1700000000000002',mark},403],[{endpoint,person:other,mark},403],[{endpoint,person:'someone',made,mark},400]])
  assert.equal((await ask('/api/push',{method:'DELETE',body})).status,status);
 assert.deepEqual(asked,[]);
});
