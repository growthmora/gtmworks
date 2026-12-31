import { test } from 'node:test';
import { registerHooks } from 'node:module';
import { existsSync, statSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { downloadAgentFile, listAgentFiles } from '../lib/engine/files.mjs';
import { prepareReferences } from '../lib/conversation-references.mjs';
import { attachReference, copyFilesToWork, detachImage, removeWorkCopies, openTurn, openTurns, readToolsets, sendTurn, turnEvents, turnRows } from '../lib/engine/turns.mjs';
import { fake, connection, PROFILE, until, read, ended, liveOf, fileOf, pixel, sendWith, staging, userRows, filesOn, stagedAt, onTheFakeEngine } from './conversation-turns-helpers.mjs';
import { sendStaged } from '../lib/conversation-start.mjs';

// The thread's reader (lib/conversation-messages.ts) imports its neighbours without `.ts`, as Next resolves them, and
// `server-only` is Next's (as tests/conversation-asked-words.test.mjs loads it).
const root=pathToFileURL(`${process.cwd()}/`);
const isFile=url=>existsSync(url)&&statSync(url).isFile();
registerHooks({resolve(specifier,context,next) {
 if(specifier==='server-only') return {url:'data:text/javascript,export {};',shortCircuit:true};
 const base=specifier.startsWith('@/')?new URL(specifier.slice(2),root):/^\.\.?\//.test(specifier)&&context.parentURL?.startsWith('file:')?new URL(specifier,context.parentURL):null;
 if(base) for(const extension of ['','.ts','.tsx']) { const url=new URL(base.href+extension); if(isFile(url)) return {url:url.href,shortCircuit:true}; }
 return next(specifier,context);
}});
const {messageParts}=await import('../lib/conversation-messages.ts');

const tooLarge={name:'huge.png',type:'image/png',body:Buffer.alloc(25*1024*1024+1,1)};

// The socket holder (lib/engine/turns.mjs, #1473) on the Hermes wire fake (tests/conversation-turns-helpers.mjs). What
// goes with a message (#1494, #1501): its files, link and images staged the Engine's own way, and the references
// written with "@".

onTheFakeEngine();

// The same rows without what the Engine wrote after the words as the Turn began (docs/engine-probes/zip-read.md, line 6):
// what it read of each reference, before the images it took.
const engineBlocks=/\n\n--- (?:Context Warnings|Attached Context) ---\n[\s\S]*?(?=(?:\n@image:\S+)*$)/;
const sentRows=session=>userRows(session).map(row=>row.replace(engineBlocks,''));

test('a message\'s files and link go with its Turn: any file named by its reference, the link by its own, an image staged',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 // The sheet's own words tell the fake Agent what to reply, as the Engine puts a CSV's words in the model's call (18.8).
 const sheet=fileOf('week1.csv','text/csv','Shop,Cans\nREPLY Harbour Deli sold 41 cans\n');
 const sent=await sendWith(conversation,{text:'What sold best?',files:[pixel,sheet,fileOf('brief.pdf','application/pdf','%PDF-1.4 brief')],links:['https://tidewater.example/launch']});
 assert.equal(sent.state,'started');
 await ended(conversation);
 assert.deepEqual(read(conversation).filter(each=>!each.startsWith('end')&&each!=='turn').join(''),'Harbour Deli sold 41 cans');
 // A PDF is not inlined: the model is told where it is, for its tools (18.6).
 assert.match(fake.settings.chat.prompts.at(-1),/brief(-\d+)?\.pdf — binary file, not inlined as text/);
 // The row keeps the message as it was sent: the references at its head, the words, then the image the Engine took, with
 // what the Engine read of them between (the words of a text file, the place of any other).
 assert.match(userRows(session)[0],/What sold best\?\n\n--- Context Warnings ---\n- @url:[^\n]+\n\n--- Attached Context ---\n\n📄 @file:[^\n]+week1[^\n]*\n```\nShop,Cans\n/);
 const [sheetName,briefName]=filesOn(session);
 assert.deepEqual(sentRows(session),[`@file:${stagedAt}/${sheetName}\n@file:${stagedAt}/${briefName}\n@url:https://tidewater.example/launch\n\nWhat sold best?\n${userRows(session)[0].split('\n').at(-1)}`]);
 assert.match(userRows(session)[0].split('\n').at(-1),new RegExp(`^@image:/opt/data/profiles/${PROFILE}/images/upload_\\w+\\.png$`));
 assert.match(sheetName,/^week1(-\d+)?\.csv$/); assert.match(briefName,/^brief(-\d+)?\.pdf$/);
 assert.deepEqual(fake.settings.chat.attached.filter(each=>each.live===liveOf(session).live).map(each=>each.kind),['file','file','image']);
});

test('a linked Conversation heads the message as Hermes Desktop\'s own @session line, before its link',async()=>{
 // #1505: lib/conversation-send.ts hands the lines lib/conversation-links.mjs wrote as references the Engine already reads.
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendWith(conversation,{text:'Use the same subject lines.',links:['https://tidewater.example/launch'],refs:['@session:juno/20261206_101500_ab12cd']});
 await ended(conversation);
 assert.deepEqual(sentRows(session),['@session:juno/20261206_101500_ab12cd\n@url:https://tidewater.example/launch\n\nUse the same subject lines.']);
});

test('images alone go with the Engine\'s own words for them, and a file alone with its reference',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendWith(conversation,{text:'',files:[pixel]});
 await ended(conversation);
 await sendWith(conversation,{text:'',files:[fileOf('plan.txt','text/plain','REPLY read the plan')]});
 await ended(conversation,2);
 assert.deepEqual(sentRows(session).map(row=>row.replace(/upload_\w+/,'upload')),[`What do you see in this image?\n@image:/opt/data/profiles/${PROFILE}/images/upload.png`,`@file:${stagedAt}/${filesOn(session)[0]}`]);
});

