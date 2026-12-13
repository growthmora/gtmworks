import { test, expect, freshSeed, type Page } from './fresh-seed';
import { execFileSync } from 'node:child_process';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

const query=(sql:string)=>execFileSync('npx',['--no-install','supabase','db','query',sql,'-o','json','--agent','no'],{encoding:'utf8'});
const company='10000000-0000-0000-0000-000000000001';
const contributor='20000000-0000-0000-0000-000000000003';
const lead='a1476000-0000-0000-0000-000000000001';
const conversation='c1476000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;
// The Contributor's one Conversation with Lead, an Engine session on Lead's profile whose title is its first message. It
// is made in beforeAll, so a retry in a new worker starts from the seed again rather than inserting the rows twice (#1617).
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 // Its second message holds words its title does not (#1551), Arabic among them.
 fake.settings.sessions.set(`session-${conversation}`,{profile,messages:[
  {role:'user',content:'Launch-week report',timestamp:Math.floor(Date.now()/1000)-60},
  {role:'assistant',content:'Make three Reels Ideas for تلات products',timestamp:Math.floor(Date.now()/1000)-30},
  // A tool's output, which the Engine indexes too (#2943): its words are found by no one's search.
  {role:'tool',tool_name:'write_file',content:'{"bytes_written": 539, "dirs_created": true, "path": "/work/briefing.md"}',timestamp:Math.floor(Date.now()/1000)-20},
  // An assistant's tool call, which the Engine indexes too (#3285): its words are found by no one's search either.
  {role:'assistant',content:'',tool_calls:[{id:'call-3285',type:'function',function:{name:'terminal',arguments:JSON.stringify({command:'whoami && pwd && which weasyprint'})}}],timestamp:Math.floor(Date.now()/1000)-10}]});
 query(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','f1476000-0000-0000-0000-000000000001','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
 query(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${contributor}','${lead}','Lead','session-${conversation}')`);
});
test.afterAll(async()=>{ await fake?.close(); });
async function asPerson(page:Page,email:string,id:string) {
 query(`update public.people set language='en' where id='${id}'`);
 await signIn(page,email,'/c/rs-learning/home');
}
// The box hears Ctrl K only once its effect has put its listener on the page, and a press before that is lost (#1617).
// The key opens the box at once, in the listener itself, so the key is pressed again only while the box is still shut:
// a press that was heard is never undone by a second one. It is given up after the configured expect timeout, as the
// single press's assertion was.
async function pressSearchKey(page:Page,name='Search') {
 const box=page.getByRole('dialog',{name});
 await expect.poll(async()=>{
  if(!await box.isVisible()) await page.keyboard.press('Control+k');
  return box.isVisible();
 },{message:'the Search box opens on Ctrl K'}).toBe(true);
}

test('Ctrl K finds a Contributor\'s Conversation by its title and opens it, and offers them no Administrator setting',async({page})=>{
 await asPerson(page,'reviewer@example.com',contributor);
 await pressSearchKey(page);
 const field=page.getByRole('combobox',{name:'Search'});
 await expect(field).toBeFocused();
 await field.fill('launch week');
 const found=page.getByRole('option',{name:/Launch-week report/});
 await expect(found).toHaveAttribute('aria-selected','true');
 await page.keyboard.press('Enter');
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/conversations/${conversation}$`));
 await expect(page.getByRole('dialog',{name:'Search'})).toBeHidden();
 // The Administrator's settings are not offered to a Contributor, by any word of their names.
 await pressSearchKey(page);
 for(const words of ['backup','tool keys']) {
  await field.fill(words);
  await expect(page.getByRole('status').filter({hasText:`Nothing matches “${words}”`})).toBeAttached();
  await expect(page.getByRole('option')).toHaveCount(0);
 }
 await field.fill('account');
 await expect(page.getByRole('option',{name:/Your account/})).toBeVisible();
 await page.keyboard.press('Escape');
 await expect(page.getByRole('dialog',{name:'Search'})).toBeHidden();
});

// #2063: an Agent's Settings page has a Tools and skills group, and the box finds it by "skill", "skills" and "tools" and
// opens that Agent's page scrolled to it.
test('typing "skills" offers an Agent\'s Tools and skills and opens its group',async({page})=>{
 await asPerson(page,'omar@example.com','20000000-0000-0000-0000-000000000001');
 await pressSearchKey(page);
 const field=page.getByRole('combobox',{name:'Search'});
 for(const words of ['skill','skills','tools']){
  await field.fill(words);
  await expect(page.getByRole('option',{name:/Tools and skills of Lead/})).toBeVisible();
 }
 const found=page.getByRole('option',{name:/Tools and skills of Lead/});
 await expect(found).toContainText('Settings · Agents');
 await found.click();
 await expect(page).toHaveURL(new RegExp(`/c/rs-learning/settings\\?agent=${lead}#set-h-tools$`));
 const group=page.getByRole('dialog',{name:'Settings'}).locator('#set-h-tools');
 await expect(group).toBeInViewport();
 await expect(group).toBeFocused();
});

// #2063: the same in Arabic, by the words the catalogue gives the group.
test('in Arabic the box finds an Agent\'s Tools and skills and opens its group',async({page})=>{
 query(`update public.people set language='ar' where id='20000000-0000-0000-0000-000000000001'`);
 try {
  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await pressSearchKey(page,'بحث');
  const field=page.getByRole('combobox',{name:'بحث'});
  for(const words of ['مهارة','مهارات','المهارات','أدوات','الأدوات']){
   await field.fill(words);
   await expect(page.getByRole('option',{name:/الأدوات والمهارات بتاعة Lead/})).toBeVisible();
  }
  await page.getByRole('option',{name:/الأدوات والمهارات بتاعة Lead/}).click();
  await expect(page).toHaveURL(new RegExp(`/c/rs-learning/settings\\?agent=${lead}#set-h-tools$`));
  const group=page.getByRole('dialog',{name:'الإعدادات'}).locator('#set-h-tools');
  await expect(group).toBeInViewport();
  await expect(group).toBeFocused();
 } finally {
  query(`update public.people set language='en' where id='20000000-0000-0000-0000-000000000001'`);
 }
});

