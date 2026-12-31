import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #4565: a page in a reply is live, in a private Conversation and in a Team chat: it is as tall as its content, a press on its
// button is a message of the person who pressed and starts the Agent's Turn, a spot marked on it beside the chat is quoted in
// the message box, and a chat that is closed sends nothing. What a page that is not pressed tries is
// components/agent-made-page.test.tsx's, the right a press never has conversation-admin-marks.test.mjs's.
const company='10000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;
const english='<!doctype html><title>Pick a plan</title><style>main{display:grid;gap:8px;padding:12px}section{border:1px solid var(--border);border-radius:8px;padding:12px;background:var(--card)}h2{margin:0;font-size:16px}p{margin:4px 0 8px;color:var(--muted-foreground)}button{border:0;border-radius:999px;padding:10px 16px;background:var(--accent);color:#04211d}</style><main><section><h2>Starter</h2><p>Two posts a week</p><button data-hermes-send="Start with the Starter plan">Choose Starter</button></section><section><h2>Team</h2><p>Five posts a week</p><button data-hermes-send="Start with the Team plan">Choose Team</button></section></main>';
const arabic='<!doctype html><html lang="ar" dir="rtl"><title>اختر الخطة</title><style>main{padding:12px}</style><main><h2>خطة الأسبوع</h2><p>خمسة منشورات</p><button data-hermes-send="ابدأ بخطة الأسبوع">ابدأ</button></main></html>';
const block=(name:string,page:string)=>`Here it is.\n\`\`\`html title="${name}"\n${page}\n\`\`\``;

