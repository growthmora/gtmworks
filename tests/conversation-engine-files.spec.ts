import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import zlib from 'node:zlib';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #880: files move through a Conversation on the Engine with no copy kept in gtmworks. A person's images go to the Agent
// staged for its Turn on the Engine's socket (#1511) and come back from the session; a file the Agent's reply names by a
// MEDIA line (ADR 0028) is read from the Agent's own work folder in the Company's work sandbox through the Engine's file
// routes each time it is opened. The fake Engine keeps a Turn's images in its session as `@image:` lines after the words,
// as the pinned release does (tests/fake-hermes-socket/attachments.mjs); a session a Run wrote before #1511 keeps them
// as its `[Image attached at: …]` lines, which are still read.
const list=(sql:string)=>laneRowsAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
// A one-pixel PNG.
// A 0.2 s, 16 px VP8 clip a browser decodes, so its player stays a player.
const webm=Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAHiEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHYTbuMU6uEElTDZ1OsggEeTbuMU6uEHFO7a1OsggHM7AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsirXsYMPQkBNgI1MYXZmNjAuMTYuMTAwV0GNTGF2ZjYwLjE2LjEwMESJiEBpAAAAAAAAFlSua8GuAQAAAAAAADjXgQFzxYjqaFtBhaskW5yBACK1nIN1bmSIgQCGhVZfVlA4g4EBI+ODhAvrwgDgibCBELqBEJqBAhJUw2f8c3OgY8CAZ8iaRaOHRU5DT0RFUkSHjUxhdmY2MC4xNi4xMDBzc9ZjwItjxYjqaFtBhaskW2fIoUWjh0VOQ09ERVJEh5RMYXZjNjAuMzEuMTAyIGxpYnZweGfIoUWjiERVUkFUSU9ORIeTMDA6MDA6MDAuMjAwMDAwMDAwAB9DtnWo54EAo6OBAACAEAIAnQEqEAAQAABHCIWFiIWEiAICAAwNYAD+/6tQgBxTu2uRu4+zgQC3iveBAfGCAZ/wgQM=','base64');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');
let fake:Awaited<ReturnType<typeof laneHermes>>;
// Every place a person's image or an Agent's file was ever kept: the old record's file rows and the private bucket.
const kept=async()=>(await list(`select (select count(*) from public.conversation_attachments) as rows,(select count(*) from public.conversation_messages) as messages,
 (select count(*) from storage.objects where bucket_id='creatives') as objects`))[0];

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
 // The Agent's own work folder in the work sandbox, as the Engine's read-only mount lists it.
 fake.settings.files.set(`/opt/data/work/${profile}`,[{name:'report.pdf',size:14},{name:'cover.png',size:png.length}]);
 fake.settings.fileBytes.set(`/opt/data/work/${profile}/report.pdf`,{body:'%PDF the plan',type:'application/pdf'});
 fake.settings.fileBytes.set(`/opt/data/work/${profile}/cover.png`,{body:new Uint8Array(png),type:'image/png'});
});
test.afterAll(async()=>{ await fake?.close(); });

// The images the newest Turn was handed, by their paths on the Engine's disk, and the bytes the Engine keeps for one.
const turnImages=()=>fake.settings.chat.turnImages.at(-1) as string[]|undefined;
const bytesOf=(path:string)=>Buffer.from(fake.settings.fileBytes.get(path)!.body as Uint8Array);

