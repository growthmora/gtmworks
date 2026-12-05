// The Plan board Add-on on a real install (#1366, #1367, ADR 0045), run by the install proof's proxy area in a Node
// container against the HTTPS proxy in front of the install, after first run made its first Administrator and their
// Company, as the Engine dashboard's check is (scripts/check-install-engine-dashboard.mjs). PLAN_BOARD_STEP says which:
// - request: before the install has the Add-on, the Plan board is the missing page, and the Administrator's Install
//   (what the Add-ons page calls) records a request for the updater and starts nothing; the area then runs the updater.
// - gate: the updater started the Add-on's own container from the image it built (scripts/install.sh addon); here it is
//   driven through gtmworks's gate:
// - the Administrator opens the Plan board in gtmworks's frame (/c/<slug>/plan), whose page inside is the Add-on's, and
//   the Add-on's page, its API route (which answers who the gate said they are) and its socket through the gate;
// - a Viewer of the same Company, made here, opens them too, as a Viewer;
// - an Administrator of another Company only, made here, and a signed-out person each get the missing page there on a
//   page and an API route, and no socket;
// - the Viewer's socket closes within five seconds of their membership ending, and a new one is refused;
// - the Administrator makes a board, a list and a Plan card and moves the card to a second list (#1368): each change is
//   in the board's activity; the Viewer reads the board and may not change it.
// - the Administrator makes a board, removes the Add-on for the Company (the Plan board is the missing page again, and
//   the install keeps running it), and installs it again with no pull: the board is there as it was.
// The direct request to the Add-on's container that skips the gate is the area's own check, from inside the install
// network (scripts/ci-install-check.sh).
//   APP_ORIGIN, NEXT_PUBLIC_SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY, SIGN_IN_EMAIL, SIGN_IN_PASSWORD
import assert from 'node:assert/strict';
import { request as httpsRequest } from 'node:https';
import { request as httpRequest } from 'node:http';
import { randomBytes, randomUUID } from 'node:crypto';

const origin=process.env.APP_ORIGIN, anon=process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, service=process.env.SUPABASE_SERVICE_ROLE_KEY;
const email=process.env.SIGN_IN_EMAIL, password=process.env.SIGN_IN_PASSWORD, step=process.env.PLAN_BOARD_STEP;
assert.ok(origin&&anon&&service&&email&&password,'APP_ORIGIN, the two keys, SIGN_IN_EMAIL and SIGN_IN_PASSWORD are set');
assert.ok(['request','gate'].includes(step),'PLAN_BOARD_STEP is request or gate');
// The install runs self-hosted, where the app's sign-in keeps the session in this cookie (lib/supabase-settings.mjs).
const cookieName='sb-gtmworks-auth-token';
const asService={apikey:service,Authorization:`Bearer ${service}`,'content-type':'application/json'};
async function json(path,init={}) {
 const answer=await fetch(`${origin}${path}`,init);
 const text=await answer.text();
 assert.ok(answer.ok,`${init.method??'GET'} ${path}: HTTP ${answer.status} ${text.slice(0,300)}`);
 return text?JSON.parse(text):null;
}
async function sessionOf(who,secret) {
 const session=await json('/auth/v1/token?grant_type=password',{method:'POST',headers:{apikey:anon,'content-type':'application/json'},body:JSON.stringify({email:who,password:secret})});
 return {person:session.user.id,token:session.access_token,cookie:`${cookieName}=base64-${Buffer.from(JSON.stringify(session)).toString('base64url')}`};
}
/** A write through the gate, as the Add-on's page makes it: JSON from the app's own origin. */
async function send(method,path,cookie,body) {
 const answer=await fetch(`${origin}${path}`,{method,redirect:'manual',headers:{cookie,origin,'content-type':'application/json'},body:JSON.stringify(body)});
 const text=await answer.text();
 return {status:answer.status,body:text?JSON.parse(text):null};
}
async function get(path,cookie='') {
 const answer=await fetch(`${origin}${path}`,{redirect:'manual',headers:cookie?{cookie}:{}});
 return {status:answer.status,body:await answer.text()};
}
/** A socket of the Add-on through the web server: its status, and when it opened, the socket, its first frame and when it closed. */
function socketOf(path,cookie='') {
 const url=new URL(path,origin);
 const request=url.protocol==='https:'?httpsRequest:httpRequest;
 return new Promise(resolve=>{
  const asked=request(url,{headers:{Connection:'Upgrade',Upgrade:'websocket','Sec-WebSocket-Version':'13','Sec-WebSocket-Key':randomBytes(16).toString('base64'),origin:url.origin,...(cookie?{cookie}:{})}});
  asked.setTimeout(15000,()=>{ asked.destroy(); resolve({status:'timed out'}); });
  asked.on('upgrade',(_answer,socket,early)=>{
   asked.setTimeout(0);
   const live={status:101,socket,text:early.toString('utf8'),closedAt:null};
   socket.on('data',data=>{ live.text+=data.toString('utf8'); });
   socket.on('close',()=>{ live.closedAt=Date.now(); });
   socket.on('error',()=>{});
   resolve(live);
  });
  asked.on('response',answer=>{ answer.resume(); resolve({status:answer.statusCode}); });
  asked.on('error',error=>resolve({status:error.message}));
  asked.end();
 });
}
const until=async(what,done,within)=>{ const end=Date.now()+within; while(!done()) { assert.ok(Date.now()<end,what); await new Promise(resolve=>setTimeout(resolve,100)); } };

