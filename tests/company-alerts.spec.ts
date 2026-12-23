import { test, expect, freshSeed, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import type { Browser } from '@playwright/test';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';
import { planBoardKey } from './lane.mjs';
import { pushService, watchingShown } from './plan-board-push';

// #4438, on the app: the one ChatGPT account the Company's Agents run on is signed out while nobody is on a page. The
// lane's own worker finds it in the Engine and raises one alert, within the five minutes the ticket sets, and the
// Administrator finds it in the bell of a Company whose Plan board is off. A Manager, a Contributor and a Viewer have no
// bell there and get nothing from the route. How an alert ends and comes back is tests/company-alerts.test.mjs's and
// supabase/tests/company_alerts.sql's, on the same functions, without the worker's minutes.
// #4439: the Administrator had turned notifications on in a browser and closed gtmworks. The lane's worker sends the alert
// there, tries again while the push service does not take it, and is done once; the browser's own service worker shows it
// and opens Settings › Providers.
const company='10000000-0000-0000-0000-000000000001', other='10000000-0000-0000-0000-000000000002';
const co=`co-${company.replaceAll('-','')}`;
const token='codex-token-playwright-company-alerts-0123';
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
// The headless shell refuses every notification; the browser's new headless mode shows them (as plan-board-notifications.spec.ts).
test.use({actionTimeout:15000,channel:'chromium'});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 fake.settings.profiles.set(co,{soul:'',provider:'openai-codex',model:'gpt-5.5',key:fake.settings.key,config:{},credentials:{}});
 fake.settings.defaultCredentials['openai-codex']=token;
 fake.settings.defaultPool['openai-codex']=[{id:'c0dex1',label:'someone@example.com',auth_type:'oauth',source:'manual:device_code',priority:0,access_token:token}];
 await laneRunAsync(`do $$ begin
  update public.company_addons set turned_on=false where company_id='${company}' and addon='plan-board';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${randomUUID()}','${company}','${randomUUID()}','Lead',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
 end $$;`);
});
test.afterAll(async()=>{ await fake?.close(); });

const kept=()=>laneRowsAsync<{company_id:string,subject:string,reason:string,names:string[],ended_at:string|null}>('select company_id,subject,reason,names,ended_at from public.company_alerts');
/** The text the worker sends an alert's first browser, written by its own module in a Node of its own, as the worker loads
 * it: Playwright has some of what it imports already loaded through its transform. */
const written=async(alert:import('../lib/company-alert-push.mjs').Alert)=>(await promisify(execFile)(process.execPath,['--input-type=module','-e',
 `const {alertMessage}=await import('./lib/company-alert-push.mjs'),{pushInstall}=await import('./lib/push-devices.mjs');
  const alert=JSON.parse(process.env.ALERT); process.stdout.write(alertMessage(alert,alert.browsers[0],pushInstall()));`],{env:{...process.env,ALERT:JSON.stringify(alert),PLAN_BOARD_KEY:planBoardKey},timeout:30000})).stdout;
/** What the route answers a person signed in on a browser of their own, and whether a bell is drawn for them. */
async function asPerson(browser:Browser,email:string) {
 const context=await browser.newContext(); const page=await context.newPage();
 try {
  await signIn(page,email,'/c/rs-learning/home');
  const read=await page.request.get(`/api/company-alerts?company=${company}`);
  const mark=await page.request.post('/api/company-alerts',{data:{company,alert:null,read:true},headers:{Origin:new URL(page.url()).origin}});
  return {read:[read.status(),await read.json()],mark:[mark.status(),await mark.json()],bells:await page.locator('.bell-btn').count()};
 } finally { await context.close(); }
}