test('a file the Engine refuses sends nothing, and the images staged for that message are let go',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sent=await sendWith(conversation,{text:'two images',files:[pixel,tooLarge]});
 assert.deepEqual(sent,{state:'refused',error:'attachFileNotTaken',status:422});
 assert.deepEqual(liveOf(session).images,[],'the first image is no longer staged');
 assert.equal(fake.settings.sessions.get(session).messages.length,0);
 // The next message goes alone.
 await sendWith(conversation,{text:'REPLY words alone'});
 await ended(conversation);
 assert.deepEqual(userRows(session),['REPLY words alone']);
});

// #1696 review: the pinned Engine cannot take back a file file.attach wrote (it has no file.detach), so a message that was
// not sent and is sent again names the copy already written, rather than writing a second.
test('a file written for a message that was not sent is named again when that message is sent again, not written twice',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const sheet=fileOf('week1.csv','text/csv','Shop,Cans\nREPLY read it once\n');
 assert.equal((await sendWith(conversation,{text:'the sheet',files:[sheet,tooLarge]})).state,'refused');
 await sendWith(conversation,{text:'the sheet',files:[sheet]});
 await ended(conversation);
 const [written]=filesOn(session);
 assert.equal(filesOn(session).length,1);
 assert.deepEqual(sentRows(session),[`@file:${stagedAt}/${written}\n\nthe sheet`]);
 // Once sent, the same file in a later message is that message's own copy.
 await sendWith(conversation,{text:'again',files:[sheet]});
 await ended(conversation,2);
 assert.equal(filesOn(session).length,2);
 assert.notEqual(filesOn(session)[1],written);
});

// #1696 review: an image the Engine staged but whose answer came after the wait is let go when it comes, before the send
// is refused, and a message sent meanwhile waits for that, so it goes without the image.
test('an image whose answer comes too late is let go when it comes, and the next message goes without it',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.attachLate=16000;
 const [sent,after]=await Promise.all([sendWith(conversation,{text:'one image',files:[pixel]}),sendWith(conversation,{text:'REPLY words alone'})]);
 assert.deepEqual(sent,{state:'refused',error:'conversationHermesFailed',status:502});
 assert.equal(after.state,'started');
 await ended(conversation);
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[]);
 assert.deepEqual(liveOf(session).images,[]);
 assert.deepEqual(userRows(session),['REPLY words alone']);
});

