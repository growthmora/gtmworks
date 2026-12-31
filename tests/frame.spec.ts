import { test, expect, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { signIn, openNavigation, chooseCompany, openMoreSection } from './sign-in';
import { idle } from './navigation-measure';
import { sections } from '../lib/navigation';
import { motionTable } from './motion-table.mjs';
import { laneHermes } from './lane-hermes';
import {openedMember} from './opened-row';

const quote=(sql:string|number)=>`'${String(sql).replaceAll("'","''")}'`;

// The rail's places (#3701; design-reference-layout), the same for every Role.
const labels=["Chats","Agents","Work","Inbox","Numbers"];
async function navLabels(page:import('@playwright/test').Page) {
 return page.locator('.shell-rail [data-place] .rail-name').allInnerTexts();
}

// Every button under the shell either is a part that moves (its row in tests/motion-table.mjs, whose own motion
// tests/components/motion.test.tsx checks) or swaps at once; none takes app/globals.css's 160ms fade (#128, #271).
// A time as milliseconds: `0.15s` and `150ms` both read 150.
const milliseconds=(time:string)=>Math.round(parseFloat(time)*(time.trim().endsWith('ms')?1:1000));
// Every time the product's stylesheets write outside app/globals.css (the motion tokens in app/tokens.css included).
const productTimes=new Set(readdirSync('app').filter(file=>file.endsWith('.css')&&file!=='globals.css')
 .flatMap(file=>[...readFileSync(`app/${file}`,'utf8').replace(/\/\*[\s\S]*?\*\//g,'').matchAll(/(?<![\w.#-])(\d*\.?\d+m?s)\b/g)].map(([,time])=>milliseconds(time))));
test('every button on the Conversation, the board and the Settings page is a listed moving part or swaps at once',async({page})=>{
 await page.setViewportSize({width:1440,height:900});
 const parts=[...new Set(motionTable.map(row=>row.built.replace(/::(?:before|after)$/,'')))];
 const sweep=async(where:string)=>{
  await idle(page);
  const buttons=await page.locator('.gw').first().evaluate((_,parts)=>[...document.querySelectorAll('.gw :is(button, .button)')].map(button=>({
   button:`${button.tagName.toLowerCase()}.${String(button.className).trim().replaceAll(/\s+/g,'.')}[${button.getAttribute('aria-label')??button.textContent?.trim().slice(0,24)}]`,
   listed:parts.some(part=>button.matches(part)),
   transitionDuration:getComputedStyle(button).transitionDuration,
  })),parts);
  expect(buttons.length,`${where} has buttons`).toBeGreaterThan(0);
  for(const {button,listed,transitionDuration} of buttons) {
   if(!listed) expect.soft(transitionDuration,`${where}: ${button} has no row and swaps at once`).toMatch(/^0s(, 0s)*$/);
   else {
    // A listed part moves on the product's own times: each duration is one its stylesheets write (#271), and none is
    // app/globals.css's 160ms fade winning over the part's rule (the motion tokens are 150ms, 200ms and 280ms).
    const durations=transitionDuration.split(', ').map(milliseconds);
    expect.soft(durations,`${where}: ${button} takes app/globals.css's 160ms fade`).not.toContain(160);
    expect.soft(durations.filter(duration=>duration>0&&!productTimes.has(duration)),`${where}: ${button} moves on a time no stylesheet under app/ writes`).toEqual([]);
   }
  }
 };
 // The seed attaches no Agent, so the Conversation would show no head pill, composer or details: PQ Learning gets a Lead
 // on an Engine nobody answers at, which draws them all, and loses it again after.
 const [company,connection,lead]=['10000000-0000-0000-0000-000000000001',randomUUID(),randomUUID()];
 await laneRunAsync(`do $$ begin
    insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values (${quote(lead)},${quote(company)},${quote(connection)},'Lead',true,'co-${company.replaceAll('-','')}');
 end $$;`);
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/chat');
  await expect(page.locator('#btn-details')).toHaveAttribute('aria-pressed','true');
  await expect(page.locator('.details .dp-tabs')).toBeVisible();
  await sweep('the Conversation');
  await page.goto('/c/pq-learning/work/kanban');
  // The board itself, not its tools in the Work page's head, which carry the board's class too (#3705).
  await expect(page.locator('.work-root > .board-view')).toBeVisible();
  await sweep('the board');
  await page.goto('/c/pq-learning/settings');
  await expect(page.locator('.sov')).toBeVisible();
  await sweep('the Settings page');
 } finally {
  await laneRunAsync(`do $$ begin delete from public.hermes_agents where id=${quote(lead)}; end $$;`);
 }
});

// The old sections the reference has no place for (#1335): the three with a newer place send an old bookmark on to it,
// for an Administrator, a Manager and a Contributor alike, and the other seven are not found.
const oldPlaces=[['history',/\/c\/pq-learning\/log$/],['connections',/\/c\/pq-learning\/settings\?section=apps$/],['recurring',/\/c\/pq-learning\/settings\?section=routines$/]] as const;
const goneSections=['search','campaigns','publishing','sales','performance','strategy'];
test('an old section\'s address leads to its newer place, or is not found, for an Administrator, a Manager and a Contributor',async({page})=>{
 test.setTimeout(120000);
 for(const email of ['omar@example.com','manager@example.com','reviewer@example.com']) {
  await page.context().clearCookies();
  await signIn(page,email,'/c/pq-learning/home');
  for(const [path,place] of oldPlaces) {
   await page.goto(`/c/pq-learning/${path}`);
   await expect(page,`${email} ${path}`).toHaveURL(place);
  }
  for(const path of goneSections) {
   await page.goto(`/c/pq-learning/${path}`);
   await expect(page.getByRole('heading',{name:'Page not found'}),`${email} ${path}`).toBeVisible();
  }
  // The old Library section's address is the Library again (#2786), for every Role that works in a Company.
  await page.goto('/c/pq-learning/library');
  await expect(page.getByRole('banner').getByRole('heading',{name:'Library'}),`${email} library`).toBeVisible();
  await expect(page.getByRole('searchbox',{name:'Search files'}),`${email} the Library's own page`).toBeVisible();
 }
});

// Skills stays at its address, an old Card's address leads to the board, a settings page's trail leads back to Settings,
// and the old settings addresses that went with their pages are not found.
test('an old Card\'s address leads to the board, and a settings page\'s trail leads back to Settings',async({page})=>{
 await signIn(page,'manager@example.com','/c/pq-learning/home');
 // Skills stays at its address, reached from the sidebar's More row (#1335, #3418 leaves it as it was).
 await page.goto('/c/pq-learning/skills');
 await expect(page.locator('.content .empty')).toHaveText("No skills yet");
 // An old board's Card page leads to the board (#846), and its Work settings are gone with it.
 await page.goto('/c/pq-learning/work/board/1');
 await expect(page).toHaveURL(/\/c\/pq-learning\/work\/kanban\?board=default$/);
 await page.goto('/c/pq-learning/settings/work');
 await expect(page.getByRole('heading',{name:'Page not found'})).toBeVisible();
 // The old Members page is Settings › Members (#1351): its address opens there.
 await page.goto('/c/pq-learning/settings/members');
 await expect(page).toHaveURL(/\/c\/pq-learning\/settings\?section=members$/);
 // Settings > Agents went with the pasted Hermes (#342): its address is not found.
 await page.goto('/c/pq-learning/settings/agents');
 await expect(page.getByRole('heading',{name:'Page not found'})).toBeVisible();
});

test('Viewer has the same navigation, without New chat or new card, on every company section',async({page})=>{
 test.setTimeout(180000);
 await signIn(page,'viewer@example.com','/c/pq-learning/home');
 // Every section is the same frame for a Viewer as for the other Roles. The usage address is no section of its own
 // (#900): it opens Settings › Usage, and usage.spec.ts proves a Viewer's refusal.
 for(const path of Object.keys(sections)) {
  await page.goto(`/c/pq-learning/${path}`);
  expect(await navLabels(page),path).toEqual(labels);
  // The Work page opens with its side panel folded (#3701); Inbox shows its own panel, with its views (#3706); Settings
  // are a page of the frame with no context panel (#3812); every other page shows the Chats panel, with no New chat: a Viewer cannot write in one (#4185).
  if(path==='approvals') await expect(page.locator('.sidebar').getByRole('link',{name:/^Waiting on you/})).toBeVisible();
  else if(path==='settings') await expect(page.locator('#sidebar')).toBeHidden();
  else if(!path.startsWith('work/')) await expect(page.locator('.sidebar').getByRole('heading',{name:'Chats',exact:true})).toBeVisible();
  await expect(page.locator('.sidebar').getByRole('link',{name:"New chat",exact:true})).toHaveCount(0);
  await expect(page.locator('.sidebar').getByText("New task",{exact:true})).toHaveCount(0);
  await expect(page.getByRole('button',{name:"+ New task",exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Message',{exact:true})).toHaveCount(0);
 }
});

test('Home has three parts in order and every figure shows its number or why it has none, never zero',async({page})=>{
 await signIn(page,'multi@example.com','/c/alder/home');
 expect(await page.locator('.home-dashboard > section').evaluateAll(parts=>parts.map(part=>part.getAttribute('aria-label')))).toEqual(["Agents","Work figures","Latest updates"]);
 // Home lists the Company's real Agents: Alder has none, so its Agents section stays and is simply empty.
 await expect(page.locator('.home-agents article')).toHaveCount(0);
 await expect(page.locator('.stats .label')).toHaveText(["Waiting on you","Published this week","Bookings this week","Stopped tasks"]);
 // The old board's charts and log left with it (#846); its Cards are the Engine board's.
 await expect(page.locator('.home-charts')).toHaveCount(0);
 await expect(page.locator('.home-recent h2')).toHaveText(["Recent tasks"]);
 const figures=page.locator('.stats .stat:nth-child(n+2)');
 const missing=figures.locator('strong');
 await expect(missing).toHaveCount(3);
 await expect(missing).toHaveText(['—','—','Unavailable']);
 await expect(figures.nth(0)).toContainText('Nothing records published posts yet');
 await expect(figures.nth(1)).toContainText('No connected app reports bookings');
 for(const item of await missing.all()) await expect(item).not.toHaveText(/^0(?:%|\s*)$/);
 // Alder's Engine does not answer here, so what waits on the reader is not known: its figure says so too, never a zero
 // its rows alone would claim (#3338).
 await expect(page.locator('.stats .stat').first().locator('strong')).toHaveText('Unavailable');
 await expect(page.locator('.content')).not.toContainText(/Spend|Run count/);
 // From here the lane's fake Engine (#342) answers every board read, an empty board, so the count is a real number that
 // the sidebar, the Inbox and Home agree on (#3338, #3377).
 const fake=await laneHermes();
 try {
  await chooseCompany(page,'pq-learning');
  await expect(page).toHaveURL(/\/c\/pq-learning\/home$/);
  // The seed gives PQ Learning no real Agents, so Home has none.
  await expect(page.locator('.home-agents article')).toHaveCount(0);
  // The Inbox count sits on the Kanban board entry and opens the Inbox.
  await page.goto('/c/pq-learning/approvals');
  await expect(page.locator('.waiting-view')).toBeVisible();
  // The rail's Inbox holds its count, shown while something waits (#3701), and says it in its name; Home counts the same.
  const badge=page.locator('[data-place="inbox"]:visible .rail-badge');
  await expect(badge).toHaveText(/^\d+$/);
  const count=Number(await badge.textContent());
  await expect(page.locator('[data-place="inbox"]:visible')).toHaveAccessibleName(count?`Inbox, ${count} waiting on you`:'Inbox');
  if(count) await expect(badge).toBeVisible(); else await expect(badge).toBeHidden();
  await page.goto('/c/pq-learning/work/kanban');
  await page.locator('[data-place="inbox"]:visible').click();
  await expect(page).toHaveURL(/\/approvals$/);
  // Home has no sidebar entry; it opens from the sidebar's More row (#8, #3418).
  await openMoreSection(page,'home');
  await expect(page.locator('.stats strong').first()).toHaveText(String(count));
 } finally { await fake.close(); }
});

// Spec #695: Settings › Members (#1351) gives nobody an agent role; a Member's rename follows on their Task, and an old
// role key in the members' change log reads as the plain text it was stored with. The Task window reads the Company's
// Engine's board (#2155): its Task, on the fake Engine, names the Member who made it in gtmworks's row beside it.
test('Settings › Members offers no agent role, the Task window follows a rename, and an old role key reads as stored',async({page})=>{
 const fake=await laneHermes();
 const card=fake.settings.kanban.task({title:'Weekly report for the team',status:'ready'}).id;
 const person=randomUUID();
 const initialName=`A separate test person ${person}`;
 const renamed='A person after a rename';
 const [writer]=await laneRowsAsync<{company_id:string,person_id:string}>("select m.company_id,m.person_id from public.members m join public.companies c on c.id=m.company_id join public.people p on p.id=m.person_id where c.slug='pq-learning' and p.name='Cora'");
 try {
  await signIn(page,'omar@example.com','/c/pq-learning/work/kanban');
  await laneRunAsync(`do $$ begin
   insert into auth.users(id) values (${quote(person)});
   insert into public.people(id,name) values (${quote(person)},${quote(initialName)});
   insert into public.members(company_id,person_id,role) values (${quote(writer.company_id)},${quote(person)},'contributor');
   insert into public.member_audit(company_id,actor_id,actor_name,person_id,person_name,action,before_data,after_data) values (${quote(writer.company_id)},'20000000-0000-0000-0000-000000000001','Omar',${quote(person)},${quote(initialName)},'UPDATE','{"role":"contributor","agent_role":null}','{"role":"contributor","agent_role":"writer"}');
   insert into public.kanban_cards(company_id,task_id,made_by) values (${quote(writer.company_id)},${quote(card)},${quote(person)});
   end $$;`);
  await page.goto('/c/pq-learning/settings?section=members');
  const settings=page.getByRole('main',{name:'Settings'});
  await openedMember(settings,initialName);
  await expect(settings.getByRole('combobox',{name:`Member role · ${initialName}`,exact:true})).toHaveValue('contributor');
  await expect(settings.getByRole('combobox',{name:/Agent role/})).toHaveCount(0);
  await expect(settings.getByRole('region',{name:'Change log'}).getByRole('listitem').filter({hasText:initialName}).filter({hasText:'Agent role: — to writer'})).toHaveCount(1);
  // The Task window names who made it: a Task is given to an Agent only (#2155), so a person's name there is the maker's.
  await page.goto(`/c/pq-learning/work/kanban?card=${card}`);
  const madeBy=page.getByRole('dialog').getByRole('complementary',{name:'Task details'}).locator('.cwp--made bdi');
  await expect(madeBy).toHaveText(initialName);
  expect(await laneRunAsync(`update public.people set name=${quote(renamed)} where id=${quote(person)} returning name;`)).toContain(renamed);
  await page.reload();
  await expect(madeBy).toHaveText(renamed);
  await page.goto('/c/pq-learning/settings?section=members');
  await openedMember(settings,renamed);
  await settings.getByRole('combobox',{name:`Member role · ${renamed}`,exact:true}).selectOption('viewer');
  await settings.getByRole('button',{name:`Save · ${renamed}`,exact:true}).click();
  await expect(settings.getByRole('row').filter({hasText:renamed}).locator('.ta-role')).toHaveText('Viewer');
  expect((await laneRowsAsync(`select role from public.members where company_id=${quote(writer.company_id)} and person_id=${quote(person)}`))[0]).toEqual({role:'viewer'});
 } finally {
  await laneRunAsync(`do $$ begin
   delete from public.kanban_cards where company_id=${quote(writer.company_id)} and task_id=${quote(card)};
   update public.members set removed_at=now() where company_id=${quote(writer.company_id)} and person_id=${quote(person)};
   end $$;`);
  await fake.close();
 }
});

test('the company switcher lists only the person\'s companies, and the old all-companies list is not found',async({page})=>{
 // The lane's fake Engine (#342): the waiting count is drawn once every board's read has answered (#3338), an empty
 // board here, so an Engine that is not there would hold the pill empty (#3377).
 const fake=await laneHermes();
 try {
  // Omar is the Owner of all three seeded companies; there is no list of every company beyond them.
  await signIn(page,'omar@example.com','/c/pq-learning/home');
  await openNavigation(page);
  await page.locator('.shell-rail').getByRole('button',{name:'Choose company'}).click();
  await expect(page.locator('[data-company-slug]')).toHaveCount(3);
  await expect(page.locator('[data-company-slug=""]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  // From the Chats landing (Lead's Team chat, #3701), another Company opens on its own Chats, never at an address that
  // names this Company's Agent.
  await page.goto('/c/pq-learning/chats');
  // This account is in several Companies, so the browser's tab says which it is in, and follows the change (#5463).
  await expect(page).toHaveTitle(/ · \u2068PQ Learning\u2069 · gtmworks$/);
  await page.locator('.shell-rail').getByRole('button',{name:'Choose company'}).click();
  const other=page.locator('[data-company-slug]:not([data-company-slug="pq-learning"])').first();
  const slug=await other.getAttribute('data-company-slug');
  await other.click();
  await expect(page).toHaveURL(new RegExp(`/c/${slug}/(?:chat|team/[0-9a-f-]{36})$`));
  await expect(page.getByRole('heading',{name:'Page not found'})).toHaveCount(0);
  const named=({'pq-consultations':'P&Q Consultations',alder:'Alder'} as Record<string,string>)[slug!];
  await expect(page).toHaveTitle(new RegExp(` · \u2068${named}\u2069 · gtmworks$`));
  await page.goto('/c/pq-learning/home');
  await openNavigation(page);
  await expect(page.locator('.sidebar').getByRole('link',{name:"New chat",exact:true})).toBeVisible();
  const badge=page.locator('[data-place="inbox"]:visible .rail-badge');
  // The Company layout streams the waiting count beside the page; its pill is empty until it comes (#789).
  await expect(badge).not.toBeEmpty();
  const count=Number(await badge.textContent());
  await page.goto('/c/pq-learning/approvals');
  await expect(page.locator('.waiting-view')).toBeVisible();
  await expect.poll(()=>page.locator('.approval-card').count()).toBe(count);
  await page.goto('/c/pq-learning/home');
  await openNavigation(page);
  await page.locator('.sidebar').getByRole('link',{name:"New chat",exact:true}).click();
  await expect(page).toHaveURL(/\/c\/pq-learning\/chat$/);
  expect((await page.goto('/all-brands'))?.status()).toBe(404);
 } finally { await fake.close(); }
});

test('"N" opens a new chat with its composer focused from the board, Numbers, the Activity log and a Conversation, and a Viewer\'s does nothing',async({page})=>{
 // PQ Learning gets a main Agent, so the new chat has a composer, and a Conversation with it to press "N" in.
 const pq='10000000-0000-0000-0000-000000000001', omar='20000000-0000-0000-0000-000000000001', connection=randomUUID(), agent=randomUUID(), conversation=randomUUID();
 await laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${pq}','${connection}','Lead',true,'co-${pq.replaceAll('-','')}')`);
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name) values ('${conversation}','${pq}','${omar}','${agent}','Lead')`);
 try {
  await page.setViewportSize({width:1440,height:900});
  await signIn(page,'omar@example.com','/c/pq-learning/work/kanban');
  for(const path of ['/c/pq-learning/work/kanban','/c/pq-learning/numbers','/c/pq-learning/log',`/c/pq-learning/conversations/${conversation}`]) {
   await page.goto(path);
   await idle(page);
   await page.keyboard.press('KeyN');
   await expect(page,path).toHaveURL(/\/c\/pq-learning\/chat$/);
   await expect(page.getByRole('textbox',{name:'Message',exact:true}),path).toBeFocused();
  }
  await page.context().clearCookies();
  await signIn(page,'viewer@example.com','/c/pq-learning/work/kanban');
  await idle(page);
  await page.keyboard.press('KeyN');
  await idle(page);
  await expect(page).toHaveURL(/\/c\/pq-learning\/work\/kanban\?board=default$/);
 } finally {
  await laneRunAsync(`delete from public.conversations where id='${conversation}'`);
  await laneRunAsync(`delete from public.hermes_agents where id='${agent}'`);
 }
});

// Chats, Inbox and Lead's dock against the approved layout (#3808; design-reference-layout, NOTES.md "Shell: … Agent strip
// 48, dock 360"): beside the Agent strip (#3809) the page head is 1080px wide and the panel's title is 13px; Lead's dock lies
// over the page under its head, beside the strip, and the head keeps its width; and on a phone the head's Lead opens the
// dock over the whole screen (#3984).
test('the panel title and Lead\'s dock sit where the approved layout puts them, beside the Agent strip',async({page})=>{
 // PQ Learning gets a main Agent, whose face the strip draws and whose dock opens.
 const pq='10000000-0000-0000-0000-000000000001', agent=randomUUID();
 await laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${pq}','${randomUUID()}','Lead',true,'co-${pq.replaceAll('-','')}')`);
 try {
  const box=async(selector:string)=>{ const found=await page.locator(selector).first().boundingBox(); expect(found,selector).not.toBeNull(); return Object.fromEntries(Object.entries(found!).map(([key,value])=>[key,Math.round(value)])); };
  await page.setViewportSize({width:1440,height:900});
  await signIn(page,'omar@example.com','/c/pq-learning/approvals');
  await expect(page.locator('.astrip button.aface').first()).toBeVisible();
  expect(await box('.astrip')).toEqual({x:1392,y:40,width:48,height:860});
  expect(await box('.frame-head')).toEqual({x:364,y:40,width:1028,height:44});
  expect(await page.locator('.ctx-title').first().evaluate(el=>getComputedStyle(el).fontSize)).toBe('13px');
  await page.locator('.top-lead').click();
  await expect(page.locator('.lead-dock')).toBeVisible();
  // Measured once its slide in has ended.
  await expect.poll(()=>box('.lead-dock')).toEqual({x:1032,y:84,width:360,height:816});
  expect(await box('.frame-head'),'the head keeps its width under the open dock').toEqual({x:364,y:40,width:1028,height:44});
  await page.locator('.lead-dock').getByRole('button',{name:/^Close /}).click();
  await page.setViewportSize({width:390,height:844});
  await expect(page.locator('.astrip')).toBeHidden();
  await page.locator('.m-lead').click();
  await expect(page.locator('.lead-dock')).toBeVisible();
  // On a phone it is the shell's one overlay and covers the screen, over the head and the tab bar (#3984).
  await expect.poll(()=>box('.lead-dock')).toEqual({x:0,y:0,width:390,height:844});
 } finally { await laneRunAsync(`delete from public.hermes_agents where id='${agent}'`); }
});

// The top bar with a long name on the main Agent (#5111): the search box keeps its words, the name gives way, and no part
// of the bar is drawn over another, on the narrow desktop and on the wide one.
test('a long Agent name leaves the top bar\'s search box its words, and nothing in the bar overlaps',async({page})=>{
 const pq='10000000-0000-0000-0000-000000000001', agent=randomUUID(), name='Seasonal Campaigns and Partnerships Planning Lead for the Region';
 await laneRunAsync(`insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${pq}','${randomUUID()}','${name}',true,'co-${pq.replaceAll('-','')}')`);
 try {
  await page.setViewportSize({width:900,height:900});
  await signIn(page,'omar@example.com','/c/pq-learning/approvals');
  for(const width of [900,1440]) {
   await page.setViewportSize({width,height:900});
   await expect(page.locator('.top-lead')).toContainText(name);
   await expect(page.locator('.top-bell .bell-btn')).toBeVisible();
   const faults=()=>page.locator('.shell-top').evaluate(bar=>{
    const found:string[]=[], label=(el:Element)=>el.getAttribute('aria-label')??el.textContent?.trim()??el.className;
    const shown=(el:Element)=>el.getClientRects().length>0;
    const pairs=(parts:Element[],within:DOMRect,where:string)=>parts.forEach((part,i)=>{
     const a=part.getBoundingClientRect();
     if(a.left<within.left-1||a.right>within.right+1) found.push(`${label(part)} leaves ${where}`);
     for(const other of parts.slice(i+1)) { const b=other.getBoundingClientRect(); if(a.left<b.right-1&&b.left<a.right-1) found.push(`${label(part)} overlaps ${label(other)}`); }
    });
    const parts=[...bar.querySelectorAll('.shell-word, button')].filter(shown);
    pairs(parts,bar.getBoundingClientRect(),'the bar');
    for(const button of parts) pairs([...button.children].filter(shown),button.getBoundingClientRect(),label(button));
    const words=bar.querySelector('.top-search__t')!;
    if(words.scrollWidth>words.clientWidth) found.push(`the search box shows ${words.clientWidth}px of its words' ${words.scrollWidth}px`);
    return found;
   });
   await expect.poll(faults,`the top bar at ${width}px`).toEqual([]);
   await page.locator('.shell-top').screenshot({path:test.info().outputPath(`top-bar-${width}.png`)});
  }
 } finally { await laneRunAsync(`delete from public.hermes_agents where id='${agent}'`); }
});