const openConversation=async(page:Page,messages:object[]=[],box='Message')=>{
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${lead}','Lead','${session}')`);
 fake.settings.sessions.set(session,{profile,messages});
 await signIn(page,'omar@example.com',`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel(box,{exact:true})).toBeVisible({timeout:20000});
 return {conversation,session};
};
const named=[{role:'user',content:'Make the plan',timestamp:1},
 {role:'assistant',content:`Here is the plan and its cover.\nMEDIA:/work/${profile}/report.pdf\nMEDIA:/work/${profile}/cover.png\nMEDIA:/opt/data/secrets.txt`,finish_reason:'stop',timestamp:2}];

test('an image a person attaches reaches the Agent\'s Turn and is drawn in the Conversation after a reload, kept nowhere in gtmworks',async({page})=>{
 test.setTimeout(180000);
 const {conversation,session}=await openConversation(page,[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi Omar.',timestamp:2}]);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Hi Omar\./,{timeout:20000});
 const before=await kept();
 const sentBefore=fake.settings.chat.prompts.length;
 await page.locator('.composer input[type=file]').setInputFiles({name:'logo.png',mimeType:'image/png',buffer:png});
 const box=page.getByLabel('Message',{exact:true});
 await box.fill('Our logo'); await box.press('Enter');
 // The Turn's words name where the Agent's tools open the image's copy in its work folder (#3558), after the person's own.
 await expect.poll(()=>fake.settings.chat.prompts.slice(sentBefore)).toEqual([`Our logo\n\n--- Your copies of the attached files ---\nOpen each attached file at its path below, in your work folder. A path the attached context gives on the Engine's disk is not in your workspace.\n- /work/co-${company.replaceAll('-','')}/attachments/logo.png`]);
 // The Agent's Turn is handed the image the Engine staged for it, the person's own bytes.
 const images=turnImages()!;
 expect(images).toHaveLength(1);
 expect(bytesOf(images[0])).toEqual(png);
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Our logo/,{timeout:30000});
 // Drawn from the browser's own copy as it was sent (#4534), so what the reload draws below came from the Engine.
 const drawn=page.locator('.msg[data-author=person]').last().locator('.msg-files .file-thumb img');
 await expect.poll(()=>drawn.evaluate(element=>(element as HTMLImageElement).naturalWidth)).toBe(1);
 await expect.poll(()=>drawn.getAttribute('src')).toMatch(/^blob:/);
 await page.reload();
 const sent=page.locator('.msg[data-author=person]').last();
 await expect(sent.locator('.bubble--user')).toHaveText('Our logo',{timeout:20000});
 // #1316: the Engine keeps the message as text naming the file it staged (an `@image:` line, #1511); the person reads
 // their words, never that.
 expect(String(fake.settings.sessions.get(session)?.messages.find((message:{role:string,content:unknown})=>message.role==='user'&&String(message.content).startsWith('Our logo'))?.content))
  .toMatch(/^Our logo\n\n--- Your copies of the attached files ---\n[^\n]+\n- \/work\/co-\w+\/attachments\/logo\.png\n@image:\/opt\/data\/profiles\/co-\w+\/images\/upload_\w+\.png$/);
 expect(await sent.innerHTML()).not.toMatch(/@image|upload_|\/opt\/data/);
 // Drawn from the file the Engine committed, through gtmworks's own address.
 const image=sent.locator('.msg-files .file-thumb img');
 await expect(image).toHaveCount(1);
 // Above the reply's own large picture, it is read once the person scrolls to it: again when that picture, come in since,
 // moved the chat back to its end.
 await expect.poll(async()=>{ await image.scrollIntoViewIfNeeded(); return image.evaluate(element=>(element as HTMLImageElement).naturalWidth); }).toBe(1);
 const href=(await sent.locator('.msg-files a.file-thumb').getAttribute('href'))!;
 expect(href).toMatch(new RegExp(`^/c/pq-learning/files/conversation/${conversation}/i\\d+-0$`));
 const opened=await page.request.get(href);
 expect(opened.status()).toBe(200);
 expect(opened.headers()['content-type']).toBe('image/png');
 expect(opened.headers()['content-disposition']).toMatch(/^inline;/);
 expect(Buffer.from(await opened.body())).toEqual(png);
 expect(await kept(),'no row and no stored object for the image').toEqual(before);
});

