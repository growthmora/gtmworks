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
 answer.writeHead(200,{'content-type':'text/javascript; charset=utf-8'});
 answer.end(request.method==='HEAD'?undefined:'// page file');
});
await new Promise(resolve=>supabase.listen(0,'127.0.0.1',resolve));
await new Promise(resolve=>addon.listen(0,'127.0.0.1',resolve));
process.env.NEXT_PUBLIC_SUPABASE_URL=`http://127.0.0.1:${supabase.address().port}`;
process.env.SUPABASE_SERVICE_ROLE_KEY='service-role-test';
process.env.PLAN_BOARD_ADDRESS=`http://127.0.0.1:${addon.address().port}`;
process.env.PLAN_BOARD_KEY=randomBytes(32).toString('hex');
// The gate is loaded after its server's own address is known, since it reads that address on first use.
const { planBoardAnswer }=await import('../lib/plan-board-gate.mjs');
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
