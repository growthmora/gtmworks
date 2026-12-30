import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { createHash, randomUUID } from 'node:crypto';
import { fakeHermes } from './fake-hermes.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { pdf, png } from '../docs/engine-probes/conversation-socket/attach-files.mjs';

// #1494: a private Conversation whose Turns run on the Engine's socket takes any file, by the picker, by dropping files on
// the Conversation and by pasting an image; a paste longer than 3,000 characters becomes one "Pasted content" file; a
// link is attached and its page fetched by the Engine. The files go the Engine's own way (image.attach_bytes, file.attach,
// an `@url:` reference, docs/engine-probes/conversation-socket.md section 18) and gtmworks keeps none of them. The fake
// Engine plays a Turn from what its model is given, as the probe's fake model did (tests/fake-hermes-socket.mjs): a CSV's
// words are inlined, so its REPLY line is the Agent's reply; a fetched page's words likewise. No step waits a fixed time.
const list=(sql:string)=>laneRowsAsync(sql);
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const agent=randomUUID();
let fake:Awaited<ReturnType<typeof fakeHermes>>;
// What gtmworks keeps of a message's files: nothing, in its tables or its storage.
const kept=async()=>(await list(`select (select count(*) from public.conversation_attachments) as rows,(select count(*) from storage.objects) as objects`))[0];

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id='${omar}'`);
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Mira',false,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake.close(); });

const open=async(page:Page)=>{
 const conversation=randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Mira',null)`);
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 return conversation;
};
const storedOf=async(conversation:string)=>String((await list(`select hermes_session_id from public.conversations where id='${conversation}'`))[0].hermes_session_id);
const personRows=async(conversation:string)=>(fake.settings.sessions.get(await storedOf(conversation))?.messages??[]).filter(message=>message.role==='user').map(message=>String(message.content));
// A clipboard or a drag, made in the page: files by name, type and bytes (or a size of zeros), and words.
type Carried={name:string,type:string,base64?:string,text?:string,size?:number};
const fire=(page:Page,selector:string,type:'paste'|'dragenter'|'drop',files:Carried[],words?:string)=>page.evaluate(([selector,type,files,words])=>{
 const data=new DataTransfer();
 for(const file of files) data.items.add(new File([file.size?new Uint8Array(file.size):file.base64?Uint8Array.from(atob(file.base64),c=>c.charCodeAt(0)):file.text??''],file.name,{type:file.type}));
 if(words) data.setData('text/plain',words);
 const event=type==='paste'?new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}):new DragEvent(type,{dataTransfer:data,bubbles:true,cancelable:true});
 document.querySelector(selector)!.dispatchEvent(event);
},[selector,type,files,words] as const);
const tiles=(page:Page)=>page.locator('.composer .att');
const week=['Shop,Cans','Harbour Deli,41','North Pier,12','REPLY Harbour Deli sold the most: 41 cans.'].join('\n');

