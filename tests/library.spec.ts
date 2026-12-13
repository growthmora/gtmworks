import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn, openMoreSection } from './sign-in';
import { chooseLanguageInSettings } from './choose-language';

// #2786: the Library in "More sections" lists every file the Agents made in the reader's own Conversations and on the
// Company's Tasks, read from the Engine each time and kept nowhere in gtmworks. Karim's case: on a phone, Thursday's
// Facebook post is found from the sidebar in three presses, read in its window with its own address, copied, and its
// Task opened from it. Another person's Conversation never shows, whatever its files.
const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const [omar,manager]=['20000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002'];
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
const post='Excel certificate: 40 hours, live sessions, a certificate you can share. Seats open Sunday.';
let fake:Awaited<ReturnType<typeof laneHermes>>;
let card='';

// The latest Thursday at least two days back, at noon: the row says its weekday, not Today or Yesterday.
const thursday=()=>{
 const day=new Date(); day.setHours(12,0,0,0);
 do day.setDate(day.getDate()-1); while(day.getDay()!==4||Date.now()-day.getTime()<2*86400000);
 return Math.floor(day.getTime()/1000);
};

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 query(`update public.people set language='en' where id='${omar}'`);
 const [mine,theirs]=[randomUUID(),randomUUID()];
 const [mySession,theirSession]=[`gtmworks-${randomUUID()}`,`gtmworks-${randomUUID()}`];
 query(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values
   ('${mine}','${company}','${omar}','${lead}','Lead','${mySession}'),
   ('${theirs}','${company}','${manager}','${lead}','Lead','${theirSession}');
 end $$;`);
 fake.settings.files.set(`/opt/data/work/${profile}`,[{name:'launch-plan.md',size:12},{name:'salaries.csv',size:9},{name:'facebook-post-excel-certificate.txt',size:post.length}]);
 fake.settings.fileBytes.set(`/opt/data/work/${profile}/launch-plan.md`,{body:'# The plan',type:'text/markdown'});
 fake.settings.fileBytes.set(`/opt/data/work/${profile}/salaries.csv`,{body:'name,pay',type:'text/csv'});
 fake.settings.fileBytes.set(`/opt/data/work/${profile}/facebook-post-excel-certificate.txt`,{body:post,type:'text/plain'});
 const now=Math.floor(Date.now()/1000);
 fake.settings.sessions.set(mySession,{profile,messages:[{role:'user',content:'Plan the launch',timestamp:now-60},
  {role:'assistant',content:`Here is the plan.\nMEDIA:/work/${profile}/launch-plan.md`,finish_reason:'stop',timestamp:now}]});
 fake.settings.sessionTitles.set(`${profile}:${mySession}`,'Course launch plan');
 fake.settings.sessions.set(theirSession,{profile,messages:[{role:'user',content:'The salaries',timestamp:1},
  {role:'assistant',content:`Here.\nMEDIA:/work/${profile}/salaries.csv`,finish_reason:'stop',timestamp:2}]});
 // Thursday's Facebook post: Lead's Task, made by Omar, stopped to ask him about the draft it names.
 const kanban=fake.settings.kanban;
 card=kanban.task({title:'Facebook post for the Excel certificate',status:'blocked',assignee:profile}).id;
 kanban.run(card,{profile,status:'done',outcome:'blocked',ended_at:thursday(),summary:`Is this draft right?\nMEDIA:/work/${profile}/facebook-post-excel-certificate.txt`});
 query(`insert into public.kanban_cards(company_id,task_id,made_by) values ('${company}','${card}','${omar}') on conflict do nothing`);
});
test.afterAll(async()=>{ await fake?.close(); });

const rows=(page:Page)=>page.locator('.lib-list .lib-row');

test('on a phone, Thursday\'s Facebook post is found from the sidebar, read, copied, and its Task opened',async({page,context})=>{
 test.setTimeout(180000);
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 await page.setViewportSize({width:390,height:844});
 await signIn(page,'omar@example.com','/c/rs-learning/work/kanban');
 // Menu, account, Library: three presses from the sidebar.
 await openMoreSection(page,'library');
 await expect(page).toHaveURL(/\/c\/rs-learning\/library$/);
 await expect(rows(page)).toHaveCount(2,{timeout:30000});
 // Newest first: the Conversation's file is today's, the post Thursday's; another person's Conversation never shows.
 await expect(rows(page).locator('.lib-t')).toHaveText(['launch-plan.md','facebook-post-excel-certificate.txt']);
 await expect(page.locator('.lib-page')).not.toContainText('salaries');
 const row=rows(page).nth(1);
 await expect(row).toContainText('Thursday');
 await expect(row).toContainText('Lead');
 await expect(row).toContainText('Task: Facebook post for the Excel certificate');
 await expect(row.locator('.lib-wait')).toHaveText('Waiting on you');
 await expect(rows(page).first()).toContainText('Conversation: Course launch plan');
 await expect(rows(page).first().locator('.lib-wait')).toHaveCount(0);
 // The filters combine: Company tasks, then a search that matches nothing, then cleared.
 await page.getByRole('group',{name:'Where the files came from'}).getByRole('button',{name:'Company tasks'}).click();
 await expect(rows(page).locator('.lib-t')).toHaveText(['facebook-post-excel-certificate.txt']);
 await page.getByRole('searchbox',{name:'Search files'}).fill('invoice');
 await expect(page.getByText('No files match.')).toBeVisible();
 await page.getByRole('button',{name:'Clear search and filters'}).click();
 await expect(rows(page)).toHaveCount(2);
 await page.getByRole('searchbox',{name:'Search files'}).fill('facebook');
 await expect(rows(page)).toHaveCount(1);
 // The window has its own address, shows the words, and copies them.
 const open=rows(page).first().locator('.lib-open');
 await open.click();
 const sheet=page.getByRole('dialog');
 await expect(page).toHaveURL(/[?&]file=t\./);
 await expect(sheet).toContainText(post);
 const box=await sheet.boundingBox();
 expect(box?.width,'the window fills a phone').toBeGreaterThanOrEqual(389);
 await sheet.getByRole('button',{name:'Copy'}).click();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(post);
 await expect(sheet.locator('.toast')).toContainText('Copied');
 // Its address opens it again; closing it puts the focus back on its row.
 const address=page.url();
 await page.keyboard.press('Escape');
 await expect(sheet).toHaveCount(0);
 await expect(open).toBeFocused();
 await page.goto(address);
 await expect(page.getByRole('dialog')).toContainText(post,{timeout:30000});
 await page.getByRole('dialog').getByRole('link',{name:'Go to the task'}).click();
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/work/kanban\\?card=${card}`));
 await expect(page.getByRole('dialog')).toContainText('Facebook post for the Excel certificate',{timeout:30000});
});

