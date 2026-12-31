import { test, expect, freshSeed, laneRunAsync as query, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// Spec #831 (#843): a Card's files, both ways, in the Card window on the Company's fake Engine. A person adds a file and
// every Member who opens the Card sees it and downloads it, an image as a thumbnail; a file past the Engine's cap is
// refused before it is sent, with the cap named. A file the Agent named in its summary or a comment by a MEDIA line is
// listed and downloads, read from the work sandbox; with the sandbox stopped it says it cannot be read now while the
// person's still download. A Viewer downloads and cannot add, and someone outside a Company finds the missing page.
const pq='10000000-0000-0000-0000-000000000001';
const pqProfile=`co-${pq.replaceAll('-','')}`;
const ads=randomUUID(), adsProfile=`ag-${ads.replaceAll('-','')}`;
const viewer='20000000-0000-0000-0000-000000000004';
const board='/c/pq-learning/work/kanban';
// The smallest PNG: one transparent pixel.
const pixel=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR4nGNgYGD4DwABBAEAwS2OUAAAAABJRU5ErkJggg==','base64');
let fake:Awaited<ReturnType<typeof laneHermes>>;
let reel='';

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 await query(`do $$ begin
   insert into public.agent_profiles(agent_id,company_id) values ('${ads}','${pq}');
   insert into public.hermes_agents(id,company_id,name,is_default,profile) values ('${ads}','${pq}','Ads',false,'${adsProfile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${pq}','${pqProfile}',true)
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   insert into public.member_agent_access(company_id,person_id,agent_id) values ('${pq}','${viewer}','${ads}');
  end $$;`);
 fake.settings.profiles.set(adsProfile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 // The Agent's own folder of the work folder, as the Engine's read-only mount lists it and the sandbox serves it.
 fake.settings.files.set(`/opt/data/work/${adsProfile}`,[{name:'reel',isFolder:true}]);
 fake.settings.files.set(`/opt/data/work/${adsProfile}/reel`,[{name:'final.mp4',size:12},{name:'frame.png',size:pixel.length}]);
 fake.settings.fileBytes.set(`/opt/data/work/${adsProfile}/reel/final.mp4`,{body:'the cut reel',type:'video/mp4'});
 fake.settings.fileBytes.set(`/opt/data/work/${adsProfile}/reel/frame.png`,{body:new Uint8Array(pixel),type:'image/png'});
 const kanban=fake.settings.kanban;
 reel=kanban.task({title:'Course reel',status:'done',assignee:adsProfile}).id;
 kanban.attach(reel,{filename:'brief.pdf',body:'%PDF the brief',content_type:'application/pdf',uploaded_by:'Omar'});
 kanban.attach(reel,{filename:'reference.png',body:new Uint8Array(pixel),content_type:'image/png',uploaded_by:'Omar'});
 kanban.comment(reel,adsProfile,`A frame from the cut:\nMEDIA:/work/${adsProfile}/reel/frame.png`);
 kanban.run(reel,{profile:adsProfile,status:'done',outcome:'completed',ended_at:Math.floor(Date.now()/1000),summary:`The reel is cut.\nMEDIA:/work/${adsProfile}/reel/final.mp4`});
});
test.afterAll(async()=>{ await fake?.close(); });

const windowOf=(page:Page)=>page.getByRole('dialog');
const filesRow=(page:Page)=>windowOf(page).locator('.cw-files-row');
const fileLink=(page:Page,name:string)=>filesRow(page).getByRole('link',{name:`Download ${name}`});

