import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:http';

// #1773: a public board's page loads about 21 modules, each the same bytes for every Company, and the gate asked
// public.plan_board_visited for each of them. The gate keeps that answer for a slug for a minute for page-file paths
// alone; the page, a card's address, the board read, its files and the calendar still ask every time. A visitor is
// signed out, so no client of theirs is asked and the one query here is the server's own.
const company='10000000-0000-4000-8000-000000000001';
const board='70000000-0000-4000-8000-000000000001', card='71000000-0000-4000-8000-000000000001';
let visited=0;
const supabase=createServer((request,answer)=>{
 request.resume();
 request.on('end',()=>{
  if(request.url!=='/rest/v1/rpc/plan_board_visited') { answer.writeHead(404); answer.end(); return; }
  visited+=1;
  answer.writeHead(200,{'content-type':'application/json'});
  answer.end(JSON.stringify(company));
 });
});
// The contract the fake Add-on says it was built with (#3429): the gate's own, unless a test says another; and every
// request passed on to it besides that question.
const { contractHash }=await import('../addons/plan-board/contract-hash.mjs');
const said={contract:contractHash,passed:0,/** The answer to the person's last board (#4547), and who asked. */last:[200,'{"board":null}'],asked:[]};
const addon=createServer((request,answer)=>{
 request.resume();
 if(request.url==='/contract') {
  answer.writeHead(said.contract===null?404:200,{'content-type':'text/plain; charset=utf-8'});
  answer.end(said.contract??'Not found');
  return;
 }
 said.passed+=1;
 if(request.url==='/api/me/last-board') {
  said.asked.push([request.headers['x-gtmworks-person'],request.headers['x-gtmworks-company'],request.headers['x-gtmworks-role']]);
  if(said.last===null) return;
  answer.writeHead(said.last[0],{'content-type':'application/json'}); answer.end(said.last[1]); return;
 }
 // Who the gate said is asking, for the Member's test (#2801).
 answer.writeHead(200,{'content-type':'text/javascript; charset=utf-8','x-seen-role':String(request.headers['x-gtmworks-role']??'')});
 answer.end(request.method==='HEAD'?undefined:'// page file');
});
await new Promise(resolve=>supabase.listen(0,'127.0.0.1',resolve));
await new Promise(resolve=>addon.listen(0,'127.0.0.1',resolve));
process.env.NEXT_PUBLIC_SUPABASE_URL=`http://127.0.0.1:${supabase.address().port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY='service-role-test';
process.env.PLAN_BOARD_ADDRESS=`http://127.0.0.1:${addon.address().port}`;
process.env.PLAN_BOARD_KEY=randomBytes(32).toString('hex');
// The gate is loaded after its server's own address is known, since it reads that address on first use.
const { forgetKeptFiles, planBoardAnswer, planBoardKeptFile, planBoardLast, planBoardOn, planBoardPublic }=await import('../lib/plan-board-gate.mjs');
const { forgetContractAnswer }=await import('../lib/plan-board-contract.mjs');
after(()=>{ supabase.closeAllConnections(); supabase.close(); addon.closeAllConnections(); addon.close(); });

const slug='acme';
/** @param {string} path @param {string} [at] */
const ask=(path,at=slug)=>{
 const prefix=`/c/${at}/plan/addon`;
 return planBoardAnswer(new Request(`http://app.test${prefix}${path}`),
  {db:{},person:null,slug:at,pathname:`${prefix}${path}`,search:'',allowed:async()=>'refused'});
};

test('a visitor\'s board page files read the Company once between them, while the page, its read, a file and the calendar ask every time',async()=>{
 // The page itself asks, as does every page a visitor opens after it.
 assert.equal((await ask(`/b/${board}`)).status,200);
 assert.equal(visited,1);
 // Its modules, as a first load links them (#1887): one more lookup between all of them, not one each.
 const files=['app.js','styles/base.css','markdown.mjs',...Array.from({length:16},(_,index)=>`area-${String.fromCharCode(97+index)}.js`)]
  .map(name=>`/assets/0123456789abcdef/${name}`);
 files.push('/assets/0123456789abcdef/page/board.js','/assets/0123456789abcdef/stickers/star.svg','/app.js');
 for(const file of files) assert.equal((await ask(file)).status,200,file);
 assert.equal(visited,2,'the page files read the Company once between them');
 assert.equal((await ask('/assets/0123456789abcdef/later.js')).status,200);
 assert.equal(visited,2,'and a later file is kept');
 // A card's own address, the board's read, an attachment and a calendar link are not page files: each asks again.
 for(const path of [`/c/${card}`,`/api/boards/${board}`,`/files/${board}`,`/calendar/${board}/${'a'.repeat(64)}.ics`]) {
  const before=visited;
  assert.equal((await ask(path)).status,200,path);
  assert.equal(visited,before+1,path);
 }
 // The kept answer is for about a minute: after it, a file asks again, as a Plan board turned off must close.
 const now=Date.now;
 Date.now=()=>now()+61_000;
 try { assert.equal((await ask('/assets/0123456789abcdef/stale.js')).status,200); }
 finally { Date.now=now; }
 assert.equal(visited,7);
 // A first load asks for its modules at once, so the lookup already on its way is shared between them.
 const before=visited;
 const answered=await Promise.all(files.slice(0,8).map(file=>ask(file,'beta')));
 assert.deepEqual(answered.map(answer=>answer.status),Array(8).fill(200));
 assert.equal(visited,before+1,'a first load\'s modules share one lookup');
});

