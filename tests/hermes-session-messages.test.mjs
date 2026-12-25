import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fakeHermes } from './fake-hermes.mjs';
import { createHash } from 'node:crypto';
import { findSessionMessage, readSessionMessages, readSessionRecord, readSessionUsage, stepsBetween } from '../lib/engine/sessions.mjs';
import { readPersonImage } from '../lib/engine/files.mjs';
import { runMessages } from '../lib/plan-board-run.mjs';
import { madeIn } from '../lib/made-agents.mjs';
import { taskTitle, wantsTitle } from '../lib/kanban-notice.mjs';

// #875 on the fake Engine server, whose management listener serves a session's messages as the pinned release does
// (hermes_cli/web_routers/sessions.py get_session_messages): the last 50 messages of a Conversation's session are read
// a page at a time from the newest, with compacted messages asked for and no image inlined (#880), and the page before when the
// page starts in the middle of a turn, so its first reply still carries the tool calls its turn made.
const profile='co-messages';
const connection=(/** @type {Awaited<ReturnType<typeof fakeHermes>>} */ fake)=>({address:fake.address,managementAddress:fake.managementAddress,profile,key:fake.settings.key});
const user=(/** @type {number} */ timestamp,/** @type {string} */ content,/** @type {object} */ more={})=>({role:'user',content,timestamp,...more});
const asked=(/** @type {number} */ timestamp,/** @type {any[]} */ calls)=>({role:'assistant',content:'',tool_calls:calls,timestamp});
const result=(/** @type {number} */ timestamp,/** @type {string} */ id,/** @type {string} */ name,/** @type {unknown} */ content)=>({role:'tool',tool_call_id:id,tool_name:name,content:typeof content==='string'?content:JSON.stringify(content),timestamp});
const replied=(/** @type {number} */ timestamp,/** @type {string} */ content)=>({role:'assistant',content,timestamp});
const call=(/** @type {string} */ id,/** @type {string} */ name,/** @type {object} */ args)=>({id,type:'function',function:{name,arguments:JSON.stringify(args)}});

test('the last messages of a session are read a page at a time from the newest, compacted ones asked for',async()=>{
 const fake=await fakeHermes();
 try {
  const messages=Array.from({length:5},(_,index)=>replied(index+1,`Message ${index}`));
  fake.settings.sessions.set('session-page',{profile,messages});
  const last=await readSessionMessages(connection(fake),'session-page',{offset:0,limit:2});
  assert.equal(last.state,'found');
  assert.deepEqual(last.state==='found'&&last.messages.map(message=>message.content),['Message 3','Message 4']);
  assert.equal(last.state==='found'&&last.more,true);
  const before=await readSessionMessages(connection(fake),'session-page',{offset:2,limit:2});
  assert.deepEqual(before.state==='found'&&before.messages.map(message=>message.content),['Message 1','Message 2']);
  const first=await readSessionMessages(connection(fake),'session-page',{offset:4,limit:2});
  assert.deepEqual(first.state==='found'&&first.messages.map(message=>message.content),['Message 0']);
  assert.equal(first.state==='found'&&first.more,false,'a short page is the first');
  assert.ok(fake.settings.managementRequests.some(request=>request.path?.includes('/session-messages?')&&request.path.includes('include_compacted=true')&&request.path.includes('inline_images=false')),'compacted messages are asked for, and no image inlined');
 } finally { await fake.close(); }
});

test('a compacted session returns the Engine\'s summary alone unless its older words are asked for',async()=>{
 const fake=await fakeHermes();
 try {
  const summary='[CONTEXT COMPACTION — REFERENCE ONLY] Earlier turns were compacted for this session.';
  fake.settings.sessions.set('session-compacted',{profile,messages:[
   user(1,'Long message 0. words words',{compacted:1}),replied(2,'Reply 0.'),
   user(3,'Long message 1. words words',{compacted:1}),replied(4,'Reply 1.'),
   user(5,summary),replied(6,'Reply after the summary.')]});
  const plain=await readSessionMessages(connection(fake),'session-compacted',{offset:0,limit:50});
  assert.deepEqual(plain.state==='found'&&plain.messages.map(message=>message.content),['Long message 0. words words','Reply 0.','Long message 1. words words','Reply 1.',summary,'Reply after the summary.'],'gtmworks asks for the compacted messages, so a person\'s older words come back');
  const answer=await fetch(`${fake.managementAddress}/api/sessions/session-compacted/messages?profile=${profile}&order=latest&limit=50&offset=0`,{headers:{authorization:`Bearer ${fake.settings.key}`}});
  assert.equal(answer.status,200);
  const page=await answer.json();
  assert.ok(page.messages[0].content.startsWith('[CONTEXT COMPACTION'),'without the ask the Engine answers its summary alone');
 } finally { await fake.close(); }
});