test('a message sent while a Turn runs keeps its own images: the Engine takes them with it when it is queued',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation),'the first Turn to open');
 const [queued,after]=await Promise.all([sendWith(conversation,{text:'DELAY 1\nREPLY second',files:[pixel]}),sendWith(conversation,{text:'REPLY third'})]);
 assert.equal(queued.state,'queued'); assert.equal(after.state,'queued');
 await until(()=>fake.settings.chat.release(liveOf(session).live),'the first Turn\'s hold');
 // Its row is found though the Engine wrote it with the image's line after the words (#1696 review).
 await until(()=>openTurn(conversation)===queued.turn,'the queued image message\'s Turn to begin');
 await until(()=>turnRows(conversation).length===2,'the queued image message\'s row');
 // The Engine runs both messages that waited as one Turn, the image's line after all their words (probe line 24.9, #5168).
 const imageRow=fake.settings.sessions.get(session).messages.find(each=>each.role==='user'&&each.content.startsWith('DELAY 1\nREPLY second\n\nREPLY third\n@image:')).id;
 assert.equal(turnRows(conversation)[1],imageRow);
 assert.equal(fake.settings.chat.turnImages.at(-1).length,1);
 fake.settings.chat.release(liveOf(session).live);
 await until(()=>fake.settings.sessions.get(session).messages.filter(each=>each.role==='assistant').length===2,'the two replies');
 assert.deepEqual(sentRows(session).map(row=>row.replace(/upload_\w+/,'upload')),['DELAY 1\nREPLY first',`DELAY 1\nREPLY second\n\nREPLY third\n@image:/opt/data/profiles/${PROFILE}/images/upload.png`]);
});

// #1589: the line another page draws the message by names the images staged with it, from the Engine's own name for each
// (an image is not in the message's words), and carries what the person typed, never the Engine's question for images
// alone (lib/conversation-references.mjs prepareAttachments).
test('a message sent with an image is told to the other page with the image\'s name, and the person\'s own words (#1589)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:null});
 const sent=await sendWith(conversation,{text:'',files:[pixel]});
 assert.equal(sent.state,'started');
 const line=turnEvents(conversation,0).find(event=>event.kind==='sent');
 assert.equal(line?.turn,sent.turn);
 assert.equal(line?.text,'','the Engine\'s question for images alone is not the person\'s message');
 assert.equal(line?.files?.length,1);
 assert.match(line?.files?.[0]??'',/^upload_.*\.png$/);
});

test('a file, a folder and an image referenced with "@" are read in the sandbox and staged for the Turn; a link the Engine fetches; the reply reads them',async()=>{
 const conversation=randomUUID();
 const work=`/opt/data/work/${PROFILE}`;
 fake.settings.files.set(work,[{name:'plans',isFolder:true}]);
 fake.settings.files.set(`${work}/plans`,[{name:'brief.md',size:40,mtime:1},{name:'shot.png',size:8,mtime:1}]);
 fake.settings.fileBytes.set(`${work}/plans/brief.md`,{body:'The brief.\nREPLY The brief asks for spring.',type:'text/markdown'});
 fake.settings.fileBytes.set(`${work}/plans/shot.png`,{body:new Uint8Array([137,80,78,71,13,10,26,10]),type:'image/png'});
 fake.settings.chat.pages.set('https://example.com/launch','The launch page.');
 const opened=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 assert.equal(opened.state,'open');
 const engine={files:{list:folder=>listAgentFiles(connection,folder),download:file=>downloadAgentFile(connection,file)},attach:staged=>attachReference({conversation,...staged}),detach:path=>detachImage({conversation,path})};
 const ready=await prepareReferences(engine,'@file:plans/brief.md @folder:plans @image:plans/shot.png @url:https://example.com/launch what is asked?');
 assert.equal(ready.state,'ready');
 const text=ready.state==='ready'?ready.text:'';
 assert.equal(text,`@file:/opt/data/profiles/${PROFILE}/attachments/brief.md @file:/opt/data/profiles/${PROFILE}/attachments/plans-folder.txt @image:plans/shot.png @url:https://example.com/launch what is asked?`);
 const mine=fake.settings.chat.attachedImages.filter(image=>image.live===liveOf(opened.session).live);
 assert.deepEqual(mine.map(image=>[image.filename,image.bytes]),[['shot.png',8]]);
 const shot=mine[0].path;
 assert.deepEqual(ready.state==='ready'&&ready.images,[shot]);
 await sendTurn({conversation,text});
 await ended(conversation);
 // The model read the file's words, the folder's list and the page, and its reply comes from the file.
 const prompt=fake.settings.chat.prompts.at(-1);
 assert.match(prompt,/--- Attached Context ---/);
 assert.match(prompt,/The brief\./);
 assert.match(prompt,/The folder plans\/ of your work folder holds:\n- brief\.md \(40 B\)\n- shot\.png \(8 B\)/);
 assert.match(prompt,/🌐 @url:https:\/\/example\.com\/launch .*\nThe launch page\./);
 assert.deepEqual(fake.settings.chat.fetched.slice(-1),['https://example.com/launch']);
 // The image went with this Turn.
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[shot]);
 assert.equal(read(conversation).filter(word=>!['turn','end done'].includes(word)).join(''),'The brief asks for spring.');
 // The session keeps the message as it was sent, the references in it, what the Engine read of them, and the line it
 // writes for the image it took (probe line 18.18).
 assert.equal(sentRows(opened.session)[0],`${text}\n@image:${shot}`);
 // The toolsets "@" offers are the session's own.
 const toolsets=await readToolsets({conversation});
 assert.equal(toolsets.state,'read');
 assert.deepEqual(toolsets.state==='read'&&toolsets.rows.map(row=>row.name),['web','memory','image_gen','browser','tts']);
 // An image staged for a message that did not go is let go, and the next Turn goes without it.
 const again=await prepareReferences(engine,'@image:plans/shot.png look');
 assert.equal(again.state,'ready');
 for(const path of again.state==='ready'?again.images:[]) assert.equal((await detachImage({conversation,path})).state,'detached');
 const turns=fake.settings.chat.turnImages.length;
 await sendTurn({conversation,text:'REPLY Nothing to see.'});
 await until(()=>fake.settings.chat.turnImages.length===turns+1,'the next Turn to begin');
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[]);
 // An image whose answer comes late on an open socket is staged all the same: it is waited for and let go, so the next
 // Turn does not take it.
 fake.settings.chat.attachLate=300;
 const slow=await attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true,wait:50});
 assert.equal(slow.state,'unreachable');
 const next=fake.settings.chat.turnImages.length;
 await sendTurn({conversation,text:'REPLY Still nothing.'});
 await until(()=>fake.settings.chat.turnImages.length===next+1,'the Turn after it to begin');
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[]);
});