// #2801 (ADR 0056): a Member's admission to the page's own files under the assets name is kept for a minute, by their
// session and the Company's address; a refusal is never kept, and everything else asks every time. After a removal the
// data is refused at once, and the files once the minute is over. The clock is the test's own.
const person='20000000-0000-4000-8000-000000000001';
/** A session cookie as the app's sign-in writes it (@supabase/ssr), for the fake API's address. @param {string} token */
const cookieOf=token=>`sb-127-auth-token=base64-${Buffer.from(JSON.stringify({access_token:token,expires_at:Math.floor(Date.now()/1000)+3600})).toString('base64url')}`;
/** The person's own client, as far as the gate's admission asks it, counting each question. */
const member={removed:false,asked:0};
const query=answer=>{ const chain={select:()=>chain,eq:()=>chain,is:()=>chain,maybeSingle:async()=>answer()}; return chain; };
const db={
 from:table=>{ member.asked+=1; return query(()=>({data:table==='companies'?{id:company,slug:'gamma',name:'Gamma'}:table==='members'?(member.removed?null:{role:'member'}):null,error:null})); },
 rpc:async name=>{ member.asked+=1; return {data:name==='plan_board_turned_on'?'2026-12-01T00:00:00.000Z':false,error:null}; },
};
/** A Member's request as the route makes it: a kept admission first, then the gate in full. */
const memberAsk=async(path,{token='session-one',at='gamma',method='GET',now=Date.now,headers={}}={})=>{
 const prefix=`/c/${at}/plan/addon`;
 const request=new Request(`http://app.test${prefix}${path}`,{method,headers:{cookie:cookieOf(token),...headers}});
 const asked={slug:at,pathname:`${prefix}${path}`,search:'',now};
 return (await planBoardKeptFile(request,asked))??planBoardAnswer(request,{...asked,db,person,allowed:async()=>member.removed?'refused':'allowed'});
};

test('a Member\'s admission to the page\'s own files is kept for a minute by their session and Company, and only to them (#2801)',async()=>{
 forgetKeptFiles();
 let clock=1_000_000;
 const now=()=>clock;
 const file='/assets/0123456789abcdef/page/board.js';
 assert.equal((await memberAsk(file,{now})).status,200);
 const once=member.asked;
 assert.ok(once>0,'the first file admits the person in full');
 // The page's other files, within the minute: no question of the database.
 for(const other of ['/assets/0123456789abcdef/app.js','/assets/0123456789abcdef/sheets-bell.css','/assets/0123456789abcdef/stickers/star.svg']) {
  assert.equal((await memberAsk(other,{now})).status,200,other);
 }
 assert.equal(member.asked,once,'kept for the page\'s files');
 // Another session, another Company, a file at its own address, a write and a data read each ask in full.
 for(const [path,options] of [[file,{token:'session-two'}],[file,{at:'delta'}],['/app.js',{}],[file,{method:'POST'}],['/api/boards/70000000-0000-4000-8000-000000000001',{}],[`/b/${board}`,{}]]) {
  const before=member.asked;
  await memberAsk(path,{now,...options});
  assert.ok(member.asked>before,`${path} ${JSON.stringify(options)} asks in full`);
 }
 // Removed: the Company's data is refused to them as a Member at once (they get no more than anyone signed out, a
 // visitor's way, which the Add-on serves a public board alone); the page's files for what is left of the minute, then
 // no longer as a Member either.
 const seen=async(path)=>(await memberAsk(path,{now})).headers.get('x-seen-role');
 assert.equal(await seen(file),'member');
 member.removed=true;
 clock+=30_000;
 assert.equal(await seen('/api/boards/70000000-0000-4000-8000-000000000001'),'visitor');
 assert.equal(await seen(`/b/${board}`),'visitor');
 clock+=29_000;
 assert.equal(await seen(file),'member','within the minute');
 clock+=1_000;
 assert.equal(await seen(file),'visitor','once the minute is over');
 // A refusal is never kept: the next file asks in full again.
 const refused=member.asked;
 assert.equal(await seen('/assets/0123456789abcdef/app.js'),'visitor');
 assert.ok(member.asked>refused);
 // Back on the board, the person is admitted again, and kept again.
 member.removed=false;
 assert.equal(await seen(file),'member');
 const again=member.asked;
 assert.equal((await memberAsk('/assets/0123456789abcdef/app.js',{now})).status,200);
 assert.equal(member.asked,again);
});