test('a page that starts in the middle of a turn reads the page before it, so its first reply keeps its steps',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.sessions.set('session-turn',{profile,messages:[
   user(1000,'Plan the ads'),
   asked(1002,[call('call_1','web_search',{query:'accounting courses Cairo'}),call('call_2','read_file',{path:'campaigns.csv'})]),
   result(1005,'call_1','web_search',{results:[]}),
   result(1006,'call_2','read_file',{success:false,error:'not found'}),
   replied(1041.4,'Here is the plan.')]});
  const read=await readSessionMessages(connection(fake),'session-turn',{offset:0,limit:1});
  assert.equal(read.state,'found');
  assert.deepEqual(read.state==='found'&&read.prefix.length,4,'the page before the reply');
  assert.deepEqual(read.state==='found'&&read.suffix.length,0,'no newer page to read');
  assert.deepEqual(read.state==='found'&&read.messages.map(message=>message.content),['Here is the plan.']);
  const steps=stepsBetween([...(read.state==='found'?read.prefix:[]),...(read.state==='found'?read.messages:[])],0,4);
  assert.deepEqual(steps,{list:[{tool:'web_search',preview:'accounting courses Cairo',state:'done'},{tool:'read_file',preview:'campaigns.csv',state:'failed',error:'not found'}],seconds:41});
 } finally { await fake.close(); }
});

// #1408: the oldest page is short of a whole one, yet newer messages follow it: it reads them too, so a turn that goes on
// past its end is not taken as ended there.
test('the oldest page, short of a whole one, reads the newer page after it',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.sessions.set('session-short',{profile,messages:[
   user(1000,'Plan the ads'),
   asked(1002,[call('call_1','web_search',{query:'ads'})]),
   result(1005,'call_1','web_search',{results:[]}),
   replied(1041.4,'Here is the plan.')]});
  const read=await readSessionMessages(connection(fake),'session-short',{offset:3,limit:3});
  assert.equal(read.state,'found');
  assert.deepEqual(read.state==='found'&&read.messages.map(message=>message.content),['Plan the ads']);
  assert.deepEqual(read.state==='found'&&read.suffix.map(message=>message.content),['','{"results":[]}','Here is the plan.'],'the newer page, for context');
 } finally { await fake.close(); }
});

// #1408: a turn longer than two pages is read back to its start, so its first message is the person's.
test('a page in the middle of a turn longer than two pages reads back to the turn\'s start',async()=>{
 const fake=await fakeHermes();
 try {
  const steps=Array.from({length:60},(_,n)=>[asked(1001+n,[call(`call_${n}`,'web_search',{query:`q${n}`})]),result(1001+n,`call_${n}`,'web_search',{results:[]})]).flat();
  fake.settings.sessions.set('session-long',{profile,messages:[user(1000,'Plan the year'),...steps]});
  const read=await readSessionMessages(connection(fake),'session-long',{offset:0,limit:50});
  assert.equal(read.state,'found');
  assert.equal(read.state==='found'&&read.prefix.length,71,'the two pages before, to the person\'s message');
  assert.equal(read.state==='found'&&read.prefix[0].content,'Plan the year');
 } finally { await fake.close(); }
});

// #5142: a page edge almost never falls on a person's message, and the climb looked for one at the edge alone: an older page of a
// long chat cost ten pages of context, one after another, though the first of them held the turn's start.
const pagesAsked=(/** @type {any} */ fake)=>fake.settings.managementRequests.filter((/** @type {any} */ request)=>request.path?.includes('/session-messages?')).length;
test('a page whose first turn starts on the page before asks the Engine for that page before and no more',async()=>{
 const fake=await fakeHermes();
 try {
  const turns=Array.from({length:150},(_,n)=>[user(n*20,`Ask ${n}`),...Array.from({length:18},(_,at)=>result(n*20+1+at,`call_${n}_${at}`,'terminal','ok')),replied(n*20+19,`Answer ${n}`)]).flat();
  // Eight newer rows, so no page edge is a person's message.
  const messages=[...turns,user(3000,'Ask 150'),...Array.from({length:7},(_,at)=>result(3001+at,`call_150_${at}`,'terminal','ok'))].map((row,at)=>({...row,id:at+1}));
  fake.settings.sessions.set('session-climb',{profile,messages});
  for(const [offset,asked] of [[0,2],[50,3],[100,3],[500,3]]) {
   const before=pagesAsked(fake);
   const read=await readSessionMessages(connection(fake),'session-climb',{offset,limit:50});
   assert.equal(pagesAsked(fake)-before,asked,`at ${offset}: the page, the one before and, on an older page, the one after`);
   assert.ok(read.state==='found'&&read.messages[0].role!=='user'&&read.prefix.some(message=>message.role==='user'),'the turn\'s start is held');
  }
 } finally { await fake.close(); }
});

