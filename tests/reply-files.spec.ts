import { test, expect, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #708, ADR 0028: an Agent hands a file it made in its own work folder in its reply, by a `MEDIA:` line. The reply shows
// it as the file chip a person's message shows, an image drawn whole in the reply (#2481), and the chip downloads the same bytes; a tag
// outside the Agent's folder shows no path, only a line saying that file could not be attached. The Agent's details list
// the folder that holds it in its work folder. The Conversation is its Agent's Engine session (#883): the reply and its
// files are read from there and from the work sandbox each time, with no copy in gtmworks.
const company='10000000-0000-0000-0000-000000000001';
const companyProfile=`co-${company.replaceAll('-','')}`;
const pdf=Buffer.from('%PDF-1.4\n1 0 obj << /Type /Catalog >> endobj\ntrailer << /Root 1 0 R >>\n%%EOF\n');
const png=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==','base64');

test.use({actionTimeout:15000});

async function ownerSignIn(page:Page) {
 await laneRunAsync(`update public.people set language='en' where id='20000000-0000-0000-0000-000000000001'`);
 await signIn(page,'omar@example.com','/c/pq-learning/home');
}

test('an Agent\'s reply hands over a PDF and an image from its work folder, and names a file it could not attach',async({page})=>{
 test.setTimeout(120000);
 const fake=await laneHermes();
 try {
  const id=randomUUID(); const profile=companyProfile; const work=`/opt/data/work/${profile}`;
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.files.set(work,[{name:'report',isFolder:true}]);
  fake.settings.files.set(`${work}/report`,[{name:'market-vs-platform-report.pdf',size:pdf.length},{name:'page-01.png',size:png.length}]);
  fake.settings.fileBytes.set(`${work}/report/market-vs-platform-report.pdf`,{body:pdf,type:'application/pdf'});
  fake.settings.fileBytes.set(`${work}/report/page-01.png`,{body:png,type:'image/png'});
  fake.settings.reply=()=>`The report is ready.\nMEDIA:/work/${profile}/report/market-vs-platform-report.pdf\nMEDIA:/work/${profile}/report/page-01.png\nMEDIA:/opt/data/auth.json`;
  await laneRunAsync(`do $$ begin
    update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
    insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${randomUUID()}','Trainer',true,'${profile}');
    insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${companyProfile}',true)
     on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   end $$;`);
  await ownerSignIn(page);
  await page.goto('/c/pq-learning/chat');
  await page.getByLabel('Message',{exact:true}).fill('Send me the report as a file');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page).toHaveURL(/\/c\/pq-learning\/conversations\/[0-9a-f-]{36}$/);
  const conversation=page.url().split('/').pop()!;
  // The reply as the Conversation's Engine session holds it (#883), not its live turn.
  const reply=page.locator('.msg[data-author=agent]:not([data-live])').last();
  await expect(reply.locator('.bubble--agent')).toHaveText('The report is ready.',{timeout:30000});
  const chip=reply.locator('.msg-files a.file-chip',{hasText:'market-vs-platform-report.pdf'});
  await expect(chip).toBeVisible();
  await expect(reply.locator('.reply-media img.reply-media__image')).toBeVisible();
  await expect(reply.locator('[data-outcome=file-missed]')).toHaveText(/^auth\.json wasn’t attached: it is outside the folders/);
  // No path reaches the page.
  await expect(page.locator('.turns')).not.toContainText('MEDIA:');
  await expect(page.locator('.turns')).not.toContainText('/work/');
  await expect(page.locator('.turns')).not.toContainText('/opt/data');

  // The chip downloads the very bytes the Agent made; the image opens inline.
  const pdfHref=await chip.getAttribute('href');
  expect(pdfHref).toMatch(new RegExp(`^/c/pq-learning/files/conversation/${conversation}/f\\d+-0$`));
  const download=await page.request.get(pdfHref!);
  expect(download.status()).toBe(200);
  expect(Buffer.from(await download.body()).equals(pdf)).toBe(true);
  expect(download.headers()['content-disposition']).toMatch(/^attachment;/);
  const imageHref=await reply.locator('img.reply-media__image').getAttribute('src');
  const image=await page.request.get(imageHref!);
  expect(Buffer.from(await image.body()).equals(png)).toBe(true);
  expect(image.headers()['content-type']).toBe('image/png');

  // The Agent's details list the folder that holds the delivered files, read from its work folder: gtmworks keeps no
  // copy of a Conversation's files since #883, so they are not among the files its chats left.
  await page.goto(`/c/pq-learning/chat/${id}`);
  const details=page.getByRole('complementary',{name:'Details: Trainer',exact:true});
  await details.getByRole('tab',{name:'Files',exact:true}).click();
  await expect(details.getByRole('tabpanel')).toContainText(/report\s*2 files/);
 } finally { await fake.close(); }
});

// #4549: the ways a model writes a file, in both kinds of chat, on a phone: each arrives with its size, and one that is gone or
// too large says so with no link.
test('files written as a picture, a link and the Engine\'s own path arrive in both kinds of chat, and one that is gone or too large says why',async({page})=>{
 test.setTimeout(150000);
 const fake=await laneHermes();
 try {
  const id=randomUUID(); const profile=companyProfile; const work=`/opt/data/work/${profile}`; const at=`/work/${profile}`;
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.files.set(work,[{name:'chart 1.png',size:png.length},{name:'Łódź sales report.pdf',size:250000},{name:'raw.zip',size:26*1024*1024}]);
  fake.settings.fileBytes.set(`${work}/chart 1.png`,{body:png,type:'image/png'});
  fake.settings.fileBytes.set(`${work}/Łódź sales report.pdf`,{body:pdf,type:'application/pdf'});
  fake.settings.reply=()=>`The work is done.\n![Chart](${at}/chart%201.png)\n**MEDIA:/opt/data${at}/raw.zip**\n- [notes](file://${at}/notes.txt)\nOpen [the report](${at}/Łódź sales report.pdf) first.`;
  await laneRunAsync(`do $$ begin
    update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
    insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${id}','${company}','${randomUUID()}','Trainer',true,'${profile}');
    insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${companyProfile}',true)
     on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
   end $$;`);
  await page.setViewportSize({width:390,height:844});
  await ownerSignIn(page);
  for(const chat of ['/c/pq-learning/chat',`/c/pq-learning/team/${id}`]) {
   await page.goto(chat);
   await page.locator('textarea').first().fill('Send me the work');
   await page.getByRole('button',{name:'Send',exact:true}).click();
   const reply=page.locator('.msg[data-author=agent]:not([data-live])').last();
   await expect(reply.locator('img.reply-media__image'),chat).toBeVisible({timeout:30000});
   await expect(reply.locator('a.file-chip'),chat).toHaveText(['Łódź sales report.pdf244 KB']);
   await expect(reply.locator('[data-outcome=file-gone]')).toHaveText(/^notes\.txt was moved, or never saved/);
   await expect(reply.locator('[data-outcome=file-too-large]')).toHaveText(/^raw\.zip is over 25 MB/);
   // The link in the words opens the same file.
   await expect(reply.locator('.bubble')).toContainText('Open the report first.');
   await expect(reply.locator('.bubble .flink',{hasText:'the report'})).toBeVisible();
   expect(await page.locator('main .turns').innerHTML()).not.toMatch(/\/work\/|\/opt\/data|MEDIA:|!\[/);
   expect(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
 } finally { await fake.close(); }
});