test('an image the Conversation drew is drawn again from the browser\'s copy after a reload or a return from another chat, with no request to the server',async({page})=>{
 test.setTimeout(180000);
 const url=`data:image/png;base64,${png.toString('base64')}`;
 const messages=[
  {role:'user',content:fake.settings.storedInput(profile,[{type:'text',text:'Our logo\n'},{type:'image_url',image_url:{url}}]),timestamp:1},
  {role:'assistant',content:`Here is the plan and its cover.\nMEDIA:/work/${profile}/cover.png`,finish_reason:'stop',timestamp:2},
 ];
 const {conversation}=await openConversation(page,messages);
 const person=page.locator('.msg[data-author=person] .msg-files .file-thumb img');
 const cover=page.locator('.msg[data-author=agent] .reply-media__image');
 await expect.poll(()=>person.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBe(1);
 await expect.poll(()=>cover.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBe(1);
 const personHref=(await page.locator('.msg[data-author=person] .msg-files a.file-thumb').getAttribute('href'))!;
 const coverHref=(await page.locator('.msg[data-author=agent] .reply-media__item--image img').getAttribute('src'))!;
 const personAnswer=await page.request.get(personHref);
 expect(personAnswer.headers()['cache-control']).toBe('private, max-age=31536000, immutable');
 const coverAnswer=await page.request.get(coverHref);
 expect(coverAnswer.headers()['cache-control']).toBe('private, max-age=60');
 const tag=coverAnswer.headers()['etag'];
 expect((await page.request.get(coverHref,{headers:{'If-None-Match':tag}})).status()).toBe(304);
 // The browser's copy answers: each image entry of the page's resources carried no bytes over the network.
 const drawnFromCopy=async(what:string)=>{
  const entries=await page.evaluate(prefix=>performance.getEntriesByType('resource').filter(entry=>new URL(entry.name).pathname.startsWith(prefix))
   .map(entry=>({path:new URL(entry.name).pathname,transfer:(entry as PerformanceResourceTiming).transferSize})),`/c/pq-learning/files/conversation/${conversation}/`);
  expect(entries.length,what).toBe(2);
  expect(entries.every(entry=>entry.transfer===0),`${what}: ${JSON.stringify(entries)}`).toBe(true);
 };
 await page.reload();
 await expect.poll(()=>person.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBe(1);
 await expect.poll(()=>cover.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBe(1);
 await drawnFromCopy('a reload asks the server for no image');
 const other=randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${other}','${company}','${omar}','${lead}','Lead',null)`);
 await page.goto(`/c/pq-learning/conversations/${other}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await page.goto(`/c/pq-learning/conversations/${conversation}`);
 await expect.poll(()=>person.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBe(1);
 await expect.poll(()=>cover.evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBe(1);
 await drawnFromCopy('a return from another chat asks the server for no image');
});

test('Try again on an image message with no reply sends its words as they were and its images again, read back from the session',async({page})=>{
 test.setTimeout(180000);
 const url=`data:image/png;base64,${png.toString('base64')}`;
 // The person's words end with a new line of their own; the Run that carried them, before #1511, left no reply.
 await openConversation(page,[{role:'user',content:fake.settings.storedInput(profile,[{type:'text',text:'Look at this\n'},{type:'image_url',image_url:{url}}]),timestamp:1}]);
 const sent=page.locator('.msg[data-author=person]');
 await expect(sent.locator('.msg-files .file-thumb img')).toHaveCount(1,{timeout:20000});
 const sentBefore=fake.settings.chat.prompts.length;
 await page.locator('[data-outcome=no-reply]').getByRole('button',{name:'Try again'}).click();
 // One Turn on the words as they were, handed the image again, its own bytes (#1511), the copy of it in the Agent's work
 // folder named after them (#3558).
 await expect.poll(()=>fake.settings.chat.prompts.slice(sentBefore)).toEqual([`Look at this\n\n\n--- Your copies of the attached files ---\nOpen each attached file at its path below, in your work folder. A path the attached context gives on the Engine's disk is not in your workspace.\n- /work/${profile}/attachments/image-1.png`]);
 const images=turnImages()!;
 expect(images).toHaveLength(1);
 expect(bytesOf(images[0])).toEqual(png);
 await expect(page.locator('.msg[data-author=agent]')).toHaveText(/Reply to: Look at this/,{timeout:30000});
 // Try again answers the message already drawn (#980): the Conversation holds it once, with its image.
 await expect(sent).toHaveCount(1);
});

// #5499: the retry's own row is not drawn (#980), so the page did not see that its read held the retry's reply already.
test('Try again draws its answer once while the live words are behind the reply the session already holds',async({page})=>{
 test.setTimeout(120000);
 const {session}=await openConversation(page,[{role:'user',content:'Count the leads\nPARTIAL There are\nHOLD\nREPLY There are twelve leads.',timestamp:1}]);
 const running=()=>[...fake.settings.chat.live.values()].find(chat=>chat.stored===session&&chat.running);
 const rows=fake.settings.sessions.get(session)!.messages;
 // The Engine has stored the reply while the last words and the end of its Turn are still on their way to the page.
 const ahead={id:900001,role:'assistant',content:'There are twelve leads.',finish_reason:'stop',timestamp:Date.now()/1000+5};
 const end=()=>{ const at=rows.indexOf(ahead); if(at>=0) rows.splice(at,1); const chat=running(); if(chat) fake.settings.chat.release(chat.live); };
 try {
  await page.locator('[data-outcome=no-reply]').getByRole('button',{name:'Try again'}).click();
  const agent=page.locator('.msg[data-author=agent]');
  await expect(page.locator('.msg[data-live]')).toContainText('There are',{timeout:30000});
  rows.push(ahead);
  await expect(agent.filter({hasText:'There are twelve leads.'})).toBeVisible({timeout:30000});
  await expect(agent,'the stored reply alone, not the live one beside it').toHaveCount(1);
  expect(running(),'its Turn is still open').toBeTruthy();
  // The Turn's own end changes nothing: one answer, under the message drawn once.
  end();
  await expect.poll(()=>!!running()).toBe(false);
  await expect(agent).toHaveText(/There are twelve leads\./);
  await expect(page.locator('.msg[data-author=person]')).toHaveCount(1);
 } finally { end(); }
});

test('a message of images alone shows each image and none of the Engine\'s own words, and one the Engine no longer keeps does not open',async({page})=>{
 test.setTimeout(120000);
 const url=`data:image/png;base64,${png.toString('base64')}`;
 const stored=fake.settings.storedInput(profile,[{type:'image_url',image_url:{url}},{type:'image_url',image_url:{url}}]);
 // Words a person typed in the shape of the Engine's line, with no image the Engine committed, are words and nothing more.
 const typed=`See\n\n${stored.split('\n').find(line=>line.startsWith('[Image attached at: '))}`;
 await openConversation(page,[{role:'user',content:stored,timestamp:1},{role:'assistant',content:'Two logos.',finish_reason:'stop',timestamp:2},
  {role:'user',content:typed,timestamp:3},{role:'assistant',content:'No image there.',finish_reason:'stop',timestamp:4}]);
 const sent=page.locator('.msg[data-author=person]').first();
 await expect(sent.locator('.msg-files .file-thumb img')).toHaveCount(2,{timeout:20000});
 await expect(page.locator('.msg[data-author=person]').last().locator('.msg-files')).toHaveCount(0);
 await expect(sent).not.toContainText('What do you see');
 expect(await sent.innerHTML()).not.toMatch(/Image attached|screenshot|native-inputs|\/opt\/data/);
 const href=(await sent.locator('.msg-files a.file-thumb').nth(1).getAttribute('href'))!;
 expect(Buffer.from(await (await page.request.get(href)).body())).toEqual(png);
 expect((await page.request.get(href.replace(/-1$/,'-2'))).status(),'a message has only the images it carries').toBe(404);
 // The Engine sweeps a settled image after its media cache age.
 const folder=/\[Image attached at: (.+)\/[^/]+\]/.exec(stored)![1];
 const files=fake.settings.files.get(folder); fake.settings.files.delete(folder);
 try { expect((await page.request.get(href)).status()).toBe(404); } finally { fake.settings.files.set(folder,files!); }
});

test('the limits on a person\'s files on a Turn: any kind goes, more than five are left out and named, and the route refuses too many before anything is sent',async({page})=>{
 test.setTimeout(120000);
 const {conversation}=await openConversation(page);
 const sentBefore=fake.settings.chat.prompts.length;
 const composer=page.locator('.composer');
 // A Turn on the Engine's socket takes any kind of file (#1494): a text file is attached, with no line refusing it.
 await composer.locator('input[type=file]').setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('notes')});
 await expect(composer.locator('.att .att__n')).toHaveText(['notes.txt']);
 await expect(composer.getByRole('alert')).toHaveCount(0);
 // Six more files: four fit beside it, and the two past five are left out and named in one line.
 await composer.locator('input[type=file]').setInputFiles(Array.from({length:6},(_,n)=>({name:`p${n}.png`,mimeType:'image/png',buffer:png})));
 await expect(composer.locator('.att .att__n')).toHaveText(['notes.txt','p0.png','p1.png','p2.png','p3.png']);
 await expect(composer.getByRole('alert')).toHaveText('A message carries up to 5 files. Not added: p4.png and p5.png.');
 // The route refuses more files than a message carries again, with nothing sent.
 const form=new FormData();
 for(const [name,value] of Object.entries({company,conversation,sendKey:randomUUID(),message:'Look'})) form.append(name,value);
 for(let n=0;n<6;n++) form.append('files',new File([new Uint8Array(png)],`p${n}.png`,{type:'image/png'}));
 const many=await page.request.post('/api/conversations',{headers:{Origin:new URL(page.url()).origin},multipart:form});
 expect(many.status()).toBe(400);
 expect(await many.json()).toEqual({error:'attachFilesCountRefused'});
 expect(fake.settings.chat.prompts.length,'no Turn started').toBe(sentBefore);
 // #1586: an empty image is refused as empty, not as too large.
 const empty=await page.request.post('/api/conversations',{headers:{Origin:new URL(page.url()).origin},multipart:{company,conversation,sendKey:randomUUID(),message:'Look',files:{name:'empty.png',mimeType:'image/png',buffer:Buffer.alloc(0)}}});
 expect(empty.status()).toBe(400);
 expect(await empty.json()).toEqual({error:'attachEmptyRefused'});
 expect(fake.settings.chat.prompts.length,'no Turn started').toBe(sentBefore);
});

test('a file the Agent named is listed under its reply and downloads, read from its work folder in the work sandbox',async({page})=>{
 test.setTimeout(120000);
 const before=await kept();
 const {conversation}=await openConversation(page,named);
 const reply=page.locator('.msg[data-author=agent]');
 await expect(reply.locator('.bubble--agent')).toHaveText('Here is the plan and its cover.',{timeout:20000});
 await expect(reply).not.toContainText('MEDIA:');
 await expect(reply.locator('.msg-files--reply .file-chip bdi')).toHaveText(['report.pdf']);
 // An image the Agent made is drawn in the reply itself, whole, with its name under it (#2481), not a chip.
 await expect(reply.locator('.reply-media__name bdi')).toHaveText(['cover.png']);
 // A tag that names anything but the Agent's own folder is told by its name, and never read.
 await expect(reply.locator('[data-outcome=file-missed]')).toContainText('secrets.txt');
 expect(await reply.innerHTML()).not.toMatch(/\/work\/|\/opt\/data|co-/);
 const pdf=reply.locator('a.file-chip',{hasText:'report.pdf'});
 const href=(await pdf.getAttribute('href'))!;
 expect(href).toMatch(new RegExp(`^/c/pq-learning/files/conversation/${conversation}/f\\d+-0$`));
 const download=await page.request.get(href);
 expect(download.status()).toBe(200);
 expect(download.headers()['content-disposition']).toMatch(/^attachment;/);
 expect(download.headers()['content-type']).toBe('application/octet-stream');
 expect(await download.text()).toBe('%PDF the plan');
 const cover=reply.locator('.reply-media__image');
 await expect.poll(()=>cover.evaluate(element=>(element as HTMLImageElement).naturalWidth)).toBe(1);
 // An address the reply does not hold is the missing page.
 expect((await page.request.get(href.replace(/-0$/,'-7'))).status()).toBe(404);
 expect(await kept(),'no copy of the Agent\'s files').toEqual(before);
});

// #1319: an Agent that names its file by the bare path of its own work folder, with no MEDIA line, hands it as a tag
// does: the file is listed under its reply and downloads, the path is never drawn, and a path outside the folder is.
test('a file the Agent named by its bare path in its own work folder is listed under its reply, and no path is drawn',async({page})=>{
 test.setTimeout(120000);
 const {conversation}=await openConversation(page,[{role:'user',content:'Send me the plan in a file',timestamp:1},
  {role:'assistant',content:`The plan is ready.\nPath: /work/${profile}/report.pdf\nMEDIA:/work/${profile}/report.pdf\n/work/${profile}/gone.docx\nThe old copy is at /opt/data/old.pdf`,finish_reason:'stop',timestamp:2}]);
 const reply=page.locator('.msg[data-author=agent]');
 await expect(reply.locator('.bubble--agent')).toHaveText('The plan is ready.\nPath: report.pdf\nThe old copy is at /opt/data/old.pdf',{timeout:20000,useInnerText:true});
 await expect(reply.locator('.msg-files--reply .file-chip bdi')).toHaveText(['report.pdf','gone.docx']);
 expect(await reply.innerHTML()).not.toMatch(/\/work\/|co-/);
 const href=(await reply.locator('a.file-chip',{hasText:'report.pdf'}).getAttribute('href'))!;
 expect(href).toMatch(new RegExp(`^/c/pq-learning/files/conversation/${conversation}/f\\d+-0$`));
 expect(await (await page.request.get(href)).text()).toBe('%PDF the plan');
 expect((await page.request.get(href.replace(/-0$/,'-1'))).status(),'the missing file is not served').toBe(404);
});

// #4445: a file named alone on its line, under a full path, is looked for in that path's folder.
test('a file named alone on its line opens from the folder of the path above it, and a name the folder does not hold stays as words',async({page})=>{
 test.setTimeout(120000);
 const {conversation}=await openConversation(page,[{role:'user',content:'Send me the plan',timestamp:1},
  {role:'assistant',content:`The plan:\n/work/${profile}/report.pdf\nAnd in the same folder:\n- **cover.png**\n- missing.png`,finish_reason:'stop',timestamp:2}]);
 const reply=page.locator('.msg[data-author=agent]');
 await expect(reply.locator('.msg-files--reply .file-chip bdi')).toHaveText(['report.pdf'],{timeout:20000});
 await expect(reply.locator('.reply-media__name bdi')).toHaveText(['cover.png']);
 await expect(reply.locator('.bubble--agent')).toContainText('missing.png');
 await expect(reply.locator('.bubble--agent')).not.toContainText('cover.png');
 await expect(reply.locator('[data-outcome=file-missed]')).toHaveCount(0);
 const cover=reply.locator('.reply-media__image');
 await expect.poll(()=>cover.evaluate(element=>(element as HTMLImageElement).naturalWidth)).toBe(1);
 await expect.poll(()=>cover.getAttribute('src')).toMatch(new RegExp(`^/c/pq-learning/files/conversation/${conversation}/f\\d+-1$`));
});

test('with the work sandbox stopped the Agent\'s file is listed and says it cannot be read now',async({page})=>{
 test.setTimeout(120000);
 fake.settings.sandboxDown=true;
 try {
  const {conversation}=await openConversation(page,named);
  const reply=page.locator('.msg[data-author=agent]');
  await expect(reply.locator('.msg-files--reply .file-chip bdi')).toHaveText(['report.pdf','cover.png'],{timeout:20000});
  await expect(reply.locator('.msg-files--reply a')).toHaveCount(0);
  await expect(reply.locator('[data-outcome=file-not-now]').first()).toHaveText('report.pdf can’t be read now: the work sandbox is stopped.');
  const key=(await reply.locator('.msg-files--reply [data-file]').first().getAttribute('data-file'))!;
  expect((await page.request.get(`/c/pq-learning/files/conversation/${conversation}/${key}`,{failOnStatusCode:false})).status()).toBe(503);
 } finally { fake.settings.sandboxDown=false; }
});

// #1338: a picture or video the Engine generated lies in the profile's own generated folder and is read from the Engine
// itself, not from the work sandbox: while the sandbox is stopped it opens all the same, and only the work folder's file
// waits on it.
test('with the work sandbox stopped a picture or video the Engine generated still opens, and only the work folder\'s file waits',async({page})=>{
 test.setTimeout(120000);
 const generated=`/opt/data/profiles/${profile}/cache/generated/images`;
 const videos=`/opt/data/profiles/${profile}/cache/generated/videos`;
 fake.settings.files.set(generated,[{name:'banner.png',size:png.length}]);
 fake.settings.fileBytes.set(`${generated}/banner.png`,{body:new Uint8Array(png),type:'image/png'});
 fake.settings.files.set(videos,[{name:'clip.webm',size:webm.length}]);
 fake.settings.fileBytes.set(`${videos}/clip.webm`,{body:new Uint8Array(webm),type:'video/webm'});
 fake.settings.sandboxDown=true;
 try {
  const {conversation}=await openConversation(page,[{role:'user',content:'Make the banner',timestamp:1},
   {role:'assistant',content:`Here is the banner and the plan.\nMEDIA:${generated}/banner.png\nMEDIA:${videos}/clip.webm\nMEDIA:/work/${profile}/report.pdf`,finish_reason:'stop',timestamp:2}]);
  const reply=page.locator('.msg[data-author=agent]');
  await expect(reply.locator('.reply-media__image')).toHaveCount(1,{timeout:20000});
  await expect(reply.getByText('banner.png',{exact:true})).toBeVisible();
  await expect(reply.locator('.msg-files--reply .file-chip bdi')).toHaveText(['report.pdf']);
  await expect(reply.locator('[data-outcome=file-not-now]')).toHaveText(['report.pdf can’t be read now: the work sandbox is stopped.']);
  const banner=reply.locator('.reply-media__item--image');
  await expect(banner).toHaveCount(1);
  await expect.poll(()=>banner.locator('img').evaluate(element=>(element as HTMLImageElement).naturalWidth)).toBe(1);
  const href=(await banner.locator('img').getAttribute('src'))!;
  expect(href).toMatch(new RegExp(`^/c/pq-learning/files/conversation/${conversation}/f\\d+-0$`));
  const opened=await page.request.get(href);
  expect(opened.status()).toBe(200);
  expect(Buffer.from(await opened.body())).toEqual(png);
  // A video the Engine generated is a player that decodes and stays, read from the Engine whatever the sandbox does (#2481):
  // its own address answers inline as the video it is, and a Range of it is cut as asked.
  const player=reply.locator('video');
  await expect(player).toHaveAttribute('controls','');
  await expect(player).toHaveAttribute('preload','metadata');
  await expect(reply.locator('.reply-media__name bdi')).toHaveText(['banner.png','clip.webm']);
  await expect.poll(()=>player.evaluate(element=>(element as HTMLVideoElement).readyState)).toBeGreaterThan(0);
  const src=(await player.getAttribute('src'))!;
  expect(src).toMatch(new RegExp(`^/c/pq-learning/files/conversation/${conversation}/f\\d+-1$`));
  const video=await page.request.get(src);
  expect([video.status(),video.headers()['content-type'],video.headers()['accept-ranges']]).toEqual([200,'video/webm','bytes']);
  expect(Buffer.from(await video.body())).toEqual(webm);
  const part=await page.request.get(src,{headers:{Range:'bytes=0-9'}});
  expect([part.status(),part.headers()['content-range']]).toEqual([206,`bytes 0-9/${webm.length}`]);
  expect(Buffer.from(await part.body())).toEqual(webm.subarray(0,10));
 } finally { fake.settings.sandboxDown=false; fake.settings.files.delete(generated); fake.settings.files.delete(videos); }
});

/** A PNG of one colour, `side` by `side`. The browser checks its checksums, and zlib's crc32 writes them. */
function square(side:number) {
 const chunk=(type:string,data:Buffer)=>{ const head=Buffer.alloc(4); head.writeUInt32BE(data.length); const typed=Buffer.concat([Buffer.from(type,'ascii'),data]); const tail=Buffer.alloc(4); tail.writeUInt32BE(zlib.crc32(typed)); return Buffer.concat([head,typed,tail]); };
 const header=Buffer.alloc(13); header.writeUInt32BE(side,0); header.writeUInt32BE(side,4); header[8]=8; header[9]=2;
 const row=Buffer.concat([Buffer.from([0]),Buffer.alloc(side*3,0x5a)]);
 return Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]),chunk('IHDR',header),chunk('IDAT',zlib.deflateSync(Buffer.concat(Array(side).fill(row)))),chunk('IEND',Buffer.alloc(0))]);
}
test('a picture is drawn as wide as it is, never blown up, and a large one 480 px at most, on a phone within the screen (#4665)',async({page})=>{
 test.setTimeout(120000);
 const work=`/opt/data/work/${profile}`; const before=fake.settings.files.get(work)!;
 const pictures={'icon.png':64,'middle.png':400,'large.png':1200};
 fake.settings.files.set(work,[...before,...Object.entries(pictures).map(([name,side])=>({name,size:square(side).length}))]);
 for(const [name,side] of Object.entries(pictures)) fake.settings.fileBytes.set(`${work}/${name}`,{body:new Uint8Array(square(side)),type:'image/png'});
 try {
  await openConversation(page,[{role:'user',content:'Make them',timestamp:1},
   {role:'assistant',content:`Here they are.\n${Object.keys(pictures).map(name=>`MEDIA:/work/${profile}/${name}`).join('\n')}`,finish_reason:'stop',timestamp:2}]);
  const images=page.locator('.msg[data-author=agent] .reply-media__image');
  await expect(images).toHaveCount(3,{timeout:20000});
  for(const at of [0,1,2]) { await images.nth(at).scrollIntoViewIfNeeded(); await expect.poll(()=>images.nth(at).evaluate(element=>(element as HTMLImageElement).naturalWidth)).toBe(Object.values(pictures)[at]); }
  const sizes=()=>images.evaluateAll(all=>all.map(one=>{ const {width,height}=one.getBoundingClientRect(); return [Math.round(width),Math.round(height)]; }));
  await expect.poll(sizes).toEqual([[64,64],[400,400],[480,480]]);
  await page.setViewportSize({width:390,height:844});
  await expect.poll(async()=>(await sizes())[0]).toEqual([64,64]);
  const [,middle,large]=await sizes(); expect(large[0]).toBeLessThan(390); expect(middle[0]).toBeLessThanOrEqual(Math.min(400,large[0])); expect(large[0]).toBe(large[1]);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
 } finally { fake.settings.files.set(work,before); }
});