// #5142 review: what a page draws from the rows before its first turn, or before a summary the Engine wrote into the middle of it, is
// read as it was when every page climbed ten.
test('a turn compacted on its way is read back to its start, and a Task\'s news to the call that titled it',async()=>{
 const fake=await fakeHermes();
 try {
  const work=(/** @type {number} */ from,/** @type {number} */ count)=>Array.from({length:count},(_,at)=>result(from+at,`call_${from+at}`,'terminal','ok'));
  const summary=user(100,'[CONTEXT COMPACTION — REFERENCE ONLY] Earlier turns were compacted for this session.',{display_kind:'hidden'});
  fake.settings.sessions.set('session-midway',{profile,messages:[user(1,'Plan the year'),...work(2,90),summary,...work(101,60),replied(200,'Planned.')]});
  const midway=await readSessionMessages(connection(fake),'session-midway',{offset:0,limit:50});
  assert.equal(midway.state==='found'&&midway.prefix[0].content,'Plan the year');
  const made=[asked(2,[call('call_task','kanban_create',{title:'Post'})]),result(3,'call_task','kanban_create','{"ok": true, "task_id": "t_1"}')];
  const turns=Array.from({length:120},(_,n)=>n%2?replied(10+n,`Answer ${n}`):user(10+n,`Ask ${n}`));
  fake.settings.sessions.set('session-news',{profile,messages:[user(1,'Make a Task'),...made,...turns,user(300,'⏸ [default] @ag-2 Kanban t_1 blocked: Which day?'),replied(301,'It waits for a day.')]});
  const news=await readSessionMessages(connection(fake),'session-news',{offset:0,limit:50,wants:(/** @type {any[]} */ rows,/** @type {number} */ from)=>wantsTitle(rows,from,String)});
  assert.equal(news.state==='found'&&taskTitle([...news.prefix,...news.messages],'t_1',String),'Post');
 } finally { await fake.close(); }
});

// #5142: a Run's page and the Agents a turn made need more than the page's own turn: a message sent into the Run (a steer) starts a
// turn of its own, and is not where the Run began.
test('a Run is read whole, and the Agents its turn made are found, past a message sent into it',async()=>{
 const fake=await fakeHermes();
 try {
  const work=(/** @type {number} */ from,/** @type {number} */ count)=>Array.from({length:count},(_,at)=>result(from+at,`call_${from+at}`,'terminal','ok'));
  const messages=[user(1,'Plan the year'),result(2,'call_make','gtmworks_make_agent',{success:true,profile:'ag-made'}),...work(3,60),user(100,'And be quick',{display_kind:'steer'}),...work(101,60),replied(200,'Planned.')];
  fake.settings.sessions.set('session-run',{profile,messages});
  const engine={sessions:{messages:(/** @type {string} */ session,/** @type {any} */ page)=>readSessionMessages(connection(fake),session,page)}};
  const run=await runMessages(engine,'session-run');
  assert.equal(run?.length,messages.length); assert.equal(run?.[0].content,'Plan the year');
  assert.deepEqual([...await madeIn(engine,'session-run')],['ag-made']);
 } finally { await fake.close(); }
});

// #3301: the session gains a row between the page's read and the reads before and after it (a resumed socket writes its
// session_meta), so those pages, asked for by how many rows are newer, now hold rows the page already has: each row is
// kept once, by the Engine's own id, and a turn longer than two pages keeps each step once.
// #4624: a request restated after a compaction is drawn once, by its original, so the original is read though another message
// of the person's (a steer) starts the Turn in between.
const carrierOf=(/** @type {string} */ live)=>`[CONTEXT COMPACTION — REFERENCE ONLY] Earlier turns were compacted into the summary below.\n\n--- END OF CONTEXT SUMMARY — respond to the message below, not the summary above ---\n\n${live}`;
const restatement='[STILL IN PROGRESS — this is the active request, restated after the compaction boundary because it was not finished yet. Continue it; do not start over.]';
test('a page that holds a restated request reads back to the original, past a message sent in between',async()=>{
 const fake=await fakeHermes();
 try {
  const work=(/** @type {number} */ from,/** @type {number} */ count)=>Array.from({length:count},(_,index)=>result(from+index,`call_${from+index}`,'terminal','ok'));
  const carrier=user(200,carrierOf(`${restatement}\nThe big job`),{_compressed_summary:true});
  fake.settings.sessions.set('session-restated',{profile,messages:[user(1,'The big job'),...work(2,30),user(100,'And be quick',{display_kind:'steer'}),...work(101,48),carrier]});
  const read=await readSessionMessages(connection(fake),'session-restated',{offset:0,limit:50});
  assert.equal(read.state==='found'&&read.messages[0].content,'And be quick');
  assert.ok(read.state==='found'&&read.prefix.some(message=>message.content==='The big job'));
  assert.deepEqual(read.state==='found'&&[read.messages.at(-1).content,read.messages.at(-1).display_kind],['','hidden']);
 } finally { await fake.close(); }
});
// #5220: the Engine answers a request restated under its original's uid alone, in the original's place. The row is the Turn's start:
// no page is asked for past it, however long the chat before it is.
test('a page of a Turn whose restated request names its original is read back to that request and no further',async()=>{
 const fake=await fakeHermes();
 try {
  const work=(/** @type {number} */ from,/** @type {number} */ count)=>Array.from({length:count},(_,index)=>result(from+index,`call_${from+index}`,'terminal','ok'));
  const older=Array.from({length:700},(_,n)=>n%2?replied(n+1,`Answer ${n}`):user(n+1,`Ask ${n}`));
  const carrier=user(1000,carrierOf(`${restatement}\nThe big job`),{_compressed_summary:true,absorbed_message_uids:JSON.stringify(['uid-of-the-original'])});
  fake.settings.sessions.set('session-absorbed',{profile,messages:[...older,carrier,...work(1001,70)]});
  const before=pagesAsked(fake);
  const read=await readSessionMessages(connection(fake),'session-absorbed',{offset:0,limit:50});
  assert.equal(pagesAsked(fake)-before,2,'the page and the one that holds the Turn\'s start');
  assert.ok(read.state==='found'&&read.prefix.some(message=>message.content==='The big job'));
 } finally { await fake.close(); }
});
test('a message is matched by its live words, never by the summary folded into its row',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.sessions.set('session-carried',{profile,messages:[replied(1,'Hello.'),user(2,carrierOf('And the budget?'),{id:2,_compressed_summary:true})]});
  for(const named of [undefined,{row:2}]) {
   const read=await findSessionMessage(connection(fake),'session-carried',message=>message?.content==='And the budget?',named);
   assert.equal(read.state==='found'&&read.message.content,'And the budget?');
  }
 } finally { await fake.close(); }
});