test('a rate-limited Turn that carried an image is retried with the same image staged again (#1501, Codex)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 const staged=await attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true});
 assert.equal(staged.state,'attached');
 const shot=staged.state==='attached'?staged.ref:'';
 const turns=fake.settings.chat.turnImages.length;
 await sendTurn({conversation,text:'LIMIT 1\nREPLY seen'});
 await ended(conversation,2);
 assert.deepEqual(read(conversation),['turn','end failed','turn','seen','end done']);
 // The first try and its retry each went with the image.
 assert.deepEqual(fake.settings.chat.turnImages.slice(turns),[[shot],[shot]]);
});

// #5653: the row of a Turn whose model reads images itself ends in a placeholder line too.
test('on a model that reads images, a queued message is known by its row and a retry sends its words and its image once',async()=>{
 fake.settings.chat.readsImages=true;
 try {
  const conversation=randomUUID();
  const {session}=await openTurns(connection,{conversation,session:null});
  const mine=()=>fake.settings.sessions.get(session).messages.filter(each=>each.role==='user');
  const picture=()=>attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true});
  await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
  await picture();
  const queued=await sendTurn({conversation,text:'DELAY 1\nREPLY second'}); assert.equal(queued.state,'queued');
  await until(()=>fake.settings.chat.release(liveOf(session).live),'the first Turn\'s hold');
  // Held until its row is found: a Turn that ends first may go without it (send.mjs).
  await until(()=>openTurn(conversation)===queued.turn&&turnRows(conversation).length===2,'the queued message\'s row');
  await until(()=>fake.settings.chat.release(liveOf(session).live),'the queued Turn\'s hold');
  await ended(conversation,2);
  const stored=mine().at(-1); assert.match(stored.content,/^DELAY 1\nREPLY second\n@image:\S+\n\[screenshot\]$/);
  assert.equal(turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===queued.turn).row,stored.row_id);
  await picture();
  await sendTurn({conversation,text:'LIMIT 1\nREPLY third'});
  await until(()=>fake.settings.sessions.get(session).messages.some(each=>each.role==='assistant'&&each.content==='third'),'the retry\'s reply');
  assert.equal(mine().length,3); assert.match(mine().at(-1).content,/^LIMIT 1\nREPLY third\n@image:\S+\n\[screenshot\]$/);
  assert.doesNotMatch(fake.settings.chat.submitted.at(-1).params.text,/@image|\[screenshot/);
  assert.equal(fake.settings.chat.turnImages.at(-1).length,1);
 } finally { fake.settings.chat.readsImages=false; }
});