test.describe.configure({mode:'serial'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.livePace=5;
 fake.settings.reply=(input:string)=>input.includes('Show me the plans')?block('plans.html',english):input.includes('بالعربي')?block('خطة.html',arabic):/Start with|ابدأ/.test(input)?'Started.':'Changed.';
 await laneRunAsync(`do $$ begin
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
const said=(page:Page)=>page.locator('.msg[data-author=person]').last();
const answer=(page:Page)=>page.locator('.msg[data-author=agent]:not([data-live])').last();
const card=(page:Page,title:string)=>page.getByRole('region',{name:`Artifact: ${title}`}).last();
const inside=(place:ReturnType<typeof card>)=>place.locator('iframe.apage').contentFrame().locator('iframe').contentFrame();
// Every message the Engine holds as a person's, in the order it took them.
const stored=()=>[...fake.settings.sessions.values()].flatMap(session=>session.messages).filter(message=>message.role==='user').map(message=>String(message.content));
// Set by hand, the pages are kept as pictures for a person to look at.
const shot=async(page:Page,name:string)=>{ if(process.env.PAGE_SHOTS) await page.screenshot({path:`${process.env.PAGE_SHOTS}/${name}.png`}); };

test('beside a private chat a press is one message of the person\'s and starts the Agent\'s Turn, and a marked spot goes with what they write',async({page})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`/c/pq-learning/chat/${lead}`);
 await send(page,'Show me the plans');
 const plans=card(page,'Pick a plan');
 await expect(inside(plans).getByRole('button',{name:'Choose Team'})).toBeVisible({timeout:30000});
 // As tall as what it holds: nothing of it scrolls, and nothing is left empty under it.
 const tall=()=>inside(plans).locator('html').evaluate(root=>[root.scrollHeight-innerHeight,Math.round(innerHeight-root.getBoundingClientRect().height)]);
 await expect.poll(tall).toEqual([0,0]);
 await shot(page,'private-1440-page');
 await inside(plans).getByRole('button',{name:'Choose Team'}).click();
 await expect(said(page).locator('.bubble--user')).toHaveText('Start with the Team plan');
 await expect(answer(page).locator('.bubble--agent')).toHaveText('Started.',{timeout:30000});
 await expect(said(page)).toContainText('Pressed on plans.html');
 expect(stored().filter(text=>text.includes('Start with'))).toEqual(['[pressed on plans.html]\nStart with the Team plan']);
 await shot(page,'private-1440-pressed');

 // Beside the chat: a spot marked by the keyboard, then what to change, in the person's own message.
 await plans.getByRole('button',{name:'Open',exact:true}).click();
 const pane=page.getByRole('complementary',{name:'Pick a plan'});
 await expect(inside(pane).getByRole('heading',{name:'Team'})).toBeVisible();
 await pane.getByRole('button',{name:'Mark a spot and say what to change'}).press('Enter');
 const over=pane.locator('.made__mark');
 await expect(over).toContainText('Press the spot you mean.');
 for(const words of ['Starter','Two posts a week','Choose Starter','Team','Five posts a week']) { await page.keyboard.press('Tab'); await expect(over).toHaveText(words); }
 await shot(page,'private-1440-marking');
 await page.keyboard.press('Enter');
 const box=page.getByLabel('Message',{exact:true});
 await expect(box).toHaveValue('> On plans.html, at main › section 2 › p:\n> Five posts a week\n\n');
 await expect(box).toBeFocused();
 await page.keyboard.type('Make it six');
 await page.keyboard.press('Enter');
 await expect(said(page).locator('.bubble__quote')).toHaveText('On plans.html, at main › section 2 › p:\nFive posts a week');
 await expect(said(page).locator('.bubble--user')).toContainText('Make it six');
 await expect(answer(page).locator('.bubble--agent')).toHaveText('Changed.',{timeout:30000});
 expect(stored().at(-1)).toBe('> On plans.html, at main › section 2 › p:\n> Five posts a week\n\nMake it six');
 await shot(page,'private-1440-spot');
});

test('on a phone, in Arabic, a press while the Agent works waits its Turn, and a spot is marked by a finger',async({browser})=>{
 test.setTimeout(120000);
 const context=await browser.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true});
 const page=await context.newPage();
 try {
  await signIn(page,'omar@example.com',`/c/pq-learning/chat/${lead}`);
  await send(page,'أرني الخطة بالعربي');
  const week=card(page,'اختر الخطة');
  await expect(inside(week).getByRole('button',{name:'ابدأ'})).toBeVisible({timeout:30000});
  expect(await page.evaluate(()=>document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page,'phone-390-arabic');
  // The Agent is on another message: the press waits in line, and is sent as itself once that one ends.
  await send(page,'Something long\nDELAY 30');
  await expect(page.getByRole('button',{name:/^Stop/})).toBeVisible();
  await inside(week).getByRole('button',{name:'ابدأ'}).tap();
  await expect(page.locator('.queue')).toContainText('ابدأ بخطة الأسبوع');
  expect(stored().filter(text=>text.includes('ابدأ بخطة'))).toEqual([]);
  for(const [live,chat] of fake.settings.chat.live) if(chat.running) fake.settings.chat.release(live);
  await expect(said(page)).toContainText('ابدأ بخطة الأسبوع',{timeout:30000});
  await expect(said(page)).toContainText('Pressed on خطة.html',{timeout:30000});
  await expect.poll(()=>stored().filter(text=>text.includes('ابدأ بخطة'))).toEqual(['[pressed on خطة.html]\nابدأ بخطة الأسبوع']);

  await week.getByRole('button',{name:'Open',exact:true}).tap();
  const pane=page.getByRole('dialog',{name:'اختر الخطة'});
  const mark=pane.getByRole('button',{name:'Mark a spot and say what to change'});
  const size=(await mark.boundingBox())!; expect(Math.min(size.width,size.height)).toBeGreaterThanOrEqual(44);
  await mark.tap();
  await expect(pane.locator('.made__mark')).toBeVisible();
  await shot(page,'phone-390-marking');
  await inside(pane).getByRole('heading',{name:'خطة الأسبوع'}).tap();
  // The pane covers the chat, so it goes, and the box holds the spot.
  await expect(pane).toHaveCount(0);
  await expect(page.getByLabel('Message',{exact:true})).toHaveValue('> On خطة.html, at main › h2:\n> خطة الأسبوع\n\n');
  await shot(page,'phone-390-spot');
 } finally { await context.close(); }
});

test('in a Team chat a press is written under the person who pressed, and a Viewer\'s sends nothing',async({page,browser})=>{
 test.setTimeout(120000);
 await page.setViewportSize({width:1440,height:900});
 await signIn(page,'omar@example.com',`/c/pq-learning/team/${lead}`);
 await send(page,'Show me the plans');
 await expect(inside(card(page,'Pick a plan')).getByRole('button',{name:'Choose Starter'})).toBeVisible({timeout:30000});
 await inside(card(page,'Pick a plan')).getByRole('button',{name:'Choose Starter'}).press('Enter');
 await expect(said(page).locator('.bubble--user')).toHaveText('Start with the Starter plan');
 await expect(answer(page).locator('.bubble--agent')).toHaveText('Started.',{timeout:30000});
 await expect(said(page).locator('.sender')).toContainText('Omar');
 await expect(said(page)).toContainText('Pressed on plans.html');
 expect(stored().filter(text=>text.includes('Starter'))).toEqual(['Message from Omar: [pressed on plans.html]\nStart with the Starter plan']);
 await shot(page,'team-1440-pressed');

 const viewer=await browser.newContext({viewport:{width:390,height:844}}); const theirs=await viewer.newPage();
 try {
  await laneRunAsync(`insert into public.member_agent_access(company_id,person_id,agent_id) select '${company}',m.person_id,'${lead}' from public.members m where m.company_id='${company}' and m.role='viewer' and m.removed_at is null on conflict do nothing`);
  await signIn(theirs,'viewer@example.com',`/c/pq-learning/team/${lead}`);
  await inside(card(theirs,'Pick a plan')).getByRole('button',{name:'Choose Team'}).click({timeout:30000});
  await expect(theirs.locator('.toast-host')).toContainText('Only someone who can write in this chat can use this button. Nothing was sent.');
  await card(theirs,'Pick a plan').getByRole('button',{name:'Open',exact:true}).click();
  await expect(theirs.getByRole('dialog',{name:'Pick a plan'})).toBeVisible();
  await expect(theirs.getByRole('button',{name:'Mark a spot and say what to change'})).toHaveCount(0);
  await shot(theirs,'team-390-viewer');
 } finally { await viewer.close(); }
 expect(stored().filter(text=>text.includes('Team plan'))).toHaveLength(1);
});

test('a press on an old page in an archived chat, or in one deleted elsewhere, says so and sends nothing',async({page,context})=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',`/c/pq-learning/chat/${lead}`);
 await send(page,'Show me the plans');
 const choose=inside(card(page,'Pick a plan')).getByRole('button',{name:'Choose Team'});
 await expect(choose).toBeVisible({timeout:30000});
 await expect(page).toHaveURL(/\/conversations\//);
 const before=stored().length;
 // Archived in another tab, which this one has not heard of: the server refuses.
 const other=await context.newPage(); await other.goto(page.url());
 await other.getByRole('button',{name:'More: this conversation'}).click();
 await other.getByRole('menuitem',{name:'Archive',exact:true}).click();
 await expect(other.locator('.arc-line')).toBeVisible();
 await choose.click();
 await expect(page.locator('.toast-host')).toContainText('This conversation is archived, so nothing was sent.');
 await other.close();
 await page.reload();
 await expect(page.locator('.arc-line')).toBeVisible();
 await inside(card(page,'Pick a plan')).getByRole('button',{name:'Choose Team'}).click();
 await expect(page.locator('.toast-host')).toContainText('This conversation is archived, so nothing was sent.');
 const id=page.url().split('/conversations/')[1].split(/[?#]/)[0];
 await expect.poll(()=>page.locator('.msg[data-author=person]').count()).toBe(1);
 // Deleted elsewhere: never made again by a press.
 await laneRunAsync(`delete from public.conversations where id='${id}'`);
 const gone=await page.evaluate(async([company,conversation])=>{ const answer=await fetch('/api/conversations',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({company,conversation,sendKey:crypto.randomUUID(),message:'Go',pressed:'plans.html'})}); return [answer.status,(await answer.json()).error]; },[company,id]);
 expect(gone).toEqual([404,'pagePressChatGone']);
 expect(stored().length).toBe(before);
});
