// The Plan board's files in the install's storage (#1375): stored, read and deleted only in the Company's folder of the
// private bucket, at most 10 MiB; a file sent is listed before it is stored, and the worker deletes what is listed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { dropFiles, dropForgottenFiles, fileType, forgetFiles, frontFile, frontFileId, keepPlanBoardFiles, keptType, listUpload, readFile, settleUpload, storeFile, storeUpload, uploadStored, writeFile, writeWaitingFiles } from '../lib/plan-board-files.mjs';
import { fileAnswer } from '../addons/plan-board/routes/attachments.mjs';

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

test('an image shown in place is kept by the browser, while a download, a PDF and every other answer is not (#3916)', () => {
 const image=fileAnswer({name:'cover.png',type:'image/png'},'0b0a0000-0000-4000-8000-000000000001',false);
 assert.equal(image['Cache-Control'],'private, max-age=31536000, immutable');
 assert.equal(image['Content-Type'],'image/png');
 assert.match(String(image['Content-Disposition']),/^inline; /);
 const download=fileAnswer({name:'cover.png',type:'image/png'},'0b0a0000-0000-4000-8000-000000000001',true);
 assert.deepEqual([download['Cache-Control'],download['Content-Type']],['private, no-store','application/octet-stream']);
 const pdf=fileAnswer({name:'brief.pdf',type:'application/pdf'},'0b0a0000-0000-4000-8000-000000000001',false);
 assert.deepEqual([pdf['Cache-Control'],pdf['Content-Type']],['private, no-store','application/pdf']);
 const notes=fileAnswer({name:'notes.txt',type:'text/plain'},'0b0a0000-0000-4000-8000-000000000001',false);
 assert.deepEqual([notes['Cache-Control'],notes['Content-Type']],['private, no-store','application/octet-stream']);
});

test('an MP4 video is played in place only when it is asked for to play, by a page that may load it alone (#5555)', () => {
 const id='0b0a0000-0000-4000-8000-000000000001', video={name:'reel.mp4',type:'video/mp4'};
 const played=fileAnswer(video,id,false,true);
 assert.deepEqual([played['Content-Type'],played['Cache-Control']],['video/mp4','private, max-age=31536000, immutable']);
 assert.match(String(played['Content-Disposition']),/^inline; /);
 assert.match(String(played['Content-Security-Policy']),/media-src 'self'/);
 // Opened as any file it is a download, and nothing else is played, whatever its address asks.
 assert.equal(fileAnswer(video,id,false)['Content-Type'],'application/octet-stream');
 for(const type of ['video/webm','text/html','application/octet-stream']) assert.equal(fileAnswer({name:'x',type},id,false,true)['Content-Type'],'application/octet-stream',type);
 assert.doesNotMatch(String(fileAnswer({name:'x.png',type:'image/png'},id,false,true)['Content-Security-Policy']??''),/media-src/);
});

test('an MP4 video is kept as one only when its bytes are, and a part of a file is read by its range alone (#5555)', async () => {
 assert.equal(keptType('video/mp4',Buffer.from('\0\0\0\x20ftypisom','latin1')),'video/mp4');
 assert.equal(keptType('video/mp4',Buffer.from('<script>alert(1)</script>')),'application/octet-stream');
 const id='0b0a0000-0000-4000-8000-00000000beef';
 const {calls,fetching}=fakeStorage(()=>new Response('by',{status:206,headers:{'content-range':'bytes 0-1/5'}}));
 const part=await readFile(company,id,{storage,fetching,range:'bytes=0-1'});
 assert.equal(part?.status,206);
 assert.equal(/** @type {Record<string,string>} */(calls[0].init.headers).range,'bytes=0-1');
 // A range past the end is said as one, not as a file that is not there.
 assert.equal((await readFile(company,id,{storage,fetching:fakeStorage(()=>new Response('',{status:416})).fetching,range:'bytes=9-'}))?.status,416);
 const whole=fakeStorage(()=>new Response('bytes'));
 await readFile(company,id,{storage,fetching:whole.fetching});
 assert.equal('range' in /** @type {Record<string,string>} */(whole.calls[0].init.headers),false);
});