test('a Member\'s page admitted in full warms the minute for the files it asks for at once, and a write warms nothing (#2801)',async()=>{
 forgetKeptFiles();
 member.removed=false;
 const now=()=>2_000_000;
 const file='/assets/0123456789abcdef/page/board.js';
 // A write is never kept: the file after it asks in full.
 await memberAsk(`/api/boards/70000000-0000-4000-8000-000000000001/lists`,{now,method:'POST'});
 let before=member.asked;
 await memberAsk(file,{now});
 assert.ok(member.asked>before,'a write warms nothing');
 forgetKeptFiles();
 // The page opened: its files, asked for at once as the browser reads its head, are answered from the kept admission.
 assert.equal((await memberAsk(`/b/${board}`,{now})).status,200);
 before=member.asked;
 const files=await Promise.all(['/assets/0123456789abcdef/sheets-bell.css',file,'/assets/0123456789abcdef/app.js'].map(path=>memberAsk(path,{now})));
 assert.deepEqual(files.map(answer=>answer.status),[200,200,200]);
 assert.equal(member.asked,before,'no file asks the database again');
 // The page itself is never answered from it: it asks every time.
 await memberAsk(`/b/${board}`,{now});
 assert.ok(member.asked>before);
});

test('a write another site\'s page sends is the missing page, and the Add-on is passed nothing',async()=>{
 forgetKeptFiles();
 member.removed=false;
 const path='/api/boards/70000000-0000-4000-8000-000000000001/lists';
 assert.equal((await memberAsk(path,{method:'POST',headers:{origin:'http://app.test',host:'app.test'}})).status,200,'the page\'s own write passes');
 const passed=said.passed;
 for(const origin of ['http://evil.test','null']) {
  assert.equal((await memberAsk(path,{method:'POST',headers:{origin,host:'app.test'}})).status,404,origin);
 }
 assert.equal(said.passed,passed);
});

// #3429: an update whose pinned Add-on did not start leaves the one before it running beside the new gate. The gate asks
// the Add-on which contract it was built with and passes nothing on to one built with another, or one from before the
// question (the missing page): the board's page says it is being updated and loads again, anything else is 503. Once the
// pinned one runs, the next ask after five seconds passes requests on again.
test('an Add-on built with another contract is passed nothing, and the board\'s page says it is being updated (#3429)',async()=>{
 forgetKeptFiles(); forgetContractAnswer();
 let clock=5_000_000;
 const now=()=>clock;
 const page={headers:{'sec-fetch-dest':'iframe',accept:'text/html'}};
 const asked=(path,{token='session-contract',...options}={})=>memberAsk(path,{now,token,...options});
 try {
  for(const other of ['0'.repeat(64),null]) {
   forgetContractAnswer(); said.contract=other;
   const before=said.passed;
   const shown=await memberAsk(`/b/${board}`,{now,token:'session-contract',...page});
   assert.equal(shown.status,503);
   assert.equal(shown.headers.get('retry-after'),'10');
   const html=await shown.text();
   assert.match(html,/<html lang="en">/);
   assert.match(html,/color-scheme:dark/);
   assert.match(html,/<meta http-equiv="refresh" content="10">/);
   assert.match(html,/The Plan board is being updated/);
   const read=await asked(`/api/boards/${board}`);
   assert.equal(read.status,503);
   assert.deepEqual(await read.json(),{error:'planBoardUpdating'});
   assert.equal((await asked(`/api/boards/${board}`,{method:'POST'})).status,503);
   assert.equal(said.passed,before,'nothing is passed on to it');
  }
  // The frame's own question whether a board's address is a public board's is not asked of it either: the frame is drawn,
  // and the page inside it says the Plan board is being updated.
  const asking=said.passed;
  assert.equal(await planBoardPublic({},slug,`b/${board}`),true);
  assert.equal(said.passed,asking,'the frame asks it nothing');
  // Asked on the real clock: forgotten, so the rest runs on the test's own.
  forgetContractAnswer();
  // Asked again on the test's clock, it still says the Plan board is being updated.
  const again=await (await memberAsk(`/b/${board}`,{now,token:'session-contract-again',...page})).text();
  assert.match(again,/The Plan board is being updated/);
  // The pinned Add-on starts: within five seconds the gate asks again, and passes the board on.
  said.contract=contractHash;
  assert.equal((await asked(`/api/boards/${board}`)).status,503,'kept for five seconds');
  clock+=5_000;
  const before=said.passed;
  assert.equal((await asked(`/api/boards/${board}`)).status,200);
  assert.equal(said.passed,before+1);
 } finally { said.contract=contractHash; forgetContractAnswer(); }
});

