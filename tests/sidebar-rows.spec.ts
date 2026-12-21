import { test, expect, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { mkdir } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { openNavigation, signIn } from './sign-in';

// #3906: a Conversation row shows the Engine session list's preview under its title when the person chooses Two lines
// in the Conversations panel's view menu, and never with One line (the default); the choice is kept on the server and
// the second line fits both densities (Settings › Your account). The pinned Engine's list carries a preview of the
// first user message, not the last message's words, so that preview is the line.
const company='10000000-0000-0000-0000-000000000001';
const owner='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const sidebar=(page:Page)=>page.locator('.sidebar');
const menuOf=(page:Page)=>page.getByRole('menu',{name:'View options for Conversations'});
const rowOf=(page:Page,title:string)=>sidebar(page).locator('#sb-recent .thread-row').filter({hasText:title});

test('Two lines shows the Engine preview under the title in both densities, One line does not, and the choice stays on the server',async({page},testInfo)=>{
 test.setTimeout(180000);
 const fake=await laneHermes();
 try {
  const lead=randomUUID();
  const session=`session-${randomUUID()}`;
  const title='Week-2 launch plan';
  const opening='Open with the spring launch plan day by day';
  const now=Math.floor(Date.now()/1000)-3600;
  fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
  fake.settings.sessions.set(session,{profile,messages:[{role:'user',content:opening,timestamp:now},{role:'assistant',content:'Done.',timestamp:now+1}]});
  fake.settings.sessionTitles.set(`${profile}:${session}`,title);
  fake.settings.chat.projects.clear();
  await laneRunAsync(`do $$ begin
   delete from public.conversations where company_id='${company}';
   insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
   insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
    on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
  end $$;`);
  await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id,created_at,read_at)
   values ('${randomUUID()}','${company}','${owner}','${lead}','Lead','${session}',now()-interval '2 hours',now())`);
  await laneRunAsync(`update public.people set language='en' where id='${owner}'`);
  const dir='test-results/screenshots/sidebar-rows';
  await mkdir(dir,{recursive:true});
  const shot=async(name:string)=>{
   await page.keyboard.press('Escape');
   await expect(menuOf(page)).toHaveCount(0);
   const path=`${dir}/${name}.png`;
   await page.screenshot({path});
   await testInfo.attach(`sidebar-rows-${name}`,{path,contentType:'image/png'});
  };
  const storedRows=async()=>(await laneRowsAsync<{view:{conversations?:{rows?:string}}}>(`select view from public.sidebar_views where person_id='${owner}' and company_id='${company}'`))[0]?.view?.conversations?.rows;
  const lineOf=()=>rowOf(page,title).locator('.thread-item__line');

  await signIn(page,'omar@example.com','/c/rs-learning/home');
  await openNavigation(page);
  const row=rowOf(page,title);
  await expect(row).toBeVisible({timeout:20000});
  // One line is the default: no second line.
  await expect(lineOf()).toHaveCount(0);
  await sidebar(page).getByRole('button',{name:'View options for Conversations'}).click();
  const menu=menuOf(page);
  await expect(menu.getByRole('menuitemradio',{name:'One line'})).toHaveAttribute('aria-checked','true');
  await expect(menu.getByRole('menuitemradio',{name:'Two lines'})).toHaveAttribute('aria-checked','false');
  await shot('compact-one');

  // Two lines adds the preview under the title, kept on the server, and survives a reload.
  await sidebar(page).getByRole('button',{name:'View options for Conversations'}).click();
  const again=menuOf(page);
  await again.getByRole('menuitemradio',{name:'Two lines'}).click();
  await expect(again.getByRole('menuitemradio',{name:'Two lines'})).toHaveAttribute('aria-checked','true');
  await expect.poll(storedRows).toBe('two');
  await expect(lineOf()).toHaveText(opening);
  await expect(lineOf()).toHaveAttribute('dir','auto');
  await expect(row.locator('.thread-item--two')).toHaveCount(1);
  await shot('compact-two');
  await page.reload(); await openNavigation(page);
  await expect(rowOf(page,title)).toBeVisible({timeout:20000});
  await expect(lineOf()).toHaveText(opening,{timeout:20000});
  expect(await storedRows()).toBe('two');

  // Comfortable density (Settings › Your account) still shows the second line; One line takes it away.
  await page.goto('/c/rs-learning/settings?section=account');
  await page.getByRole('radio',{name:/Comfortable/}).click();
  await expect(page.locator('html')).toHaveAttribute('data-density','comfortable');
  await page.goto('/c/rs-learning/home');
  await openNavigation(page);
  await expect(lineOf()).toHaveText(opening,{timeout:20000});
  await shot('comfortable-two');
  await sidebar(page).getByRole('button',{name:'View options for Conversations'}).click();
  const comfortable=menuOf(page);
  await comfortable.getByRole('menuitemradio',{name:'One line'}).click();
  await expect.poll(storedRows).toBe('one');
  await expect(lineOf()).toHaveCount(0);
  await shot('comfortable-one');
 } finally { await fake.close(); }
});