test('a session that grows while its page is read keeps each row once in the pages read before and after it',async()=>{
 const fake=await fakeHermes();
 try {
  const steps=Array.from({length:60},(_,n)=>[asked(1001+n,[call(`call_${n}`,'web_search',{query:`q${n}`})]),result(1001+n,`call_${n}`,'web_search',{results:[]})]).flat();
  const rows=[user(1000,'Plan the year'),...steps,replied(1100,'Here is the plan.'),user(1101,'And next year'),replied(1102,'Later.')];
  const session={profile,messages:rows.map((row,n)=>({...row,id:n+1}))};
  fake.settings.sessions.set('session-grows',session);
  let reads=0;
  fake.settings.messagesFail=()=>{ if(reads++===1) session.messages.push({role:'session_meta',content:'',timestamp:1103,id:session.messages.length+1}); return false; };
  const read=await readSessionMessages(connection(fake),'session-grows',{offset:3,limit:50});
  assert.equal(read.state,'found');
  const all=read.state==='found'?[...read.prefix,...read.messages,...read.suffix]:[];
  const ids=all.map(message=>message.id);
  assert.deepEqual(ids,[...new Set(ids)],'no row twice');
  assert.equal(read.state==='found'&&read.prefix[0].content,'Plan the year');
  assert.deepEqual(ids,Array.from({length:all.length},(_,n)=>n+1),'each row in its order, none skipped');
 } finally { await fake.close(); }
});

// #3301: the page after is asked for the same way, so a row written before its read moves it one row newer: the row just
// after the page is still read, never skipped.
test('a session that grows before the page after it is read still reads the row just after the page',async()=>{
 const fake=await fakeHermes();
 try {
  const rows=Array.from({length:120},(_,n)=>({...replied(1000+n,`Message ${n}`),id:n+1}));
  const session={profile,messages:rows};
  fake.settings.sessions.set('session-grows-after',session);
  let reads=0;
  fake.settings.messagesFail=()=>{ if(reads++===1) session.messages.push({role:'session_meta',content:'',timestamp:1200,id:121}); return false; };
  const read=await readSessionMessages(connection(fake),'session-grows-after',{offset:50,limit:50});
  assert.equal(read.state,'found');
  assert.deepEqual(read.state==='found'&&[read.messages[0].id,read.messages.at(-1).id],[21,70]);
  assert.deepEqual(read.state==='found'&&read.suffix.slice(0,2).map(message=>message.id),[71,72],'the rows just after the page, none skipped');
  assert.ok(read.state==='found'&&!read.suffix.some(message=>message.id<=70),'no row of the page again');
 } finally { await fake.close(); }
});

