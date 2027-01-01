import { test, expect, freshSeed, laneRowsAsync, laneRunAsync, type Page } from './fresh-seed';
import { readFileSync } from 'node:fs';
import { randomUUID } from 'node:crypto';
import type { Browser, BrowserContext } from '@playwright/test';
import { laneHermes } from './lane-hermes';
import { serverLogOf } from './lane.mjs';
import { signIn } from './sign-in';
import { keptPushService, watchingShown } from './plan-board-push';

// #5081, on the app: with gtmworks closed, the end of a reply in a private Conversation and in a Team chat is sent within ten
// seconds to every browser its person turned on and to nobody else's; not while the chat is on a screen of theirs; and not with
// the switch in Settings › Your account off. No push service can be reached from a lane, so what is counted is each browser the
// web server tried, by the line it writes when it could not: what is sent is read whole by tests/agent-answer-push.test.mjs, and
// who is told of what by tests/conversation-turns-told.test.mjs and tests/team-chat-told.test.mjs.
const company='10000000-0000-0000-0000-000000000001';
const omar='20000000-0000-0000-0000-000000000001', manager='20000000-0000-0000-0000-000000000002';
const profile=`co-${company.replaceAll('-','')}`, agent=randomUUID();
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
// The headless shell refuses every notification; the browser's new headless mode shows them (as plan-board-notifications.spec.ts).
test.use({actionTimeout:15000,channel:'chromium',serviceWorkers:'allow'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(profile,{soul:'',provider:'auto',model:'',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.defaultCredentials['openai-codex']='codex-token-playwright-answers-0123';
 fake.settings.subscriptionModels['openai-codex']=['fake-model'];
 // The Plan board is off: an Agent's answer needs none.
 await laneRunAsync(`do $$ begin
  update public.company_addons set turned_on=false where company_id='${company}' and addon='plan-board';
  update public.people set language='en' where id in ('${omar}','${manager}');
  update public.hermes_agents set is_default=false where company_id='${company}' and is_default;
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}','${randomUUID()}','Lead',true,'${profile}');
  insert into public.company_profiles(company_id,profile,tools_confirmed) values ('${company}','${profile}',true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false;
 end $$;`);
 // A tool that asks the Engine's approval first holds a Turn until the test settles it.
 fake.settings.chat.tools.set('web_search',{approval:()=>({command:'web_search',description:'search the web',pattern_key:`web_search:${randomUUID()}`}),run:()=>({results:[]})});
});
test.afterAll(async()=>{ await fake?.close(); });
test.afterEach(()=>{ fake.settings.liveHold=false; for(const run of fake.settings.runs) if(!run.released) fake.settings.release(run.id); });

/** How many browsers the web server tried to tell so far. */
const tried=()=>readFileSync(serverLogOf(),'utf8').split('\n').filter(line=>line.includes('An answer was not told to a browser:')).length;
const send=async(page:Page,text:string)=>{ const box=page.getByLabel('Message',{exact:true}); await box.fill(text); await box.press('Enter'); };
type LiveChat={stored:string,live:string,running:boolean,pending:Map<string,{settle:(answer:object,how:string)=>void}>};
const chatsOf=()=>[...fake.settings.chat.live.values()] as LiveChat[];
/** The page's tab hidden, as the browser says it (its own headless tabs are always shown), once the server heard so. */
async function hide(page:Page) {
 const said=page.waitForRequest(asked=>asked.url().endsWith('/api/looking'));
 await page.evaluate(()=>{ Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'}); document.dispatchEvent(new Event('visibilitychange')); });
 expect((await (await said).response())?.status()).toBe(204);
}
/** gtmworks closed in this browser. The word its page says as it goes is told to no test, so words of another chat said after it,
 * one behind the other on the same way, are waited for in its place: a reply that ends before it is heard was still on screen. */
async function close(page:Page) {
 const origin=new URL(page.url()).origin;
 await page.goto('about:blank');
 for(const at of [1,2]) expect((await page.request.post(`${origin}/api/looking`,{data:{chat:randomUUID(),tab:randomUUID(),at,looking:false},headers:{Origin:origin}})).status()).toBe(204);
}
const account='/c/pq-learning/settings?section=account';
const notifications=(page:Page)=>page.locator('#account-notifications');
const answersSwitch=(page:Page)=>notifications(page).getByRole('switch',{name:'When an Agent answers'});
/** A person's browser with its notifications turned on in Settings. */
async function turnedOn(browser:Browser,email:string):Promise<{context:BrowserContext,page:Page}> {
 const context=await browser.newContext(); const page=await context.newPage();
 await context.addInitScript(keptPushService);
 await signIn(page,email,account);
 await context.grantPermissions(['notifications'],{origin:new URL(page.url()).origin});
 await page.reload();
 const toggle=notifications(page).getByRole('switch').first();
 await expect(toggle).toHaveAttribute('aria-checked','false',{timeout:20000});
 await toggle.click();
 await expect(toggle).toHaveAttribute('aria-checked','true');
 return {context,page};
}
/** A private Conversation whose Turn waits on the Engine until `goOn`, sent from `page`. */
async function asked(page:Page,reply:string) {
 const conversation=randomUUID();
 await laneRunAsync(`insert into public.conversations(id,company_id,person_id,agent_id,agent_name,hermes_session_id) values ('${conversation}','${company}','${omar}','${agent}','Lead',null)`);
 await page.goto(`/c/pq-learning/conversations/${conversation}`);
 await expect(page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(page,`DELAY 1\nREPLY ${reply}`);
 let live:LiveChat|undefined;
 await expect.poll(async()=>{ const [row]=await laneRowsAsync<{hermes_session_id:string|null}>(`select hermes_session_id from public.conversations where id='${conversation}'`); live=chatsOf().find(chat=>chat.stored===row?.hermes_session_id); return live?.running===true; },{timeout:20000}).toBe(true);
 return {conversation,goOn:()=>{ expect(fake.settings.chat.release(live!.live)).toBeTruthy(); }};
}

test('the switch is the person\'s, on from the start, right on a phone, a tablet and a computer, and kept for each of their browsers',async({page,browser},testInfo)=>{
 test.setTimeout(120000);
 await signIn(page,'omar@example.com',account);
 const toggle=answersSwitch(page);
 for(const [width,height] of [[390,844],[900,1100],[1440,900]]) {
  await page.setViewportSize({width,height});
  await notifications(page).scrollIntoViewIfNeeded();
  await expect(toggle).toHaveAttribute('aria-checked','true');
  const card=(await notifications(page).locator('.panel-card').boundingBox())!, box=(await toggle.boundingBox())!, words=(await notifications(page).getByText('When an Agent answers',{exact:true}).boundingBox())!;
  expect(box.x+box.width,`${width}: the switch is inside its card`).toBeLessThanOrEqual(card.x+card.width);
  expect(words.x+words.width,`${width}: the words end before the switch`).toBeLessThanOrEqual(box.x);
  expect(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth),`${width}: nothing is wider than the page`).toBe(true);
  await testInfo.attach(`settings ${width}`,{body:await notifications(page).screenshot(),contentType:'image/png'});
 }
 await toggle.click();
 await expect(toggle).toHaveAttribute('aria-checked','false');
 await expect(toggle).not.toHaveAttribute('aria-disabled','true');
 // In another browser of the same person it is off too, and another person's is their own.
 const other=await browser.newContext(); const there=await other.newPage();
 await signIn(there,'omar@example.com',account);
 await expect(answersSwitch(there)).toHaveAttribute('aria-checked','false',{timeout:20000});
 await answersSwitch(there).click();
 await expect(answersSwitch(there)).toHaveAttribute('aria-checked','true');
 await other.close();
 await page.reload();
 await expect(toggle).toHaveAttribute('aria-checked','true',{timeout:20000});
});

test('a private reply is told to both browsers of its person once gtmworks is closed, and not while the chat is on a screen',async({browser})=>{
 test.setTimeout(180000);
 const phone=await turnedOn(browser,'omar@example.com'), laptop=await turnedOn(browser,'omar@example.com'), colleague=await turnedOn(browser,'manager@example.com');
 await colleague.page.goto('about:blank');
 const before=tried();
 const closed=await asked(phone.page,'Ready.');
 for(const {page} of [phone,laptop]) await close(page);
 closed.goOn(); const ended=Date.now();
 await expect.poll(tried,{timeout:10000}).toBe(before+2);
 expect(Date.now()-ended).toBeLessThan(10000);

 // On a screen: told to neither, the one with gtmworks closed included.
 const open=await asked(phone.page,'Read as it came.');
 open.goOn();
 await expect(phone.page.locator('.transcript')).toContainText('Read as it came.',{timeout:20000});
 // The same tab hidden: told again. Its two lines are the only new ones, so nothing was sent for the reply read above.
 const hidden=await asked(phone.page,'Unseen.');
 await hide(phone.page);
 hidden.goOn();
 await expect.poll(tried,{timeout:10000}).toBe(before+4);

 // The switch off: nothing, though both browsers stay turned on.
 await laptop.page.goto(account);
 await answersSwitch(laptop.page).click();
 await expect.poll(async()=>(await laneRowsAsync(`select answers_told from public.people where id='${omar}'`))[0]).toEqual({answers_told:false});
 const off=await asked(phone.page,'Not told.');
 await hide(phone.page);
 off.goOn();
 await expect.poll(()=>chatsOf().some(chat=>chat.running)).toBe(false);
 await expect(phone.page.locator('.transcript')).toContainText('Not told.',{timeout:20000});
 expect(tried()).toBe(before+4);
 await answersSwitch(laptop.page).click();
 await expect.poll(async()=>(await laneRowsAsync(`select answers_told from public.people where id='${omar}'`))[0]).toEqual({answers_told:true});
 for(const {context} of [phone,laptop,colleague]) await context.close();
});

test('a Team chat\'s reply is told to the Member who wrote alone, and pressing it brings the open chat to its newest message',async({browser})=>{
 test.setTimeout(180000);
 // One browser of each: Omar's two of the test before are forgotten.
 await laneRunAsync(`delete from public.push_subscriptions where company_id='${company}'`);
 const mine=await turnedOn(browser,'omar@example.com'), theirs=await turnedOn(browser,'manager@example.com');
 await theirs.page.goto('about:blank');
 const before=tried(); fake.settings.liveHold=true;
 await mine.page.goto(`/c/pq-learning/team/${agent}`);
 await expect(mine.page.getByLabel('Message',{exact:true})).toBeVisible({timeout:20000});
 await send(mine.page,'How did June go?');
 const run=()=>fake.settings.runs.find(each=>String(each.input).includes('How did June go?'));
 await expect.poll(()=>!!run(),{timeout:20000}).toBe(true);
 await close(mine.page);
 fake.settings.release(run()!.id);
 await expect.poll(tried,{timeout:10000}).toBe(before+1);

 // The push as its service would hand it to the browser, for the chat that is open in this tab with its reader further up.
 const page=mine.page; const addon='/c/pq-learning/plan/addon';
 fake.settings.liveHold=false;
 await page.setViewportSize({width:900,height:420});
 await page.goto(`/c/pq-learning/team/${agent}`);
 await expect(page.locator('.transcript')).toContainText('How did June go?',{timeout:20000});
 await send(page,Array.from({length:40},(_,line)=>`Line ${line+1}`).join('\n'));
 await expect.poll(()=>page.locator('.transcript').evaluate(view=>view.scrollHeight>view.clientHeight+80),{timeout:20000}).toBe(true);
 await page.locator('.transcript').evaluate(view=>{ view.scrollTop=0; view.dispatchEvent(new Event('scroll')); });
 const cdp=await mine.context.newCDPSession(page);
 const registrations:Array<{registrationId:string,scopeURL:string,isDeleted:boolean}>=[];
 cdp.on('ServiceWorker.workerRegistrationUpdated',({registrations:updated})=>registrations.push(...updated));
 await cdp.send('ServiceWorker.enable');
 const ours=()=>registrations.find(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`));
 await expect.poll(()=>!!ours(),{timeout:10000}).toBe(true);
 const watching=await watchingShown(mine.context,addon);
 const push=(body:string)=>cdp.send('ServiceWorker.deliverPushMessage',{origin:new URL(ours()!.scopeURL).origin,registrationId:ours()!.registrationId,
  data:JSON.stringify({title:'Lead',body,open:`/c/pq-learning/team/${agent}`,tag:`chat-${agent}`,lang:'en',for:omar,neutral:'An Agent has news for someone in gtmworks'})});
 await push('Waits for your answer'); await watching.settled();
 await push('Answered you'); await watching.settled(1);
 // The later one of the chat is in the place of the one before it.
 const worker=mine.context.serviceWorkers().find(one=>one.url().endsWith(`${addon}/sw.js`))!;
 const notes=()=>worker.evaluate(async()=>(await (self as unknown as {registration:ServiceWorkerRegistration}).registration.getNotifications()).map(one=>[one.title,one.body]));
 await expect.poll(notes).toEqual([['Lead','Answered you']]);
 const tabs=mine.context.pages().length;
 await worker.evaluate(async()=>{
  type Scope={registration:ServiceWorkerRegistration,dispatchEvent:(event:Event)=>void,WindowClient:{prototype:{focus:()=>Promise<unknown>}},NotificationEvent:new(type:string,init:{notification:Notification})=>Event};
  const scope=self as unknown as Scope; const [notification]=await scope.registration.getNotifications();
  // The browser lets a page be focused only for a person's own press.
  scope.WindowClient.prototype.focus=async function(this:unknown) { return this; };
  scope.dispatchEvent(new scope.NotificationEvent('notificationclick',{notification}));
 });
 await expect.poll(()=>page.locator('.transcript').evaluate(view=>view.scrollHeight-view.scrollTop-view.clientHeight),{timeout:10000}).toBeLessThan(40);
 expect(mine.context.pages()).toHaveLength(tabs);
 await expect.poll(notes).toEqual([]);
 for(const {context} of [mine,theirs]) await context.close();
});