test('the Conversation\'s file opens its Conversation, and the Library is listed in More sections beside Skills',async({page})=>{
 await signIn(page,'omar@example.com','/c/rs-learning/library');
 await expect(rows(page)).toHaveCount(2,{timeout:30000});
 await rows(page).first().locator('.lib-open').click();
 await expect(page.getByRole('dialog')).toContainText('# The plan');
 await page.getByRole('dialog').getByRole('link',{name:'Go to the conversation'}).click();
 await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
 await page.locator('.sidebar #btn-me').click();
 const more=page.getByRole('menu').locator('[role=group] a[role=menuitem]');
 const hrefs=await more.evaluateAll(links=>links.map(link=>link.getAttribute('href')?.split('/').pop()));
 expect(hrefs.indexOf('library')).toBe(hrefs.indexOf('skills')+1);
});

// The pictures for the delivery record (#2786): the list at 390 and 1440, English and Arabic, light and dark, with a few
// more Task files beside Karim's, and one file open. In Arabic a file's English name stands at the start of its row, the
// right, as the row's other words do (the approved design), and keeps its own direction, so a long one is cut at its end.
test('the Library at 390 and 1440, English and Arabic, light and dark', async({page})=>{
 const kanban=fake.settings.kanban;
 const now=Math.floor(Date.now()/1000);
 const files:[string,string,string][]=[['weekly-report.md','# This week','Weekly report'],['leads.csv','name,source','Weekly report'],['reel-script.md','Hook: one formula','Reel for the Excel course'],['بوست-ورشة-power-query.md','بوست ورشة Power Query','بوست ورشة Power Query']];
 const listed=fake.settings.files.get(`/opt/data/work/${profile}`)??[];
 for(const [name,body] of files) { listed.push({name,size:body.length}); fake.settings.fileBytes.set(`/opt/data/work/${profile}/${name}`,{body,type:'text/plain'}); }
 fake.settings.files.set(`/opt/data/work/${profile}`,listed);
 for(const title of [...new Set(files.map(([, ,title])=>title))]) {
  const id=kanban.task({title,status:'done',assignee:profile}).id;
  const named=files.filter(([, ,owner])=>owner===title).map(([name])=>`MEDIA:/work/${profile}/${name}`).join('\n');
  kanban.run(id,{profile,status:'done',outcome:'completed',ended_at:now-600,summary:`Done.\n${named}`});
  query(`insert into public.kanban_cards(company_id,task_id,made_by) values ('${company}','${id}','${omar}') on conflict do nothing`);
 }
 await signIn(page,'omar@example.com','/c/rs-learning/library');
 for(const language of ['en','ar'] as const) {
  await chooseLanguageInSettings(page,language);
  await expect(page.locator('html')).toHaveAttribute('lang',language);
  for(const theme of ['light','dark'] as const) {
   await page.emulateMedia({colorScheme:theme});
   await page.goto('/c/rs-learning/library');
   await page.evaluate(value=>document.documentElement.setAttribute('data-theme',value),theme);
   await expect(rows(page)).toHaveCount(6,{timeout:30000});
   if(language==='ar') {
    const name=rows(page).locator('.lib-t').filter({hasText:'reel-script.md'});
    expect(await name.evaluate(node=>[getComputedStyle(node).direction,getComputedStyle(node).textAlign])).toEqual(['ltr','right']);
   }
   for(const width of [390,1440]) {
    await page.setViewportSize({width,height:900});
    await page.evaluate(()=>document.fonts.ready);
    await page.screenshot({path:`test-results/screenshots/library-${language}-${theme}-${width}.png`,fullPage:true});
    if(theme==='light') {
     await rows(page).filter({hasText:'facebook-post-excel-certificate.txt'}).locator('.lib-open').click();
     await expect(page.getByRole('dialog')).toContainText(post);
     await page.screenshot({path:`test-results/screenshots/library-file-${language}-${theme}-${width}.png`});
     await page.keyboard.press('Escape');
     await expect(page.getByRole('dialog')).toHaveCount(0);
    }
   }
  }
 }
 await page.emulateMedia({colorScheme:'light'});
 await chooseLanguageInSettings(page,'en');
});