test('an account signed out with nobody on a page is one alert within five minutes, for the Administrator alone',async({page,browser},testInfo)=>{
 test.setTimeout(540000);
 // With no device turned on, the bell of a Company whose Plan board is off says so in the alerts' place and leads to the
 // switch, the one the Plan board's notifications have.
 const device=await browser.newContext(); const theirs=await device.newPage();
 await signIn(theirs,'omar@example.com','/c/rs-learning/home');
 await device.grantPermissions(['notifications'],{origin:new URL(theirs.url()).origin});
 await device.addInitScript(pushService);
 await theirs.reload();
 await theirs.locator('.bell-btn').click({timeout:15000});
 const none=theirs.getByRole('dialog',{name:'Notifications'}).locator('.bell-device');
 await expect(none).toContainText('None of your devices gets alerts while gtmworks is closed.');
 await testInfo.attach('bell with no device',{body:await theirs.screenshot(),contentType:'image/png'});
 await none.getByRole('link',{name:'Turn on notifications'}).click();
 await expect(theirs).toHaveURL(/section=account#account-notifications$/);
 const toggle=theirs.locator('#account-notifications').getByRole('switch');
 await expect(toggle).toHaveAttribute('aria-checked','false',{timeout:15000});
 await toggle.click();
 await expect(toggle).toHaveAttribute('aria-checked','true');
 await testInfo.attach('switch with the Plan board off',{body:await theirs.screenshot(),contentType:'image/png'});
 await theirs.locator('.bell-btn').click();
 await expect(none).toHaveCount(0);
 await expect(theirs.getByRole('dialog',{name:'Notifications'})).toBeVisible();
 await theirs.goto('about:blank');

 // What the Engine does when a Routine's Run finds the account refused.
 Object.assign(fake.settings.defaultPool['openai-codex'][0],{last_status:'exhausted',errorCode:401});
 await expect.poll(kept,{timeout:5*60000,intervals:[2000]}).toEqual([{company_id:company,subject:'openai-codex',reason:'signed_out',names:['ChatGPT'],ended_at:null}]);

 // What the worker is given to send, once per browser of the Administrator, written as it writes it and handed to the
 // browser as its push service would (headless Chromium has none): shown as the bell says it, and pressed, the page.
 const [toSend]=await laneRowsAsync<import('../lib/company-alert-push.mjs').Alert>('select * from public.company_alerts_to_send()');
 expect(toSend.browsers).toHaveLength(1);
 const text=await written(toSend);
 expect(text).not.toMatch(/someone@example\.com|codex-token|exhausted/);
 // The Engine's code is looked for in what a person reads: an id, a time or a mark can hold the same three digits.
 const {title,body,neutral}=JSON.parse(text);
 expect(`${title} ${body} ${neutral}`).not.toMatch(/401/);
 await theirs.goto('/c/rs-learning/home');
 const addon='/c/rs-learning/plan/addon';
 const cdp=await device.newCDPSession(theirs);
 const registrations:Array<{registrationId:string,scopeURL:string,isDeleted:boolean}>=[];
 cdp.on('ServiceWorker.workerRegistrationUpdated',({registrations:updated})=>registrations.push(...updated));
 await cdp.send('ServiceWorker.enable');
 const ours=()=>registrations.find(one=>!one.isDeleted&&one.scopeURL.endsWith(`${addon}/`));
 await expect.poll(()=>!!ours(),{timeout:10000}).toBe(true);
 const watching=await watchingShown(device,addon);
 await cdp.send('ServiceWorker.deliverPushMessage',{origin:new URL(ours()!.scopeURL).origin,registrationId:ours()!.registrationId,data:text});
 await watching.settled();
 const shown=await theirs.evaluate(async script=>(await (await navigator.serviceWorker.getRegistration(location.origin+script))!.getNotifications()).map(one=>[one.body,new URL(one.data.url).pathname+new URL(one.data.url).search+new URL(one.data.url).hash]),`${addon}/sw.js`);
 expect(shown).toEqual([['Signed out: ChatGPT\nNo other account can take over, so Agents have stopped. Sign in again in Settings › Providers.','/c/rs-learning/settings?section=models#md-providers']]);
 // Its push service cannot be reached here, so the worker goes on trying; with the browser turned off there is nobody left
 // to send it to, and its next pass is done with the alert, which is not sent again though the fault is still there.
 const sentAt=()=>laneRowsAsync<{sent:boolean}>('select sent_at is not null as sent from public.company_alerts');
 expect(await sentAt()).toEqual([{sent:false}]);
 await laneRunAsync(`delete from public.push_subscriptions where company_id='${company}'`);
 await expect.poll(sentAt,{timeout:90000,intervals:[2000]}).toEqual([{sent:true}]);
 expect(await laneRowsAsync('select * from public.company_alerts_to_send()')).toEqual([]);
 await device.close();

 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const bell=page.locator('.shell-top').getByRole('button',{name:'Notifications, 1 unread'});
 await expect(bell).toBeVisible({timeout:30000});
 await expect(page.locator('.bell-btn')).toHaveCount(1);
 await bell.click();
 const panel=page.getByRole('dialog',{name:'Notifications'});
 const alert=panel.getByRole('link',{name:/Signed out: ChatGPT/});
 await expect(alert).toContainText('Sign in again in Settings › Providers.');
 await testInfo.attach('bell',{body:await page.screenshot(),contentType:'image/png'});
 const answered=await page.request.get(`/api/company-alerts?company=${company}`);
 expect(answered.headers()['cache-control']).toContain('no-store');
 expect(await answered.text()).not.toMatch(/token|someone@example\.com|exhausted/);
 const {alerts:[{kind,reason,names}]}=await answered.json();
 expect(JSON.stringify({kind,reason,names})).not.toMatch(/401/);
 // Omar is the other Company's Administrator too, and its answer holds nothing of this one's.
 expect(await (await page.request.get(`/api/company-alerts?company=${other}`)).json()).toMatchObject({alerts:[]});

 // Pressed, it opens where the account is put right, and is read; read, it is still in the bell.
 await alert.click();
 await expect(page).toHaveURL(/section=models#md-providers$/);
 await expect(page.getByRole('button',{name:'Notifications',exact:true})).toBeVisible({timeout:15000});
 await page.goto('/c/rs-learning/home');
 await page.getByRole('button',{name:'Notifications',exact:true}).click({timeout:15000});
 await expect(alert).toBeVisible();

 const nothing=[403,{error:'alertsNotAllowed'}];
 for(const email of ['manager@example.com','reviewer@example.com','viewer@example.com'])
  expect(await asPerson(browser,email),email).toEqual({read:nothing,mark:nothing,bells:0});
 expect(await kept(),'and the fault, still there, is still one alert').toHaveLength(1);
});
