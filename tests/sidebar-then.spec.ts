import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { readLaneClock } from './lane.mjs';
import { openNavigation, signIn } from './sign-in';

// #3910: Group by Agent then Day draws each Agent's inner day groups under it, folds one inner group, keeps the fold
// on the server, and a reload shows the same groups and fold.
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';
const main=`co-${company.replaceAll('-','')}`;
const lead='a3910000-0000-0000-0000-000000000001';
const mira='a3910000-0000-0000-0000-000000000002';
const miraProfile=`ag-${mira.replaceAll('-','')}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000,timezoneId:'UTC'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 for(const profile of [main,miraProfile]) fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.chat.projects.clear();
 await laneRunAsync(`do $$ begin
  delete from public.conversations where company_id='${company}';
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${mira}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${main}');
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${mira}','${company}','${randomUUID()}','Mira',false,'${miraProfile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${main}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
 await laneRunAsync(`update public.people set language='en' where id='${owner}'`);
});
test.afterAll(async()=>{ await fake?.close(); });

const sidebar=(page:Page)=>page.locator('.sidebar');
const outerGroups=(page:Page)=>sidebar(page).locator('#sb-conversations > .thread-group').evaluateAll(list=>list.map(one=>one.getAttribute('data-group')));
const innerGroup=(page:Page,outer:string,inner:string)=>sidebar(page).locator(`#sb-conversations > .thread-group[data-group="${outer}"] > .thread-group--inner[data-group="${inner}"]`);
const innerGroups=(page:Page,outer:string)=>sidebar(page).locator(`#sb-conversations > .thread-group[data-group="${outer}"] > .thread-group--inner`).evaluateAll(list=>list.map(one=>one.getAttribute('data-group')));