test('a text file longer than its window draws is copied whole, and Download stays beside Copy',async({page,context})=>{
 await context.grantPermissions(['clipboard-read','clipboard-write']);
 const long=`${'Row of the long export. '.repeat(8400)}The last line.`;
 const listed=fake.settings.files.get(`/opt/data/work/${profile}`)??[];
 fake.settings.files.set(`/opt/data/work/${profile}`,[...listed,{name:'long-export.txt',size:long.length}]);
 fake.settings.fileBytes.set(`/opt/data/work/${profile}/long-export.txt`,{body:long,type:'text/plain'});
 const kanban=fake.settings.kanban;
 const id=kanban.task({title:'Export the leads',status:'done',assignee:profile}).id;
 kanban.run(id,{profile,status:'done',outcome:'completed',ended_at:Math.floor(Date.now()/1000)-60,summary:`Done.\nMEDIA:/work/${profile}/long-export.txt`});
 query(`insert into public.kanban_cards(company_id,task_id,made_by) values ('${company}','${id}','${omar}') on conflict do nothing`);
 await signIn(page,'omar@example.com','/c/rs-learning/library');
 await rows(page).filter({hasText:'long-export.txt'}).locator('.lib-open').click();
 const sheet=page.getByRole('dialog');
 await expect(sheet.locator('.pv-text')).toContainText('Row of the long export.');
 expect(await sheet.locator('.pv-text').evaluate(node=>node.textContent?.length)).toBe(200000);
 await expect(sheet.getByRole('link',{name:'Download'})).toBeVisible();
 await sheet.getByRole('button',{name:'Copy'}).click();
 await expect.poll(()=>page.evaluate(()=>navigator.clipboard.readText())).toBe(long);
});
