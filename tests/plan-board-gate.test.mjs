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
const addon=createServer((request,answer)=>{
 request.resume();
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
const { forgetKeptFiles, planBoardAnswer, planBoardKeptFile }=await import('../lib/plan-board-gate.mjs');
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
 from:table=>{ member.asked+=1; return query(()=>({data:table==='companies'?{id:company,slug:'gamma',name:'Gamma'}:table==='members'?(member.removed?null:{role:'member'}):{language:'en',theme:'light'},error:null})); },
 rpc:async name=>{ member.asked+=1; return {data:name==='plan_board_turned_on'?'2026-12-01T00:00:00.000Z':false,error:null}; },
};
/** A Member's request as the route makes it: a kept admission first, then the gate in full. */
const memberAsk=async(path,{token='session-one',at='gamma',method='GET',now=Date.now}={})=>{
 const prefix=`/c/${at}/plan/addon`;
 const request=new Request(`http://app.test${prefix}${path}`,{method,headers:{cookie:cookieOf(token)}});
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