test('a retry sends what the person wrote, never the line the Engine added about the Agent\'s Screen (#5400)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 assert.equal((await attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true})).state,'attached');
 await sendTurn({conversation,text:'LIMIT 1\nREPLY sent as written'}); await ended(conversation);
 // The row as the pinned Engine keeps it when a Screen stopped just before the message (conversation-socket.md 25.10, 25.12).
 const row=fake.settings.sessions.get(session).messages.find(each=>each.role==='user'); const path=/@image:(\S+)/.exec(row.content)[1];
 row.display_metadata={...row.display_metadata,typed_ask:row.content};
 row.content=`LIMIT 1\nREPLY sent as written\n\n[Image attached at: ${path}]\n[screenshot]\nBot Screen: this profile's own headless desktop is no longer running. Do not refer to 'the bot screen' or route GUI launches at it; GUI apps from the terminal open on the user's own display again.`;
 await ended(conversation,2);
 const sent=fake.settings.sessions.get(session).messages.filter(each=>each.role==='user');
 assert.equal(sent.length,1); assert.match(sent[0].content,/^(?:LIMIT 1\n)?REPLY sent as written\n+@image:\S+$/);
});

test('a retry whose submit is refused after it staged its images again lets them go, so the next message goes without them (#1501, Codex)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 const staged=await attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true});
 assert.equal(staged.state,'attached');
 // The person's row leaves the session between the retry's read and its submit: the Engine refuses the cut.
 fake.settings.chat.onImageAttach=()=>{ const rows=fake.settings.sessions.get(session).messages; rows.splice(rows.findIndex(row=>row.role==='user')); };
 const sent=await sendTurn({conversation,text:'LIMIT 1\nREPLY refused retry'});
 const failed=await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===sent.turn),'the first try to end');
 await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===failed.retry.turn),'the retry to end');
 const turns=fake.settings.chat.turnImages.length;
 await sendTurn({conversation,text:'REPLY plain'});
 await until(()=>fake.settings.chat.turnImages.length===turns+1,'the next Turn to begin');
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[]);
});

test('a message sent while the retry stages its images again lets the retry go and waits for it to let them go, so it goes without them (#1501, Codex)',async()=>{
 const conversation=randomUUID();
 await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 const staged=await attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true});
 assert.equal(staged.state,'attached');
 const sent=await sendTurn({conversation,text:'LIMIT 1\nREPLY raced retry'});
 const failed=await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===sent.turn),'the first try to end');
 // The person sends a new message the moment the Engine stages the retry's image again, before it answers.
 /** @type {Promise<any>|null} */
 let racing=null;
 fake.settings.chat.onImageAttach=()=>{ racing=sendTurn({conversation,text:'REPLY the new one'}); };
 await until(()=>racing,'the new message to be sent');
 const raced=await racing;
 await until(()=>turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===raced.turn),'the new message to reply');
 // The retry was let go, and the new message went without its image.
 const letGo=turnEvents(conversation,0).find(event=>event.kind==='end'&&event.turn===failed.retry.turn);
 assert.equal(letGo?.outcome,'stopped');
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[]);
});

test('images staged while a queued Turn begins stay the later message\'s, and its retry goes with them (#1501, Codex)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:`gtmworks-${randomUUID()}`});
 await sendTurn({conversation,text:'DELAY 1\nREPLY first'});
 await until(()=>openTurn(conversation),'the first Turn to open');
 const queued=await sendTurn({conversation,text:'REPLY second'});
 assert.equal(queued.state,'queued');
 const staged=await attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true});
 const shot=staged.state==='attached'?staged.ref:'';
 fake.settings.chat.release(liveOf(session).live);
 await ended(conversation,2);
 await sendTurn({conversation,text:'LIMIT 1\nREPLY third'});
 await until(()=>read(conversation).join(' ').endsWith('third end done'),'the retry to reply');
 // The retry of the message the image was staged for stages it again.
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[shot]);
});

// #1761: an image the Engine staged with no path known here (its answer came after the full wait), or one whose
// `image.detach` failed, would go with the Conversation's next message. The session is held as uncertain, and before
// its next submit every image that can be named is let go until the Engine's count says none stays but the send's own.
test('an image whose answer comes after the full wait is let go before the next message, which goes with no image (#1761)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.attachLate=400;
 const slow=await attachReference({conversation,name:'shot.png',type:'image/png',body:new Uint8Array([137,80,78,71]),image:true,wait:50,late:50});
 assert.equal(slow.state,'unreachable');
 assert.equal(liveOf(session).images.length,1,'the Engine staged it all the same');
 const sent=await sendWith(conversation,{text:'REPLY words alone'});
 assert.equal(sent.state,'started');
 await ended(conversation);
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[]);
 assert.deepEqual(userRows(session),['REPLY words alone']);
 // The message after it goes with its own image, and the session is no longer held as uncertain.
 await sendWith(conversation,{text:'REPLY one image',files:[pixel]});
 await ended(conversation,2);
 assert.equal(fake.settings.chat.turnImages.at(-1).length,1);
});