// #1551: words inside a Conversation's message, not its title, are found under "In messages" with the Engine's snippet,
// and the row opens the Conversation. Arabic is found the same way.
test('a word inside a message is found under "In messages" and opens the Conversation',async({page})=>{
 await asPerson(page,'reviewer@example.com',contributor);
 await pressSearchKey(page);
 const field=page.getByRole('combobox',{name:'Search'});
 for(const [words,snippet] of [['reels','Reels Ideas'],['تلات','تلات']]) {
  await field.fill(words);
  const group=page.getByRole('group',{name:'In messages'});
  await expect(group).toBeVisible();
  const found=group.getByRole('option',{name:/Launch-week report/});
  await expect(found).toContainText(snippet);
  await expect(group.getByRole('option')).toHaveCount(1);
  // The title does not hold the word, so Conversations has nothing for it.
  await expect(page.getByRole('group',{name:'Conversations'})).toHaveCount(0);
  if(words==='تلات') continue;
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(new RegExp(`/c/rs-learning/conversations/${conversation}$`));
  await expect(page.getByRole('dialog',{name:'Search'})).toBeHidden();
  await pressSearchKey(page);
 }
});

// #2943: the Engine finds a word inside a tool's output too, its snippet the tool's raw JSON. The box lists no such match:
// the search ends with nothing found, and no raw output is drawn.
test('a word found only inside a tool\'s output shows no raw JSON under "In messages"',async({page})=>{
 await asPerson(page,'reviewer@example.com',contributor);
 await pressSearchKey(page);
 const field=page.getByRole('combobox',{name:'Search'});
 await field.fill('briefing');
 await expect(page.getByRole('dialog',{name:'Search'}).getByRole('strong')).toHaveText('Nothing matches “briefing”');
 expect(fake.settings.managementRequests.some(request=>request.path?.startsWith('/api/sessions/search')&&new URL(request.path,'http://engine').searchParams.get('q')==='briefing'),
  'the Engine was asked, and its match was inside the tool\'s output').toBe(true);
 await expect(page.getByRole('group',{name:'In messages'})).toHaveCount(0);
 await expect(page.getByRole('dialog',{name:'Search'})).not.toContainText('bytes_written');
});

// #3285: the Engine finds a word inside an assistant's tool call too, with role `assistant` and the call's raw JSON as
// its snippet. The box lists no such match either: nothing found, and none of the call drawn.
test('a word found only inside an assistant\'s tool call shows no raw JSON under "In messages"',async({page})=>{
 await asPerson(page,'reviewer@example.com',contributor);
 await pressSearchKey(page);
 const field=page.getByRole('combobox',{name:'Search'});
 await field.fill('weasyprint');
 await expect(page.getByRole('dialog',{name:'Search'}).getByRole('strong')).toHaveText('Nothing matches “weasyprint”');
 expect(fake.settings.managementRequests.some(request=>request.path?.startsWith('/api/sessions/search')&&new URL(request.path,'http://engine').searchParams.get('q')==='weasyprint'),
  'the Engine was asked, and its match was inside the assistant\'s tool call').toBe(true);
 await expect(page.getByRole('group',{name:'In messages'})).toHaveCount(0);
 await expect(page.getByRole('dialog',{name:'Search'})).not.toContainText('whoami');
 await expect(page.getByRole('dialog',{name:'Search'})).not.toContainText('"arguments"');
});

// #1551: a profile whose Engine does not answer leaves everything else working, with the note the box gives.
test('when the Engine does not answer, names and views still show and the box says messages could not be searched',async({page})=>{
 await asPerson(page,'reviewer@example.com',contributor);
 fake.settings.sessionSearchStatus=503;
 try {
  await pressSearchKey(page);
  const field=page.getByRole('combobox',{name:'Search'});
  await field.fill('reels');
  await expect(page.getByText('Messages could not be searched just now.')).toBeAttached();
  await field.fill('launch week');
  await expect(page.getByRole('option',{name:/Launch-week report/})).toBeVisible();
  await expect(page.getByText('Messages could not be searched just now.')).toBeAttached();
  await field.fill('board');
  await expect(page.getByRole('option',{name:/Kanban board/})).toBeVisible();
  await field.fill('new task');
  await expect(page.getByRole('option',{name:/New task/})).toBeVisible();
  await field.fill('account');
  await expect(page.getByRole('option',{name:/Your account/})).toBeVisible();
 } finally { fake.settings.sessionSearchStatus=null; }
});

test('a Viewer is offered no writing action',async({page})=>{
 await asPerson(page,'viewer@example.com','20000000-0000-0000-0000-000000000004');
 await page.getByRole('button',{name:'Search',exact:true}).click();
 const field=page.getByRole('combobox',{name:'Search'});
 await expect(field).toBeFocused();
 await field.fill('new');
 await expect(page.getByRole('status').filter({hasText:'Nothing matches “new”'})).toBeAttached();
 await expect(page.getByRole('option')).toHaveCount(0);
 await expect(page.getByRole('button',{name:/^Ask /})).toHaveCount(0);
 await field.fill('board');
 await expect(page.getByRole('option',{name:/Kanban board/})).toBeVisible();
});