// #3301 review: a row written while the pages before are read costs the climb that one row, not one on every page after:
// each page is asked for past the rows the last ones read, those dropped as already read included, so a turn whose start
// lies near the last of the ten pages is still read to it.
test('a session that grows while the pages before are read still reaches a turn start near the last page',async()=>{
 const fake=await fakeHermes();
 try {
  const rows=[user(1000,'Plan the year'),...Array.from({length:545},(_,n)=>replied(1001+n,`Step ${n}`))].map((row,n)=>({...row,id:n+1}));
  const session={profile,messages:rows};
  fake.settings.sessions.set('session-grows-climb',session);
  let reads=0;
  fake.settings.messagesFail=()=>{ if(reads++===1) session.messages.push({role:'session_meta',content:'',timestamp:2000,id:547}); return false; };
  const read=await readSessionMessages(connection(fake),'session-grows-climb',{offset:0,limit:50});
  assert.equal(read.state,'found');
  assert.equal(read.state==='found'&&read.prefix[0].content,'Plan the year','the turn\'s start is read');
  const ids=read.state==='found'?[...read.prefix,...read.messages].map(message=>message.id):[];
  assert.deepEqual(ids,[...new Set(ids)],'no row twice');
 } finally { await fake.close(); }
});

test('a session the Engine does not know is missing, a read past its page size is refused, and no odd id is sent',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.sessions.set('elsewhere',{profile:'co-other',messages:[user(1,'hi')]});
  assert.deepEqual(await readSessionMessages(connection(fake),'unknown'),{state:'missing',messages:null,prefix:[],suffix:[],more:false});
  assert.deepEqual(await readSessionMessages(connection(fake),'elsewhere'),{state:'missing',messages:null,prefix:[],suffix:[],more:false},'another profile\'s session is not this one\'s');
  assert.equal((await readSessionMessages(connection(fake),'unknown',{offset:0,limit:51})).state,'unreachable');
  assert.equal((await readSessionMessages(connection(fake),'../profiles')).state,'missing');
  assert.equal((await readSessionMessages(connection(fake),'unknown',{offset:-1,limit:50})).state,'unreachable');
 } finally { await fake.close(); }
});

test('a session\'s token use is read from its detail on its own, cache tokens counted as input when it names them, and null when the Engine does not know it',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.sessions.set('session-use',{profile,messages:[],input_tokens:29000,output_tokens:32});
  assert.deepEqual(await readSessionUsage(connection(fake),'session-use'),{input:29000,output:32},'a detail without cache fields reads as before');
  // #2143: the pinned Engine counts what was read from its cache and written to it beside plain input; all of it is
  // input the Agent read, and the part read from the cache is named for the line's detail.
  fake.settings.sessions.set('session-cached',{profile,messages:[],input_tokens:286,cache_read_tokens:30514502,cache_write_tokens:3364187,output_tokens:626363});
  assert.deepEqual(await readSessionUsage(connection(fake),'session-cached'),{input:33878975,output:626363,cached:30514502});
  assert.equal(await readSessionUsage(connection(fake),'unknown'),null);
  assert.equal(await readSessionUsage({...connection(fake),key:'wrong'},'session-use'),null);
 } finally { await fake.close(); }
});

// #2009: a session's own row says the source it was made under and when it started, the facts an imported Conversation's
// image read turns on.
test('a session\'s own row is read for the source it was made under and its start, and missing or unreachable as a read is',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.sessions.set('session-import',{profile,messages:[],source:'claude-code',started_at:1700000000});
  assert.deepEqual(await readSessionRecord(connection(fake),'session-import'),{state:'found',source:'claude-code',startedAt:1700000000});
  fake.settings.sessions.set('session-own',{profile,messages:[]});
  const own=await readSessionRecord(connection(fake),'session-own');
  assert.equal(own.state,'found'); assert.equal(own.state==='found'&&own.source,null);
  assert.equal((await readSessionRecord(connection(fake),'unknown')).state,'missing');
  assert.equal((await readSessionRecord(connection(fake),'../profiles')).state,'unreachable');
  assert.equal((await readSessionRecord({...connection(fake),key:'wrong'},'session-import')).state,'unreachable');
 } finally { await fake.close(); }
});

// #880, #1316: the pinned release keeps a person's message as text, each image a line naming the file it committed under
// the profile's own `native-inputs` folder and a `[screenshot]` line; the image is read back from there, alone.
const png=Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a,1,2,3]);
const gif=Buffer.from('GIF89a-second');
const imageParts=(/** @type {string} */ text,/** @type {[string,Buffer][]} */ images)=>[...(text?[{type:'text',text}]:[]),...images.map(([type,body])=>({type:'image_url',image_url:{url:`data:${type};base64,${body.toString('base64')}`}}))];
const inputs=`/opt/data/profiles/${profile}/cache/documents/native-inputs`;
const digest=(/** @type {Buffer} */ body)=>createHash('sha256').update(body).digest('hex');
const committed=(/** @type {Buffer} */ body,/** @type {string} */ ext)=>`${inputs}/${digest(body)}/api_${digest(body).slice(0,32)}.${ext}`;