test('a PDF and a spreadsheet go with the message: each previews first, the Agent reads them, and gtmworks keeps neither',async({page})=>{
 test.setTimeout(180000);
 const conversation=await open(page); const before=await kept();
 const brief=pdf(['Brief: Tidewater cold brew launches in May','Page two']);
 await page.locator('.composer input[type=file]').setInputFiles([{name:'brief.pdf',mimeType:'application/pdf',buffer:brief},{name:'week1.csv',mimeType:'text/csv',buffer:Buffer.from(week)}]);
 await expect(tiles(page)).toHaveText(['brief.pdfPDF · 2 pages · 1 KB','week1.csvSpreadsheet · 1 KB']);
 // Each previews over the box before it is sent: the PDF its pages and first page's words, the sheet its first rows.
 await page.getByRole('button',{name:/^Preview brief\.pdf/}).click();
 const preview=page.getByRole('region',{name:'Preview of brief.pdf'});
 await expect(preview.locator('.apv-page')).toHaveText('Brief: Tidewater cold brew launches in May');
 await expect(preview.locator('.apv-pdf__n')).toHaveText('Page 1 of 2');
 await page.getByRole('button',{name:/^Preview week1\.csv/}).click();
 await expect(page.getByRole('region',{name:'Preview of week1.csv'}).locator('tbody tr').first()).toHaveText('Harbour Deli41');
 await page.keyboard.press('Escape');
 await expect(page.locator('.apv')).toHaveCount(0);
 const box=page.getByLabel('Message',{exact:true});
 await box.fill('Which shop sold the most?'); await box.press('Enter');
 // The spreadsheet's words reached the Agent: its reply is the one they hold.
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Harbour Deli sold the most: 41 cans\./,{timeout:30000});
 // The PDF is the Engine's, in the session's attachments, as the person's own bytes, and the model was told where it is
 // for its tools (line 18.6); on the pinned Engine the Agent reads it with pypdf (line 18.15).
 const pdfAttached=fake.settings.chat.attached.find(each=>each.name==='brief.pdf');
 expect(pdfAttached).toMatchObject({kind:'file',bytes:brief.length});
 // Each is named by the path the Engine staged it at, in the profile's own attachments (probe lines 18.5, 18.7).
 expect((await personRows(conversation)).at(-1)).toMatch(/^@file:\/opt\/data\/profiles\/co-\w+\/attachments\/brief(-\d+)?\.pdf\n@file:\/opt\/data\/profiles\/co-\w+\/attachments\/week1(-\d+)?\.csv\n\nWhich shop sold the most\?\n\n--- Your copies of the attached files ---\n[^\n]+\n- \/work\/co-\w+\/attachments\/brief(-\d+)?\.pdf\n- \/work\/co-\w+\/attachments\/week1(-\d+)?\.csv\n\n--- Attached Context ---\n/);
 // Sent, they are named under the message; after a reload too.
 await page.reload();
 const sent=page.locator('.msg[data-author=person]').last();
 await expect(sent.locator('.bubble--user')).toHaveText('Which shop sold the most?',{timeout:20000});
 await expect(sent.locator('.msg-files .file-chip')).toHaveText(['brief.pdf','week1.csv']);
 expect(await sent.innerHTML()).not.toMatch(/@file:|attachments\/|Attached Context|Your copies|Harbour Deli/);
 // The recent chats never name it by its attachment lines: the Engine's preview is cut short inside the first one (a
 // staged file's whole path), so it is named as an untitled Conversation is, by its Agent.
 await expect(page.locator('#sb-recent .thread-row').first()).toContainText('Mira');
 await expect(page.locator('#sb-recent .thread-row').first()).not.toContainText('...');
 await expect(page.locator('#sb-recent')).not.toContainText('@file:');
 expect(await kept()).toEqual(before);
});

