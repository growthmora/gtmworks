import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { openNavigation, signIn } from './sign-in';

// #3907: Group by day splits the Conversations panel into Today, Yesterday, This week, This month and Older, by the
// reader's local day, with the week starting on the locale's first day (Sunday in English).
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000,timezoneId:'UTC'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.chat.projects.clear();
 const lead=randomUUID();
 await laneRunAsync(`do $$ begin
  delete from public.conversations where company_id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
 await laneRunAsync(`update public.people set language='en' where id='${owner}'`);
 // Wednesday December 16, 2026, 12:00 UTC: today, yesterday, Sunday December 13 (this week), Tuesday December 8 (this
 // month) and Monday November 30 (older).
 const chats=[
  ['Today plan','2026-12-16T08:00:00Z'],
  ['Yesterday plan','2026-12-15T08:00:00Z'],
  ['Week plan','2026-12-13T08:00:00Z'],
  ['Month plan','2026-12-08T08:00:00Z'],
  ['Older plan','2026-11-30T08:00:00Z'],
 ] as const;
 for(const [title,at] of chats) {
  const id=randomUUID(), session=`session-${id}`, seconds=Math.floor(Date.parse(at)/1000);
  fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:title,timestamp:seconds},{role:'assistant',content:'Done.',timestamp:seconds+1}]});
  fake.settings.sessionTitles.set(`${profile}:${session}`,title);
  await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,last_message_at,read_at)
   values ('${id}','${company}','${owner}','${lead}','Lead','${session}','${at}','${at}',now())`);
 }
});
test.afterAll(async()=>{ await fake?.close(); });

const sidebar=(page:Page)=>page.locator('.sidebar');
const groupsShown=(page:Page)=>sidebar(page).locator('#sb-recent .thread-group').evaluateAll(list=>list.map(one=>one.getAttribute('data-group')));
const rowsIn=(page:Page,group:string)=>sidebar(page).locator(`#sb-recent [data-group="${group}"] .thread-row .od-truncate`);

test('Group by day shows Today, Yesterday, This week, This month and Older in order, with each Conversation under its day',async({page})=>{
 test.setTimeout(180000);
 await page.clock.setFixedTime(new Date('2026-12-16T12:00:00Z'));
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await openNavigation(page);
 // By day can be chosen again now that the list opens by status (#4434).
 await sidebar(page).getByRole('button',{name:'View options for Conversations'}).click();
 await page.getByRole('menuitemradio',{name:'By day'}).click();
 await page.keyboard.press('Escape');
 await expect.poll(()=>groupsShown(page),{timeout:20000}).toEqual(['today','yesterday','thisWeek','thisMonth','older']);
 await expect(sidebar(page).locator('#sb-recent .thread-group .sb-label')).toHaveText(['Today','Yesterday','This week','This month','Older']);
 await expect(rowsIn(page,'today')).toHaveText(['Today plan']);
 await expect(rowsIn(page,'yesterday')).toHaveText(['Yesterday plan']);
 await expect(rowsIn(page,'thisWeek')).toHaveText(['Week plan']);
 await expect(rowsIn(page,'thisMonth')).toHaveText(['Month plan']);
 await expect(rowsIn(page,'older')).toHaveText(['Older plan']);
});