test('an image whose image.detach failed is let go before the next message, which goes with no image (#1761)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.detachFails=1;
 assert.equal((await sendWith(conversation,{text:'two images',files:[pixel,tooLarge]})).state,'refused');
 assert.equal(liveOf(session).images.length,1,'the first image is still staged');
 const sent=await sendWith(conversation,{text:'REPLY words alone'});
 assert.equal(sent.state,'started');
 await ended(conversation);
 assert.deepEqual(fake.settings.chat.turnImages.at(-1),[]);
 assert.deepEqual(userRows(session),['REPLY words alone']);
 // A message with an image of its own goes with that image alone.
 fake.settings.chat.detachFails=1;
 assert.equal((await sendWith(conversation,{text:'two images',files:[pixel,tooLarge]})).state,'refused');
 await sendWith(conversation,{text:'REPLY with my own image',files:[pixel]});
 await ended(conversation,2);
 const [own]=fake.settings.chat.turnImages.at(-1);
 assert.equal(fake.settings.chat.turnImages.at(-1).length,1);
 assert.equal(userRows(session)[1],`REPLY with my own image\n@image:${own}`);
});

test('a stray image that cannot be let go refuses the next message with its words and files kept, and nothing is submitted (#1761)',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 fake.settings.chat.detachFails=1000;
 try {
  assert.equal((await sendWith(conversation,{text:'two images',files:[pixel,tooLarge]})).state,'refused');
  const turns=fake.settings.chat.turnImages.length;
  const sent=await sendWith(conversation,{text:'REPLY not sent',files:[pixel]});
  assert.deepEqual(sent,{state:'refused',error:'conversationImageStray',status:503});
  assert.equal(fake.settings.chat.turnImages.length,turns,'no Turn began');
  assert.equal(fake.settings.sessions.get(session).messages.length,0);
 } finally { fake.settings.chat.detachFails=0; }
 // Once the Engine lets go again, the same message goes with its own image alone.
 const again=await sendWith(conversation,{text:'REPLY sent now',files:[pixel]});
 assert.equal(again.state,'started');
 await ended(conversation);
 assert.equal(fake.settings.chat.turnImages.at(-1).length,1);
 assert.deepEqual(liveOf(session).images,[]);
});

// #3558: an image a person attached in a private Conversation is staged with `image.attach_bytes` for the model to see, as
// before, and also copied with the same bytes into the Agent's own `attachments/` folder of the work folder, where its
// tools run (the Team chat's guarded copy); the Engine's prompt names that path, and the thread never draws the block.
test('an attached image is staged for the model and copied into the Agent\'s work folder, and the prompt names its path',async()=>{
 const AGENT='ag-3a000000000000000000000000000358';
 fake.settings.profiles.set(AGENT,{...fake.settings.profiles.get(PROFILE)});
 const work=`/opt/data/work/${AGENT}`;
 fake.settings.files.set(work,[]);
 const agentConnection={...connection,profile:AGENT};
 const conversation=randomUUID();
 const {session}=await openTurns(agentConnection,{conversation,session:null});
 const photo=fileOf('trainer photo.jpeg','image/jpeg','\xff\xd8\xff\xe0trainer');
 const withCopies={...staging,turns:{...staging.turns,copyToWork:files=>copyFilesToWork(agentConnection,files)}};
 const sent=await sendStaged(/** @type {any} */(withCopies),{conversation,message:'Build an ad around this photo',files:[photo],links:[],refs:[]});
 assert.equal(sent.state,'started');
 await ended(conversation);
 // Staged for the model as before.
 assert.deepEqual(fake.settings.chat.attached.filter(each=>each.live===liveOf(session).live).map(each=>each.kind),['image']);
 // The same bytes in the work folder.
 const path=`/work/${AGENT}/attachments/trainer photo.jpeg`;
 const copy=fake.settings.fileBytes.get(`${work}/attachments/trainer photo.jpeg`)?.body;
 const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
 assert.ok(copy,'the copy is written');
 assert.equal(digest(copy),digest(photo.body));
 // The prompt the Engine received names the path its tools open it at.
 assert.ok(fake.settings.chat.prompts.at(-1).includes(`- ${path}`),'the prompt names the copy');
 // The thread reads the person's words and the image, never the block.
 const [row]=fake.settings.sessions.get(session).messages.filter(each=>each.role==='user');
 const parts=messageParts(row,AGENT);
 assert.equal(parts.body,'Build an ad around this photo');
 assert.equal(parts.images.length,1);
});