test('every file of the Card is listed and downloads: a person\'s, an image as a thumbnail, and the ones the Agent named',async({page})=>{
 await signIn(page,'omar@example.com',`${board}?card=${reel}`);
 const sheet=windowOf(page);
 await expect(filesRow(page).locator('.cw-fl .cw-file bdi')).toHaveText(['brief.pdf','reference.png','final.mp4','frame.png']);
 // The summary and the comment read without their tags, each with its file under it.
 await expect(sheet.locator('.cw-sum')).toHaveText('The reel is cut.');
 await expect(sheet.locator('.cw-result .cw-file bdi')).toHaveText(['final.mp4']);
 await expect(sheet.locator('.lg-note')).toHaveText(['A frame from the cut:']);
 await expect(sheet.locator('.lg-body .cw-file bdi')).toHaveText(['frame.png']);
 await expect(sheet).not.toContainText('MEDIA:');
 // An image is a thumbnail of itself, drawn from gtmworks's own address.
 const thumbs=filesRow(page).locator('.cw-thumb img');
 await expect(thumbs).toHaveCount(2);
 await expect.poll(()=>thumbs.first().evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBe(1);
 // Each downloads through gtmworks with the headers of a person's file.
 const pdf=await page.request.get((await fileLink(page,'brief.pdf').getAttribute('href'))!);
 expect(pdf.status()).toBe(200);
 expect(pdf.headers()['content-disposition']).toMatch(/^attachment;/);
 expect(pdf.headers()['content-type']).toBe('application/octet-stream');
 expect(pdf.headers()['content-security-policy']).toBe("sandbox; default-src 'none', frame-ancestors 'self'");
 expect(await pdf.text()).toBe('%PDF the brief');
 const href=(await fileLink(page,'final.mp4').getAttribute('href'))!;
 expect(href).toMatch(new RegExp(`^/c/pq-learning/files/board/${reel}/`));
 expect(href).not.toContain('work');
 const cut=await page.request.get(href);
 expect(cut.status()).toBe(200);
 expect(await cut.text()).toBe('the cut reel');
 const picture=await page.request.get((await filesRow(page).getByRole('link',{name:'Open reference.png'}).getAttribute('href'))!);
 expect(picture.headers()['content-type']).toBe('image/png');
 expect(picture.headers()['content-disposition']).toMatch(/^inline;/);
 // Nothing the window holds names the Engine's paths or a profile.
 expect(await sheet.innerHTML()).not.toMatch(new RegExp(`${adsProfile}|/opt/data|/work/`));
});

// #5393: an image opened a new tab of the browser, outside gtmworks, and each of several had to be come back from.
test('an image of the Card opens over it in the preview with its Download, and the next image is an arrow key away',async({page})=>{
 await signIn(page,'omar@example.com',`${board}?card=${reel}`);
 const tabs:string[]=[]; page.context().on('page',tab=>tabs.push(tab.url()));
 const thumbs=filesRow(page).locator('.cw-thumb');
 await expect(thumbs).toHaveCount(2);
 await thumbs.first().click();
 const drawn=async(name:string,place:string)=>{
  const preview=page.locator('dialog.pv[open]').filter({hasText:name});
  await expect(preview.locator('.pv-steps')).toHaveText(place);
  await expect.poll(()=>preview.locator('img.pv-img').evaluate(image=>(image as HTMLImageElement).naturalWidth)).toBe(1);
  return preview;
 };
 await drawn('reference.png','1 / 2');
 await page.keyboard.press('ArrowRight');
 const last=await drawn('frame.png','2 / 2');
 const [kept]=await Promise.all([page.waitForEvent('download'),last.getByRole('link',{name:'Download'}).click()]);
 expect(kept.suggestedFilename()).toBe('frame.png');
 await page.keyboard.press('Escape');
 await expect(page.locator('dialog.pv')).toHaveCount(0);
 // The Card is still open, with the keyboard on the image last shown.
 await expect(filesRow(page).getByRole('link',{name:'Open frame.png'})).toBeFocused();
 expect(tabs).toEqual([]);
});

test('a person adds a file to the Card and it is listed; one past the Engine\'s cap is refused before it is sent',async({page})=>{
 await signIn(page,'omar@example.com',`${board}?card=${reel}`);
 const sheet=windowOf(page);
 await expect(filesRow(page).locator('.cw-fl')).toHaveCount(4);
 const before=fake.settings.kanban.attachments.length;
 const sent:string[]=[];
 page.on('request',request=>{ if(request.url().includes('/api/board/card/files')) sent.push(request.url()); });
 await sheet.locator('input[type="file"]').setInputFiles({name:'film.mov',mimeType:'video/quicktime',buffer:Buffer.alloc(25*1024*1024+1)});
 await expect(sheet.getByRole('alert')).toHaveText('“film.mov” wasn’t added: a task’s file can be at most 25 MB.');
 expect(sent).toEqual([]);
 expect(fake.settings.kanban.attachments.length).toBe(before);
 await expect(filesRow(page).getByRole('button',{name:'Add files'})).toBeVisible();
 await sheet.locator('input[type="file"]').setInputFiles({name:'notes.txt',mimeType:'text/plain',buffer:Buffer.from('shoot at noon')});
 await expect(sheet.getByRole('status').filter({hasText:'File added'})).toBeVisible();
 await expect(filesRow(page).locator('.cw-fl .cw-file bdi')).toContainText(['notes.txt']);
 const added=fake.settings.kanban.attachments.at(-1)!;
 expect([added.task_id,added.filename,added.uploaded_by,Buffer.from(added.body).toString()]).toEqual([reel,'notes.txt','Omar','shoot at noon']);
 // A text file opens in the Library's preview (#2984), its chip still titled with who added it.
 await expect(filesRow(page).getByRole('button',{name:'Open notes.txt'})).toHaveAttribute('title',/^Omar/);
});

test('with the work sandbox stopped the Agent\'s files say they cannot be read now, and the person\'s still download',async({page})=>{
 fake.settings.sandboxDown=true;
 try {
  await signIn(page,'omar@example.com',`${board}?card=${reel}`);
  const final=filesRow(page).locator('.cw-fl',{hasText:'final.mp4'});
  await expect(final.locator('.cw-fl__note')).toHaveText('Can’t be read now: the work sandbox is stopped.');
  await expect(final.getByRole('link')).toHaveCount(0);
  await expect(filesRow(page).locator('.cw-fl',{hasText:'frame.png'}).locator('.cw-thumb')).toHaveCount(0);
  expect((await page.request.get(`/c/pq-learning/files/board/${reel}/s0`,{failOnStatusCode:false})).status()).toBe(503);
  const pdf=await page.request.get((await fileLink(page,'brief.pdf').getAttribute('href'))!);
  expect(pdf.status()).toBe(200);
  expect(await pdf.text()).toBe('%PDF the brief');
 } finally { fake.settings.sandboxDown=false; }
});

test('a Viewer sees and downloads the Card\'s files and cannot add one; outside the Company a file\'s address is the missing page',async({page})=>{
 await signIn(page,'viewer@example.com',`${board}?card=${reel}`);
 const sheet=windowOf(page);
 await expect(filesRow(page).locator('.cw-fl .cw-file bdi')).toContainText(['brief.pdf','reference.png','final.mp4','frame.png']);
 // Nothing that writes: no Add files and no Remove; a text file's Open reads it in the preview (#2984).
 await expect(filesRow(page).getByRole('button',{name:/^(?!Open )/})).toHaveCount(0);
 await expect(sheet.locator('input[type="file"]')).toHaveCount(0);
 const pdf=await page.request.get((await fileLink(page,'brief.pdf').getAttribute('href'))!);
 expect(pdf.status()).toBe(200);
 expect((await page.request.get(`/c/pq-learning/files/board/${reel}/s0`)).status()).toBe(200);
 const before=fake.settings.kanban.attachments.length;
 const refused=await page.request.post(`/api/board/card/files?company=${pq}&card=${reel}`,{multipart:{file:{name:'x.txt',mimeType:'text/plain',buffer:Buffer.from('x')}}});
 expect(refused.status()).toBe(403);
 expect(fake.settings.kanban.attachments.length).toBe(before);
 // Alder is a Company the Viewer is no Member of: a file's address there is the missing page, whatever it names.
 const outside=await page.request.get(`/c/alder/files/board/${reel}/a1`);
 expect(outside.status()).toBe(404);
 expect(await outside.text()).not.toContain('PDF');
 expect((await page.request.post(`/api/board/card/files?company=10000000-0000-0000-0000-000000000003&card=${reel}`,{multipart:{file:{name:'x.txt',mimeType:'text/plain',buffer:Buffer.from('x')}}})).status()).toBe(404);
 // A file the Card does not hold is the missing page too.
 expect((await page.request.get(`/c/pq-learning/files/board/${reel}/a999`)).status()).toBe(404);
});

// #2984: a file a worker hands in with kanban_complete(artifacts=[…]) from the work sandbox stays a path on the Engine's
// `completed` event, as on `t_f1c88fed`. It shows in the Card window's files and downloads for every Member who may read
// the Card, read where it lies; a path outside the work folder is named and cannot be opened. Nothing is copied.
test('a file a worker handed in from the work sandbox shows in the Card\'s files and downloads for whoever may read the Card',async({page})=>{
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Landing page headlines',status:'done',assignee:adsProfile}).id;
 fake.settings.files.set('/opt/data/work',[{name:card,isFolder:true},{name:adsProfile,isFolder:true}]);
 fake.settings.files.set(`/opt/data/work/${card}`,[{name:'landing-headlines-ar.txt',size:23}]);
 fake.settings.fileBytes.set(`/opt/data/work/${card}/landing-headlines-ar.txt`,{body:'Łódź: save two hours a week',type:'text/plain'});
 const run=kanban.run(card,{profile:adsProfile,status:'done',outcome:'completed',ended_at:Math.floor(Date.now()/1000),summary:'Three headlines, attached as a text file.'});
 kanban.event(card,'completed',{summary:'Three headlines, attached as a text file.',artifacts:[`/work/${card}/landing-headlines-ar.txt`,'/opt/data/auth.json']},run.id);
 const attachments=kanban.attachments.length;
 for(const email of ['omar@example.com','viewer@example.com']) {
  await page.context().clearCookies();
  await signIn(page,email,`${board}?card=${card}`);
  const sheet=windowOf(page);
  await expect(filesRow(page).locator('.cw-fl .cw-file bdi')).toHaveText(['landing-headlines-ar.txt','auth.json']);
  await expect(filesRow(page).getByRole('link',{name:'Download auth.json'})).toHaveCount(0);
  // A text file opens in the Library's read-only preview (#2984), whose Download is the file's own address.
  await filesRow(page).getByRole('button',{name:'Open landing-headlines-ar.txt'}).click();
  const preview=page.getByRole('dialog',{name:'landing-headlines-ar.txt'});
  await expect(preview.locator('.pv-text')).toHaveText('Łódź: save two hours a week');
  const href=(await preview.getByRole('link',{name:'Download'}).getAttribute('href'))!;
  await page.keyboard.press('Escape');
  await expect(preview).toHaveCount(0);
  expect(href).toMatch(new RegExp(`^/c/pq-learning/files/board/${card}/h\\d+-0\\?board=default$`));
  const read=await page.request.get(href);
  expect(read.status()).toBe(200);
  expect(read.headers()['content-disposition']).toMatch(/^attachment;/);
  expect(await read.text()).toBe('Łódź: save two hours a week');
  expect((await page.request.get(href.replace('-0?','-1?'))).status()).toBe(404);
  expect(await sheet.innerHTML()).not.toMatch(new RegExp(`${adsProfile}|/opt/data|/work/`));
 }
 expect(kanban.attachments.length).toBe(attachments);
});

// #2984 (wish #3097): on a phone, a Card's text file opens in the same read-only preview as the Library's, its text read
// there, and Download stays one press away; a file the preview does not draw still downloads from its chip.
test('at 390 a Card\'s .txt file opens in the Library\'s preview and reads its text, with Download one press away',async({page})=>{
 await page.setViewportSize({width:390,height:844});
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Facebook post',status:'ready',assignee:adsProfile}).id;
 kanban.attach(card,{filename:'post.txt',body:Buffer.from('Łódź course in Excel for accountants starts on Sunday.\nSign up now.'),uploaded_by:'Mona'});
 kanban.attach(card,{filename:'brief.pdf',body:Buffer.from('%PDF the brief'),uploaded_by:'Mona'});
 await signIn(page,'omar@example.com',`${board}?card=${card}`);
 await expect(filesRow(page).getByRole('link',{name:'Download brief.pdf'})).toBeVisible();
 const chip=filesRow(page).getByRole('button',{name:'Open post.txt'});
 await chip.click();
 const preview=page.getByRole('dialog',{name:'post.txt'});
 await expect(preview.locator('.pv-text')).toHaveText('Łódź course in Excel for accountants starts on Sunday.\nSign up now.');
 await expect(preview).toContainText('Read only. Download it to keep or change it.');
 const download=preview.getByRole('link',{name:'Download'});
 await expect(download).toBeFocused();
 const href=(await download.getAttribute('href'))!;
 expect(href).toMatch(new RegExp(`^/c/pq-learning/files/board/${card}/a\\d+\\?board=default$`));
 const read=await page.request.get(href);
 expect(read.headers()['content-disposition']).toMatch(/^attachment;/);
 expect(await read.text()).toBe('Łódź course in Excel for accountants starts on Sunday.\nSign up now.');
 expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await page.screenshot({path:'test-results/screenshots/card-file-preview-390.png'});
 await page.keyboard.press('Escape');
 await expect(preview).toHaveCount(0);
 await expect(windowOf(page).first()).toBeVisible();
 await expect(chip).toBeFocused();
});

// #5772: an Agent names files in its comment by their paths from the Company's shared folder, where the Agents work. Each
// that is there is a chip under the comment, its name in the sentence; one that is not stays as written.
for(const width of [1440,390]) test(`at ${width} the files an Agent's comment names by their paths in the shared folder open from under it`,async({page})=>{
 await page.setViewportSize({width,height:width===390?844:900});
 const shared=`/opt/data/work/cs-${pq.replaceAll('-','')}/design/brochure`;
 fake.settings.files.set(shared,[{name:'december.pdf',size:12},{name:'notes.md',size:14}]);
 fake.settings.fileBytes.set(`${shared}/december.pdf`,{body:'%PDF december',type:'application/pdf'});
 fake.settings.fileBytes.set(`${shared}/notes.md`,{body:'Two pages.',type:'text/markdown'});
 const kanban=fake.settings.kanban;
 const card=kanban.task({title:'Check the brochure',status:'ready',assignee:adsProfile}).id;
 kanban.comment(card,adsProfile,'Check `design/brochure/december.pdf`, and read `notes.md` in the same folder. The old one was `design/brochure/november.pdf`.');
 await signIn(page,'viewer@example.com',`${board}?card=${card}`);
 const comment=windowOf(page).first().locator('.lg-body');
 await expect(comment.locator('.lg-note')).toHaveText('Check december.pdf, and read notes.md in the same folder. The old one was design/brochure/november.pdf.');
 await expect(comment.locator('.cw-file bdi')).toHaveText(['december.pdf','notes.md']);
 await expect(windowOf(page).first()).not.toContainText('can’t be downloaded');
 const pdf=await page.request.get((await comment.getByRole('link',{name:'Download december.pdf'}).getAttribute('href'))!);
 expect([pdf.status(),await pdf.text()]).toEqual([200,'%PDF december']);
 await page.screenshot({path:`test-results/screenshots/card-comment-files-${width}.png`});
 await comment.getByRole('button',{name:'Open notes.md'}).click();
 await expect(page.getByRole('dialog',{name:'notes.md'})).toContainText('Two pages.');
});