test('an open page hears that its session ended, or that it could not be checked, as that; anything else is the missing page as before',async()=>{
 const at=`/c/${slug}/plan/addon/api/me`;
 /** @param {{db?:any,person:string|null,open:boolean}} asked */
 const asks=({db={},person,open})=>planBoardAnswer(new Request(`http://app.test${at}`,{headers:open?{'x-plan-board-open':'1'}:{}}),{db,person,slug,pathname:at,search:'',required:'guest'});
 const answered=(/** @type {any} */ company,/** @type {any} */ member)=>{ const reads=(/** @type {any} */ answer)=>{ const read={select:()=>read,eq:()=>read,is:()=>read,maybeSingle:async()=>answer}; return read; };
  return {from:(/** @type {string} */ table)=>reads(table==='companies'?company:member),rpc:async()=>({data:[],error:null})}; };
 const person='20000000-0000-0000-0000-000000000003', down={data:null,error:{message:'timeout'}}, none={data:null,error:null};
 const company={data:{id:'10000000-0000-0000-0000-000000000001',slug,name:'Acme',ai_enabled:true},error:null};
 for(const [what,asked,status,error] of /** @type {[string,any,number,string][]} */([
  ['signed out',{person:null},401,'signedOut'],
  ['the Company could not be read',{person,db:answered(down,none)},503,'checkFailed'],
  ['the Role could not be read',{person,db:answered(company,down)},503,'checkFailed'],
 ])) {
  const said=await asks({...asked,open:true});
  assert.equal(said.status,status,what); assert.deepEqual(await said.json(),{error},what);
  assert.equal((await asks({...asked,open:false})).status,404,`${what}, asked by no open page`);
 }
 // One the Company is not open to is told nothing more, whoever asks.
 for(const open of [true,false]) assert.equal((await asks({person,db:answered(none,none),open})).status,404);
});

// #4547: /c/<slug>/work asks the Add-on, as the person, which board they viewed last, and gets nothing at all rather than
// an error when it cannot be told: Work then opens the Plan board's Home.
test('the board a person viewed last is asked of the Add-on as them, and is nothing when it cannot be told',async()=>{
 forgetContractAnswer();
 const last=(options={})=>planBoardLast(db,{slug:'gamma',person,...options});
 member.removed=false; said.asked=[];
 said.last=[200,JSON.stringify({board})];
 assert.equal(await last(),board);
 assert.deepEqual(said.asked,[[person,company,'member']]);
 for(const [what,answer] of [['none left',[200,'{"board":null}']],['an error',[500,'{"error":"failed"}']],['no JSON',[200,'<html>']],['not a board',[200,'{"board":"../../sign-out"}']]]) {
  said.last=answer;
  assert.equal(await last(),null,what);
 }
 // An Add-on that never answers is given up on.
 said.last=null;
 assert.equal(await last({patience:60}),null,'too slow');
 // Nobody who is not in the Company is asked about.
 said.last=[200,JSON.stringify({board})]; said.asked=[]; member.removed=true;
 assert.equal(await last(),null);
 assert.deepEqual(said.asked,[]);
 member.removed=false;
 said.contract='0'.repeat(64); forgetContractAnswer();
 assert.equal(await last(),null,'an Add-on of another contract is passed nothing');
 assert.deepEqual(said.asked,[]);
 said.contract=contractHash; forgetContractAnswer();
});

test('whether the Plan board is on that could not be read is never told as off: the page says it could not load', async()=>{
 const asked=(/** @type {any} */ answer)=>planBoardOn({rpc:async()=>answer},'10000000-0000-0000-0000-000000000001');
 assert.equal(await asked({data:['plan-board'],error:null}),true);
 assert.equal(await asked({data:[],error:null}),false);
 await assert.rejects(asked({data:null,error:{code:'57014'}}),/could not be read/);
});