test('a page shows a person\'s images as the lines the Engine keeps, and each image is read alone from the file it names',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  const stored=fake.settings.storedInput(profile,imageParts('Our logo',[['image/png',png],['image/gif',gif]]));
  assert.equal(stored,`Our logo\n\n[Image attached at: ${committed(png,'png')}]\n[Image attached at: ${committed(gif,'gif')}]\n[screenshot]\n[screenshot]`,'the Engine\'s own stored row');
  fake.settings.sessions.set('session-images',{profile,messages:[user(1,stored),replied(2,'A fine logo.')]});
  const found=await findSessionMessage(connection(fake),'session-images',(/** @type {any} */ message)=>message.role==='user');
  assert.equal(found.state==='found'&&found.offset,1,'it is one message from the newest');
  assert.equal((await findSessionMessage(connection(fake),'session-images',()=>false)).state,'missing');
  const second=await readPersonImage(connection(fake),committed(gif,'gif'));
  assert.equal(second.state,'found');
  assert.equal(second.state==='found'&&second.type,'image/gif');
  assert.deepEqual(second.state==='found'&&Buffer.from(second.body),gif);
  // Only a file of the profile's own native-inputs folder, by the digest of its own bytes, and a picture, is read.
  for(const path of [`/opt/data/profiles/co-other/cache/documents/native-inputs/${digest(png)}/api_${digest(png).slice(0,32)}.png`,
   `${inputs}/${digest(png)}/../${digest(gif)}/api_${digest(gif).slice(0,32)}.gif`,`/opt/data/work/${profile}/cover.png`,`${inputs}/${digest(png)}`,'api.png'])
   assert.equal((await readPersonImage(connection(fake),path)).state,'missing',path);
  const svg=Buffer.from('<svg/>'); const vector=`${inputs}/${digest(svg)}/api_${digest(svg).slice(0,32)}.svg`;
  fake.settings.files.set(`${inputs}/${digest(svg)}`,[{name:vector.split('/').at(-1)??'',size:svg.length}]); fake.settings.fileBytes.set(vector,{body:new Uint8Array(svg)});
  assert.equal((await readPersonImage(connection(fake),vector)).state,'missing','a kind the page does not draw is never handed on');
  fake.settings.fileBytes.set(committed(png,'png'),{body:new Uint8Array(gif)});
  assert.equal((await readPersonImage(connection(fake),committed(png,'png'))).state,'missing','bytes that are not the ones the Engine committed');
  fake.settings.files.delete(`${inputs}/${digest(gif)}`);
  assert.equal((await readPersonImage(connection(fake),committed(gif,'gif'))).state,'missing','an image the Engine no longer keeps');
  assert.equal((await readPersonImage({...connection(fake),key:'wrong'},committed(gif,'gif'))).state,'refused');
 } finally { await fake.close(); }
});

// #3400: the Engine reads a session at the tip its resume would land on, and that tip can change between the page and the pages
// read for its context: a page before or after that names another session adds nothing, and the page still reads.
test('a page read for context that names another session than the page adds none of its messages',async()=>{
 const {createServer}=await import('node:http');
 const rows=[user(1000,'Plan the ads'),asked(1002,[call('call_1','web_search',{query:'ads'})]),result(1005,'call_1','web_search',{results:[]}),replied(1041,'Here is the plan.')];
 const stray=[user(2000,'A sub-agent\'s goal'),replied(2001,'A sub-agent\'s answer')];
 const server=createServer((request,response)=>{
  const url=new URL(request.url??'/','http://engine');
  const offset=Number(url.searchParams.get('offset'));
  const limit=Number(url.searchParams.get('limit'));
  // The page itself is the Conversation's; every read after it lands in another session.
  const page=offset===1&&limit===1?{session_id:'session-own',messages:rows.slice(1,2)}:{session_id:'session-other',messages:stray};
  response.setHeader('content-type','application/json');
  response.end(JSON.stringify(page));
 });
 await new Promise(resolve=>server.listen(0,'127.0.0.1',()=>resolve(undefined)));
 try {
  const address=`http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */(server.address()).port}`;
  const read=await readSessionMessages({address,managementAddress:address,profile,key:'key'},'session-own',{offset:1,limit:1});
  assert.equal(read.state,'found');
  assert.deepEqual(read.state==='found'&&read.messages.map(message=>message.content),['']);
  assert.deepEqual(read.state==='found'&&read.prefix,[],'the page before names another session');
  assert.deepEqual(read.state==='found'&&read.suffix,[],'the page after names another session');
 } finally { await new Promise(resolve=>server.close(()=>resolve(undefined))); }
});

