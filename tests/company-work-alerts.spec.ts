import { test, expect, freshSeed, laneRowsAsync, laneRunAsync } from './fresh-seed';
import { giveWebhook } from './fake-hermes-webhooks.mjs';
import { laneHermes } from './lane-hermes';
import { signIn } from './sign-in';

// #4440, on the app: an App loses its connection, a Routine's run fails and a request from outside fails, all while nobody
// is on a page. The lane's own worker finds each in the Engine and raises its alert within the five minutes the ticket
// sets, and the Administrator opens what failed from the bell. What ends each, and an AI account's own alert in their place,
// are tests/company-work-alerts.test.mjs's, on the same functions, without the worker's minutes.
const company='10000000-0000-0000-0000-000000000001', agent='30000000-0000-0000-0000-0000000044c0';
const co=`co-${company.replaceAll('-','')}`;
const request='4'.repeat(32), routine='0a1b2c4440';
let fake:Awaited<ReturnType<typeof laneHermes>>;
let failedAt=0;

test.describe.configure({mode:'serial'});
test.use({actionTimeout:15000});
test.beforeAll(async({},testInfo)=>{
 freshSeed(testInfo);
 fake=await laneHermes();
 const {settings}=fake;
 settings.profiles.set(co,{soul:'',provider:'openai-codex',model:'gpt-5.5',key:settings.key,config:{mcp_servers:{notion:{url:'https://mcp.notion.com/mcp',auth:'oauth',enabled:true}}},credentials:{}});
 settings.defaultPool['openai-codex']=[{id:'c0dex1',label:'someone@example.com',auth_type:'oauth',source:'manual:device_code',priority:0,access_token:'codex-token-playwright-work-alerts'}];
 giveWebhook(settings,co,'new-leads');
 await laneRunAsync(`do $$ begin
  update public.company_addons set turned_on=false where company_id='${company}' and addon='plan-board';
  insert into public.hermes_agents(id,company_id,connection_id,name,is_default,profile) values ('${agent}','${company}',gen_random_uuid(),'Lead',true,'${co}');
  insert into public.company_profiles(company_id,profile,tools_confirmed,skills_shared) values ('${company}','${co}',true,true)
   on conflict (company_id) do update set profile=excluded.profile,tools_confirmed=true,tools_pending=false,skills_shared=true;
 end $$;`);
 // The three fail at once, as the Engine then tells of them.
 const at=new Date();
 settings.cron.set(co,[{id:routine,name:'Weekly report',prompt:'Write it.',schedule:{kind:'cron',expr:'0 5 * * *',display:'0 5 * * *'},schedule_display:'0 5 * * *',enabled:true,state:'scheduled',deliver:'local',
  last_status:'error',last_error:'private words of the run',last_run_at:at.toISOString(),next_run_at:new Date(at.getTime()+86400000).toISOString(),profile:co}]);
 settings.workFaults.set(co,{apps:[{app:'notion',state:'down'}],requests:[{id:request,webhook:'new-leads',state:'failed',cause:'other',at:at.getTime()/1000,providers:['openai-codex']}]});
 failedAt=at.getTime();
});
test.afterAll(async()=>{ await fake?.close(); });

/** The open alert of a kind, once there is one, within five minutes of the failure and with nobody on a page. */
const raised=(kind:string)=>expect.poll(()=>laneRowsAsync(`select kind,subject,reason,names from public.company_alerts where company_id='${company}' and kind='${kind}' and ended_at is null`),
 {timeout:Math.max(1000,failedAt+5*60000-Date.now()),intervals:[2000]});

test('an App that lost its connection is in the bell within five minutes and opens in Settings › Apps',async({page},testInfo)=>{
 test.setTimeout(420000);
 await raised('app').toEqual([{kind:'app',subject:'notion',reason:'disconnected',names:['Notion']}]);
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await page.getByRole('button',{name:/^Notifications, \d+ unread$/}).click({timeout:30000});
 const alert=page.getByRole('dialog',{name:'Notifications'}).getByRole('link',{name:/Disconnected: Notion/});
 await expect(alert).toBeVisible();
 await expect(page.getByRole('button',{name:'Mark handled: new-leads'})).toBeVisible();
 await testInfo.attach('bell',{body:await page.screenshot(),contentType:'image/png'});
 await alert.click();
 await expect(page).toHaveURL(/section=apps&app=notion$/);
 await expect(page.getByRole('heading',{name:'Notion'}).first()).toBeVisible({timeout:15000});
});

test('a Routine that failed is in the bell within five minutes and opens that Routine',async({page})=>{
 test.setTimeout(420000);
 await raised('routine').toEqual([{kind:'routine',subject:`${agent}/${routine}`,reason:'failed',names:['Weekly report','Lead']}]);
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 await page.getByRole('button',{name:/^Notifications, \d+ unread$/}).click({timeout:30000});
 await page.getByRole('dialog',{name:'Notifications'}).getByRole('link',{name:/Routine failed: Weekly report \(Lead\)/}).click();
 await expect(page).toHaveURL(new RegExp(`section=routines&agent=${agent}&routine=${routine}$`));
 await expect(page.getByText('Weekly report').first()).toBeVisible({timeout:15000});
});

test('a request from outside that failed is in the bell within five minutes, opens its webhook, and goes once marked handled',async({page})=>{
 test.setTimeout(420000);
 await raised('request').toEqual([{kind:'request',subject:`${agent}/new-leads/${request}`,reason:'failed',names:['new-leads','Lead']}]);
 await signIn(page,'omar@example.com','/c/rs-learning/home');
 const bell=page.getByRole('button',{name:/^Notifications/}); const panel=page.getByRole('dialog',{name:'Notifications'});
 await bell.click({timeout:30000});
 const alert=panel.getByRole('link',{name:/Request from outside failed, not tried again: new-leads \(Lead\)/});
 const answered=await page.request.get(`/api/company-alerts?company=${company}`);
 expect(await answered.text(),'nothing of the event, the run or a key').not.toMatch(/private words|token|someone@example\.com/);
 await alert.click();
 await expect(page).toHaveURL(new RegExp(`/agents/${agent}/tools#ag-wh-new-leads$`));
 await expect(page.locator('#ag-wh-new-leads')).toBeInViewport({timeout:15000});
 await bell.click();
 await panel.getByRole('button',{name:'Mark handled: new-leads'}).click();
 await expect(alert).toHaveCount(0);
 expect(await laneRowsAsync(`select p.email from public.company_alerts a join auth.users p on p.id=a.handled_by where a.company_id='${company}' and a.kind='request'`)).toEqual([{email:'omar@example.com'}]);
 // The worker still finds it in the Engine, and tells nobody again. Told a pass before, it would be raised by the very next one.
 const passes=fake.settings.workAsked.length;
 await expect.poll(()=>fake.settings.workAsked.length,{timeout:200000,intervals:[2000]}).toBeGreaterThan(passes+1);
 expect(await laneRowsAsync(`select id from public.company_alerts where company_id='${company}' and kind='request' and ended_at is null`)).toEqual([]);
});