test('an image whose copy cannot be made still goes for the model to see, with no block of copies',async()=>{
 const conversation=randomUUID();
 const {session}=await openTurns(connection,{conversation,session:null});
 const failing={...staging,turns:{...staging.turns,copyToWork:async()=>({state:'unreachable'})}};
 const sent=await sendStaged(/** @type {any} */(failing),{conversation,message:'',files:[pixel],links:[],refs:[]});
 assert.equal(sent.state,'started');
 await ended(conversation);
 assert.deepEqual(sentRows(session).map(row=>row.replace(/upload_\w+/,'upload')),[`What do you see in this image?\n@image:/opt/data/profiles/${PROFILE}/images/upload.png`]);
});

// #3611's review: a message whose images include some staged with "@" (which have no copy) names fewer copies than it has
// images; the thread still draws the person's words alone.
test('the copies block is never drawn, even when the message also carries an image staged with "@"',async()=>{
 const profile='ag-3a000000000000000000000000000358';
 const content=`Two pictures\n\n--- Your copies of the attached files ---\nOpen each attached file at its path below, in your work folder. A path the attached context gives on the Engine's disk is not in your workspace.\n- /work/${profile}/attachments/one.png\n@image:/opt/data/profiles/${profile}/images/upload_a1.png\n@image:/opt/data/profiles/${profile}/images/upload_b2.png`;
 const parts=messageParts({role:'user',content},profile);
 assert.equal(parts.body,'Two pictures');
 assert.equal(parts.images.length,2);
});

// #3612 (Omar, 2026-12-17: keep the copy; remove a refused send's new copies): a send that goes keeps its image's copy in
// the Agent's work folder; one that does not go takes back the copies it wrote, and never one an earlier sent message's
// copy it found already there.
test('a refused send takes back the copies it wrote, and keeps the copy an earlier sent message left',async()=>{
 const AGENT='ag-3a000000000000000000000000003612';
 fake.settings.profiles.set(AGENT,{...fake.settings.profiles.get(PROFILE)});
 const work=`/opt/data/work/${AGENT}`;
 fake.settings.files.set(work,[]);
 const agentConnection={...connection,profile:AGENT};
 const copyAt=name=>fake.settings.fileBytes.get(`${work}/attachments/${name}`)?.body;
 const turns=(send)=>({...staging,turns:{...staging.turns,...(send?{send}:{}),copyToWork:files=>copyFilesToWork(agentConnection,files),uncopyFromWork:names=>removeWorkCopies(agentConnection,names)}});
 const conversation=randomUUID();
 await openTurns(agentConnection,{conversation,session:null});
 // Sent: its copy stays.
 const logo=fileOf('logo.png','image/png','\x89PNG\r\n\x1a\nlogo');
 assert.equal((await sendStaged(/** @type {any} */(turns()),{conversation,message:'Our logo',files:[logo],links:[],refs:[]})).state,'started');
 await ended(conversation);
 assert.ok(copyAt('logo.png'),'a sent image keeps its copy');
 // Refused (the Engine is busy): the new image's copy is taken back; the logo's, found already there, stays.
 const busy=async()=>({state:'busy'});
 const shot=fileOf('shot.png','image/png','\x89PNG\r\n\x1a\nshot');
 const refused=await sendStaged(/** @type {any} */(turns(busy)),{conversation,message:'Both',files:[logo,shot],links:[],refs:[]});
 assert.equal(refused.state,'refused');
 assert.equal(copyAt('shot.png'),undefined,'the refused send\'s new copy is gone');
 assert.ok(copyAt('logo.png'),'the copy an earlier sent message left stays');
});

