import { randomUUID } from 'node:crypto';
import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #5795: one person signed in on two browsers has the same tabs on both: the install keeps their addresses (public.open_tabs), and
// each browser joins what the other did with its own (app/chat-tabs-store.ts, lib/chat-tabs.mjs joinTabs).
const company='10000000-0000-0000-0000-000000000001', slug='pq-learning', profile=`co-${company.replaceAll('-','')}`;
const omar='20000000-0000-0000-0000-000000000001', manager='20000000-0000-0000-0000-000000000002';
const lead=randomUUID(), chats=Array.from({length:6},(_,n)=>({id:randomUUID(),title:`Plan ${n}`}));
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo); fake=await laneHermes(); const now=Math.floor(Date.now()/1000)-100000;
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 chats.forEach(({id,title},n)=>{
  fake.settings.sessions.set(`session-${id}`,{profile,messages:[{role:'user',content:title,timestamp:now+n*10},{role:'assistant',content:`Done with ${n}.`,timestamp:now+n*10+1}]});
  fake.settings.sessionTitles.set(`${profile}:session-${id}`,title);
 });
 await laneRunAsync(`do $$ begin
  update public.people set language='en' where id in ('${omar}','${manager}');
  delete from public.conversations where company_id='${company}';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,read_at) values
   ${chats.map(({id},n)=>`('${id}','${company}','${manager}','${lead}','Lead','session-${id}',to_timestamp(${now+n*10}),now())`).join(',')};
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const address=(n:number)=>`/c/${slug}/conversations/${chats[n].id}`;
const strip=(page:Page)=>page.getByRole('navigation',{name:'Open tabs'});
const tab=(page:Page,n:number)=>strip(page).locator(`[data-tab="conversations/${chats[n].id}"]`);
// The tabs in their order, the open one with a star before it.
const shows=(page:Page,order:string[])=>expect.poll(()=>strip(page).getByRole('listitem').evaluateAll(all=>all.map(one=>(one.querySelector('[aria-current="page"]')?'*':'')+one.querySelector('.chat-tab__t')!.textContent)).catch(()=>[]),{timeout:20000}).toEqual(order);
const at=async(page:Page,n:number)=>{ await page.goto(address(n)); await expect(page.getByText(`Done with ${n}.`)).toBeVisible({timeout:20000}); };

test('a tab opened, moved and closed on one device is so on the person\'s other one, whose tab on screen stays; one cut off loses none; and only addresses are kept',async({page:laptop,browser})=>{
 test.setTimeout(150000);
 const context=await browser.newContext({viewport:{width:1440,height:900}});
 try {
  await laptop.setViewportSize({width:1440,height:900}); await signIn(laptop,'manager@example.com',address(0)); await shows(laptop,['*Plan 0']); await at(laptop,1); await shows(laptop,['Plan 0','*Plan 1']);
  // The computer has never been signed in on: on a page with no tab of its own, it has the laptop's.
  const computer=await context.newPage(); await signIn(computer,'manager@example.com',`/c/${slug}/agents`); await shows(computer,['Plan 0','Plan 1']);
  await tab(computer,1).getByRole('link').click(); await shows(computer,['Plan 0','*Plan 1']);
  // Opened, moved and closed on the laptop.
  await at(laptop,2); await shows(computer,['Plan 0','*Plan 1','Plan 2']);
  await tab(laptop,2).getByRole('link').focus(); await laptop.keyboard.press('Alt+ArrowLeft'); await laptop.keyboard.press('Alt+ArrowLeft'); await shows(laptop,['*Plan 2','Plan 0','Plan 1']); await shows(computer,['Plan 2','Plan 0','*Plan 1']);
  await tab(laptop,0).getByRole('button').click(); await shows(computer,['Plan 2','*Plan 1']);
  // The one on screen on the computer, closed on the laptop, stays there until it is left.
  await tab(laptop,1).getByRole('button').click(); await shows(laptop,['*Plan 2']);
  await at(laptop,3); await shows(computer,['Plan 2','*Plan 1','Plan 3']); await expect(computer).toHaveURL(address(1)); await expect(computer.getByText('Done with 1.')).toBeVisible();
  await tab(computer,3).getByRole('link').click(); await shows(computer,['Plan 2','*Plan 3']);

  // Cut off, a tab opened on the computer and one on the laptop: both devices end with the two.
  await context.route('**/api/open-tabs',route=>route.abort()); await context.route('**/api/sidebar?*',route=>route.abort());
  await at(computer,4); await at(laptop,5); await shows(laptop,['Plan 2','Plan 3','*Plan 5']);
  await context.unrouteAll({behavior:'ignoreErrors'});
  const all=(page:Page)=>expect.poll(()=>strip(page).locator('.chat-tab__t').allTextContents().then(names=>names.sort()),{timeout:20000}).toEqual(['Plan 2','Plan 3','Plan 4','Plan 5']);
  await all(laptop); await all(computer);

  // The row: addresses alone, for this person alone.
  const rows=await laneRowsAsync<{row:string,person_id:string,tabs:string[]}>(`select t::text as row, person_id, tabs from public.open_tabs t`);
  expect(rows).toHaveLength(1); expect(rows[0].person_id).toBe(manager);
  expect([...rows[0].tabs].sort()).toEqual([2,3,4,5].map(n=>`conversations/${chats[n].id}`).sort());
  expect(rows[0].row).not.toMatch(/Plan|Done|Lead/);
  // Another person of the Company, an Administrator, finds none of them.
  await context.clearCookies(); await signIn(computer,'omar@example.com',`/c/${slug}/agents`); await expect(computer.getByRole('heading',{name:'Agents'}).first()).toBeVisible();
  const poll=computer.waitForResponse(answer=>answer.url().includes('/api/sidebar?')&&answer.ok()); await poll; await expect(strip(computer)).toHaveCount(0);
 } finally { await context.close(); }
});