test('a card front\'s cover copy is made once beside the original, read from there next time, and nothing when it cannot be made (#3916)', async () => {
 const id='0b0a0000-0000-4000-8000-00000000c0fe', front=frontFileId(id), storage={url:'http://storage.test',key:'service-key'};
 assert.match(front,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-8[0-9a-f]{3}-[0-9a-f]{12}$/);
 assert.equal(frontFileId(id.toUpperCase()),front);
 assert.notEqual(front,id);
 const webp=Buffer.from('RIFF\x0c\x00\x00\x00WEBPVP8 ','latin1');
 /** @type {{type:string,body:Buffer}|null} */
 let written=null;
 const fetching=async(/** @type {string} */ url,/** @type {RequestInit} */ init={})=>{
  if(url.endsWith(`/authenticated/plan-board/${company}/${front}`)) return new Response('',{status:404});
  if(url.endsWith(`/authenticated/plan-board/${company}/${id}`)) return new Response(pixel);
  if(init.method==='POST'&&url.endsWith(`/plan-board/${company}/${front}`)) {
   written={type:String(/** @type {Record<string,string>} */(init.headers)['content-type']),body:Buffer.from(/** @type {Buffer} */(init.body))};
   return new Response('{}');
  }
  throw new Error(`unexpected ${url}`);
 };
 const made=await frontFile(company,id,{storage,fetching,resizing:async bytes=>{ assert.deepEqual(bytes,pixel); return webp; }});
 assert.equal(made?.headers.get('content-type'),'image/webp');
 assert.equal(made?.headers.get('content-length'),String(webp.length));
 assert.deepEqual(Buffer.from(await (/** @type {Response} */(made)).arrayBuffer()),webp);
 assert.deepEqual(written,{type:'image/webp',body:webp});
 // Next time the kept copy is read, with no resize or write.
 /** @type {string[]} */
 const asked=[];
 const kept=await frontFile(company,id,{storage,fetching:async(/** @type {string} */ url)=>{
  asked.push(url);
  assert.ok(url.endsWith(`/authenticated/plan-board/${company}/${front}`));
  return new Response(webp);
 },resizing:async()=>{ throw new Error('not asked'); }});
 assert.deepEqual(Buffer.from(await (/** @type {Response} */(kept)).arrayBuffer()),webp);
 assert.equal(asked.length,1);
 // No library to make the copy, or no id to name it: null, and the caller keeps the original.
 assert.equal(await frontFile(company,id,{storage,fetching:async(/** @type {string} */ url)=>url.endsWith(`/${front}`)?new Response('',{status:404}):new Response(pixel),resizing:async()=>null}),null);
 assert.equal(await frontFile(company,'../other',{storage,fetching}),null);
});