const {person:ownerId,cookie:owner,token}=await sessionOf(email,password);
const [{company,companies:{slug}}]=await json(`/rest/v1/members?select=company:company_id,companies(slug)&person_id=eq.${ownerId}&role=eq.owner&removed_at=is.null&limit=1`,{headers:asService});
const frame=`/c/${slug}/plan`, prefix=`/c/${slug}/plan/addon`;
const missing=await get(`/c/no-such-company-${randomUUID().slice(0,8)}/plan/addon`,owner);
assert.equal(missing.status,404,'a Company that does not exist is the missing page');
// The Add-ons page's actions call these as the Administrator (app/addons-actions.ts).
const asOwner=name=>json(`/rest/v1/rpc/${name}`,{method:'POST',headers:{apikey:anon,Authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({c:company,a:'plan-board'})});

if(step==='request') {
 assert.equal((await get(frame,owner)).status,404,'before the install has the Add-on, the Plan board is the missing page');
 assert.equal((await get(prefix,owner)).status,404,'and so is the Add-on\'s page');
 assert.equal(await asOwner('install_addon'),'requested','Install on an install that does not run the Add-on waits for the updater');
 assert.equal(await asOwner('install_addon'),'requested','asking again waits for the same run');
 assert.equal((await get(frame,owner)).status,404,'the Plan board stays the missing page until the updater has it running');
 console.log(`The Administrator of ${slug} asked for the Plan board Add-on; the request waits for the updater`);
 process.exit(0);
}

// The Administrator: gtmworks's frame holds the Add-on's page, and the page, the API and the socket answer through the gate.
const framed=await get(frame,owner);
assert.equal(framed.status,200,`the Plan board's frame: HTTP ${framed.status}`);
assert.match(framed.body,new RegExp(`<iframe[^>]*src="${prefix}"`),'gtmworks\'s frame holds the Add-on\'s page');
const page=await get(prefix,owner);
assert.equal(page.status,200,`the Add-on's page through the gate: HTTP ${page.status} ${page.body.slice(0,200)}`);
assert.match(page.body,/data-plan-board-version="/,'the page is the Add-on\'s own');
assert.deepEqual(JSON.parse((await get(`${prefix}/api/me`,owner)).body).role,'owner','the Add-on is told the Administrator\'s Role');
const ownerSocket=await socketOf(`${prefix}/live`,owner);
assert.equal(ownerSocket.status,101,`the Add-on's socket through the gate: ${ownerSocket.status}`);
await until('the Add-on\'s socket says hello',()=>ownerSocket.text.includes('"kind":"hello"'),5000);
ownerSocket.socket.destroy();
console.log(`The Administrator of ${slug} opened the Plan board in gtmworks's frame, and the Add-on's page, API route and socket through its gate`);

// The board (#1368): made, given lists and a Plan card, the card moved, each change in the activity.
const made=await send('POST',`${prefix}/api/boards`,owner,{name:'Install plan'});
assert.equal(made.status,201,`the Administrator makes a board: ${JSON.stringify(made)}`);
const board=made.body.id;
const ideas=await send('POST',`${prefix}/api/boards/${board}/lists`,owner,{name:'Ideas'});
const doing=await send('POST',`${prefix}/api/boards/${board}/lists`,owner,{name:'Doing'});
assert.deepEqual([ideas.status,doing.status],[201,201],'two lists are added');
const card=await send('POST',`${prefix}/api/lists/${ideas.body.id}/cards`,owner,{name:'First post',at:'end'});
assert.equal(card.status,201,'a Plan card is added');
// The board's socket (#1369), opened as an open board opens it: the move reaches it, as its activity entry.
const boardSocket=await socketOf(`${prefix}/live?board=${board}`,owner);
assert.equal(boardSocket.status,101,`the board's socket through the gate: ${boardSocket.status}`);
await until('the board\'s socket says hello',()=>boardSocket.text.includes('"kind":"hello"'),5000);
assert.equal((await send('PATCH',`${prefix}/api/cards/${card.body.id}`,owner,{list:doing.body.id,position:1000})).status,200,'the card is moved');
await until('the move reaches the board\'s socket',()=>boardSocket.text.includes('"kind":"card.moved"'),5000);
boardSocket.socket.destroy();
const read=JSON.parse((await get(`${prefix}/api/boards/${board}`,owner)).body);
assert.deepEqual(read.lists.map(list=>[list.name,list.cards.map(one=>one.name)]),[['Ideas',[]],['Doing',['First post']]],'the board holds the moved card');
const kinds=JSON.parse((await get(`${prefix}/api/boards/${board}/activity`,owner)).body).map(entry=>entry.kind);
assert.deepEqual(kinds,['card.moved','card.created','list.created','list.created','board.created'],'each change is in the activity');
console.log('The Administrator made a Plan board with two lists, added a Plan card and moved it, each change in the board\'s activity, the move on the board\'s socket');

// A Viewer of the same Company, and their membership ending.
const viewerEmail='plan-viewer@example.com', viewerSecret='plan-viewer-password';
const viewer=await json('/auth/v1/admin/users',{method:'POST',headers:asService,body:JSON.stringify({email:viewerEmail,password:viewerSecret,email_confirm:true})});
await json('/rest/v1/people',{method:'POST',headers:{...asService,Prefer:'resolution=ignore-duplicates'},body:JSON.stringify({id:viewer.id,name:'Plan viewer'})});
await json('/rest/v1/members',{method:'POST',headers:asService,body:JSON.stringify({company_id:company,person_id:viewer.id,role:'viewer'})});
const {cookie:viewerCookie}=await sessionOf(viewerEmail,viewerSecret);
assert.equal(JSON.parse((await get(`${prefix}/api/me`,viewerCookie)).body).role,'viewer','the Add-on is told the Viewer\'s Role');
assert.equal((await get(`${prefix}/api/boards/${board}`,viewerCookie)).status,200,'the Viewer reads the board');
assert.equal((await send('POST',`${prefix}/api/boards/${board}/lists`,viewerCookie,{name:'Mine'})).status,403,'the Viewer may not change it');
const viewerSocket=await socketOf(`${prefix}/live`,viewerCookie);
assert.equal(viewerSocket.status,101,`the Viewer's socket: ${viewerSocket.status}`);
await until('the Viewer\'s socket says hello',()=>viewerSocket.text.includes('"kind":"hello"'),5000);
const ended=Date.now();
await json(`/rest/v1/members?company_id=eq.${company}&person_id=eq.${viewer.id}`,{method:'PATCH',headers:asService,body:JSON.stringify({removed_at:new Date().toISOString()})});
await until('the Viewer\'s socket closed within five seconds of their membership ending',()=>viewerSocket.closedAt!==null,7000);
assert.ok(viewerSocket.closedAt-ended<5000,`the Viewer's socket closed ${viewerSocket.closedAt-ended} ms after their membership ended`);
assert.equal((await socketOf(`${prefix}/live`,viewerCookie)).status,404,'no new socket once their membership ended');
console.log(`A Viewer's socket closed ${viewerSocket.closedAt-ended} ms after their membership ended, and no new one opened`);

// An Administrator of another Company only, and a signed-out person.
const otherEmail='plan-other-owner@example.com', otherSecret='plan-other-owner-password';
const other=await json('/auth/v1/admin/users',{method:'POST',headers:asService,body:JSON.stringify({email:otherEmail,password:otherSecret,email_confirm:true})});
await json('/rest/v1/people',{method:'POST',headers:{...asService,Prefer:'resolution=ignore-duplicates'},body:JSON.stringify({id:other.id,name:'Another Administrator'})});
// A Company needs an Engine record; this one's is never asked.
const [engine]=await json('/rest/v1/company_engines',{method:'POST',headers:{...asService,Prefer:'return=representation'},body:JSON.stringify({address:'http://127.0.0.1:9',key_encrypted:'never-asked'})});
const [otherCompany]=await json('/rest/v1/companies',{method:'POST',headers:{...asService,Prefer:'return=representation'},body:JSON.stringify({id:randomUUID(),slug:'plan-other-company',name:'Another Plan Company',engine_id:engine.id})});
await json('/rest/v1/members',{method:'POST',headers:asService,body:JSON.stringify({company_id:otherCompany.id,person_id:other.id,role:'owner'})});
// The Company's Owner leaves it once the checks end, so the proxy area's later checks, which wait for every Company with
// an Owner to have its Engine's plugin, do not wait for this one's, whose Engine is never started (as the Engine
// dashboard's check does).
try {
 const {cookie:otherCookie}=await sessionOf(otherEmail,otherSecret);
 for(const [who,cookie] of [['an Administrator of another Company only',otherCookie],['a signed-out person','']]) {
  for(const path of [prefix,`${prefix}/b/${board}`,`${prefix}/api/boards/${board}`,`${prefix}/api/me`]) {
   const answer=await get(path,cookie);
   assert.deepEqual(answer,missing,`${who} gets the missing page at ${path}`);
  }
  assert.equal((await socketOf(`${prefix}/live`,cookie)).status,404,`${who} opens no socket`);
 }
} finally {
 await json(`/rest/v1/members?company_id=eq.${otherCompany.id}&person_id=eq.${other.id}`,{method:'PATCH',headers:asService,body:JSON.stringify({removed_at:new Date().toISOString()})});
}
console.log('An Administrator of another Company only and a signed-out person got the missing page on the Add-on\'s page and API route, and no socket');

// A board, the Add-on removed for the Company with its boards kept, and installed again with no pull.
const kept=await fetch(`${origin}${prefix}/boards`,{method:'POST',redirect:'manual',headers:{cookie:owner,'content-type':'application/x-www-form-urlencoded',origin},body:'name=Install+proof+board'});
assert.equal(kept.status,303,`the Administrator makes a board: HTTP ${kept.status}`);
const keptBoard=kept.headers.get('location');
assert.match(keptBoard??'',new RegExp(`^${prefix}/b/[0-9a-f-]{36}$`),'the new board\'s page');
assert.match((await get(keptBoard,owner)).body,/Install proof board/,'the board\'s page names it');
assert.equal(await asOwner('remove_addon'),true,'Remove turns the Add-on off for the Company');
for(const path of [frame,prefix,keptBoard]) assert.equal((await get(path,owner)).status,404,`removed, the Plan board is the missing page at ${path}`);
assert.equal(await asOwner('install_addon'),'on','Install again on an install that runs it turns it on at once, with no pull');
assert.match((await get(prefix,owner)).body,/Install proof board/,'installed again, the board is there as it was');
console.log('The Administrator made a board, removed the Plan board with the board kept, and installed it again with no pull: the board was there');