test('a pasted image is attached, and a 4,000-character paste becomes one attachment while the box stays readable',async({page})=>{
 test.setTimeout(180000);
 const conversation=await open(page);
 const box=page.getByLabel('Message',{exact:true});
 await box.fill('Turn this into three posts.');
 const plan=['REPLY Three posts from the pasted plan.',...Array.from({length:90},(_,at)=>`Line ${at+1} of the launch plan, with a few more words in it.`)].join('\n');
 expect(plan.length).toBeGreaterThan(4000);
 const height=await box.evaluate(field=>field.getBoundingClientRect().height);
 await fire(page,'.composer textarea','paste',[],plan);
 await expect(tiles(page)).toHaveText(['REPLY Three posts from the pasted plan.Pasted content · 91 lines']);
 // The words stay as they were, and the box no taller.
 await expect(box).toHaveValue('Turn this into three posts.');
 expect(await box.evaluate(field=>field.getBoundingClientRect().height)).toBe(height);
 await fire(page,'.composer textarea','paste',[{name:'image.png',type:'image/png',base64:png().toString('base64')}]);
 await expect(tiles(page).nth(1)).toHaveText(/^Pasted imagePasted at \d{1,2}:\d{2}\s[AP]M · 1 KB$/);
 await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Three posts from the pasted plan\./,{timeout:30000});
 // The paste went as a file the Engine inlined for its model, the picture as the Engine's own image of the message, and
 // the picture's copy in the Agent's work folder is named for its tools (#3558).
 expect((await personRows(conversation)).at(-1)).toMatch(/^@file:\/opt\/data\/profiles\/co-\w+\/attachments\/pasted_content_\d{8}_\d{6}_[0-9a-f]{4}\.txt\n\nTurn this into three posts\.\n\n--- Your copies of the attached files ---\n[^\n]+\n- \/work\/co-\w+\/attachments\/Pasted image [^\n/]+\.png\n\n--- Attached Context ---\n\n📄 @file:[\s\S]+Line 90 of the launch plan[^\n]+\n```\n@image:\/opt\/data\/profiles\/co-\w+\/images\/upload_\w+\.png$/);
 await page.reload();
 const sent=page.locator('.msg[data-author=person]').last();
 await expect(sent.locator('.msg-files .file-chip')).toHaveText(['Pasted content'],{timeout:20000});
 await expect(sent.locator('.bubble--user')).toHaveText('Turn this into three posts.');
 // The picture is read back from the Engine's session, through gtmworks's own address.
 await expect(sent.locator('.msg-files .file-thumb img')).toHaveJSProperty('complete',true);
 expect(await sent.locator('.msg-files .file-thumb img').evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBe(1);
});

test('files dropped on the Conversation are attached; one over the limit is refused with the limit',async({page})=>{
 test.setTimeout(120000);
 await open(page);
 await fire(page,'.chat','dragenter',[{name:'week1.csv',type:'text/csv',text:week}]);
 await expect(page.getByText('Drop files to attach')).toBeVisible();
 await fire(page,'.chat .composer textarea','drop',[{name:'week1.csv',type:'text/csv',text:week},{name:'brand-film.mov',type:'video/quicktime',size:21*1024*1024}]);
 await expect(page.getByText('Drop files to attach')).toHaveCount(0);
 await expect(tiles(page)).toHaveText(['week1.csvSpreadsheet · 1 KB']);
 await expect(page.locator('.composer-error')).toHaveText('brand-film.mov is 21 MB. Each file can be up to 20 MB. Add a link to it instead');
 // A file that cannot be shown says so on its tile, and its preview says why; it still goes.
 await page.locator('.composer input[type=file]').setInputFiles({name:'cut.mov',mimeType:'video/quicktime',buffer:Buffer.from('not a film')});
 await expect(tiles(page).nth(1)).toHaveText('cut.movNo preview');
 await page.getByRole('button',{name:/^Preview cut\.mov/}).click();
 await expect(page.getByRole('region',{name:'Preview of cut.mov'})).toContainText('It can’t be shown here, but Mira reads it when you send.');
});

test('a link is attached and the Agent has its page',async({page})=>{
 test.setTimeout(120000);
 const conversation=await open(page);
 fake.settings.chat.pages.set('https://tidewater.example/launch','REPLY The launch page says the drop is on May 12.');
 await page.locator('.composer').getByRole('button',{name:/^More:/}).click();
 await page.getByRole('menuitem',{name:'Add a link'}).click();
 const field=page.getByRole('textbox',{name:'Add a link'});
 await field.fill('tidewater.example/launch'); await field.press('Enter');
 await expect(tiles(page)).toHaveText(['tidewater.example/launchLink · tidewater.example']);
 const box=page.getByLabel('Message',{exact:true});
 await box.fill('When is the drop?'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/the drop is on May 12\./,{timeout:30000});
 expect((await personRows(conversation)).at(-1)).toMatch(/^@url:https:\/\/tidewater\.example\/launch\n\nWhen is the drop\?\n\n--- Attached Context ---\n\n🌐 @url:https:\/\/tidewater\.example\/launch /);
 await page.reload();
 const chip=page.locator('.msg[data-author=person]').last().locator('.msg-files a.file-chip--ref');
 await expect(chip).toHaveText('tidewater.example/launch',{timeout:20000});
 // The page the Engine read into the row for its model is not drawn as the person's words (#4633).
 await expect(page.locator('.msg[data-author=person]').last().locator('.bubble--user')).toHaveText('When is the drop?');
 await expect(chip).toHaveAttribute('href','https://tidewater.example/launch');
});

// #1696 review (Omar, 2026-12-06): a last `@image:` line of a person's row is read as the image the Engine staged, so
// the thread draws the message and the image, and the file route reads the image. Every Company's Conversation runs on
// the socket now (#1511), so there is no Run-based Conversation that shows the line as words.
test('a typed @image: line the Engine holds is drawn as the message and its image',async({page})=>{
 test.setTimeout(120000);
 const folder=`/opt/data/profiles/${profile}/images`; const upload=`${folder}/upload_typed1.png`; const shot=png();
 fake.settings.files.set(folder,[...(fake.settings.files.get(folder)??[]).filter(file=>file.name!=='upload_typed1.png'),{name:'upload_typed1.png',size:shot.length}]);
 fake.settings.fileBytes.set(upload,{body:new Uint8Array(shot),type:'image/png'});
 const conversation=randomUUID(); const session=`gtmworks-${randomUUID()}`;
 const typed={role:'user',content:`Look at this\n@image:${upload}`,timestamp:1,message_uid:`typed-${conversation}`};
 fake.settings.sessions.set(session,{profile,messages:[typed,{role:'assistant',content:'I see only words.',finish_reason:'stop',timestamp:2}]});
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Mira','${session}')`);
 // The key the thread names a person's first image by (lib/conversation-messages.ts idOf and fileKey).
 const key=`i${Number.parseInt(createHash('sha1').update(typed.message_uid).digest('hex').slice(0,10),16)}-0`;
 const file=`/c/rs-learning/files/conversation/${conversation}/${key}`;
 await signIn(page,'omar@example.com',`/c/rs-learning/conversations/${conversation}`);
 const drawn=page.locator('.msg[data-author=person]').last();
 await expect(drawn.locator('.bubble--user')).toHaveText('Look at this',{timeout:20000});
 await expect(drawn.locator('img')).toHaveCount(1);
 expect((await page.request.get(file)).status()).toBe(200);
});