// #2481: the Agent works in the Company's shared folder (`/work/cs-<company>/marketing/`), so what it makes there is its
// reply's file. The thread draws the image itself, and no path is in the words.
const space=`cs-${company.replaceAll('-','')}`;
for(const [words,label,box] of [['Here are the slides.','Preview ai-standards-1.png','Message']] as const)
 test(`an image an Agent made in the Company's shared folder shows in the reply itself, with no path in its words`,async({page})=>{
  test.setTimeout(120000);
  const folder=`/opt/data/work/${space}/marketing/designs/trial`;
  fake.settings.files.set(`/opt/data/work/${space}`,[{name:'marketing',isFolder:true}]);
  fake.settings.files.set(`/opt/data/work/${space}/marketing`,[{name:'designs',isFolder:true}]);
  fake.settings.files.set(`/opt/data/work/${space}/marketing/designs`,[{name:'trial',isFolder:true}]);
  for(const name of ['ai-standards-1.png','ai-standards-2.png']) fake.settings.fileBytes.set(`${folder}/${name}`,{body:new Uint8Array(png),type:'image/png'});
  // A real sound (0.1 s of silence), which a browser decodes, so its player stays a player.
  const wav=Buffer.alloc(44+1600); wav.write('RIFF',0); wav.writeUInt32LE(36+1600,4); wav.write('WAVEfmt ',8); wav.writeUInt32LE(16,16); wav.writeUInt16LE(1,20); wav.writeUInt16LE(1,22);
  wav.writeUInt32LE(8000,24); wav.writeUInt32LE(16000,28); wav.writeUInt16LE(2,32); wav.writeUInt16LE(16,34); wav.write('data',36); wav.writeUInt32LE(1600,40);
  fake.settings.files.set(folder,[{name:'ai-standards-1.png',size:png.length},{name:'ai-standards-2.png',size:png.length},{name:'jingle.wav',size:wav.length}]);
  fake.settings.fileBytes.set(`${folder}/jingle.wav`,{body:new Uint8Array(wav),type:'audio/wav'});
  const shared=`/work/${space}/marketing/designs/trial`;
  const {conversation}=await openConversation(page,[{role:'user',content:'show me',timestamp:1},
   {role:'assistant',content:`${words}\n\`${shared}/ai-standards-1.png\`\n\`${shared}/ai-standards-2.png\`\n\`${shared}/jingle.wav\``,finish_reason:'stop',timestamp:2}],box);
  const reply=page.locator('.msg[data-author=agent]');
  await expect(reply.locator('.reply-media__image')).toHaveCount(2,{timeout:20000});
  for(const image of await reply.locator('.reply-media__image').all()) await expect.poll(()=>image.evaluate(element=>(element as HTMLImageElement).naturalWidth)).toBe(1);
  await expect(reply.locator('.reply-media__name bdi')).toHaveText(['ai-standards-1.png','ai-standards-2.png','jingle.wav']);
  // The sound is a player that plays from the thread's own address, served inline as audio and cut by a Range.
  const player=reply.locator('audio');
  await expect(player).toHaveAttribute('controls','');
  await expect.poll(()=>player.evaluate(element=>(element as HTMLAudioElement).readyState)).toBeGreaterThan(0);
  const sound=await page.request.get((await player.getAttribute('src'))!,{headers:{Range:'bytes=0-99'}});
  expect([sound.status(),sound.headers()['content-type'],sound.headers()['content-range']]).toEqual([206,'audio/wav','bytes 0-99/1644']);
  await expect(reply.locator('.bubble--agent')).toHaveText(words,{useInnerText:true});
  expect(await reply.innerHTML()).not.toMatch(/\/work\/|\/opt\/data|cs-1000/);
  expect(await page.locator('.turns').innerText()).not.toMatch(/\/work\/|\/opt\/data/);
  // Pressing it opens it large; the file is read through the Conversation's own route, from the shared folder.
  const src=(await reply.locator('.reply-media__image').first().getAttribute('src'))!;
  expect(src).toMatch(new RegExp(`^/c/pq-learning/files/conversation/${conversation}/f\\d+-0$`));
  const read=await page.request.get(src);
  expect([read.status(),read.headers()['content-type']]).toEqual([200,'image/png']);
  expect(Buffer.from(await read.body())).toEqual(png);
  await reply.getByRole('button',{name:label}).first().click();
  await expect(page.locator('dialog[open] img.pv-img')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('dialog[open]')).toHaveCount(0);
 });

