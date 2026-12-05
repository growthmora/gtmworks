// The Plan board's files in the install's storage (#1375): stored, read and deleted only in the Company's folder of the
// private bucket, at most 10 MiB, and a deleted Company's files erased by the worker up to its request.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dropFiles, dropForgottenFiles, erasePlanBoardFiles, fileType, forgetFiles, readFile, storeFile } from '../lib/plan-board-files.mjs';

const company='10000000-0000-0000-0000-000000000001';
const storage={url:'http://storage.test',key:'service-key'};
const uuidPath=/^http:\/\/storage\.test\/storage\/v1\/object\/plan-board\/10000000-0000-0000-0000-000000000001\/[0-9a-f-]{36}$/;
/** A fake storage that records each call and answers with what `answer` gives. */
function fakeStorage(answer=()=>new Response('{}')) {
 /** @type {{url:string,init:RequestInit}[]} */
 const calls=[];
 return {calls,fetching:async(/** @type {string} */ url,/** @type {RequestInit} */ init={})=>{ calls.push({url,init}); return answer(url,init); }};
}
const streamOf=(/** @type {Uint8Array[]} */ ...parts)=>new ReadableStream({start(controller){ for(const part of parts) controller.enqueue(part); controller.close(); }});

test('a file is stored in its Company\'s folder under a new id, with the server\'s key, its size and a plain type', async () => {
 const {calls,fetching}=fakeStorage();
 const kept=await storeFile(company,streamOf(new Uint8Array([1,2,3]),new Uint8Array([4])),'Image/PNG; charset=x',{storage,fetching});
 assert.ok(kept&&'id' in kept);
 assert.equal(kept.size,4);
 assert.equal(kept.type,'image/png');
 assert.equal(calls.length,1);
 assert.match(calls[0].url,uuidPath);
 assert.ok(calls[0].url.endsWith(`/${kept.id}`));
 const headers=/** @type {Record<string,string>} */(calls[0].init.headers);
 assert.equal(headers.authorization,'Bearer service-key');
 assert.equal(headers['x-upsert'],'false');
 assert.deepEqual([...(/** @type {Buffer} */(calls[0].init.body))],[1,2,3,4]);
});

test('a file past 10 MiB is refused before anything is stored, and one the storage refuses is no file', async () => {
 const {calls,fetching}=fakeStorage();
 const big=new Uint8Array(4*1024*1024);
 assert.deepEqual(await storeFile(company,streamOf(big,big,big),'image/png',{storage,fetching}),{tooLarge:true});
 assert.equal(calls.length,0);
 const refusing=fakeStorage(()=>new Response('no',{status:400}));
 assert.equal(await storeFile(company,streamOf(new Uint8Array([1])),'image/png',{storage,fetching:refusing.fetching}),null);
 const down=fakeStorage(()=>{ throw new Error('down'); });
 assert.equal(await storeFile(company,streamOf(new Uint8Array([1])),'image/png',{storage,fetching:down.fetching}),null);
 assert.equal(await storeFile(company,null,'image/png',{storage:null,fetching}),null);
});

test('a type that is no plain media type is kept as bytes', () => {
 for(const type of [null,undefined,'','text','<script>/x','image/svg+xml\r\nx: y']) assert.equal(fileType(type),'application/octet-stream',String(type));
 assert.equal(fileType('application/pdf'),'application/pdf');
 // At most 191 letters, as the Add-on's column keeps.
 assert.equal(fileType(`${'a'.repeat(64)}/${'b'.repeat(126)}`),`${'a'.repeat(64)}/${'b'.repeat(126)}`);
 assert.equal(fileType(`${'a'.repeat(64)}/${'b'.repeat(127)}`),'application/octet-stream');
 assert.equal(fileType('image/svg+xml'),'image/svg+xml');
});

test('a file is read and deleted only in its Company\'s folder, by ids alone', async () => {
 const id='0b0a0000-0000-4000-8000-00000000beef';
 const {calls,fetching}=fakeStorage(()=>new Response('bytes'));
 const answer=await readFile(company,id,{storage,fetching});
 assert.equal(await answer?.text(),'bytes');
 assert.equal(calls[0].url,`http://storage.test/storage/v1/object/authenticated/plan-board/${company}/${id}`);
 assert.equal(await readFile(company,'../other/x',{storage,fetching}),null);
 assert.equal(calls.length,1);
 assert.equal(await readFile(company,id,{storage,fetching:fakeStorage(()=>new Response('',{status:404})).fetching}),null);
 // Only ids are deleted, each in the Company's folder; nothing is asked when no id is left.
 assert.equal(await dropFiles(company,[id,'../../x','*'],{storage,fetching}),true);
 assert.equal(calls[1].url,'http://storage.test/storage/v1/object/plan-board');
 assert.equal(calls[1].init.method,'DELETE');
 assert.deepEqual(JSON.parse(String(calls[1].init.body)),{prefixes:[`${company}/${id}`]});
 assert.equal(await dropFiles(company,['x'],{storage,fetching}),false);
 assert.equal(calls.length,2);
 // A Company that is no id names no folder.
 await assert.rejects(readFile('../other',id,{storage,fetching}),/Company/);
});

