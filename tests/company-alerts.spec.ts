import { test, expect, freshSeed, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { randomUUID } from 'node:crypto';
import type { Browser } from '@playwright/test';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #4438, on the app: the one ChatGPT account the Company's Agents run on is signed out while nobody is on a page. The
// lane's own worker finds it in the Engine and raises one alert, within the five minutes the ticket sets, and the
// Administrator finds it in the bell of a Company whose Plan board is off. A Manager, a Contributor and a Viewer have no
// bell there and get nothing from the route. How an alert ends and comes back is tests/company-alerts.test.mjs's and
// supabase/tests/company_alerts.sql's, on the same functions, without the worker's minutes.
const company='10000000-0000-0000-0000-000000000001', other='10000000-0000-0000-0000-000000000002';
const co=`co-${company.replaceAll('-','')}`;
const token='codex-token-playwright-company-alerts-0123';
let fake:Awaited<ReturnType<typeof laneHermes>>;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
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
 test.setTimeout(420000);
 // What the Engine does when a Routine's Run finds the account refused.
 Object.assign(fake.settings.defaultPool['openai-codex'][0],{last_status:'exhausted',errorCode:401});
 await expect.poll(kept,{timeout:5*60000,intervals:[2000]}).toEqual([{company_id:company,subject:'openai-codex',reason:'signed_out',names:['ChatGPT'],ended_at:null}]);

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
 expect(await answered.text()).not.toMatch(/token|someone@example\.com|401|exhausted/);
 // Omar is the other Company's Administrator too, and its answer holds nothing of this one's.
 expect(await (await page.request.get(`/api/company-alerts?company=${other}`)).json()).toEqual({alerts:[]});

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