test('only the Conversation\'s own person downloads its files',async({page,browser})=>{
 test.setTimeout(120000);
 const {conversation}=await openConversation(page,named);
 const href=(await page.locator('.msg[data-author=agent] a.file-chip',{hasText:'report.pdf'}).getAttribute('href',{timeout:20000}))!;
 expect((await page.request.get(href)).status()).toBe(200);
 for(const email of ['manager@example.com','viewer@example.com']) {
  const context=await browser.newContext(); const other=await context.newPage();
  await signIn(other,email,'/c/pq-learning/home');
  expect((await other.request.get(href)).status(),email).toBe(404);
  await context.close();
 }
 const outside=await browser.newContext();
 expect((await outside.request.get(new URL(href,page.url()).toString())).status(),'signed out').toBe(404);
 await outside.close();
 expect((await list(`select count(*)::int as n from public.conversations where id='${conversation}' and person_id='${omar}'`))[0].n).toBe(1);
});

// #1331: the Files tab of a Conversation lists that Conversation's files, read from the same session the thread is,
// newest first, each opening by the thread's own route; nothing new is kept, and another Member reads none of them.
test('the Files tab of a Conversation lists its files newest first, each opening as in the thread, and another Member reads none',async({page,browser})=>{
 test.setTimeout(180000);
 const before=await kept();
 await page.setViewportSize({width:1440,height:900});
 const url=`data:image/png;base64,${png.toString('base64')}`;
 // The thread and the Files tab are two reads of the same session (#2652): the browser's read of the thread is held until
 // the tab is drawn, so the tab drawn while it is out, as a loaded shard can draw it, happens every time. The thread's first
 // page comes with the page itself (#3028), so it never waits on that read either.
 let releaseThread=()=>{};
 const threadHeld=new Promise<void>(resolve=>{ releaseThread=resolve; });
 await page.route(address=>address.pathname==='/api/conversations'&&address.searchParams.get('intent')==='read',async route=>{ await threadHeld; await route.continue(); });
 const {conversation}=await openConversation(page,[
  {role:'user',content:fake.settings.storedInput(profile,[{type:'text',text:'Our logo'},{type:'image_url',image_url:{url}}]),timestamp:1000},
  {role:'assistant',content:'A logo.',finish_reason:'stop',timestamp:1001},
  {role:'user',content:'Make the plan',timestamp:90000},
  {role:'assistant',content:`Here is the plan.\nMEDIA:/work/${profile}/report.pdf\nMEDIA:/work/${profile}/cover.png\nMEDIA:/work/${profile}/gone.txt\nMEDIA:/opt/data/secrets.txt`,finish_reason:'stop',timestamp:90001}]);
 const details=page.getByRole('complementary',{name:'Details: Lead',exact:true});
 await details.getByRole('tab',{name:'Files',exact:true}).click();
 const section=details.getByRole('region',{name:/^Files \d+$/});
 await expect(section).toHaveAccessibleName('Files 4',{timeout:20000});
 const rows=section.getByRole('listitem');
 await expect(rows.locator('.panel-row__t')).toHaveText(['report.pdf','cover.png','gone.txt','image-1']);
 await expect(rows.nth(0).locator('.panel-row__d')).toHaveText(/^PDF · 14 B · \w{3}, Jan 2, 1970$/);
 await expect(rows.nth(1).locator('.panel-row__d')).toHaveText(new RegExp(`^PNG · ${png.length} B · \\w{3}, Jan 2, 1970$`));
 // A file the reply named that its folder no longer holds says so by its name; a tag outside the folder is never listed.
 await expect(rows.nth(2).locator('.panel-row__d')).toHaveText('gone.txt is no longer in the agent’s folder.');
 await expect(rows.nth(2).getByRole('link')).toHaveCount(0);
 await expect(rows.nth(3).locator('.panel-row__d')).toHaveText(/^Image · \w{3}, Jan 1, 1970$/);
 await expect.poll(()=>page.locator('.msg [data-file]').count(),'the thread came with the page, its read still held').toBe(4);
 releaseThread();
 expect(await section.innerHTML()).not.toMatch(/\/work\/|\/opt\/data|secrets|co-/);
 // Each row is the thread's own address for the same file, with the same bytes. The panel and the thread are read apart,
 // so the panel can be drawn before the thread's messages are (#2652): the thread's files are waited for, never read once.
 const listed=await rows.getByRole('link').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('href')));
 const gone=await rows.nth(2).getAttribute('data-file');
 await expect.poll(async()=>(await page.locator('.msg [data-file]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-file')))).filter(key=>key!==gone).sort(),{timeout:20000})
  .toEqual(listed.map(href=>href?.split('/').at(-1)).sort());
 const pdf=await page.request.get(listed[0]!);
 expect(pdf.headers()['content-disposition']).toMatch(/^attachment;/);
 expect(await pdf.text()).toBe('%PDF the plan');
 const image=await page.request.get(listed.at(-1)!);
 expect(Buffer.from(await image.body())).toEqual(png);
 expect(await kept(),'nothing new is kept').toEqual(before);
 // Another Member's own Conversation with the same Agent lists none of these, and theirs is not found for them.
 const manager='20000000-0000-0000-0000-000000000002';
 const theirs=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${theirs}','${company}','${manager}','${lead}','Lead','${session}')`);
 fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:'Hello',timestamp:1},{role:'assistant',content:'Hi.',finish_reason:'stop',timestamp:2}]});
 const context=await browser.newContext(); const other=await context.newPage();
 await signIn(other,'manager@example.com','/c/pq-learning/home');
 expect((await other.request.get(`/c/pq-learning/files/conversation/${conversation}`)).status()).toBe(404);
 const own=await other.request.get(`/c/pq-learning/files/conversation/${theirs}`);
 expect(own.status()).toBe(200);
 expect(await own.json()).toEqual({files:[]});
 await context.close();
});