test('the worker deletes a deleted Company\'s files stored up to its request, page by page, then marks them erased', async () => {
 const requested='2026-12-01T10:00:00.000Z';
 const files=Array.from({length:1001},(_,index)=>({id:`f${index}`,name:`0b0a0000-0000-4000-8000-${String(index).padStart(12,'0')}`,created_at:index===1000?'2026-12-02T00:00:00Z':'2026-11-30T00:00:00Z'}));
 // A folder in the listing (no id) and a name that is no file id are left alone.
 files.push({id:/** @type {any} */(null),name:'folder',created_at:'2026-11-01T00:00:00Z'},{id:'x',name:'stray.txt',created_at:'2026-11-01T00:00:00Z'});
 /** @type {number[]} */
 const deleted=[];
 const {calls,fetching}=fakeStorage((url,init)=>{
  if(url.endsWith('/object/list/plan-board')) { const {offset,limit,prefix}=JSON.parse(String(init.body)); assert.equal(prefix,`${company}/`); return Response.json(files.slice(offset,offset+limit)); }
  const prefixes=JSON.parse(String(init.body)).prefixes;
  deleted.push(prefixes.length);
  for(const prefix of prefixes) files.splice(files.findIndex(file=>`${company}/${file.name}`===prefix),1);
  return new Response('[]');
 });
 /** @type {{name:string,args?:unknown}[]} */
 const rpcs=[];
 const db={rpc:async(/** @type {string} */ name,/** @type {unknown} */ args)=>{ rpcs.push({name,args}); return name==='plan_board_files_to_erase'?{data:[{id:7,company_id:company,requested_at:requested}],error:null}:{data:null,error:null}; }};
 assert.equal(await erasePlanBoardFiles(db,{storage,fetching}),1000);
 // Two pages, then one more pass that finds nothing left before the request is marked.
 assert.equal(calls.filter(call=>call.url.endsWith('/list/plan-board')).length,3);
 assert.deepEqual(deleted,[...Array(10).fill(100)]);
 assert.deepEqual(rpcs,[{name:'plan_board_files_to_erase',args:undefined},{name:'plan_board_files_erased',args:{erasure:7}}]);
});

test('a Company whose files could not be deleted is not marked erased, so the next pass tries again', async () => {
 const {fetching}=fakeStorage(url=>url.endsWith('/list/plan-board')?Response.json([{id:'a',name:'0b0a0000-0000-4000-8000-000000000001',created_at:'2026-01-01T00:00:00Z'}]):new Response('no',{status:500}));
 /** @type {string[]} */
 const rpcs=[];
 const db={rpc:async(/** @type {string} */ name)=>{ rpcs.push(name); return {data:[{id:1,company_id:company,requested_at:'2026-12-01T00:00:00Z'}],error:null}; }};
 await assert.rejects(erasePlanBoardFiles(db,{storage,fetching}),/failed/);
 assert.deepEqual(rpcs,['plan_board_files_to_erase']);
});

/** A fake of the server's database client for public.plan_board_file_drops: its rows, and every call made of it. */
function fakeDrops(rows=/** @type {{company_id:string,file:string,asked_at:string}[]} */([]),{failUpsert=false}={}) {
 /** @type {string[]} */
 const calls=[];
 const table={
  upsert:async(/** @type {any[]} */ added)=>{ calls.push('upsert'); if(failUpsert) return {error:{message:'down'}}; for(const row of added) if(!rows.some(one=>one.company_id===row.company_id&&one.file===row.file)) rows.push({...row,asked_at:new Date().toISOString()}); return {error:null}; },
  delete:()=>({eq:(/** @type {string} */ _c,/** @type {string} */ company)=>({in:async(/** @type {string} */ _f,/** @type {string[]} */ files)=>{ calls.push('delete'); for(let index=rows.length-1;index>=0;index--) if(rows[index].company_id===company&&files.includes(rows[index].file)) rows.splice(index,1); return {error:null}; }})}),
  select:()=>({lt:(/** @type {string} */ _a,/** @type {string} */ before)=>({order:()=>({limit:async()=>{ calls.push('select'); return {data:rows.filter(row=>row.asked_at<before),error:null}; }})})}),
 };
 return {rows,calls,db:{from:(/** @type {string} */ name)=>{ assert.equal(name,'plan_board_file_drops'); return table; }}};
}
const one='0b0a0000-0000-4000-8000-000000000001', two='0b0a0000-0000-4000-8000-000000000002';