// #3534: a Conversation whose Agent ran sub-agents is read as its own session, never the sub-agent's. Its pages are read with
// gtmworks's plugin (gtmworks-plugin/session_reads.py), whose walk is the Engine's but never takes a child a sub-agent made,
// marked or not, holding rows or not (docs/engine-probes/session-read.md measured each case below on the pinned Engine).
// Each session holds 98 rows with words of its own, so two pages of 50 cover it, and the two pages read must be the intended
// session's rows, in order: not only the reply, the count and no repeats.
const rowsOf=(/** @type {string} */ name,/** @type {number} */ count=98)=>Array.from({length:count},(_,at)=>at%2===0?user(at+1,`${name}-${at}`):replied(at+1,`${name}-${at}`));
const words=(/** @type {string} */ name,/** @type {number} */ count=98)=>rowsOf(name,count).map(row=>row.content);
/** The two pages of a session, oldest first, each read with a change made between them. @param {any} fake @param {string} session @param {()=>void} [between] */
async function twoPages(fake,session,between=()=>{}) {
 const newest=await readSessionMessages(connection(fake),session,{offset:0,limit:50});
 between();
 const older=await readSessionMessages(connection(fake),session,{offset:50,limit:50});
 assert.equal(newest.state,'found'); assert.equal(older.state,'found');
 return [...(older.state==='found'?older.messages:[]),...(newest.state==='found'?newest.messages:[])].map(message=>message.content);
}
const sub=(/** @type {string} */ parent,/** @type {number} */ started_at,/** @type {number} */ count=7,/** @type {object} */ more={})=>({profile,source:'subagent',parent_session_id:parent,started_at,messages:rowsOf('CHILD',count),...more});

test('a Conversation whose Agent ran a sub-agent whose row lost its mark reads its own rows on both pages, the reply included (#3534)',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.sessions.set('conv-own',{profile,started_at:1,messages:rowsOf('own')});
  fake.settings.sessions.set('conv-own-child',sub('conv-own',2));
  const read=await twoPages(fake,'conv-own');
  assert.deepEqual(read,words('own'));
  assert.equal(read.at(-1),'own-97','the Agent\'s last reply is the page\'s last row');
  assert.ok(fake.settings.pluginMessageReads>0,'the pages are read with gtmworks\'s plugin');
  // A marked child, and a child of a sub-agent that holds no rows, are passed over as well.
  fake.settings.sessions.set('conv-own-marked',sub('conv-own',3,7,{delegate_from:'conv-own'}));
  fake.settings.sessions.set('conv-own-empty',sub('conv-own',4,0));
  assert.deepEqual(await twoPages(fake,'conv-own'),words('own'));
 } finally { await fake.close(); }
});

test('a continuation of the Conversation\'s session stays its read when a sub-agent runs under it, beside it, or appears between the pages (#3534)',async()=>{
 const fake=await fakeHermes();
 try {
  // parent → its continuation (an API session) → an unmarked sub-agent with rows: the continuation's own 98 rows.
  fake.settings.sessions.set('nest-p',{profile,started_at:1,messages:rowsOf('parent')});
  fake.settings.sessions.set('nest-k',{profile,source:'api_server',parent_session_id:'nest-p',started_at:2,messages:rowsOf('cont')});
  fake.settings.sessions.set('nest-c',sub('nest-k',3));
  assert.deepEqual(await twoPages(fake,'nest-p'),words('cont'));
  // A newer, empty, unmarked sub-agent of the parent, added after the newest page was read: the older page is still the
  // continuation's (the Engine's own walk stops in it and answers the parent's rows).
  assert.deepEqual(await twoPages(fake,'nest-p',()=>fake.settings.sessions.set('nest-late',sub('nest-p',9,0))),words('cont'));
  // Two hops: root → middle → tip, an empty sub-agent of the middle newer than the tip, added between the pages: the tip's.
  fake.settings.sessions.set('hop-r',{profile,started_at:1,messages:rowsOf('root')});
  fake.settings.sessions.set('hop-m',{profile,source:'api_server',parent_session_id:'hop-r',started_at:2,messages:rowsOf('middle')});
  fake.settings.sessions.set('hop-t',{profile,source:'api_server',parent_session_id:'hop-m',started_at:3,messages:rowsOf('tip')});
  assert.deepEqual(await twoPages(fake,'hop-r',()=>fake.settings.sessions.set('hop-late',sub('hop-m',9,0))),words('tip'));
  // A session too short for a second page ends where it ends, with no rows of another.
  fake.settings.sessions.set('short-p',{profile,started_at:1,messages:rowsOf('short',12)});
  const newest=await readSessionMessages(connection(fake),'short-p',{offset:0,limit:50});
  fake.settings.sessions.set('short-late',sub('short-p',9,0));
  assert.deepEqual(newest.state==='found'&&newest.messages.map(message=>message.content),words('short',12));
  assert.equal(newest.state==='found'&&newest.more,false);
 } finally { await fake.close(); }
});

