import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { Browser } from '@playwright/test';
import { marksOf } from '../lib/team-chat-marks.mjs';
import { laneHermes } from './lane-hermes';
import { serverLogOf } from './lane.mjs';
import { keptPushService } from './plan-board-push';
import { signIn } from './sign-in';

// #5084: Members mentioned in a Team chat, each on their own screen, with the Plan board off: who the list offers, what the Agent is
// given, who is told where, and the way from the bell and a notification to the message. The box's rules are
// tests/components/team-chat-mentions.test.tsx; the server's, tests/team-chat-mentions.test.mjs and tests/team-chat-reactions.test.mjs;
// the table's, supabase/tests/team_chat_mentions.sql. No push service can be reached from a lane, so what is counted is each browser
// the web server tried, by the line it writes when it could not (as agent-answers.spec.ts).
const company='10000000-0000-0000-0000-000000000001'; const agent=randomUUID(), profile=`ag-${agent.replaceAll('-','')}`;
const [omar,manager,reviewer,viewer]=[1,2,3,4].map(n=>`20000000-0000-0000-0000-00000000000${n}`);
const nour='نور عبد الرحمن عبد العزيز المنصوري الإسكندراني', long='Bartholomew Featherstonehaugh-Cholmondeley';
const chat=`/c/pq-learning/team/${agent}`;
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000,channel:'chromium',serviceWorkers:'allow'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 await mkdir('test-results/screenshots',{recursive:true});
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 // The Agent is shown to the manager and the Viewer, and to the Owner as every one is: the reviewer does not see it.
 await laneRunAsync(`do $$ begin
  update public.company_addons set turned_on=false where company_id='${company}' and addon='plan-board';
  update public.people set language='en',name=case id when '${omar}' then 'Omar' when '${manager}' then '${nour}' when '${viewer}' then '${long}' else 'Rana' end where id in ('${omar}','${manager}','${reviewer}','${viewer}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','co-${company.replaceAll('-','')}',true) on conflict (company_id) do update set tools_confirmed=true,tools_pending=false;
  insert into public.agent_profiles(agent_id,company_id,tools_confirmed) values ('${agent}','${company}',true);
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Mona',false,'${profile}');
  insert into public.member_agent_access(company_id,person_id,agent_id) values ('${company}','${manager}','${agent}'),('${company}','${viewer}','${agent}');
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const box=(page:Page)=>page.getByLabel('Message',{exact:true});
const said=(page:Page,words:string)=>page.locator('.turns > li.msg').filter({has:page.locator('.bubble',{hasText:words})}).last();
const options=(page:Page)=>page.locator('.composer [role=option] bdi');
const session=()=>fake.settings.sessions.get(fake.settings.botChats.get(profile)!.id)! as {messages:{role:string,content:unknown,timestamp:number}[]};
const heard=(words:string)=>session().messages.filter(message=>message.role==='user').map(message=>String(message.content)).findLast(message=>message.includes(words))!;
const tried=()=>readFileSync(serverLogOf(),'utf8').split('\n').filter(line=>line.includes('A mention was not told to a browser:')).length;
const rows=(person:string)=>laneRowsAsync<{message:string,read:boolean}>(`select message_id::text as message, read_at is not null as read from public.team_chat_mentions where agent_id='${agent}' and person_id='${person}' order by message_at desc`);
const bell=(page:Page,unread:number)=>page.getByRole('button',{name:unread?`Notifications, ${unread} unread`:'Notifications',exact:true});
const raw=/This message mentions|NO_REPLY|not a request/;
const inside=(page:Page)=>page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth&&[...document.querySelectorAll('.mention,.composer [role=option],.bell-pop,.bell-note')].filter(one=>one.getClientRects().length).every(one=>{ const {left,right}=one.getBoundingClientRect(); return left>=0&&right<=innerWidth; }));
/** A person's page away from the chat, in a browser that has notifications turned on. */
async function away(browser:Browser,email:string) {
 const context=await browser.newContext(); const page=await context.newPage(); await context.addInitScript(keptPushService);
 const account='/c/pq-learning/settings?section=account';
 await signIn(page,email,account); await context.grantPermissions(['notifications'],{origin:new URL(page.url()).origin}); await page.reload();
 const toggle=page.locator('#account-notifications').getByRole('switch').first();
 await expect(toggle).toHaveAttribute('aria-checked','false',{timeout:20000}); await toggle.click(); await expect(toggle).toHaveAttribute('aria-checked','true');
 return page;
}

/** The person leaves the chat, and the server has heard it: words said after the page's last one, on the same way, are heard after it
 * (agent-answers.spec.ts). A browser closed on the chat may take that last word with it, and its person then counts as looking at the
 * chat for `lookingFor` (lib/looking.mjs), so a mention of them in the next test is read already. */
async function leaves(page:Page) {
 const origin=new URL(page.url()).origin; await page.goto('about:blank');
 for(const at of [1,2]) expect((await page.request.post(`${origin}/api/looking`,{data:{chat:randomUUID(),tab:randomUUID(),at,looking:false},headers:{Origin:origin}})).status()).toBe(204);
}

test('a Member mentioned by keyboard is told once in the bell and on their browser, and each leads to the message far back in the chat',async({page,browser})=>{
 test.setTimeout(180000);
 const [colleague]=await Promise.all([away(browser,'manager@example.com'),signIn(page,'omar@example.com',chat)]);
 const before=tried(); await expect(box(page)).toBeVisible({timeout:20000});
 // Only who may read this chat: the reviewer, who does not see the Agent, is not among them.
 await box(page).click(); await page.keyboard.type('Please ask @');
 for(const name of ['Omar',nour,long]) await expect(options(page).filter({hasText:name})).toHaveCount(1);
 await expect(options(page).filter({hasText:'Rana'})).toHaveCount(0);
 await page.keyboard.type('نور'); await expect(options(page)).toHaveText([nour]); await page.keyboard.press('Enter');
 await page.keyboard.type('for the figures');
 // The Agent has nothing to do and says nothing.
 fake.settings.reply=()=>'NO_REPLY'; await page.keyboard.press('Enter');
 await expect(said(page,'for the figures').locator('.mention')).toHaveText(`@${nour}`);
 await expect.poll(()=>rows(manager),{timeout:20000}).toEqual([{message:expect.stringMatching(/^\d+$/),read:false}]);
 await expect.poll(tried,{timeout:20000}).toBe(before+1);
 const sent=heard('for the figures');
 expect(sent).toContain(`[This message mentions "${nour}".`); expect(marksOf(sent.replace('Message from Omar: ',''))).toMatchObject({words:`Please ask @${nour} for the figures`,mentions:[{name:nour}]});
 const [{message}]=await rows(manager);

 // Seventy more messages came meanwhile, so it is on a page of older ones.
 const {messages}=session(); const from=messages.at(-1)!.timestamp;
 for(let n=1;n<=70;n++) messages.push({role:'user',content:`Message from Omar: Then ${n}`,timestamp:from+n*2},{role:'assistant',content:`Answer ${n}`,timestamp:from+n*2+1,finish_reason:'stop'} as never);
 await page.reload(); await expect(said(page,'Answer 70')).toBeVisible({timeout:20000});
 await expect(page.locator('body')).not.toContainText(raw);
 // The one who wrote it is told nothing.
 expect(await rows(omar)).toEqual([]);

 await colleague.goto('/c/pq-learning/home');
 await bell(colleague,1).click({timeout:20000});
 const line=colleague.locator('.bell-note'); await expect(line).toHaveCount(1); await expect(line).toContainText('Omar mentioned you in Mona’s team chat'); await expect(line).not.toContainText('figures');
 await line.getByRole('link').press('Enter');
 const target=colleague.locator(`li[data-prompt="${message}"]`);
 await expect(target).toHaveAttribute('data-cited','',{timeout:30000}); await expect(target).toBeInViewport();
 await expect(target.locator('.mention[data-own]')).toContainText(`@${nour}`);
 await expect(colleague).toHaveURL(chat); await expect(bell(colleague,0)).toBeVisible();
 expect((await rows(manager))[0].read).toBe(true);

 // A notification pressed while the chat is open here goes to its message (the worker's part: tests/plan-board-notifications.test.mjs).
 await colleague.reload(); await expect(said(colleague,'Answer 70')).toBeVisible({timeout:20000}); await expect(target).toHaveCount(0);
 await box(colleague).click(); // The page's own code runs by then.
 await colleague.evaluate(message=>navigator.serviceWorker.dispatchEvent(new MessageEvent('message',{data:{gtmworks:'newest',message}})),message);
 await expect(target).toHaveAttribute('data-cited','',{timeout:30000}); await expect(target).toBeInViewport();
 await colleague.context().close();
});

test('with the chat open and visible the mention is read already and no notification is sent; a Viewer is led to theirs and cannot write; one who may not read the chat is refused by the server',async({page,browser})=>{
 test.setTimeout(180000);
 const [colleague,watcher]=await Promise.all([away(browser,'manager@example.com'),away(browser,'viewer@example.com'),signIn(page,'omar@example.com',chat)]);
 await colleague.goto(chat); await expect(box(colleague)).toBeVisible({timeout:20000});
 const before=tried(), held=(await rows(manager)).length;
 // By pointer, two people in one Arabic sentence.
 fake.settings.reply=()=>'NO_REPLY';
 await box(page).fill('راجعوا التقرير يا @نور'); await options(page).filter({hasText:nour}).click();
 await page.keyboard.type('و @Bart'); await options(page).filter({hasText:long}).click(); await page.keyboard.type('قبل بكرة'); await page.keyboard.press('Enter');
 await expect(said(colleague,'راجعوا').locator('.mention')).toHaveText([`@${nour} (you)`,`@${long}`],{timeout:20000});
 await expect.poll(()=>rows(viewer),{timeout:20000}).toHaveLength(1);
 // The Viewer's browser alone was tried.
 await expect.poll(tried,{timeout:20000}).toBe(before+1);
 const mine=await rows(manager); expect(mine).toHaveLength(held+1); expect(mine[0].read).toBe(true);
 await colleague.reload(); await expect(box(colleague)).toBeVisible({timeout:20000});
 await bell(colleague,0).click({timeout:20000}); await expect(colleague.locator('.bell-note.is-unread')).toHaveCount(0); await expect(colleague.locator('.bell-note')).toHaveCount(held+1);

 await watcher.goto('/c/pq-learning/home'); await bell(watcher,1).click({timeout:20000}); await watcher.locator('.bell-note').getByRole('link').click();
 const [{message}]=await rows(viewer);
 await expect(watcher.locator(`li[data-prompt="${message}"]`)).toHaveAttribute('data-cited','',{timeout:30000}); await expect(box(watcher)).toHaveCount(0);
 expect((await watcher.request.get(`/api/team-chat-readers?company=${company}&agent=${agent}`)).status()).toBe(403);

 // By hand: one who may not read the chat, a stranger, and a name the words do not hold.
 for(const [people,words] of [[[reviewer],'@Rana look'],[[randomUUID()],'@Rana look'],[[manager],'look']] as const) {
  const refused=await page.request.post('/api/team-chat',{data:{company,agent,message:words,sendKey:randomUUID(),mentions:people}});
  expect(refused.status()).toBe(409); expect(await refused.json()).toEqual({error:'teamChatMentionGone'});
 }
 expect(await rows(reviewer)).toEqual([]);

 // Mentioned oneself, and the same send asked again: nobody new is told, and nobody twice.
 await leaves(watcher);
 const again={company,agent,message:`@Omar and @${long}: once more`,sendKey:randomUUID(),mentions:[omar,viewer]};
 for(let n=0;n<2;n++) expect((await page.request.post('/api/team-chat',{data:again})).ok()).toBe(true);
 await expect.poll(async()=>(await rows(viewer)).length,{timeout:20000}).toBe(2); await expect.poll(tried,{timeout:20000}).toBe(before+2);
 expect(await (await page.request.get(`/api/team-chat-mentions?company=${company}`)).json()).toEqual({unread:0,mentions:[]});
 await leaves(colleague); await colleague.context().close(); await watcher.context().close();
});

test('the list, a sent mention and the bell are right at 390, 900 and 1440 px; a Member who left keeps their name in the old messages and is in no list',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'manager@example.com',chat);
 for(const [width,height] of [[390,844],[900,800],[1440,900]] as const) {
  await page.setViewportSize({width,height});
  await box(page).fill(''); await box(page).pressSequentially('@'); await expect(options(page).first()).toBeVisible(); expect(await inside(page)).toBe(true);
  await page.screenshot({path:`test-results/screenshots/team-chat-mention-list-${width}.png`});
  await page.keyboard.press('Escape'); await box(page).fill('');
  await said(page,'راجعوا').scrollIntoViewIfNeeded(); expect(await inside(page)).toBe(true);
  await page.screenshot({path:`test-results/screenshots/team-chat-mention-sent-${width}.png`});
  await page.goto('/c/pq-learning/home'); await bell(page,0).click({timeout:20000}); await expect(page.locator('.bell-note').first()).toBeVisible(); expect(await inside(page)).toBe(true);
  await page.screenshot({path:`test-results/screenshots/team-chat-mention-bell-${width}.png`});
  await page.goto(chat); await expect(box(page)).toBeVisible({timeout:20000});
 }
 await laneRunAsync(`update public.members set removed_at=now() where company_id='${company}' and person_id='${viewer}'`);
 await page.reload(); await expect(said(page,'راجعوا').locator('.mention').last()).toHaveText(`@${long}`,{timeout:20000});
 await box(page).pressSequentially('@'); await expect(options(page).filter({hasText:'Omar'})).toBeVisible(); await expect(options(page).filter({hasText:long})).toHaveCount(0);
 await laneRunAsync(`update public.members set removed_at=null where company_id='${company}' and person_id='${viewer}'`);
 await leaves(page);
});

test('on a phone, by finger: a tap on a name in the list mentions them, and a tap on the bell\'s line opens the message',async({browser})=>{
 test.setTimeout(120000);
 const phone={viewport:{width:390,height:844},hasTouch:true,isMobile:true,reducedMotion:'reduce'} as const;
 const [one,two]=await Promise.all([browser.newContext(phone),browser.newContext(phone)]); const [page,colleague]=await Promise.all([one.newPage(),two.newPage()]);
 await signIn(page,'omar@example.com',chat);
 await box(page).tap(); await box(page).pressSequentially('From the phone @نور');
 const row=page.locator('.composer [role=option]').filter({hasText:nour}); expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44); await row.tap();
 fake.settings.reply=()=>'NO_REPLY'; const had=(await rows(manager)).length; await page.locator('.composer__send').tap();
 await expect.poll(async()=>(await rows(manager)).length,{timeout:20000}).toBe(had+1);
 // Kept as read, the server still counted her as looking at the chat (`leaves`, above); kept as new, a bell without it did not read it.
 expect((await rows(manager))[0].read,'the mention is kept as new').toBe(false);
 await signIn(colleague,'manager@example.com','/c/pq-learning/home');
 await bell(colleague,1).tap({timeout:20000}); await colleague.locator('.bell-note').first().getByRole('link').tap();
 const [{message}]=await rows(manager);
 await expect(colleague.locator(`li[data-prompt="${message}"]`)).toHaveAttribute('data-cited','',{timeout:30000});
 await one.close(); await two.close();
});