test('a file whose row is gone is listed, deleted, then taken off the list; one the storage refused stays listed', async () => {
 const drops=fakeDrops();
 const {calls,fetching}=fakeStorage();
 await forgetFiles(company,[one,'../x',one],{storage,fetching,db:drops.db});
 assert.deepEqual(drops.calls,['upsert','delete']);
 assert.deepEqual(drops.rows,[]);
 assert.deepEqual(JSON.parse(String(calls[0].init.body)),{prefixes:[`${company}/${one}`]});
 const refusing=fakeStorage(()=>new Response('no',{status:500}));
 await forgetFiles(company,[two],{storage,fetching:refusing.fetching,db:drops.db});
 assert.deepEqual(drops.rows.map(row=>row.file),[two]);
 // With the list out of reach the file is still deleted at once.
 const down=fakeDrops([],{failUpsert:true});
 const again=fakeStorage();
 await forgetFiles(company,[one],{storage,fetching:again.fetching,db:down.db});
 assert.equal(again.calls.length,1);
 assert.deepEqual(down.calls,['upsert']);
});

test('the worker deletes the files listed more than a minute ago and takes them off the list, and leaves newer ones', async () => {
 const now=Date.parse('2026-12-05T12:00:00Z');
 const drops=fakeDrops([{company_id:company,file:one,asked_at:'2026-12-05T11:58:00.000Z'},{company_id:company,file:two,asked_at:'2026-12-05T11:59:30.000Z'}]);
 const {calls,fetching}=fakeStorage();
 assert.equal(await dropForgottenFiles(drops.db,{storage,fetching,now}),1);
 assert.deepEqual(JSON.parse(String(calls[0].init.body)),{prefixes:[`${company}/${one}`]});
 assert.deepEqual(drops.rows.map(row=>row.file),[two]);
 // A delete the storage refuses keeps the row for the next pass.
 const kept=fakeDrops([{company_id:company,file:one,asked_at:'2026-12-05T11:58:00.000Z'}]);
 await assert.rejects(dropForgottenFiles(kept.db,{storage,fetching:fakeStorage(()=>new Response('no',{status:500})).fetching,now}),/failed/);
 assert.equal(kept.rows.length,1);
});

test('a file a listing skipped, as one deleted meanwhile shifts the pages, is found by the next pass before the request is marked', async () => {
 const names=Array.from({length:1002},(_,index)=>`0b0a0000-0000-4000-8000-${String(index).padStart(12,'0')}`);
 let live=names.map(name=>({id:name,name,created_at:'2026-11-30T00:00:00Z'}));
 let first=true;
 const {fetching}=fakeStorage((url,init)=>{
  const body=JSON.parse(String(init.body));
  if(url.endsWith('/object/list/plan-board')) {
   const page=live.slice(body.offset,body.offset+body.limit);
   // Someone deletes the first file between the first two pages: the second page starts one later and skips a file.
   if(first&&body.offset===0) { first=false; const shown=page; live=live.slice(1); return Response.json(shown); }
   return Response.json(page);
  }
  live=live.filter(file=>!body.prefixes.includes(`${company}/${file.name}`));
  return new Response('[]');
 });
 /** @type {string[]} */
 const rpcs=[];
 const db={rpc:async(/** @type {string} */ name)=>{ rpcs.push(name); return name==='plan_board_files_to_erase'?{data:[{id:3,company_id:company,requested_at:'2026-12-01T00:00:00Z'}],error:null}:{data:null,error:null}; }};
 await erasePlanBoardFiles(db,{storage,fetching});
 assert.deepEqual(live,[]);
 assert.deepEqual(rpcs,['plan_board_files_to_erase','plan_board_files_erased']);
});

test('a Company whose files cannot be deleted holds up no other: the next is erased and marked, and the pass then fails', async () => {
 const other='10000000-0000-0000-0000-000000000003';
 const {fetching}=fakeStorage((url,init)=>{
  const body=JSON.parse(String(init.body));
  if(url.endsWith('/list/plan-board')) {
   if(body.prefix===`${company}/`) return new Response('down',{status:500});
   return Response.json([]);
  }
  return new Response('[]');
 });
 /** @type {{name:string,args?:any}[]} */
 const rpcs=[];
 const db={rpc:async(/** @type {string} */ name,/** @type {any} */ args)=>{ rpcs.push({name,args}); return name==='plan_board_files_to_erase'
  ?{data:[{id:1,company_id:company,requested_at:'2026-12-01T00:00:00Z'},{id:2,company_id:other,requested_at:'2026-12-01T00:00:00Z'}],error:null}:{data:null,error:null}; }};
 await assert.rejects(erasePlanBoardFiles(db,{storage,fetching}),/Listing/);
 assert.deepEqual(rpcs.filter(one=>one.name==='plan_board_files_erased').map(one=>one.args),[{erasure:2}]);
});