// #3622's review: a refused send takes back only the very file it wrote. A copy another send adopted meanwhile (same bytes,
// found already there) stays, and so does a file someone put under the same name since (other bytes).
test('a refused send keeps a copy another send adopted meanwhile, and a file put under its name since',async()=>{
 const AGENT='ag-3a000000000000000000000000003622';
 fake.settings.profiles.set(AGENT,{...fake.settings.profiles.get(PROFILE)});
 const work=`/opt/data/work/${AGENT}`;
 fake.settings.files.set(work,[]);
 const agentConnection={...connection,profile:AGENT};
 const copyAt=name=>fake.settings.fileBytes.get(`${work}/attachments/${name}`)?.body;
 const turns=(send)=>({...staging,turns:{...staging.turns,...(send?{send}:{}),copyToWork:files=>copyFilesToWork(agentConnection,files),uncopyFromWork:copies=>removeWorkCopies(agentConnection,copies)}});
 const first=randomUUID(); const second=randomUUID();
 await openTurns(agentConnection,{conversation:first,session:null});
 await openTurns(agentConnection,{conversation:second,session:null});
 // Adopted: while the first send is under way, a second Conversation sends the same image, found already there, and goes.
 const plan=fileOf('plan.png','image/png','\x89PNG\r\n\x1a\nplan');
 const adopting=async()=>{
  const went=await sendStaged(/** @type {any} */(turns()),{conversation:second,message:'Same plan',files:[plan],links:[],refs:[]});
  assert.equal(went.state,'started');
  return {state:'busy'};
 };
 assert.equal((await sendStaged(/** @type {any} */(turns(adopting)),{conversation:first,message:'Plan',files:[plan],links:[],refs:[]})).state,'refused');
 await ended(second);
 assert.ok(copyAt('plan.png'),'the copy the second send adopted stays');
 // Replaced: while the send is under way, another file is put under the name it wrote.
 const draft=fileOf('draft.png','image/png','\x89PNG\r\n\x1a\ndraft');
 const replacing=async()=>{ fake.settings.fileBytes.set(`${work}/attachments/draft.png`,{body:Buffer.from('a Manager\'s own file')}); return {state:'busy'}; };
 assert.equal((await sendStaged(/** @type {any} */(turns(replacing)),{conversation:first,message:'Draft',files:[draft],links:[],refs:[]})).state,'refused');
 assert.equal(String(copyAt('draft.png')),'a Manager\'s own file','a file put under the name since stays');
});

// #3622's review: a removal and an adoption of the same copy never overlap. While a refused send is reading the copy it is
// about to take back, a second send with the same bytes writes a numbered copy of its own instead of adopting that one,
// so the copy the second send's words name is never removed.
test('a send that meets a copy being taken back writes its own, and the copy its words name stays',async()=>{
 const AGENT='ag-3a000000000000000000000000036221';
 fake.settings.profiles.set(AGENT,{...fake.settings.profiles.get(PROFILE)});
 const work=`/opt/data/work/${AGENT}`;
 fake.settings.files.set(work,[]);
 const agentConnection={...connection,profile:AGENT};
 const copyAt=name=>fake.settings.fileBytes.get(`${work}/attachments/${name}`)?.body;
 const turns=(send)=>({...staging,turns:{...staging.turns,...(send?{send}:{}),copyToWork:files=>copyFilesToWork(agentConnection,files),uncopyFromWork:copies=>removeWorkCopies(agentConnection,copies)}});
 const first=randomUUID(); const second=randomUUID();
 await openTurns(agentConnection,{conversation:first,session:null});
 await openTurns(agentConnection,{conversation:second,session:null});
 const chart=fileOf('chart.png','image/png','\x89PNG\r\n\x1a\nchart');
 let secondPaths=null; let refusing=false;
 // The refused send's removal is held as it reads its copy, while the second send stages the same image.
 fake.settings.fileReading=async path=>{
  if(!refusing||!path.endsWith('/attachments/chart.png')) return;
  refusing=false;
  const copied=await copyFilesToWork(agentConnection,[{name:'chart.png',body:chart.body}]);
  secondPaths=copied.state==='copied'?copied.paths:null;
 };
 try {
  const busy=async()=>{ refusing=true; return {state:'busy'}; };
  assert.equal((await sendStaged(/** @type {any} */(turns(busy)),{conversation:first,message:'Chart',files:[chart],links:[],refs:[]})).state,'refused');
 } finally { fake.settings.fileReading=null; }
 assert.ok(secondPaths,'the second send staged its copy');
 const named=secondPaths[0].split('/').at(-1);
 assert.notEqual(named,'chart.png','it did not adopt the copy being taken back');
 assert.ok(copyAt(named),'the copy its words name stays');
});
