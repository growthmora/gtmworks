import { test, expect, freshSeed, laneRunAsync, type Page } from './fresh-seed';
import type { Locator } from '@playwright/test';
import { randomUUID } from 'node:crypto';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { faceAnimations, faceParts, faceTransitions } from './navigation-measure';

// #132: the chat moves as the approved reference does, on the lane's fake Hermes holding a Turn open (#1511). What
// arrives during the visit (the person's own message once sent, an Agent's reply no live words stood for) rises once, a
// reply read word by word is drawn as it stands when it lands (#4775), and reading the Conversation's Engine session again
// never replays either (#883); the live working line's words breathe (#646); what the chat held when it was
// opened moves nothing (the general channel's case left with Channels, #922).
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001';
const profile=`co-${company.replaceAll('-','')}`;
const lead=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 await laneRunAsync(`update public.people set language='en' where id in ('${omar}','20000000-0000-0000-0000-000000000003','20000000-0000-0000-0000-000000000005')`);
 // Lead, the main Agent, on the Company's profile, shown to every Member.
 await laneRunAsync(`do $$ begin
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${lead}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.member_agent_access(company_id,person_id,agent_id) select company_id,person_id,'${lead}' from public.members where company_id='${company}' and removed_at is null and role<>'owner';
  insert into public.company_profiles(company_id,profile,tools_confirmed) select id,'${profile}',true from public.companies where id='${company}'
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

// A Turn whose text says `DELAY` is held at its first model call until it is let go (tests/fake-hermes-socket.mjs).
type LiveChat={live:string,prompt?:string,running:boolean};
const liveChats=()=>[...fake.settings.chat.live.values()] as LiveChat[];
const heldWith=(text:string)=>liveChats().find(chat=>chat.running&&String(chat.prompt??'').includes(text));
const releaseAll=()=>{ for(const chat of liveChats()) fake.settings.chat.release(chat.live); };

// Every animation that starts on the page from now on, by its element's words, kept across the page's own navigations.
async function watchStarts(page:Page) {
 await page.evaluate(()=>{
  const seen:{name:string,text:string,cls:string}[]=[]; (window as unknown as {starts:typeof seen}).starts=seen;
  document.addEventListener('animationstart',event=>{ const target=event.target as Element; seen.push({name:event.animationName,text:target.textContent??'',cls:String(target.className)}); });
  const flew:string[]=[]; (window as unknown as {flew:string[]}).flew=flew;
  new MutationObserver(records=>records.forEach(record=>record.addedNodes.forEach(node=>{ if(node instanceof Element&&(node.matches('.send-fly')||node.querySelector('.send-fly'))) flew.push(node.outerHTML); }))).observe(document.body,{subtree:true,childList:true});
 });
}
const starts=(page:Page,name:string,text:string)=>page.evaluate(([name,text])=>(window as unknown as {starts:{name:string,text:string}[]}).starts.filter(start=>start.name===name&&start.text.includes(text)).length,[name,text]);
const motionOf=(part:Locator)=>part.evaluate(element=>{ const style=getComputedStyle(element); return [style.animationName,style.animationDuration,style.animationTimingFunction,style.animationIterationCount]; });
const motion=(page:Page,selector:string)=>motionOf(page.locator(selector).first());
const rises=['gw-rise','0.18s','cubic-bezier(0.16, 1, 0.3, 1)','1'];
const breathes=['gw-breathe','1.4s','ease-in-out','infinite'];
// What still runs on the page: every animation in play, by its name. The page's own entrance is left out: a page fades
// in as it opens, a reload too (#135, design-reference setView), and that is the page, not a message moving. So is an
// Agent face's own life, as the measured navigation leaves it out (#697, tests/navigation-measure.ts): its breath and a
// state's loop by name, the lean of its eyes and highlight toward the pointer (CSS transitions of its parts), and its
// blinks and glances (script animations on its parts). Leaving out only the first counted a face that leaned or blinked
// after the reload as the page moving (#1706).
const running=(page:Page)=>page.evaluate(({names,parts,life})=>document.getAnimations().filter(animation=>animation.playState==='running')
 .filter(animation=>!(animation instanceof CSSAnimation&&animation.animationName==='gw-fade-in'&&((animation.effect as KeyframeEffect|null)?.target as Element|null)
  ?.matches('.app-content > :not(.convo-page), .app-content > .convo-page .convo > :not(.details, .dp-scrim)')))
 .filter(animation=>{ const target=(animation.effect as KeyframeEffect|null)?.target as Element|null;
  return !(animation instanceof CSSAnimation?names.includes(animation.animationName):animation instanceof CSSTransition?!!target?.matches(parts):!!target?.matches(life)); })
 .map(animation=>animation instanceof CSSAnimation?animation.animationName:animation instanceof CSSTransition?`transition ${animation.transitionProperty}`:'script'),{names:faceAnimations,parts:faceTransitions,life:faceParts});

// The two ways a reply lands are each held in place (#4815): a Turn let go at once ends before or after the page reads a
// word of it, as the machine's load has it, and only a reply with no live words rises.
test('in a Conversation the sent message and the reply rise once, the working line breathes, and a reload moves nothing',async({page})=>{
 test.setTimeout(120000);
 // The Conversation is Lead's Engine session (#883): its Turn is held open until it is let go.
 try {
  await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
  await watchStarts(page);
  // The page's live read waits, so the first Turn ends before the page reads a word of its reply.
  let letRead=()=>{}; const readsWait=new Promise<void>(resolve=>{ letRead=resolve; }); let held='';
  await page.route('**/api/conversation-live?**',async route=>{ held||=route.request().url(); await readsWait; await route.continue(); });
  const text=`Plan the Meta ads ${Date.now()}`;
  // No REPLY line, so the reply is the fake's own "Reply to: <message>", words the person's message does not hold.
  await page.getByLabel('Message',{exact:true}).fill(`${text}\nDELAY 60`);
  await page.getByRole('button',{name:'Send',exact:true}).click();
  // The arrow's copy leaves the button on send.
  await expect.poll(()=>page.evaluate(()=>(window as unknown as {flew:string[]}).flew.length)).toBe(1);
  await expect(page).toHaveURL(/\/c\/rs-learning\/conversations\/[0-9a-f-]{36}$/);
  const mine=page.locator('.turn--user').filter({hasText:text});
  await expect(mine).toBeVisible();
  expect(await motionOf(mine)).toEqual(rises);
  // While Lead works, the mark before the line in its reply breathes (#646, #5660): its Turn has made no call yet.
  await expect(page.locator('li[data-live] .steps__said')).toHaveText('Thinking',{timeout:20000});
  await expect(page.locator('li[data-live] .sender')).toContainText('Lead');
  expect(await motion(page,'li[data-live] .steps__toggle .dot')).toEqual(breathes);
  await expect.poll(()=>!!heldWith(text)).toBe(true);
  fake.settings.chat.release(heldWith(text)!.live);
  // The Turn is over for the page once gtmworks's server has read its end, which the Engine's frames reach after the Engine
  // is done (#4831): the test reads the page's own waiting read to that end first (a request of its own is not held).
  await expect.poll(()=>held).toContain('&turn=');
  expect(await (await page.request.get(held,{timeout:20000})).text()).toContain('"end":"ended"');
  letRead();
  const reply=page.locator('.turn--agent').filter({hasText:`Reply to: ${text}`});
  await expect(reply).toBeVisible({timeout:20000});
  // No live words stood for this reply, so it rises once as it lands.
  await expect.poll(()=>starts(page,'gw-rise',`Reply to: ${text}`)).toBe(1);
  // Another message, whose Turn is held after the first words of its reply are read live: the session's copy lands in their
  // place and does not rise. The session is read again and drawn again, and nothing that arrived before rises a second time.
  await page.getByLabel('Message',{exact:true}).fill('Thanks\nPARTIAL Here is the plan\nHOLD');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  const live=page.locator('.turn--agent[data-live]');
  await expect(live).toContainText('Here is the plan',{timeout:20000});
  fake.settings.chat.release(heldWith('Thanks')!.live);
  const second=page.locator('.turn--agent:not([data-live])').filter({hasText:'Reply to: Thanks'});
  await expect(second).toBeVisible({timeout:20000});
  await expect(live).toHaveCount(0);
  expect(await second.evaluate(element=>getComputedStyle(element).animationName)).toBe('none');
  expect(await starts(page,'gw-rise','Reply to: Thanks')).toBe(0);
  expect(await starts(page,'gw-rise',text)).toBeGreaterThanOrEqual(1);
  expect(await starts(page,'gw-rise',`Reply to: ${text}`)).toBe(1);
  expect(await page.evaluate(([text])=>(window as unknown as {starts:{name:string,text:string,cls:string}[]}).starts.filter(start=>start.name==='gw-rise'&&start.cls.includes('turn--user')&&start.text.includes(text)).length,[text])).toBe(1);
  // Opened again, the Conversation holds the same turns and moves nothing.
  await page.reload();
  // The page's HTML draws the first messages before its code runs, and the transcript takes their place once hydrated
  // (#3028): read the transcript, not the HTML's list, whose rows leave the page as it does (#1706).
  await expect(page.locator('.transcript:not(.sk-hold):not(.transcript--first)')).toHaveAttribute('aria-busy','false',{timeout:20000});
  await expect(reply).toBeVisible({timeout:20000});
  await expect(page.locator('.msg')).toHaveText([new RegExp(text),new RegExp(`Reply to: ${text}`),/Thanks/,/Reply to: Thanks/]);
  expect(await mine.evaluate(element=>getComputedStyle(element).animationName)).toBe('none');
  expect(await reply.evaluate(element=>getComputedStyle(element).animationName)).toBe('none');
  // A part beside the thread that is still reading shimmers until it is drawn, and then nothing runs at all.
  expect((await running(page)).filter(name=>name!=='gw-shimmer')).toEqual([]);
  await expect.poll(()=>running(page),{timeout:20000}).toEqual([]);
 } finally { releaseAll(); }
});

test('with reduced motion the working line\'s mark is still and fully drawn',async({browser})=>{
 test.setTimeout(90000);
 const context=await browser.newContext({reducedMotion:'reduce'}); const page=await context.newPage();
 try {
  await signIn(page,'omar@example.com',`/c/rs-learning/chat/${lead}`);
  await page.getByLabel('Message',{exact:true}).fill('Plan the week\nDELAY 60');
  await page.getByRole('button',{name:'Send',exact:true}).click();
  await expect(page.locator('li[data-live] .steps__said')).toHaveText('Thinking',{timeout:20000});
  await expect(page.locator('li[data-live] .sender')).toContainText('Lead');
  expect(await page.locator('li[data-live] .steps__toggle .dot').evaluate(element=>[getComputedStyle(element).animationName,getComputedStyle(element).opacity])).toEqual(['none','1']);
  expect(await page.locator('.send-fly').count()).toBe(0);
 } finally { releaseAll(); await context.close(); }
});