test('Agent then Day draws the inner day groups, folds one inner group, and a reload shows the same',async({page})=>{
 test.setTimeout(180000);
 // The browser's clock is fixed at midday UTC of the server's day: the seeded rows are Today and Yesterday by it.
 const offset=await readLaneClock();
 const serverNow=new Date(Date.now()+offset);
 const day=new Date(Date.UTC(serverNow.getUTCFullYear(),serverNow.getUTCMonth(),serverNow.getUTCDate(),12,0,0));
 await page.clock.setFixedTime(day);
 const read=day.getTime()+3600*1000;
 const seeded=[
  { title: 'Pinned plan', agent: lead, name: 'Lead', profile: main, at: day.getTime()-30*3600*1000, pinned: true },
  { title: 'Lead today plan', agent: lead, name: 'Lead', profile: main, at: day.getTime()-3*3600*1000 },
  { title: 'Lead yesterday plan', agent: lead, name: 'Lead', profile: main, at: day.getTime()-27*3600*1000 },
  { title: 'Mira today plan', agent: mira, name: 'Mira', profile: miraProfile, at: day.getTime()-4*3600*1000 },
 ];
 for(const one of seeded) {
  const id=randomUUID(), session=`gtmworks-${id}`, at=new Date(one.at).toISOString(), seconds=Math.floor(one.at/1000);
  fake.settings.sessions.set(session,{profile:one.profile,messages:[{role:'user',content:one.title,timestamp:seconds},{role:'assistant',content:'Done.',timestamp:seconds+1}]});
  fake.settings.sessionTitles.set(`${one.profile}:${session}`,one.title);
  await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,last_message_at,read_at,pinned_at)
   values ('${id}','${company}','${owner}','${one.agent}','${one.name}','${session}','${at}','${at}','${new Date(read).toISOString()}',${one.pinned?'now()':'null'})`);
 }

 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await openNavigation(page);
 await expect(sidebar(page).getByRole('link',{name:'Pinned plan'})).toBeVisible({timeout:20000});
 await sidebar(page).getByRole('button',{name:'View options for Conversations'}).click();
 const options=page.getByRole('menu',{name:'View options for Conversations'});
 await expect(options).toBeVisible();
 await options.getByRole('menuitemradio',{name:'By Agent',exact:true}).click();
 await expect(options.getByRole('menuitemradio',{name:'By Agent',exact:true})).toHaveAttribute('aria-checked','true');
 await options.getByRole('menuitemradio',{name:'Day',exact:true}).click();
 await expect(options.getByRole('menuitemradio',{name:'Day',exact:true})).toHaveAttribute('aria-checked','true');
 await page.keyboard.press('Escape');

 // Pinned stays on top; each Agent holds its own day groups, each with its Conversations.
 await expect.poll(()=>outerGroups(page),{timeout:20000}).toEqual(['pinned',`agent:${lead}`,`agent:${mira}`]);
 await expect.poll(()=>innerGroups(page,`agent:${lead}`)).toEqual(['today','yesterday']);
 await expect.poll(()=>innerGroups(page,`agent:${mira}`)).toEqual(['today']);
 await expect(innerGroup(page,`agent:${lead}`,'today').locator('.thread-row .od-truncate')).toHaveText(['Lead today plan']);
 await expect(innerGroup(page,`agent:${lead}`,'yesterday').locator('.thread-row .od-truncate')).toHaveText(['Lead yesterday plan']);
 await expect(innerGroup(page,`agent:${mira}`,'today').locator('.thread-row .od-truncate')).toHaveText(['Mira today plan']);
 await expect(sidebar(page).locator(`#sb-conversations > .thread-group[data-group="pinned"] .thread-row .od-truncate`)).toHaveText(['Pinned plan']);

 // Fold Lead's Today inner group: its rows leave, its header stays, and the other inner groups stay open.
 const folded=innerGroup(page,`agent:${lead}`,'today');
 const fold=folded.getByRole('button',{name:'Fold Today',exact:true});
 await expect(fold).toHaveAttribute('aria-expanded','true');
 await fold.click();
 await expect(folded.getByRole('button',{name:'Open Today',exact:true})).toHaveAttribute('aria-expanded','false');
 await expect(folded.locator('.thread-row')).toHaveCount(0);
 await expect(innerGroup(page,`agent:${lead}`,'yesterday').locator('.thread-row .od-truncate')).toHaveText(['Lead yesterday plan']);
 await expect(innerGroup(page,`agent:${mira}`,'today').locator('.thread-row .od-truncate')).toHaveText(['Mira today plan']);
 await expect.poll(async()=>(await laneRowsAsync<{view:{conversations?:{group?:string,then?:string,folded?:string[]}}}>(`select view from public.sidebar_views where person_id='${owner}' and company_id='${company}'`))[0]?.view?.conversations)
  .toMatchObject({group:'agent',then:'day',folded:[`agent:${lead}>today`]});

 // Reload: the same groups, the same inner groups and the same fold, and the menu says so too.
 await page.reload(); await openNavigation(page);
 await expect(sidebar(page).getByRole('link',{name:'Pinned plan'})).toBeVisible({timeout:20000});
 await expect.poll(()=>outerGroups(page),{timeout:20000}).toEqual(['pinned',`agent:${lead}`,`agent:${mira}`]);
 await expect.poll(()=>innerGroups(page,`agent:${lead}`)).toEqual(['today','yesterday']);
 await expect.poll(()=>innerGroups(page,`agent:${mira}`)).toEqual(['today']);
 const kept=innerGroup(page,`agent:${lead}`,'today');
 await expect(kept.getByRole('button',{name:'Open Today',exact:true})).toHaveAttribute('aria-expanded','false');
 await expect(kept.locator('.thread-row')).toHaveCount(0);
 await expect(innerGroup(page,`agent:${lead}`,'yesterday').locator('.thread-row .od-truncate')).toHaveText(['Lead yesterday plan']);
 await expect(innerGroup(page,`agent:${mira}`,'today').locator('.thread-row .od-truncate')).toHaveText(['Mira today plan']);
 await sidebar(page).getByRole('button',{name:'View options for Conversations'}).click();
 const again=page.getByRole('menu',{name:'View options for Conversations'});
 await expect(again).toBeVisible();
 await expect(again.getByRole('menuitemradio',{name:'By Agent',exact:true})).toHaveAttribute('aria-checked','true');
 await expect(again.getByRole('menuitemradio',{name:'Day',exact:true})).toHaveAttribute('aria-checked','true');
 await page.keyboard.press('Escape');
});