test('a file is stored in its Company\'s folder under a new id, with the server\'s key, its size and a plain type', async () => {
 const {calls,fetching}=fakeStorage();
 const kept=await storeFile(company,streamOf(new Uint8Array([1,2,3]),new Uint8Array([4])),'Application/PDF; charset=x',{storage,fetching});
 assert.ok(kept&&'id' in kept);
 assert.equal(kept.size,4);
 assert.equal(kept.type,'application/pdf');
 assert.equal(/** @type {Record<string,string>} */(calls[0].init.headers)['content-type'],'application/pdf');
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

/** A PNG of one pixel. */
const pixel=Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d49444154789c63f8cfc0f01f00050001ff89993d1d0000000049454e44ae426082','hex');
test('an image is kept as the image its bytes are, whatever its sender called it, and a file that only says it is one as bytes (#1719)', async () => {
 assert.equal(keptType('application/octet-stream',pixel),'image/png');
 assert.equal(keptType(null,Buffer.from('GIF89a\x01\x00\x01\x00\x00\x00\x00;','latin1')),'image/gif');
 assert.equal(keptType('image/png',Buffer.from([0xff,0xd8,0xff,0xe0])),'image/jpeg');
 // A script dressed as an image is no image.
 assert.equal(keptType('image/png',Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>')),'application/octet-stream');
 assert.equal(keptType('image/webp',Buffer.alloc(0)),'application/octet-stream');
 // Any other file keeps the type its sender gave, an SVG among them, which is never shown in place.
 assert.equal(keptType('image/svg+xml',Buffer.from('<svg/>')),'image/svg+xml');
 assert.equal(keptType('text/plain',Buffer.from('notes')),'text/plain');
 const {calls,fetching}=fakeStorage();
 const kept=await storeFile(company,streamOf(pixel),'application/octet-stream',{storage,fetching});
 assert.ok(kept&&'id' in kept);
 assert.equal(kept.type,'image/png');
 assert.equal(/** @type {Record<string,string>} */(calls[0].init.headers)['content-type'],'image/png');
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
 // Deleting a file with its card front's cover copy names both ids (#3916).
 await dropFiles(company,[id],{storage,fetching,fronts:true});
 assert.deepEqual(JSON.parse(String(calls[2].init.body)),{prefixes:[`${company}/${id}`,`${company}/${frontFileId(id)}`]});
 // A Company that is no id names no folder.
 await assert.rejects(readFile('../other',id,{storage,fetching}),/Company/);
});

/**
 * A fake of the server's database client for public.plan_board_file_drops: its rows, every call made of it, the
 * worker's take (plan_board_files_to_drop), which takes every row `due` says is, and the gate's check after a write
 * (plan_board_file_stored), as the migration has them.
 */
function fakeDrops(rows=/** @type {{company_id:string,file:string,upload?:boolean,taken_at?:string|null}[]} */([]),{failInsert=false,due=/** @type {(row:any)=>boolean} */(()=>true)}={}) {
 /** @type {string[]} */
 const calls=[];
 const remove=(/** @type {string} */ company,/** @type {string[]} */ files,/** @type {boolean} */ takenOnly)=>{
  calls.push('delete');
  for(let index=rows.length-1;index>=0;index--) {
   const row=rows[index];
   if(row.company_id===company&&files.includes(row.file)&&(!takenOnly||row.taken_at)) rows.splice(index,1);
  }
  return {error:null};
 };
 const table={
  insert:async(/** @type {any} */ row)=>{ calls.push('insert'); if(failInsert) return {error:{message:'down'}}; rows.push(row); return {error:null}; },
  delete:()=>({eq:(/** @type {string} */ _c,/** @type {string} */ company)=>({in:(/** @type {string} */ _f,/** @type {string[]} */ files)=>({
   then:(/** @type {(value:any)=>void} */ done)=>done(remove(company,files,false)),
   not:async()=>remove(company,files,true)})})}),
 };
 // As supabase-js's builder: a thenable with no catch of its own.
 const rpc=(/** @type {string} */ name,/** @type {any} */ args)=>({then:(/** @type {any} */ done,/** @type {any} */ failed)=>answer(name,args).then(done,failed)});
 const answer=async(/** @type {string} */ name,/** @type {any} */ args)=>{
   calls.push(name);
   if(name==='plan_board_file_stored') {
    const row=rows.find(one=>one.company_id===args.company&&one.file===args.stored);
    if(row?.upload&&!row.taken_at) return {data:true,error:null};
    if(row) Object.assign(row,{upload:false,taken_at:null}); else rows.push({company_id:args.company,file:args.stored,upload:false,taken_at:null});
    return {data:false,error:null};
   }
   const taken=rows.filter(due);
   for(const row of taken) row.taken_at??='now';
   return {data:taken.map(row=>({company_id:row.company_id,file:row.file})),error:null};
 };
 return {rows,calls,db:{from:(/** @type {string} */ name)=>{ assert.equal(name,'plan_board_file_drops'); return table; },rpc}};
}
const one='0b0a0000-0000-4000-8000-000000000001', two='0b0a0000-0000-4000-8000-000000000002';

test('a file sent is listed once its body is read whole, then stored under that id; nothing is stored when it cannot be listed, and one too large is never listed', async () => {
 const drops=fakeDrops();
 /** @type {string[]} */
 const order=[];
 // A body that arrives slowly: the list is written only after its last part, so no write to storage follows the worker.
 let sendLast=()=>{};
 const slow=new ReadableStream({start(controller){ controller.enqueue(new Uint8Array([1])); sendLast=()=>{ order.push('body read'); controller.enqueue(new Uint8Array([2])); controller.close(); }; }});
 const {calls,fetching}=fakeStorage(()=>{ order.push('stored'); return new Response('{}'); });
 const storing=storeFile(company,slow,'image/png',{storage,fetching,listing:async()=>{ order.push('listed'); return listUpload(company,{db:drops.db}); }});
 await new Promise(resolve=>setTimeout(resolve,20));
 assert.deepEqual(drops.rows,[]);
 sendLast();
 const kept=await storing;
 assert.deepEqual(order,['body read','listed','stored']);
 assert.ok(kept&&'id' in kept);
 assert.deepEqual(drops.rows,[{company_id:company,file:kept.id,upload:true}]);
 assert.ok(calls[0].url.endsWith(`/${company}/${kept.id}`));
 // The list out of reach: nothing is stored.
 const none=fakeStorage();
 assert.equal(await storeFile(company,streamOf(new Uint8Array([1])),'image/png',{storage,fetching:none.fetching,listing:()=>listUpload(company,{db:fakeDrops([],{failInsert:true}).db})}),null);
 assert.equal(none.calls.length,0);
 // Too large: refused before anything is listed.
 const big=new Uint8Array(4*1024*1024);
 const unlisted=fakeDrops();
 assert.deepEqual(await storeFile(company,streamOf(big,big,big),'image/png',{storage,fetching,listing:()=>listUpload(company,{db:unlisted.db})}),{tooLarge:true});
 assert.deepEqual(unlisted.rows,[]);
 // A write the storage refused stays listed for the worker.
 const refused=fakeDrops();
 assert.equal(await storeFile(company,streamOf(new Uint8Array([1])),'image/png',{storage,fetching:fakeStorage(()=>new Response('no',{status:500})).fetching,listing:()=>listUpload(company,{db:refused.db})}),null);
 assert.equal(refused.rows.length,1);
 assert.equal(await listUpload('../other',{db:drops.db}),null);
 assert.equal(await listUpload(company,{db:null}),null);
});

test('a file the Add-on refused is deleted at once and taken off the list; one the storage refused stays listed for the worker', async () => {
 const drops=fakeDrops([{company_id:company,file:one,upload:true},{company_id:company,file:two,upload:true}]);
 const {calls,fetching}=fakeStorage();
 await forgetFiles(company,[one,'../x',one],{storage,fetching,db:drops.db});
 assert.deepEqual(JSON.parse(String(calls[0].init.body)),{prefixes:[`${company}/${one}`]});
 assert.deepEqual(drops.rows.map(row=>row.file),[two]);
 await forgetFiles(company,[two],{storage,fetching:fakeStorage(()=>new Response('no',{status:500})).fetching,db:drops.db});
 assert.deepEqual(drops.rows.map(row=>row.file),[two]);
});

test('the worker deletes the files it takes off the list, in each Company\'s folder, and leaves the ones not yet due', async () => {
 const other='10000000-0000-0000-0000-000000000003';
 const drops=fakeDrops([{company_id:company,file:one},{company_id:other,file:two},{company_id:company,file:two,upload:true}],{due:row=>!row.upload});
 const {calls,fetching}=fakeStorage();
 assert.equal(await dropForgottenFiles(drops.db,{storage,fetching}),2);
 assert.deepEqual(calls.map(call=>JSON.parse(String(call.init.body)).prefixes),[[`${company}/${one}`,`${company}/${frontFileId(one)}`],[`${other}/${two}`,`${other}/${frontFileId(two)}`]]);
 assert.deepEqual(drops.rows,[{company_id:company,file:two,upload:true}]);
 assert.equal(drops.calls[0],'plan_board_files_to_drop');
});

test('a delete the storage refuses keeps its row for the next pass, and holds up no other Company', async () => {
 const other='10000000-0000-0000-0000-000000000003';
 const drops=fakeDrops([{company_id:company,file:one},{company_id:other,file:two}]);
 const {fetching}=fakeStorage((_url,init)=>JSON.parse(String(init.body)).prefixes[0].startsWith(company)?new Response('no',{status:500}):new Response('[]'));
 await assert.rejects(dropForgottenFiles(drops.db,{storage,fetching}),/failed/);
 assert.deepEqual(drops.rows.map(row=>row.file),[one]);
 // Taken again on the next pass, it goes.
 assert.equal(await dropForgottenFiles(drops.db,{storage,fetching:fakeStorage().fetching}),1);
 assert.deepEqual(drops.rows,[]);
});

test('an upload the worker took while the gate was held up after listing it is listed again once written, and outlives the worker\'s pass that took it', async () => {
 const drops=fakeDrops();
 /** @type {string} */
 let id='';
 // The gate lists the upload, then is held up past ten minutes: the worker takes it and deletes a file not yet written.
 let release=()=>{};
 const held=new Promise(resolve=>{ release=()=>resolve(undefined); });
 let deletes=0;
 const {fetching}=fakeStorage((_url,init)=>{ if(init.method==='DELETE') deletes++; return new Response('{}'); });
 const storing=storeFile(company,streamOf(new Uint8Array([1])),'image/png',{storage,fetching,listing:async()=>{
  id=/** @type {string} */(await listUpload(company,{db:drops.db}));
  await held;
  return id;
 }});
 await new Promise(resolve=>setTimeout(resolve,5));
 // A worker's pass takes the upload, ten minutes old, and deletes its file, not yet written; it has not yet taken the
 // row off the list.
 drops.rows[0].taken_at='then';
 // The gate goes on: the write lands, and the check finds the upload taken.
 release();
 const kept=await storing;
 assert.ok(kept&&'id' in kept);
 assert.equal(await uploadStored(company,id,{db:drops.db}),false);
 // Listed again, untaken: the worker's pass that took it now leaves the row, and its next pass deletes the file.
 assert.deepEqual(drops.rows,[{company_id:company,file:id,upload:false,taken_at:null}]);
 await drops.db.from('plan_board_file_drops').delete().eq('company_id',company).in('file',[id]).not('taken_at','is',null);
 assert.equal(drops.rows.length,1);
 assert.equal(await dropForgottenFiles(drops.db,{storage,fetching}),1);
 assert.equal(deletes,1);
 assert.deepEqual(drops.rows,[]);
 // An upload still listed and untaken is the Add-on's to take.
 const fresh=fakeDrops([{company_id:company,file:two,upload:true,taken_at:null}]);
 assert.equal(await uploadStored(company,two,{db:fresh.db}),true);
 assert.equal(await uploadStored(company,two,{db:null}),false);
});

test('an upload the Add-on answered with a 5xx after its commit is kept through the worker\'s passes; one it refused with a 4xx goes at once', async () => {
 // The Add-on committed (its row took the file off the list), then lost its commit's acknowledgement and answered 503.
 const drops=fakeDrops([{company_id:company,file:two,upload:true,taken_at:null}]);
 /** @type {string[]} */
 const deleted=[];
 const {fetching}=fakeStorage((_url,init)=>{ if(init.method==='DELETE') deleted.push(...JSON.parse(String(init.body)).prefixes); return new Response('[]'); });
 const committed=fakeDrops([]);
 for(const status of [500,502,503]) await settleUpload(company,one,status,{storage,fetching,db:committed.db});
 assert.deepEqual(deleted,[]);
 // The worker's passes find nothing of it to delete: the file stays, and its row still names it.
 assert.equal(await dropForgottenFiles(committed.db,{storage,fetching}),0);
 assert.deepEqual(deleted,[]);
 // Had it not committed, the upload would still be listed, and the worker deletes it once due.
 await settleUpload(company,two,503,{storage,fetching,db:drops.db});
 assert.deepEqual(deleted,[]);
 assert.equal(await dropForgottenFiles(drops.db,{storage,fetching}),1);
 assert.deepEqual(deleted,[`${company}/${two}`,`${company}/${frontFileId(two)}`]);
 // A refusal (a 4xx: rolled back) is deleted at once and taken off the list.
 const refused=fakeDrops([{company_id:company,file:one,upload:true,taken_at:null}]);
 await settleUpload(company,one,409,{storage,fetching,db:refused.db});
 assert.deepEqual(deleted,[`${company}/${two}`,`${company}/${frontFileId(two)}`,`${company}/${one}`]);
 assert.deepEqual(refused.rows,[]);
 // A success leaves it to its row.
 await settleUpload(company,two,201,{storage,fetching,db:drops.db});
 assert.equal(deleted.length,3);
});

/** A database whose check after a write fails the first `failing` times it is asked. */
function failingChecks(/** @type {any} */ db,failing=0) {
 let asked=0;
 return {...db,rpc:(/** @type {string} */ name,/** @type {any} */ args)=>name==='plan_board_file_stored'&&asked++<failing?{then:(/** @type {any} */ done)=>done({data:null,error:{message:'down'}})}:db.rpc(name,args)};
}

test('a check after the write that fails is asked again, so an upload the worker took meanwhile is listed again; one never answered is no file', async () => {
 const drops=fakeDrops();
 const {fetching}=fakeStorage((_url,init)=>{
  // The worker took the upload while the write was on its way.
  if(init.method==='POST') drops.rows[0].taken_at='then';
  return new Response('{}');
 });
 const db=failingChecks(drops.db,2);
 assert.equal(await storeUpload(company,streamOf(new Uint8Array([1])),'image/png',{storage,fetching,db,waits:[0,0,0]}),null);
 assert.deepEqual(drops.rows.map(row=>({upload:row.upload,taken_at:row.taken_at})),[{upload:false,taken_at:null}]);
 assert.equal(drops.calls.filter(call=>call==='plan_board_file_stored').length,1);
 // A database that never answers the check: no file, and nothing thrown.
 const down=fakeDrops();
 assert.equal(await storeUpload(company,streamOf(new Uint8Array([1])),'image/png',{storage,fetching:fakeStorage().fetching,db:failingChecks(down.db,9),waits:[0,0]}),null);
 assert.equal(await uploadStored(company,one,{db:{rpc:()=>({then:(/** @type {any} */ _done,/** @type {any} */ failed)=>failed(new Error('down'))})},waits:[0]}),false);
 // An upload the check finds untaken is the Add-on's to take.
 const fine=fakeDrops();
 const kept=await storeUpload(company,streamOf(new Uint8Array([1,2])),'image/png',{storage,fetching:fakeStorage().fetching,db:failingChecks(fine.db,1),waits:[0]});
 assert.ok(kept&&'id' in kept);
 assert.equal(kept.size,2);
 assert.deepEqual(fine.rows,[{company_id:company,file:kept.id,upload:true}]);
});

test('a write that landed but whose answer was lost is checked all the same: listed again if the worker took it, and deleted by the worker\'s next pass', async () => {
 const drops=fakeDrops();
 /** @type {string[]} */
 const deleted=[];
 const {fetching}=fakeStorage((_url,init)=>{
  if(init.method==='DELETE') { deleted.push(...JSON.parse(String(init.body)).prefixes); return new Response('[]'); }
  drops.rows[0].taken_at='then';
  throw new Error('connection reset after the write');
 });
 assert.equal(await storeUpload(company,streamOf(new Uint8Array([1])),'image/png',{storage,fetching,db:drops.db,waits:[0]}),null);
 const [row]=drops.rows;
 assert.deepEqual({upload:row.upload,taken_at:row.taken_at},{upload:false,taken_at:null});
 // The pass that had taken it leaves it, and the next one deletes the file.
 await drops.db.from('plan_board_file_drops').delete().eq('company_id',company).in('file',[row.file]).not('taken_at','is',null);
 assert.equal(drops.rows.length,1);
 assert.equal(await dropForgottenFiles(drops.db,{storage,fetching}),1);
 assert.deepEqual(deleted,[`${company}/${row.file}`,`${company}/${frontFileId(row.file)}`]);
 // Not taken meanwhile, it stays listed as an upload, for the worker ten minutes on.
 const kept=fakeDrops();
 assert.equal(await storeUpload(company,streamOf(new Uint8Array([1])),'image/png',{storage,fetching:fakeStorage(()=>{ throw new Error('lost'); }).fetching,db:kept.db,waits:[0]}),null);
 assert.equal(kept.rows[0].upload,true);
});

test('a gate held up past a minute after listing an upload writes nothing, so no write outlasts the worker\'s ten minutes', async t => {
 t.mock.timers.enable({apis:['Date'],now:0});
 const drops=fakeDrops();
 const {calls,fetching}=fakeStorage();
 assert.equal(await storeFile(company,streamOf(new Uint8Array([1])),'image/png',{storage,fetching,listing:async()=>{
  const id=await listUpload(company,{db:drops.db});
  t.mock.timers.tick(60001);
  return id;
 }}),null);
 assert.equal(calls.length,0);
 assert.equal(drops.rows.length,1);
});

test('a gate stopped after its write and before its check leaves the upload listed and untaken, and the worker deletes it once due', async t => {
 t.mock.timers.enable({apis:['Date'],now:0});
 const drops=fakeDrops([],{due:row=>!row.upload||Date.now()-row.asked>10*60000});
 /** @type {string[]} */
 const deleted=[];
 const {fetching}=fakeStorage((_url,init)=>{ if(init.method==='DELETE') deleted.push(...JSON.parse(String(init.body)).prefixes); return new Response('[]'); });
 // The write lands; the process stops before the check (storeFile alone, no uploadStored).
 const kept=await storeFile(company,streamOf(new Uint8Array([1])),'image/png',{storage,fetching,listing:async()=>{
  const id=await listUpload(company,{db:drops.db});
  Object.assign(drops.rows[0],{asked:Date.now()});
  return id;
 }});
 assert.ok(kept&&'id' in kept);
 // The write is over within two minutes of its listing, long before the worker may take it: no pass takes it before.
 t.mock.timers.tick(2*60000);
 assert.equal(await dropForgottenFiles(drops.db,{storage,fetching}),0);
 assert.deepEqual(drops.rows.map(row=>({upload:row.upload,taken_at:row.taken_at??null})),[{upload:true,taken_at:null}]);
 // Ten minutes on, the worker's pass deletes it.
 t.mock.timers.tick(9*60000);
 assert.equal(await dropForgottenFiles(drops.db,{storage,fetching}),1);
 assert.deepEqual(deleted,[`${company}/${kept.id}`,`${company}/${frontFileId(kept.id)}`]);
 assert.deepEqual(drops.rows,[]);
});

/**
 * A fake of the server's database client for the Plan board's files waiting to be written (public.plan_board_file_writes)
 * and the list of files to delete beside it, as supabase-js's builder reads and deletes them: `writes` with their bytes
 * as PostgREST writes a bytea, `drops` as fakeDrops keeps them.
 */
function fakeFiles(/** @type {any[]} */ writes,/** @type {any[]} */ drops=[]) {
 const tables=/** @type {Record<string,any[]>} */({plan_board_file_writes:writes,plan_board_file_drops:drops});
 const query=(/** @type {string} */ name,/** @type {string} */ columns,remove=false)=>{
  /** @type {[string,unknown][]} */
  const wheres=[];
  /** @type {[number,number]|null} */
  let slice=null;
  const matching=()=>tables[name].filter(row=>wheres.every(([column,value])=>row[column]===value));
  const pick=(/** @type {any} */ row)=>Object.fromEntries(columns.split(',').map(column=>[column,row[column]]));
  const done=()=>{
   if(remove) { for(const row of matching()) tables[name].splice(tables[name].indexOf(row),1); return {error:null}; }
   const rows=matching().map(pick);
   return {data:slice?rows.slice(...slice):rows,error:null};
  };
  const builder={eq:(/** @type {string} */ column,/** @type {unknown} */ value)=>{ wheres.push([column,value]); return builder; },
   order:()=>builder,limit:(/** @type {number} */ count)=>{ slice=[0,count]; return builder; },range:(/** @type {number} */ from,/** @type {number} */ to)=>{ slice=[from,to+1]; return builder; },
   maybeSingle:async()=>{ const [row]=matching(); return {data:row?pick(row):null,error:null}; },
   then:(/** @type {any} */ resolve,/** @type {any} */ reject)=>Promise.resolve().then(done).then(resolve,reject)};
  return builder;
 };
 return {from:(/** @type {string} */ name)=>{ assert.ok(name in tables,name); return {select:(/** @type {string} */ columns)=>query(name,columns),delete:()=>query(name,'',true)}; }};
}
const three='0b0a0000-0000-4000-8000-000000000003', four='0b0a0000-0000-4000-8000-000000000004';

test('the worker writes each file waiting: a copy made by the storage from its source, and bytes carried from the Add-on\'s schema with their type (#1719)', async () => {
 const other='10000000-0000-0000-0000-000000000003';
 const writes=[{company_id:company,file:two,source:one,type:null,bytes:null},{company_id:other,file:three,source:null,type:'image/png',bytes:`\\x${pixel.toString('hex')}`}];
 const {calls,fetching}=fakeStorage();
 assert.equal(await writeWaitingFiles(fakeFiles(writes),{storage,fetching}),2);
 assert.equal(calls[0].url,'http://storage.test/storage/v1/object/copy');
 assert.deepEqual(JSON.parse(String(calls[0].init.body)),{bucketId:'plan-board',sourceKey:`${company}/${one}`,destinationKey:`${company}/${two}`});
 assert.equal(calls[1].url,`http://storage.test/storage/v1/object/plan-board/${other}/${three}`);
 const headers=/** @type {Record<string,string>} */(calls[1].init.headers);
 assert.deepEqual([headers['content-type'],headers['x-upsert'],headers.authorization],['image/png','true','Bearer service-key']);
 assert.ok(Buffer.from(/** @type {Buffer} */(calls[1].init.body)).equals(pixel));
 assert.deepEqual(writes,[]);
});

test('a waiting file whose row was deleted meanwhile is not written, one whose write fails waits for the next pass, and one whose source is gone is let go (#1719)', async () => {
 const writes=[{company_id:company,file:two,source:one,type:null,bytes:null},{company_id:company,file:three,source:one,type:null,bytes:null},
  {company_id:company,file:four,source:'0b0a0000-0000-4000-8000-0000000000ff',type:null,bytes:null}];
 // The row naming `two` was deleted: its file is on the list of files to delete.
 const drops=[{company_id:company,file:two}];
 let refuse=true;
 const {calls,fetching}=fakeStorage((_url,init)=>{
  const {destinationKey}=JSON.parse(String(init.body));
  if(destinationKey.endsWith(four)) return new Response('{"statusCode":"404","error":"not_found","message":"Object not found"}',{status:400});
  return refuse?new Response('no',{status:500}):new Response('{}');
 });
 const errors=[];
 const said=console.error;
 console.error=(/** @type {unknown} */ line)=>{ errors.push(line); };
 try { await assert.rejects(writeWaitingFiles(fakeFiles(writes,drops),{storage,fetching}),/failed/); } finally { console.error=said; }
 assert.deepEqual(calls.map(call=>JSON.parse(String(call.init.body)).destinationKey),[`${company}/${three}`,`${company}/${four}`]);
 assert.deepEqual(writes.map(row=>row.file),[three]);
 assert.equal(errors.length,1);
 refuse=false;
 assert.equal(await writeWaitingFiles(fakeFiles(writes,drops),{storage,fetching}),1);
 assert.deepEqual(writes,[]);
 // With no storage the worker writes nothing.
 assert.equal(await writeWaitingFiles(fakeFiles([{company_id:company,file:two,source:one}]),{storage:null,fetching}),0);
});

test('a file is written over what a write that failed half way left, and a source missing is told apart from a storage that failed (#1719)', async () => {
 assert.equal(await writeFile(company,two,{source:one},{storage,fetching:fakeStorage(()=>new Response('{}')).fetching}),true);
 assert.equal(await writeFile(company,two,{source:one},{storage,fetching:fakeStorage(()=>new Response('',{status:404})).fetching}),'gone');
 assert.equal(await writeFile(company,two,{source:one},{storage,fetching:fakeStorage(()=>new Response('down',{status:503})).fetching}),false);
 assert.equal(await writeFile(company,two,{source:one},{storage,fetching:fakeStorage(()=>{ throw new Error('reset'); }).fetching}),false);
 // Bytes are never "gone": a refusal is a failure, tried again.
 assert.equal(await writeFile(company,two,{type:'image/png',bytes:pixel},{storage,fetching:fakeStorage(()=>new Response('not found',{status:404})).fetching}),false);
 await assert.rejects(writeFile(company,'../x',{source:one},{storage,fetching:fakeStorage().fetching}),/Company/);
});

test('the worker\'s pass writes the waiting files before it deletes, and a failed write holds up no delete (#1719)', async () => {
 /** @type {string[]} */
 const order=[];
 const {fetching}=fakeStorage((url,init)=>{ order.push(init.method==='DELETE'?'delete':'write'); return url.endsWith('/copy')?new Response('down',{status:503}):new Response('[]'); });
 const drops=fakeDrops([{company_id:company,file:one}]);
 const files=fakeFiles([{company_id:company,file:two,source:three,type:null,bytes:null}],drops.rows);
 const db={rpc:drops.db.rpc,from:(/** @type {string} */ name)=>name==='plan_board_file_drops'?{...drops.db.from(name),select:files.from(name).select}:files.from(name)};
 await assert.rejects(keepPlanBoardFiles(db,{storage,fetching}),/failed/);
 assert.deepEqual(order,['write','delete']);
 assert.deepEqual(drops.rows,[]);
});

test('a copy whose source still waits with its bytes is made once the source is written, never before (#1719)', async () => {
 const writes=[{company_id:company,file:two,source:three,type:null,bytes:null},{company_id:company,file:three,source:null,type:'image/png',bytes:`\\x${pixel.toString('hex')}`}];
 const {calls,fetching}=fakeStorage();
 assert.equal(await writeWaitingFiles(fakeFiles(writes),{storage,fetching}),1);
 assert.deepEqual(calls.map(call=>call.url),[`http://storage.test/storage/v1/object/plan-board/${company}/${three}`]);
 assert.deepEqual(writes.map(row=>row.file),[two]);
 assert.equal(await writeWaitingFiles(fakeFiles(writes),{storage,fetching}),1);
 assert.deepEqual(JSON.parse(String(calls[1].init.body)),{bucketId:'plan-board',sourceKey:`${company}/${three}`,destinationKey:`${company}/${two}`});
 assert.deepEqual(writes,[]);
});

test('a waiting image whose row was deleted is still written while a copy of it waits, so the copy is made from it (#1719)', async () => {
 // `three` was carried with its bytes; its card was deleted after `two` was copied from it.
 const writes=[{company_id:company,file:three,source:null,type:'image/png',bytes:`\\x${pixel.toString('hex')}`},{company_id:company,file:two,source:three,type:null,bytes:null}];
 const {calls,fetching}=fakeStorage();
 assert.equal(await writeWaitingFiles(fakeFiles(writes,[{company_id:company,file:three}]),{storage,fetching}),2);
 assert.deepEqual(calls.map(call=>call.url),[`http://storage.test/storage/v1/object/plan-board/${company}/${three}`,'http://storage.test/storage/v1/object/copy']);
 assert.deepEqual(writes,[]);
});

test('a pass goes past waiting files whose writes keep failing, trying each once, so none holds up the files after it (#1719)', async () => {
 const failing=Array.from({length:150},(_,at)=>({company_id:company,file:`0b0a0000-0000-4000-8000-${String(at+1000).padStart(12,'0')}`,source:one,type:null,bytes:null}));
 const writes=[...failing,{company_id:company,file:two,source:three,type:null,bytes:null}];
 const {calls,fetching}=fakeStorage((_url,init)=>JSON.parse(String(init.body)).destinationKey.endsWith(two)?new Response('{}'):new Response('down',{status:503}));
 await assert.rejects(writeWaitingFiles(fakeFiles(writes),{storage,fetching}),/failed/);
 assert.equal(calls.length,151);
 assert.deepEqual(writes.map(row=>row.file),failing.map(row=>row.file));
});
