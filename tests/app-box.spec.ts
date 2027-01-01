import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { unnamedRefusal } from './fake-hermes-app-sign-ins.mjs';
import { signIn } from './sign-in';
import type { Request } from '@playwright/test';

// #4561 (ADR 0083): the box an Agent puts in a chat to connect an App, in a private Conversation and in an Agent's Team chat.
// The fake Engine plays Hermes's own connection card with gtmworks's plugin beside it, as docs/engine-probes/app-box.md recorded
// them (tests/fake-hermes-socket/cards.mjs): the Turn waits on the card, and closes it by itself once the Agent's profile has the
// App. So a Turn that carries on after the press is proof that the press wrote the App where the Agent uses it.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001'; const manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`; const agent=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
const servers=()=>fake.settings.profiles.get(profile)!.config.mcp_servers??{};
const enable=(app:string)=>`CALL manage_connections ${JSON.stringify({action:'enable',connectors:[{name:app,mcp:true}]})}\nREPLY Here is what I found in it.`;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`do $$ begin
  update public.people set name=case id when '${omar}' then 'Omar' when '${manager}' then 'Nour' else name end,language='en' where id in ('${omar}','${manager}');
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Mona',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true) on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });
// An App one test signed in to is new to the next: its sign-in goes with it, or a press would connect it with no window.
test.afterEach(()=>{ fake.settings.profiles.get(profile)!.config.mcp_servers={}; fake.settings.appTokens.clear(); fake.settings.appSharers.clear(); fake.settings.boxes=()=>[]; });

const box=(page:Page,app:string)=>page.locator(`.app-box[data-box=${app}]`);
const send=async(page:Page,text:string)=>{ const words=page.getByLabel('Message',{exact:true}); await words.fill(text); await words.press('Enter'); };
const reply=(page:Page,text:string)=>page.locator('.msg[data-author=agent]').getByText(text);
const chats={private:'/c/pq-learning/chat',team:`/c/pq-learning/team/${agent}`} as const;

// The vendor's page approves at once and sends the browser back, as a vendor does.
const approving=(page:Page)=>page.context().route(/^https:\/\/auth\.[a-z-]+\.example\//,route=>{
 const asked=new URL(route.request().url());
 return route.fulfill({status:302,headers:{location:`${asked.searchParams.get('redirect_uri')}?code=vendor-code&state=${asked.searchParams.get('state')}`}});
});

for(const kind of ['private','team'] as const) {
 test(`in a ${kind} chat an Administrator signs in from the box, and the same reply carries on`,async({page})=>{
  test.setTimeout(120000);
  await approving(page);
  await signIn(page,'omar@example.com',chats[kind]);
  fake.settings.boxes=()=>kind==='team'?['canva']:[]; fake.settings.reply=()=>'Here is what I found in it.';
  await send(page,kind==='team'?'Read our designs':enable('canva'));
  await expect(box(page,'canva')).toContainText('Canva for Mona',{timeout:20000});
  // Nothing was asked of anybody and nothing written before the press, and the Turn waits.
  expect(servers()).toEqual({}); await expect(reply(page,'Here is what I found in it.')).toHaveCount(0);
  // The line under it says whom the Agent waits for, never the tool's name and a clock (#4665).
  const line=page.locator('main .activity');
  await expect(line).toHaveText(/Waiting for your answer$/); await expect(line).not.toContainText(/manage_connections|\d:\d\d/);
  const [vendor]=await Promise.all([page.waitForEvent('popup'),box(page,'canva').getByRole('button',{name:'Connect Canva for Mona'}).click()]);
  await expect(box(page,'canva')).toContainText('Connected',{timeout:30000});
  await vendor.close().catch(()=>{});
  await expect(reply(page,'Here is what I found in it.')).toHaveCount(1,{timeout:20000}); await expect(line).toHaveCount(0);
  expect(Object.keys(servers())).toEqual(['canva']);
  // Nobody wrote a message for it, and a page opened again draws the same one box, connected.
  await expect(page.locator('.msg[data-author=person]')).toHaveCount(1);
  await page.reload();
  await expect(box(page,'canva')).toHaveCount(1); await expect(box(page,'canva')).toContainText('Connected');
 });

 test(`in a ${kind} chat a key is typed in the box, and it is in no message, no record and no other answer`,async({page})=>{
  test.setTimeout(120000);
  const key='github_pat_check_0123456789abcdef'; const sent:string[]=[];
  await signIn(page,'omar@example.com',chats[kind]);
  page.on('request',request=>{ if((request.postData()??'').includes(key)||request.url().includes(key)) sent.push(new URL(request.url()).pathname); });
  fake.settings.boxes=()=>kind==='team'?['github']:[]; fake.settings.reply=()=>'Opened the issue.';
  await send(page,kind==='team'?'Open an issue':enable('github'));
  const github=box(page,'github').last();
  await expect(github.getByRole('link',{name:'Make a token'})).toHaveAttribute('href',/^https:\/\/github\.com\/settings\/personal-access-tokens\/new\?/,{timeout:20000});
  await github.getByRole('button',{name:'Connect GitHub for Mona'}).click();
  await expect(github.getByRole('alert')).toHaveText('Fill in every field.');
  await github.getByLabel('Access token').fill(key);
  await github.getByRole('button',{name:'Connect GitHub for Mona'}).click();
  await expect(github).toContainText('Connected',{timeout:30000});
  await expect(reply(page,kind==='team'?'Opened the issue.':'Here is what I found in it.').last()).toBeVisible({timeout:20000});
  expect(sent).toEqual(['/api/company-apps']);
  expect(fake.settings.serverTokens.get(`${profile}:github`)).toBe(key);
  expect(JSON.stringify([...fake.settings.sessions.values()])).not.toContain(key);
  expect(await page.content()).not.toContain(key);
  expect(await laneRowsAsync(`select id from public.company_log where details::text like '%${key}%'`)).toEqual([]);
 });

 test(`in a ${kind} chat a Member who is no Administrator is told who can press it, is refused by the server, and may go on without it`,async({page})=>{
  test.setTimeout(120000);
  await signIn(page,'manager@example.com',chats[kind]);
  fake.settings.boxes=()=>kind==='team'?['canva']:[]; fake.settings.reply=()=>'I did the rest.';
  await send(page,kind==='team'?'Read our designs':enable('canva').replace(/REPLY.*/,'REPLY I did the rest.'));
  const waiting=page.locator('.app-box[data-box=canva][data-state=waiting]').last();
  await expect(waiting).toContainText('Omar can connect it.',{timeout:20000});
  await expect(waiting.getByRole('button')).toHaveText(['Not now']);
  const refused=await page.request.post('/api/company-apps',{headers:{origin:new URL(page.url()).origin},data:{company,agent,app:'canva',action:'connect'}});
  expect(refused.status()).toBe(403); expect(servers()).toEqual({});
  await waiting.getByRole('button',{name:'Not now'}).click();
  await expect(reply(page,'I did the rest.').last()).toBeVisible({timeout:20000});
  // The box stays in the reply for whoever may press it, with nothing left to close.
  await expect(waiting).toContainText('Omar can connect it.'); await expect(waiting.getByRole('button')).toHaveCount(0);
 });
}

test('a box for two Apps keeps Not now when the last is connected first, and an App taken off later is asked for with its button again',async({page})=>{
 test.setTimeout(120000);
 await approving(page);
 // The first read of who may press fails: the box asks again by itself.
 let failed=0;
 await page.route(/\/api\/company-apps\?.*who=1/,route=>failed++?route.continue():route.fulfill({status:503,json:{error:'appsUnread'}}));
 await signIn(page,'omar@example.com',chats.team);
 fake.settings.boxes=()=>['github','canva']; fake.settings.reply=()=>'I used what I have.';
 await send(page,'Compare our issues and our designs');
 await box(page,'canva').last().getByRole('button',{name:'Connect Canva for Mona'}).waitFor({timeout:20000});
 expect(failed).toBeGreaterThan(1);
 const [vendor]=await Promise.all([page.waitForEvent('popup'),box(page,'canva').last().getByRole('button',{name:'Connect Canva for Mona'}).click()]);
 await expect(box(page,'canva').last()).toContainText('Connected',{timeout:30000}); await vendor.close().catch(()=>{});
 await box(page,'github').last().getByRole('button',{name:'Not now'}).click();
 await expect(reply(page,'I used what I have.').last()).toBeVisible({timeout:20000});
 // Taken off, then asked for again on the same page.
 fake.settings.profiles.get(profile)!.config.mcp_servers={};
 fake.settings.boxes=()=>['canva'];
 await send(page,'Read our designs again');
 const again=page.locator('.app-box[data-box=canva][data-state=waiting]').last();
 await expect(again.getByRole('button')).toHaveText(['Connect','Not now'],{timeout:20000});
 await again.getByRole('button',{name:'Not now'}).click();
});

test('an App this install is not set up for says so, and an Administrator can go on without it',async({page})=>{
 test.setTimeout(120000);
 // The lane holds a client for Meta; an install without one lists the App with the guide to make it (lib/company-apps.mjs).
 await page.route(/\/api\/company-apps\?(?!.*who=1)/,async route=>{
  const answer=await route.fetch(); const body=await answer.json();
  await route.fulfill({response:answer,json:{...body,...(Array.isArray(body.apps)?{apps:body.apps.map((app:{key:string})=>app.key==='meta-ads'?{...app,clientNeeded:{guide:'https://example.com/guide'}}:app)}:{})}});
 });
 await signIn(page,'omar@example.com',chats.private);
 await send(page,enable('meta-ads'));
 const meta=box(page,'meta-ads').last();
 await expect(meta).toContainText('needs a one-time setup on this install first.',{timeout:20000});
 await meta.getByRole('button',{name:'Not now'}).click();
 await expect(reply(page,'Here is what I found in it.').last()).toBeVisible({timeout:20000});
});

test('a box pressed after the reply went on without it tells the Agent once, in the person\'s own chat',async({page})=>{
 test.setTimeout(120000);
 const acting=new Set<Request>(); let lastActed=0;
 page.on('request',one=>{ if(one.headers()['next-action']||one.url().endsWith('/api/conversation-read')) { acting.add(one); lastActed=Date.now(); } });
 const over=(one:Request)=>{ if(acting.delete(one)) lastActed=Date.now(); }; page.on('requestfinished',over); page.on('requestfailed',over);
 await approving(page);
 await signIn(page,'omar@example.com',chats.private);
 await send(page,enable('canva'));
 await box(page,'canva').getByRole('button',{name:'Not now'}).click({timeout:20000});
 await expect(reply(page,'Here is what I found in it.')).toBeVisible({timeout:20000});
 const [vendor]=await Promise.all([page.waitForEvent('popup'),box(page,'canva').getByRole('button',{name:'Connect Canva for Mona'}).click()]);
 await expect(box(page,'canva')).toContainText('Connected',{timeout:30000});
 await vendor.close().catch(()=>{});
 const words=page.locator('.msg[data-author=person]').getByText('Canva is connected. Carry on with what I asked.');
 await expect(words).toHaveCount(1,{timeout:20000});
 // What the page tells the server as the chat is read ends first: a reload cuts an action short (#4621).
 await expect.poll(()=>acting.size===0&&Date.now()-lastActed>1000,{timeout:20000}).toBe(true);
 await page.reload(); await expect(box(page,'canva')).toContainText('Connected',{timeout:20000}); await expect(words).toHaveCount(1);
});

// #4650: a press is its own box's. The older box's time ran out, so its reply is over, and the waiting Turn carries on by itself.
test('of two boxes of one App, the one that waits is pressed and the one whose time ran out says nothing to the Agent',async({page})=>{
 test.setTimeout(90000);
 await approving(page);
 await signIn(page,'omar@example.com',chats.private);
 const asked=(said:string)=>send(page,enable('canva').replace(/REPLY.*/,`REPLY ${said}`));
 const time=fake.settings.chat.cardTimeout; fake.settings.chat.cardTimeout=1000;
 try { await asked('Nobody pressed it.'); await expect(reply(page,'Nobody pressed it.')).toBeVisible({timeout:20000}); } finally { fake.settings.chat.cardTimeout=time; }
 await asked('Here it is.');
 await expect(box(page,'canva')).toHaveCount(2,{timeout:20000});
 const [vendor]=await Promise.all([page.waitForEvent('popup'),box(page,'canva').last().getByRole('button',{name:'Connect Canva for Mona'}).click()]);
 await expect(reply(page,'Here it is.')).toBeVisible({timeout:30000}); await vendor.close().catch(()=>{});
 // Both say so now, from the list of the Company's Apps, and nobody wrote a message for either.
 for(const one of [box(page,'canva').first(),box(page,'canva').last()]) await expect(one).toContainText('Connected',{timeout:20000});
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(2);
});

// #4621: a sign-in whose last page does not open is finished on the App's own page, which opens over the chat.
test('an App whose sign-in ends on a page that does not open is finished on its own page over the chat, and the same reply carries on',async({page})=>{
 test.setTimeout(120000);
 fake.settings.wayBackTaken.canva='loopback'; fake.settings.wayBackWords.canva={public:unnamedRefusal}; fake.settings.reply=()=>'Here is what I found in it.';
 try {
  await approving(page);
  await page.context().route(/^http:\/\/127\.0\.0\.1:47613\//,route=>route.abort('connectionrefused'));
  await signIn(page,'omar@example.com',chats.private);
  await send(page,enable('canva'));
  await box(page,'canva').getByRole('button',{name:'Connect Canva for Mona'}).click({timeout:20000});
  // The box's press turned the App on, so its page, once read again, has it waiting for its sign-in.
  const sheet=page.getByRole('dialog'); const signInTo=sheet.getByRole('button',{name:'Sign in',exact:true}).first();
  await expect(signInTo).toBeVisible({timeout:20000});
  const [vendor]=await Promise.all([page.waitForEvent('popup'),signInTo.click()]);
  const last=await vendor.waitForEvent('requestfailed',{predicate:request=>request.url().startsWith('http://127.0.0.1:47613/callback?'),timeout:15000}).then(request=>request.url());
  await page.bringToFront();
  await sheet.getByRole('textbox',{name:'Address of the last page'}).fill(last);
  await sheet.getByRole('button',{name:'Finish sign-in'}).click();
  await expect(reply(page,'Here is what I found in it.')).toHaveCount(1,{timeout:30000});
  await expect(box(page,'canva')).toContainText('Connected',{timeout:20000});
 } finally { delete fake.settings.wayBackTaken.canva; delete fake.settings.wayBackWords.canva; }
});

// #4832: each App of a card reads connected as soon as the Engine says so, however it was connected.
for(const kind of ['private','team'] as const) test(`in a ${kind} chat one of three Apps connected elsewhere reads connected at once, while the other two still wait for a press`,async({page})=>{
 test.setTimeout(90000);
 const asked=['canva','vercel','notion'];
 await signIn(page,'omar@example.com',chats[kind]);
 fake.settings.boxes=()=>kind==='team'?asked:[]; fake.settings.reply=()=>'I used what I have.';
 // Counted once the chat is drawn, with what was said in it before.
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible();
 const replies=await reply(page,'I used what I have.').count();
 await send(page,kind==='team'?'Look at all three':`CALL manage_connections ${JSON.stringify({action:'enable',connectors:asked.map(name=>({name,mcp:true}))})}\nREPLY I used what I have.`);
 const boxOf=(app:string)=>box(page,app).last();
 for(const app of asked) await expect(boxOf(app).getByRole('button',{name:'Connect',exact:false})).toBeVisible({timeout:20000});
 // Another Administrator connects one of them: no press of this page's.
 fake.settings.profiles.get(profile)!.config.mcp_servers={vercel:{url:'https://mcp.vercel.com',enabled:true}};
 await expect(boxOf('vercel')).toHaveAttribute('data-state','done',{timeout:10000});
 await expect(boxOf('vercel')).toContainText('Connected'); await expect(boxOf('vercel').getByRole('button')).toHaveCount(0);
 for(const app of ['canva','notion']) await expect(boxOf(app).getByRole('button')).toHaveText(['Connect','Not now']);
 await expect(reply(page,'I used what I have.')).toHaveCount(replies);
 // Not now lets the rest go, and the one that is connected stays so.
 await boxOf('canva').getByRole('button',{name:'Not now'}).click();
 await expect(reply(page,'I used what I have.')).toHaveCount(replies+1,{timeout:20000});
 await expect(boxOf('vercel')).toHaveAttribute('data-state','done'); await expect(boxOf('canva')).toHaveAttribute('data-state','waiting');
});

test('an App that starts by a command, connected on its own page after the reply went on, tells the Agent once',async({page})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',chats.private);
 await send(page,enable('odoo'));
 await box(page,'odoo').getByRole('button',{name:'Not now'}).click({timeout:20000});
 await expect(reply(page,'Here is what I found in it.')).toBeVisible({timeout:20000});
 await box(page,'odoo').getByRole('button',{name:'Connect Odoo for Mona'}).click();
 const sheet=page.getByRole('dialog');
 await sheet.getByRole('textbox',{name:'Value 1'}).fill('odoo-api-key');
 const words=page.locator('.msg[data-author=person]').getByText('Odoo is connected. Carry on with what I asked.');
 await expect(words).toHaveCount(0);
 await sheet.locator('#own-add').click();
 await expect(box(page,'odoo').first()).toHaveAttribute('data-state','done',{timeout:30000});
 await expect(words).toHaveCount(1,{timeout:20000});
 expect(Object.keys(servers())).toEqual(['odoo']);
 // The reply to that message lands, and nothing more is said for the person.
 await expect(page.locator('.msg[data-author=agent]')).toHaveCount(2,{timeout:20000});
 await expect(page.locator('.msg[data-author=person]')).toHaveCount(2);
});