test('a read that still lands in a sub-agent\'s session is never drawn, and one whose session cannot be told is not either (#3534, #3400)',async()=>{
 const fake=await fakeHermes();
 try {
  // The guard behind the plugin's read: had it walked as the Engine does, the sub-agent's rows are not this session's.
  fake.settings.pluginReadStrays=true;
  fake.settings.sessions.set('guard-p',{profile,started_at:1,messages:rowsOf('own')});
  fake.settings.sessions.set('guard-c',sub('guard-p',2));
  const read=await readSessionMessages(connection(fake),'guard-p');
  assert.equal(read.state,'unreachable');
  assert.equal(read.state!=='found'&&read.strayed,true);
  assert.equal(read.messages,null);
  assert.ok(!JSON.stringify(read).includes('CHILD'));
  // A session the read landed on whose own row the profile cannot read is not taken for this session's.
  fake.settings.sessions.set('guard-q',{profile,started_at:1,messages:rowsOf('own')});
  fake.settings.sessions.set('guard-d',{profile:'co-elsewhere',source:'api_server',parent_session_id:'guard-q',started_at:2,messages:rowsOf('cont')});
  const unknown=await readSessionMessages(connection(fake),'guard-q');
  assert.equal(unknown.state,'unreachable');
  assert.equal(unknown.state!=='found'&&unknown.strayed,undefined);
 } finally { await fake.close(); }
});

test('a dashboard that serves no plugin read leaves the session unread now, never missing; the plugin\'s own 404 is missing (#3534)',async()=>{
 const fake=await fakeHermes();
 try {
  fake.settings.sessions.set('route-p',{profile,started_at:1,messages:rowsOf('own',4)});
  fake.settings.pluginRouteGone=true;
  assert.equal((await readSessionMessages(connection(fake),'route-p')).state,'unreachable','a route the profile does not serve says nothing of the session');
  assert.equal((await findSessionMessage(connection(fake),'route-p',()=>true)).state,'unreachable');
  fake.settings.pluginRouteGone=false;
  assert.equal((await readSessionMessages(connection(fake),'route-p')).state,'found');
  assert.equal((await readSessionMessages(connection(fake),'route-gone')).state,'missing','the route\'s own answer for a session it does not hold');
 } finally { await fake.close(); }
});

// #4414: the message a file's key names is asked of the plugin by its number, however long ago it was written.
test('a message is found by its number or its row past 1,000 newer ones, with how many are newer than it (#4414)',async()=>{
 const fake=await fakeHermes();
 try {
  const numberOf=(/** @type {string|number} */ key)=>Number.parseInt(createHash('sha1').update(String(key)).digest('hex').slice(0,10),16);
  const stub={role:'tool',content:'[pruned]',timestamp:4,id:40,message_uid:'uid-tool'};
  const messages=[{...replied(1,'Old reply'),id:10,message_uid:'uid-old'},{role:'tool',content:'diff',timestamp:2,id:20,message_uid:'uid-tool'},
   ...Array.from({length:1100},(_,n)=>({...replied(n+10,`Newer ${n}`),id:100+n})),stub];
  fake.settings.sessions.set('session-old',{profile,messages});
  const find=(/** @type {any[]} */ ...asked)=>findSessionMessage(connection(fake),'session-old',...asked);
  const old=await find(()=>true,{message:numberOf('uid-old')});
  assert.deepEqual([old.state,old.state==='found'&&old.message.content,old.state==='found'&&old.offset],['found','Old reply',1102]);
  // A message drawn as several lines is numbered from its own number up.
  assert.equal((await find(()=>true,{message:numberOf('uid-old')+3})).state,'missing');
  assert.equal((await find(()=>true,{message:numberOf('uid-old')+3,below:49})).state,'found');
  // One with no uid is numbered by its row.
  const row=await find(()=>true,{message:numberOf(100)}); assert.equal(row.state==='found'&&row.message.content,'Newer 0');
  // Two rows of one message: the newest that matches.
  const drawn=await find((/** @type {any} */ message)=>message.content==='diff',{message:numberOf('uid-tool')});
  assert.equal(drawn.state==='found'&&drawn.offset,1101);
  assert.equal((await find(()=>false,{message:numberOf('uid-tool')})).state,'missing');
  // The Engine's own row, as a reaction names a reply.
  const reacted=await find(()=>true,{row:10}); assert.equal(reacted.state==='found'&&reacted.message.content,'Old reply');
  assert.equal((await find(()=>true,{row:9999})).state,'missing');
  assert.equal((await findSessionMessage(connection(fake),'session-none',()=>true,{row:1})).state,'missing');
  // A match that is no one message is walked for, from the newest back, and so is every one on a plugin without the read.
  const newest=await find((/** @type {any} */ message)=>message.role==='assistant'); assert.equal(newest.state==='found'&&newest.offset,1);
  fake.settings.pluginFindGone=true;
  assert.equal((await find((/** @type {any} */ message)=>message.id===1199,{row:1199})).state,'found');
  assert.equal((await find((/** @type {any} */ message)=>message.id===10,{row:10})).state,'missing');
  fake.settings.pluginRouteGone=true;
  assert.equal((await find(()=>true,{row:1199})).state,'unreachable');
 } finally { await fake.close(); }
});