// #5653: a model that reads images itself leaves a placeholder line for each after the lines that name them. The person reads their
// words and their images alone, as sent and after a reload, and Try again sends both once.
test('a message with images on a model that reads them is its words and its images, and Try again sends them once',async({page})=>{
 test.setTimeout(120000);
 fake.settings.chat.readsImages=true; const failWith=fake.settings.chat.failWith;
 try {
  const conversation=await open(page);
  const lines=/Your copies|\/work\/|\/opt\/data|@image:|\[screenshot|upload_/;
  const shape=/^Two of our shelves\n\n--- Your copies of the attached files ---\n[^\n]+\n- \S+\n- \S+\n@image:\S+\n@image:\S+\n\[screenshot\]\n\[screenshot\]$/;
  const sent=page.locator('.msg[data-author=person]').last();
  const drawn=async()=>{
   await expect(sent.locator('.bubble--user')).toHaveText('Two of our shelves',{timeout:20000});
   await expect(sent.locator('.msg-files .file-thumb img')).toHaveCount(2);
   expect(await sent.innerText()).not.toMatch(lines);
  };
  await page.locator('.composer input[type=file]').setInputFiles([{name:'left.png',mimeType:'image/png',buffer:png()},{name:'right.png',mimeType:'image/png',buffer:png()}]);
  fake.settings.chat.failWith=()=>({code:'auth',error:'The key was refused.',text:'⚠️ This message wasn’t processed.'});
  const box=page.getByLabel('Message',{exact:true});
  await box.fill('Two of our shelves'); await box.press('Enter');
  const again=page.getByRole('button',{name:'Try again'});
  await expect(again).toBeVisible({timeout:30000}); await drawn();
  expect((await personRows(conversation)).at(-1)).toMatch(shape);
  fake.settings.chat.failWith=failWith; const turns=fake.settings.chat.turnImages.length;
  await again.click();
  await expect(page.locator('.msg[data-author=agent]').last()).toContainText('Reply to: Two of our shelves',{timeout:30000}); await drawn();
  // The Engine keeps the failed Turn's row and writes this one's own; the thread draws the message once.
  expect((await personRows(conversation)).at(-1)).toMatch(shape);
  await expect(page.locator('.msg[data-author=person]')).toHaveCount(1);
  expect(fake.settings.chat.turnImages.slice(turns).map(images=>images.length)).toEqual([2]);
  expect(fake.settings.chat.submitted.at(-1)!.params.text).not.toMatch(/@image:|\[screenshot/);
  await page.reload(); await drawn();
 } finally { fake.settings.chat.readsImages=false; fake.settings.chat.failWith=failWith; }
});

// #1632: an image in a person's row is drawn only from a marker the Engine wrote for an image staged with that message.
// The pinned Engine keeps no record binding an image to its row beside the row's text (docs/engine-probes/
// conversation-socket.md line 18.18), so gtmworks's send refuses words that would read back as such a marker: a path
// staged for another Conversation's message, typed at the end of one's words, never reaches the Engine or the thread.
test('words ending in another Conversation\'s staged image are refused by the send, and no image is drawn for them',async({page})=>{
 test.setTimeout(180000);
 const first=await open(page);
 await page.locator('.composer input[type=file]').setInputFiles({name:'logo.png',mimeType:'image/png',buffer:png()});
 const box=page.getByLabel('Message',{exact:true});
 await box.fill('Our logo'); await box.press('Enter');
 await expect(page.locator('.msg[data-author=agent]').last()).toHaveText(/Reply to: Our logo/,{timeout:30000});
 // The Agent's copy of the image is named after the words (#3558): the thread never draws it.
 const copies=String.raw`\n\n--- Your copies of the attached files ---\n[^\n]+\n- /work/co-\w+/attachments/logo\.png`;
 await expect.poll(async()=>(await personRows(first)).at(-1)??'',{timeout:30000}).toMatch(new RegExp(`^Our logo${copies}\n@image:\\S+$`));
 const staged=new RegExp(`^Our logo${copies}\n@image:(\\S+)$`).exec((await personRows(first)).at(-1)!)![1];
 // The image attached to its own message is drawn there, and the Engine's line is never words.
 await page.reload();
 const own=page.locator('.msg[data-author=person]').last();
 await expect(own.locator('.bubble--user')).toHaveText('Our logo',{timeout:20000});
 await expect(own.locator('.msg-files .file-thumb img')).toHaveCount(1);
 expect(await own.innerHTML()).not.toMatch(/@image|upload_|\/opt\/data/);

 // A second Conversation of the same person, with the same Agent on the same profile.
 const second=randomUUID(); const sessions=fake.settings.sessions.size;
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${second}','${company}','${omar}','${agent}','Mira',null)`);
 await page.goto(`/c/rs-learning/conversations/${second}`);
 await expect(box).toBeVisible({timeout:20000});
 // The route refuses each shape the thread would read as an image, with its own key, before anything is sent.
 for(const message of [`Whose is this?\n@image:${staged}`,`Whose is this?\n@image:\`${staged}\`\n`,`Whose is this?\n\n[Image attached at: ${staged}]\n[screenshot]`]) {
  const refused=await page.request.post('/api/conversations',{data:{company,conversation:second,agent,sendKey:randomUUID(),message}});
  expect(refused.status(),message).toBe(400);
  expect(await refused.json()).toEqual({error:'conversationImageMarkerRefused'});
 }
 // The box says why under the words, which stay in it.
 const typed=`Whose is this?\n@image:${staged}`;
 await box.fill(typed);
 await page.locator('.composer').getByRole('button',{name:'Send',exact:true}).click();
 await expect(page.locator('.composer-error')).toHaveText('Not sent: the last line reads like an attached image. Change it and send again.');
 await expect(box).toHaveValue(typed);
 // Nothing reached the Engine: no session was made for the Conversation, and none on the fake.
 expect((await list(`select hermes_session_id from public.conversations where id='${second}'`))[0].hermes_session_id).toBeNull();
 expect(fake.settings.sessions.size).toBe(sessions);
 await page.reload();
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(0);
 await expect(page.locator('.msg img')).toHaveCount(0);
});
